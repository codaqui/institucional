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
const describePostgres = process.env.TEST_POSTGRES_URL
  ? describe
  : describe.skip;

const makeGate = () => {
  let entryResolve!: () => void;
  const entered = new Promise<void>((r) => (entryResolve = r));
  let releaseGate!: () => void;
  const released = new Promise<void>((r) => (releaseGate = r));
  return {
    /** Sinaliza que o método encapsulado foi invocado (chamado pelo wrapper). */
    markEntered: entryResolve,
    /** Libera o método encapsulado para executar (chamado pelo teste). */
    release: releaseGate,
    /** Aguarda o método encapsulado ser invocado; retorna false em timeout. */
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

/** Encapsula métodos do repositório com um gate (reproduz janelas de corrida). */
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
    const [source, dest] = await Promise.all([
      accounts.save(
        accounts.create({ name: 'Tesouro A', type: AccountType.BANK }),
      ),
      accounts.save(
        accounts.create({
          name: 'Carteira A',
          type: AccountType.VIRTUAL_WALLET,
        }),
      ),
    ]);
    // funding do saldo de origem
    const funder = await accounts.save(
      accounts.create({ name: 'Fundo A', type: AccountType.BANK }),
    );
    await ledgerService.recordTransaction(
      funder.id,
      source.id,
      100,
      'Aporte inicial',
      `fund:${randomUUID()}`,
    );
    const requester = await createMember('req-a');
    const request = await transfersService.createTransferRequest(requester.id, {
      sourceAccountId: source.id,
      destinationAccountId: dest.id,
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
    const [source, dest] = await Promise.all([
      accounts.save(
        accounts.create({ name: 'Tesouro B', type: AccountType.BANK }),
      ),
      accounts.save(
        accounts.create({
          name: 'Carteira B',
          type: AccountType.VIRTUAL_WALLET,
        }),
      ),
    ]);
    const funder = await accounts.save(
      accounts.create({ name: 'Fundo B', type: AccountType.BANK }),
    );
    await ledgerService.recordTransaction(
      funder.id,
      source.id,
      100,
      'Aporte inicial',
      `fund:${randomUUID()}`,
    );
    const requester = await createMember('req-b');
    const request = await transfersService.createTransferRequest(requester.id, {
      sourceAccountId: source.id,
      destinationAccountId: dest.id,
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
    const [source, dest] = await Promise.all([
      accounts.save(
        accounts.create({ name: 'Tesouro D', type: AccountType.BANK }),
      ),
      accounts.save(
        accounts.create({
          name: 'Carteira D',
          type: AccountType.VIRTUAL_WALLET,
        }),
      ),
    ]);
    const funder = await accounts.save(
      accounts.create({ name: 'Fundo D', type: AccountType.BANK }),
    );
    await ledgerService.recordTransaction(
      funder.id,
      source.id,
      100,
      'Aporte inicial',
      `fund:${randomUUID()}`,
    );
    const requester = await createMember('req-d');
    const request = await transfersService.createTransferRequest(requester.id, {
      sourceAccountId: source.id,
      destinationAccountId: dest.id,
      amount: 50,
      reason: 'race reject x approve',
    });
    const admin = (await createMember('admin-d')).id;

    // Pre-fix: reject lia PENDING sem lock e salvava REJECTED por cima do
    // APPROVED já commitado, mantendo o lançamento do ledger. O gate segura o
    // save do reject até o approve commitar, reproduzindo a janela.
    const gate = makeGate();
    const racingService = new TransfersService(
      gatedRepo(requests, { save: gate }),
      ledgerService,
      dataSource,
    );

    const rejectPromise = racingService.rejectRequest(request.id, admin, {
      reviewNote: 'não deve vencer o approve',
    });
    await gate.waitForEntry(1500);
    await transfersService
      .approveRequest(request.id, admin, {})
      .catch(() => {});
    gate.release();
    await rejectPromise.catch(() => {});

    // Estado final consistente: aprovado com exatamente um ledger, ou rejeitado sem ledger.
    const final = await requests.findOneByOrFail({ id: request.id });
    const ledger = await txs.findBy({ referenceId: `transfer:${request.id}` });
    expect([
      TransferRequestStatus.APPROVED,
      TransferRequestStatus.REJECTED,
    ]).toContain(final.status);
    if (final.status === TransferRequestStatus.APPROVED) {
      expect(ledger).toHaveLength(1);
    } else {
      expect(ledger).toHaveLength(0);
    }
  });
});
