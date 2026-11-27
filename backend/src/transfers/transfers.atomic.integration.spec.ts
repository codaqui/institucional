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

type Gate = ReturnType<typeof makeGate>;

/** Encapsula métodos do repositório com um gate (reproduz janelas de corrida). */
const gatedRepo = <T extends object>(
  real: T,
  gates: Partial<Record<'save' | 'delete', Gate>>,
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
          await gate.waitReleased(60_000);
          return (orig as (...a: unknown[]) => unknown).apply(target, args);
        };
      }
      return typeof orig === 'function'
        ? (orig as (...a: unknown[]) => unknown).bind(target)
        : orig;
    },
  });

/**
 * Encapsula o EntityManager entregue por dataSource.transaction com um gate.
 * É o caminho real de escrita das operações transacionais — diferente do
 * gate no repositório, este dispara no código atual.
 */
const wrapTxManager = (
  dataSource: DataSource,
  gates: Partial<Record<'save' | 'delete', Gate>>,
): DataSource => {
  const wrapped = Object.create(dataSource) as DataSource;
  wrapped.transaction = (async (
    cb: (manager: EntityManager) => Promise<unknown>,
    ...rest: unknown[]
  ) =>
    dataSource.transaction(
      async (manager: EntityManager) => cb(gatedRepo(manager, gates)),
      ...(rest as never[]),
    )) as DataSource['transaction'];
  return wrapped;
};

/** Aguarda o primeiro gate disparar; retorna a chave ou null em timeout. */
const waitAnyEntry = async <K extends string>(
  ms: number,
  gates: Record<K, Gate>,
): Promise<K | null> => {
  const entries = (Object.keys(gates) as K[]).map((key) =>
    gates[key].waitForEntry(ms).then((hit) => (hit ? key : null)),
  );
  return Promise.race(entries);
};

/**
 * Evidência de que uma sessão está bloqueada aguardando lock de linha: conta
 * sessões em wait_event_type='Lock' cuja query referencia o alias da entidade
 * (o alias aparece no início do SELECT; o nome da tabela pode ficar além do
 * corte de track_activity_query_size=1024). Exige pg_read_all_stats no role.
 */
const waitForRowLockWaiter = async (
  dataSource: DataSource,
  entityAlias: string,
  ms = 5000,
): Promise<number> => {
  const deadline = Date.now() + ms;
  let lastCount = 0;
  while (Date.now() < deadline) {
    const rows = await dataSource.query<Array<{ count: number }>>(
      `SELECT count(*)::int AS count
         FROM pg_stat_activity
        WHERE datname = current_database()
          AND wait_event_type = 'Lock'
          AND query ILIKE $1`,
      [`%"${entityAlias}"%`],
    );
    lastCount = rows[0]?.count ?? 0;
    if (lastCount > 0) return lastCount;
    await new Promise((r) => setTimeout(r, 100));
  }
  throw new Error(
    `nenhuma sessão aguardando lock de "${entityAlias}" em ${ms}ms (último count=${lastCount})`,
  );
};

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
