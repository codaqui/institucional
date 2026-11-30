import { randomUUID } from 'node:crypto';
import { DataSource, EntityManager, Repository } from 'typeorm';
import { Member, MemberRole } from '../members/entities/member.entity';
import { Account, AccountType } from '../ledger/entities/account.entity';
import { Transaction } from '../ledger/entities/transaction.entity';
import { LedgerService } from '../ledger/ledger.service';
import { TransfersService } from './transfers.service';
import {
  AccountTransferRequest,
  TransferRequestStatus,
} from './entities/account-transfer-request.entity';
import {
  describePostgres,
  gatedRepo,
  makeGate,
  waitAnyEntry,
  waitForRowLockWaiter,
  wrapTxManager,
} from '../../test/atomic-race.helper';

/**
 * Reprodução e verificação das falhas atômicas de transferência
 * (R4 Task 4) contra PostgreSQL real, com conexões concorrentes.
 *
 * Cobre:
 *  - valor com centavos (75.50) era truncado/arredondado pela coluna int
 *  - aprovação concorrente da MESMA solicitação → exatamente um ledger
 *  - duas aprovações diferentes no MESMO saldo (TOCTOU) → saldo nunca negativo
 *  - reject correndo com approve → estado final consistente
 *  - lançamento de ledger compartilhando o EntityManager não sobrevive a rollback
 */

