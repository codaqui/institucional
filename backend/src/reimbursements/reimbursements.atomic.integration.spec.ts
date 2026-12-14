import { randomUUID } from 'node:crypto';
import { DataSource, Repository } from 'typeorm';
import { Member, MemberRole } from '../members/entities/member.entity';
import { Account, AccountType } from '../ledger/entities/account.entity';
import { Transaction } from '../ledger/entities/transaction.entity';
import { LedgerService } from '../ledger/ledger.service';
import { ReimbursementsService } from './reimbursements.service';
import {
  ReimbursementRequest,
  ReimbursementStatus,
} from './entities/reimbursement-request.entity';
import {
  describePostgres,
  gatedRepo,
  makeGate,
  waitAnyEntry,
  waitForRowLockWaiter,
  wrapTxManager,
} from '../../test/atomic-race.helper';

/**
 * Reprodução e verificação das falhas atômicas de reembolso
 * (R4 Task 4) contra PostgreSQL real.
 *
 * Cobre:
 *  - TOCTOU do saldo: duas aprovações diferentes no mesmo saldo
 *  - delete concorrente com approve ("ressurreição" / estorno órfão)
 *  - verificação de saldo em centavos (75.50 aprovado, 75.51 bloqueado)
 *  - mensagem de saldo insuficiente sem toFixed em string numérica
 */
