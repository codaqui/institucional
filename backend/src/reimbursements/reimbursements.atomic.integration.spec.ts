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
const describePostgres = process.env.TEST_POSTGRES_URL
  ? describe
  : describe.skip;

const makeGate = () => {
  let entryResolve!: () => void;
  const entered = new Promise<void>((r) => (entryResolve = r));
  let releaseGate!: () => void;
  const released = new Promise<void>((r) => (releaseGate = r));
  return {
    markEntered: entryResolve,
    release: releaseGate,
    waitForEntry: (ms = 3000) =>
      Promise.race([
        entered.then(() => true),
        new Promise<boolean>((r) => setTimeout(() => r(false), ms)),
      ]),
    waitReleased: (ms = 3000) =>
      Promise.race([
        released.then(() => true),
        new Promise<boolean>((r) => setTimeout(() => r(false), ms)),
      ]),
  };
};

const gatedRepo = <T extends object>(
  real: T,
  gates: Partial<Record<'save' | 'delete', ReturnType<typeof makeGate>>>,
): T =>
  new Proxy(real, {
    get(target, prop, receiver) {
      const gate =
        prop === 'save'
          ? gates.save
          : prop === 'delete'
            ? gates.delete
            : undefined;
      const orig: unknown = Reflect.get(target, prop, receiver);
      if (gate && typeof orig === 'function') {
        return async (...args: unknown[]) => {
          gate.markEntered();
          await gate.waitReleased();
          return (orig as (...a: unknown[]) => unknown).apply(target, args);
        };
      }
      return typeof orig === 'function'
        ? (orig as (...a: unknown[]) => unknown).bind(target)
        : orig;
    },
  });

describePostgres('ReimbursementsService atomicidade (PostgreSQL)', () => {
  let dataSource: DataSource;
  let ledgerService: LedgerService;
  let reimbursementsService: ReimbursementsService;
  let accounts: Repository<Account>;
  let members: Repository<Member>;
  let requests: Repository<ReimbursementRequest>;
  let txs: Repository<Transaction>;
  const schema = `reimbursement_test_${randomUUID().replaceAll('-', '')}`;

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

    // Pre-fix: delete lia PENDING (sem lock), decidia "sem estorno" e o DELETE
    // bloqueava no lock da linha até o approve commitar — apagando o registro
    // APPROVED e deixando o débito do ledger órfão. O gate segura o delete até
    // o approve commitar, reproduzindo a janela deterministicamente.
    const gate = makeGate();
    const racingService = new ReimbursementsService(
      gatedRepo(requests, { delete: gate }),
      ledgerService,
      dataSource,
    );

    const deletePromise = racingService.deleteRequest(request.id);
    await gate.waitForEntry(1500);
    await reimbursementsService
      .approveRequest(request.id, reviewer, {
        internalReceiptUrl: 'https://drive.google.com/file/2',
      })
      .catch(() => {});
    gate.release();
    await deletePromise.catch(() => {});

    // Invariante: registro aprovado ⇒ débito e nenhum estorno; registro ausente
    // com débito ⇒ estorno obrigatório (nunca débito órfão); ausente sem débito
    // ⇒ deletado ainda pendente.
    const row = await requests.findOne({ where: { id: request.id } });
    const baseRef = `reimbursement:${request.id}`;
    const debits = await txs
      .createQueryBuilder('tx')
      .where('tx.referenceId LIKE :ref', { ref: `${baseRef}%` })
      .getMany();
    const reversal = debits.find((t) =>
      t.referenceId.startsWith('reimbursement-deletion:'),
    );
    const debit = debits.find((t) => t.referenceId.startsWith(`${baseRef}:`));
    if (!row) {
      if (debit) expect(reversal).toBeDefined();
    } else {
      expect(row.status).toBe(ReimbursementStatus.APPROVED);
      expect(debit).toBeDefined();
      expect(reversal).toBeUndefined();
    }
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
});