describePostgres('TransfersService atomicidade (PostgreSQL)', () => {
  let dataSource: DataSource;
  let ledgerService: LedgerService;
  let transfersService: TransfersService;
  let accounts: Repository<Account>;
  let members: Repository<Member>;
  let requests: Repository<AccountTransferRequest>;
  let txs: Repository<Transaction>;
  const schema = `transfer_test_${randomUUID().replaceAll('-', '')}`;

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

  /**
   * Cria par origem/destino com saldo de 100 na origem e uma solicitação de
   * transferência pendente — arranjo comum aos cenários de aprovação.
   */
  const setupFundedTransfer = async (options: {
    suffix: string;
    requesterHandle: string;
    amount: number;
    reason: string;
  }) => {
    const [source, dest] = await Promise.all([
      accounts.save(
        accounts.create({
          name: `Tesouro ${options.suffix}`,
          type: AccountType.BANK,
        }),
      ),
      accounts.save(
        accounts.create({
          name: `Carteira ${options.suffix}`,
          type: AccountType.VIRTUAL_WALLET,
        }),
      ),
    ]);
    const funder = await accounts.save(
      accounts.create({
        name: `Fundo ${options.suffix}`,
        type: AccountType.BANK,
      }),
    );
    await ledgerService.recordTransaction(
      funder.id,
      source.id,
      100,
      'Aporte inicial',
      `fund:${randomUUID()}`,
    );
    const requester = await createMember(options.requesterHandle);
    const request = await transfersService.createTransferRequest(
      requester.id,
      {
        sourceAccountId: source.id,
        destinationAccountId: dest.id,
        amount: options.amount,
        reason: options.reason,
      },
    );
    return { source, dest, funder, requester, request };
  };

  beforeAll(async () => {
    dataSource = new DataSource({
      type: 'postgres',
      url: process.env.TEST_POSTGRES_URL,
      schema,
      entities: [Member, Account, Transaction, AccountTransferRequest],
    });
    await dataSource.initialize();
    await dataSource.query(`CREATE SCHEMA "${schema}"`);
    await dataSource.synchronize();
    accounts = dataSource.getRepository(Account);
    members = dataSource.getRepository(Member);
    requests = dataSource.getRepository(AccountTransferRequest);
    txs = dataSource.getRepository(Transaction);
    ledgerService = new LedgerService(accounts, txs, dataSource);
    transfersService = new TransfersService(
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

  it('preserva centavos ao criar solicitação (75.50 ≠ 76)', async () => {
    const [source, dest] = await Promise.all([
      accounts.save(
        accounts.create({ name: 'Tesouro', type: AccountType.BANK }),
      ),
      accounts.save(
        accounts.create({ name: 'Carteira', type: AccountType.VIRTUAL_WALLET }),
      ),
    ]);
    const requester = await createMember('finance-analyzer');

    const request = await transfersService.createTransferRequest(requester.id, {
      sourceAccountId: source.id,
      destinationAccountId: dest.id,
      amount: 75.5,
      reason: 'Reembolso com centavos',
    });

    expect(request.amount).toBe(75.5);
    const raw = await dataSource.query<Array<{ amount: string }>>(
      `SELECT amount FROM "${schema}"."account_transfer_requests" WHERE id = $1`,
      [request.id],
    );
    expect(Number(raw[0].amount)).toBe(75.5);
  });

  it('aprovação grava ledger e status na mesma transação', async () => {
    const { source, requester, request } = await setupFundedTransfer({
      suffix: 'A',
      requesterHandle: 'req-a',
      amount: 40.25,
      reason: 'Com centavos',
    });

    const approved = await transfersService.approveRequest(
      request.id,
      requester.id,
      {
        reviewNote: 'ok',
      },
    );

    expect(approved.status).toBe(TransferRequestStatus.APPROVED);
    const ledger = await txs.findBy({ referenceId: `transfer:${request.id}` });
    expect(ledger).toHaveLength(1);
    expect(Number(ledger[0].amount)).toBe(40.25);
    const balance = await ledgerService.getAccountBalance(source.id);
    expect(balance).toBeCloseTo(59.75, 10);
  });

  it('lançamento com EntityManager compartilhado não sobrevive a rollback', async () => {
    const [a, b] = await Promise.all([
      accounts.save(accounts.create({ name: 'R A', type: AccountType.BANK })),
      accounts.save(accounts.create({ name: 'R B', type: AccountType.BANK })),
    ]);
    const referenceId = `rollback-probe:${randomUUID()}`;

    await expect(
      dataSource.transaction(async (manager: EntityManager) => {
        await ledgerService.recordTransaction(
          a.id,
          b.id,
          75.5,
          'será revertido',
          referenceId,
          undefined,
          manager,
        );
        throw new Error('forçando rollback da transação chamadora');
      }),
    ).rejects.toThrow('forçando rollback');

    const persisted = await txs.findBy({ referenceId });
    expect(persisted).toHaveLength(0);
  });

  it('duas aprovações da mesma solicitação → uma aprova e exatamente um ledger', async () => {
    const { request } = await setupFundedTransfer({
      suffix: 'B',
      requesterHandle: 'req-b',
      amount: 30,
      reason: 'double approve',
    });

    const admin = (await createMember('admin-b')).id;
    const [first, second] = await Promise.allSettled([
      transfersService.approveRequest(request.id, admin, {}),
      transfersService.approveRequest(request.id, admin, {}),
    ]);

    const outcomes = [first, second].map((o) =>
      o.status === 'fulfilled' ? 'fulfilled' : 'rejected',
    );
    expect(outcomes.sort()).toEqual(['fulfilled', 'rejected']);

    const final = await requests.findOneByOrFail({ id: request.id });
    expect(final.status).toBe(TransferRequestStatus.APPROVED);
    const ledger = await txs.findBy({ referenceId: `transfer:${request.id}` });
    expect(ledger).toHaveLength(1);
  });

  it('duas aprovações diferentes no mesmo saldo não deixam saldo negativo (TOCTOU)', async () => {
    const [source, dest1, dest2] = await Promise.all([
      accounts.save(
        accounts.create({ name: 'Tesouro C', type: AccountType.BANK }),
      ),
      accounts.save(
        accounts.create({
          name: 'Carteira C1',
          type: AccountType.VIRTUAL_WALLET,
        }),
      ),
      accounts.save(
        accounts.create({
          name: 'Carteira C2',
          type: AccountType.VIRTUAL_WALLET,
        }),
      ),
    ]);
    const funder = await accounts.save(
      accounts.create({ name: 'Fundo C', type: AccountType.BANK }),
    );
    await ledgerService.recordTransaction(
      funder.id,
      source.id,
      100,
      'Aporte inicial',
      `fund:${randomUUID()}`,
    );
    const requester = await createMember('req-c');
    const r1 = await transfersService.createTransferRequest(requester.id, {
      sourceAccountId: source.id,
      destinationAccountId: dest1.id,
      amount: 75,
      reason: 'primeira',
    });
    const r2 = await transfersService.createTransferRequest(requester.id, {
      sourceAccountId: source.id,
      destinationAccountId: dest2.id,
      amount: 75,
      reason: 'segunda',
    });

    const admin = (await createMember('admin-c')).id;
    const [o1, o2] = await Promise.allSettled([
      transfersService.approveRequest(r1.id, admin, {}),
      transfersService.approveRequest(r2.id, admin, {}),
    ]);

    // exatamente uma aprovação deve vencer; a outra cai por saldo insuficiente
    expect([o1, o2].filter((o) => o.status === 'fulfilled')).toHaveLength(1);
    const balance = await ledgerService.getAccountBalance(source.id);
    expect(balance).toBeGreaterThanOrEqual(0);
    const finalStates = await Promise.all(
      [r1, r2].map((r) => requests.findOneByOrFail({ id: r.id })),
    );
    expect(
      finalStates.filter((r) => r.status === TransferRequestStatus.APPROVED),
    ).toHaveLength(1);
  });

  it('reject concorrente com approve não gera estado contraditório', async () => {
    const { request } = await setupFundedTransfer({
      suffix: 'D',
      requesterHandle: 'req-d',
      amount: 50,
      reason: 'race reject x approve',
    });
    const admin = (await createMember('admin-d')).id;

    // Gates nos DOIS caminhos de escrita: o caminho transacional real
    // (manager.save via wrapTxManager) e o caminho legado de repositório
    // (repo.save). Se rejectRequest regredir para o código não transacional,
    // apenas o gate do repo dispara e o teste falha alto logo abaixo.
    const txGate = makeGate();
    const repoGate = makeGate();
    const racingService = new TransfersService(
      gatedRepo(requests, { save: repoGate }),
      ledgerService,
      wrapTxManager(dataSource, { save: txGate }),
    );

    const rejectPromise = racingService.rejectRequest(request.id, admin, {
      reviewNote: 'não deve vencer o approve',
    });
    const fired = await waitAnyEntry(1500, { tx: txGate, repo: repoGate });
    expect(fired).not.toBeNull();
    if (fired !== 'tx') {
      repoGate.release();
      await rejectPromise.catch(() => {});
      throw new Error(
        'rejectRequest escreveu fora da transação (repo.save) — ' +
          'regressão do lock de ciclo de vida; o caminho esperado é manager.save',
      );
    }

    // Caminho transacional: o reject segura o lock da linha, observou PENDING e
    // está pausado antes do save. O approve precisa entrar em voo e BLOQUEAR
    // exatamente nesse lock — evidência real via pg_stat_activity.
    let approveSettled = false;
    const approvePromise = transfersService
      .approveRequest(request.id, admin, {})
      .then((r) => {
        approveSettled = true;
        return r;
      })
      .catch((e: unknown) => {
        approveSettled = true;
        throw e;
      });
    await waitForRowLockWaiter(dataSource, 'AccountTransferRequest');
    expect(approveSettled).toBe(false);

    // Ao liberar, o reject commita REJECTED; o approve desbloqueia, re-lê o
    // status e falha com 400 — nenhum ledger é criado.
    txGate.release();
    await expect(rejectPromise).resolves.toMatchObject({
      status: TransferRequestStatus.REJECTED,
    });
    await expect(approvePromise).rejects.toThrow(
      'Solicitação não está pendente.',
    );
    expect(approveSettled).toBe(true);

    const final = await requests.findOneByOrFail({ id: request.id });
    const ledger = await txs.findBy({ referenceId: `transfer:${request.id}` });
    expect(final.status).toBe(TransferRequestStatus.REJECTED);
    expect(ledger).toHaveLength(0);
  });
});