describePostgres('ReimbursementsService atomicidade (PostgreSQL)', () => {
  let dataSource: DataSource;
  let ledgerService: LedgerService;
  let reimbursementsService: ReimbursementsService;
  let accounts: Repository<Account>;
  let members: Repository<Member>;
  let requests: Repository<ReimbursementRequest>;
  let txs: Repository<Transaction>;
  const schema = `reimbursement_test_${randomUUID().replaceAll('-', '')}`;
  // Chave fictícia: nenhum teste usa dado de pessoa real.
  const PIX_KEY = 'maria@exemplo.example';

  const createMember = (handle: string) =>
    members.save(
      members.create({
        githubId: randomUUID(),
        githubHandle: handle,
        name: handle,
        email: `${handle}@example.test`,
        roles: [MemberRole.MEMBRO],
      }),
    );

  /** Cria carteira com saldo e duas solicitações de reembolso pendentes. */
  const setupWallet = async (
    label: string,
    balance: number,
    amounts: number[],
  ) => {
    const wallet = await accounts.save(
      accounts.create({
        name: `Carteira ${label}`,
        type: AccountType.VIRTUAL_WALLET,
        projectKey: `wallet-${label.toLowerCase()}`,
      }),
    );
    const funder = await accounts.save(
      accounts.create({ name: `Fundo ${label}`, type: AccountType.BANK }),
    );
    await ledgerService.recordTransaction(
      funder.id,
      wallet.id,
      balance,
      'Aporte inicial',
      `fund:${randomUUID()}`,
    );
    const requester = await createMember(`req-${label.toLowerCase()}`);
    const created: ReimbursementRequest[] = [];
    for (const [i, amount] of amounts.entries()) {
      created.push(
        await reimbursementsService.createRequest(requester.id, {
          accountId: wallet.id,
          amount,
          description: `Despesa ${label} ${i + 1}`,
          receiptUrl: 'https://example.test/receipt.pdf',
          pixKey: PIX_KEY,
        }),
      );
    }
    return { wallet, requester, created };
  };

  beforeAll(async () => {
    dataSource = new DataSource({
      type: 'postgres',
      url: process.env.TEST_POSTGRES_URL,
      schema,
      entities: [Member, Account, Transaction, ReimbursementRequest],
    });
    await dataSource.initialize();
    await dataSource.query(`CREATE SCHEMA "${schema}"`);
    await dataSource.synchronize();
    accounts = dataSource.getRepository(Account);
    members = dataSource.getRepository(Member);
    requests = dataSource.getRepository(ReimbursementRequest);
    txs = dataSource.getRepository(Transaction);
    ledgerService = new LedgerService(accounts, txs, dataSource);
    reimbursementsService = new ReimbursementsService(
      requests,
      ledgerService,
      dataSource,
    );
  }, 60_000);

  afterAll(async () => {
    if (dataSource?.isInitialized) {
      await dataSource.query(`DROP SCHEMA IF EXISTS "${schema}" CASCADE`);
      await dataSource.destroy();
    }
  });

  it('duas aprovações diferentes no mesmo saldo não deixam saldo negativo (TOCTOU)', async () => {
    const { wallet, created } = await setupWallet('T1', 100, [75, 75]);
    const reviewer = (await createMember('reviewer-t1')).id;

    // Pre-fix: o saldo era lido fora de qualquer lock via this.txRepo (dados
    // commitados). Esta gate força a janela: a segunda leitura de saldo só
    // acontece depois que a primeira retornou, ambas antes de qualquer commit.
    let firstCallReturned!: () => void;
    const firstReturned = new Promise<void>((r) => (firstCallReturned = r));
    let balanceCalls = 0;
    const gatedLedger = Object.create(ledgerService) as LedgerService;
    gatedLedger.getAccountBalance = async (
      accountId: string,
      manager?: import('typeorm').EntityManager,
    ) => {
      balanceCalls += 1;
      if (balanceCalls === 2) await firstReturned;
      const balance = await ledgerService.getAccountBalance(accountId, manager);
      if (balanceCalls === 1) firstCallReturned();
      return balance;
    };
    const racingService = new ReimbursementsService(
      requests,
      gatedLedger,
      dataSource,
    );

    const [o1, o2] = await Promise.allSettled(
      created.map((r) =>
        racingService.approveRequest(r.id, reviewer, {
          internalReceiptUrl: 'https://drive.google.com/file/1',
        }),
      ),
    );

    expect([o1, o2].filter((o) => o.status === 'fulfilled')).toHaveLength(1);
    const rejected = [o1, o2].find((o) => o.status === 'rejected');
    expect(String(rejected?.reason ?? '')).toContain('Saldo insuficiente');
    const balance = await ledgerService.getAccountBalance(wallet.id);
    expect(balance).toBeGreaterThanOrEqual(0);
    const finalStates = await Promise.all(
      created.map((r) => requests.findOneByOrFail({ id: r.id })),
    );
    expect(
      finalStates.filter((r) => r.status === ReimbursementStatus.APPROVED),
    ).toHaveLength(1);
  });

  it('delete concorrente com approve nunca apaga aprovado sem estorno', async () => {
    const { created } = await setupWallet('T2', 100, [50]);
    const request = created[0];
    const reviewer = (await createMember('reviewer-t2')).id;

    // Gates nos DOIS caminhos de escrita: o caminho transacional real
    // (manager.delete via wrapTxManager) e o caminho legado de repositório
    // (repo.delete). Se deleteRequest regredir para o código não transacional,
    // apenas o gate do repo dispara e o teste falha alto logo abaixo.
    const txGate = makeGate();
    const repoGate = makeGate();
    const racingService = new ReimbursementsService(
      gatedRepo(requests, { delete: repoGate }),
      ledgerService,
      wrapTxManager(dataSource, { delete: txGate }),
    );

    const deletePromise = racingService.deleteRequest(request.id);
    const fired = await waitAnyEntry(1500, { tx: txGate, repo: repoGate });
    expect(fired).not.toBeNull();
    if (fired !== 'tx') {
      repoGate.release();
      await deletePromise.catch(() => {});
      throw new Error(
        'deleteRequest escreveu fora da transação (repo.delete) — ' +
          'regressão do lock de ciclo de vida; o caminho esperado é manager.delete',
      );
    }

    // Caminho transacional: o delete segura o lock da linha, observou PENDING
    // (sem estorno a fazer) e está pausado antes da remoção. O approve precisa
    // entrar em voo e BLOQUEAR exatamente nesse lock — evidência real via
    // pg_stat_activity.
    let approveSettled = false;
    const approvePromise = reimbursementsService
      .approveRequest(request.id, reviewer, {
        internalReceiptUrl: 'https://drive.google.com/file/2',
      })
      .then((r) => {
        approveSettled = true;
        return r;
      })
      .catch((e: unknown) => {
        approveSettled = true;
        throw e;
      });
    await waitForRowLockWaiter(dataSource, 'ReimbursementRequest');
    expect(approveSettled).toBe(false);

    // Ao liberar, o delete commita a remoção; o approve desbloqueia e falha
    // com 404 — nenhum débito nem estorno pode existir.
    txGate.release();
    await deletePromise;
    await expect(approvePromise).rejects.toThrow('Solicitação não encontrada.');
    expect(approveSettled).toBe(true);

    const row = await requests.findOne({ where: { id: request.id } });
    const baseRef = `reimbursement:${request.id}`;
    const debits = await txs
      .createQueryBuilder('tx')
      .where('tx.referenceId LIKE :ref', { ref: `${baseRef}%` })
      .getMany();
    expect(row).toBeNull();
    expect(debits).toHaveLength(0);
  });

  it('compara saldo em centavos: 75.50 aprovado; 75.51 bloqueado com mensagem formatada', async () => {
    const wallet = await accounts.save(
      accounts.create({
        name: 'Carteira T3',
        type: AccountType.VIRTUAL_WALLET,
        projectKey: 'wallet-t3',
      }),
    );
    const funder = await accounts.save(
      accounts.create({ name: 'Fundo T3', type: AccountType.BANK }),
    );
    await ledgerService.recordTransaction(
      funder.id,
      wallet.id,
      75.5,
      'Aporte com centavos',
      `fund:${randomUUID()}`,
    );
    const requester = await createMember('req-t3');
    const reviewer = (await createMember('reviewer-t3')).id;

    const exact = await reimbursementsService.createRequest(requester.id, {
      accountId: wallet.id,
      amount: 75.5,
      description: 'Valor exato do saldo',
      receiptUrl: 'https://example.test/receipt.pdf',
      pixKey: PIX_KEY,
    });
    await expect(
      reimbursementsService.approveRequest(exact.id, reviewer, {
        internalReceiptUrl: 'https://drive.google.com/file/3',
      }),
    ).resolves.toMatchObject({ status: ReimbursementStatus.APPROVED });

    // reverte para liberar o saldo e testar o valor um centavo acima
    await reimbursementsService.revertApproval(exact.id);

    const above = await reimbursementsService.createRequest(requester.id, {
      accountId: wallet.id,
      amount: 75.51,
      description: 'Um centavo acima do saldo',
      receiptUrl: 'https://example.test/receipt.pdf',
      pixKey: PIX_KEY,
    });
    await expect(
      reimbursementsService.approveRequest(above.id, reviewer, {
        internalReceiptUrl: 'https://drive.google.com/file/4',
      }),
    ).rejects.toThrow('Saldo insuficiente');
    await expect(
      reimbursementsService.approveRequest(above.id, reviewer, {
        internalReceiptUrl: 'https://drive.google.com/file/4',
      }),
    ).rejects.toThrow(/R\$ 75\.50.*R\$ 75\.51/);
  });

  it('a chave PIX só sai pela fila de revisão e sobrevive à aprovação e à reversão', async () => {
    const { requester, created } = await setupWallet('T4', 100, [40]);
    const [request] = created;
    const reviewer = (await createMember('reviewer-t4')).id;
    const reviewQueueKey = async () =>
      (await reimbursementsService.getAllRequests(1, 100)).data.find(
        (row) => row.id === request.id,
      )?.pixKey;
    const serialized = (value: unknown) => JSON.stringify(value);

    // Criação, lista do membro, projeção pública e consulta padrão: sem a chave.
    expect(serialized(request)).not.toContain(PIX_KEY);
    expect(
      serialized(await reimbursementsService.getMyRequests(requester.id)),
    ).not.toContain(PIX_KEY);
    expect(
      serialized(await reimbursementsService.getPublicInfo(request.id)),
    ).not.toContain(PIX_KEY);
    expect(
      serialized(await requests.findOneByOrFail({ id: request.id })),
    ).not.toContain(PIX_KEY);

    await expect(reviewQueueKey()).resolves.toBe(PIX_KEY);

    // Aprovar e reverter salvam a linha carregada sem a chave: a coluna não pode ser apagada.
    const approved = await reimbursementsService.approveRequest(
      request.id,
      reviewer,
      { internalReceiptUrl: 'https://drive.google.com/file/5' },
    );
    expect(serialized(approved)).not.toContain(PIX_KEY);
    await expect(reviewQueueKey()).resolves.toBe(PIX_KEY);

    const reverted = await reimbursementsService.revertApproval(request.id);
    expect(serialized(reverted)).not.toContain(PIX_KEY);
    await expect(reviewQueueKey()).resolves.toBe(PIX_KEY);
  });
});
