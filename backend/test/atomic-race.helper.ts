import { DataSource, EntityManager } from 'typeorm';

/**
 * Utilidades compartilhadas pelos testes de atomicidade financeira
 * (transfers/reimbursements) que reproduzem janelas de corrida contra
 * PostgreSQL real com gates determinísticos.
 */

/** Suítes de integração só rodam quando TEST_POSTGRES_URL está definida. */
export const describePostgres = process.env.TEST_POSTGRES_URL
  ? describe
  : describe.skip;

export const makeGate = () => {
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

export type Gate = ReturnType<typeof makeGate>;

/** Encapsula métodos do repositório com um gate (reproduz janelas de corrida). */
export const gatedRepo = <T extends object>(
  real: T,
  gates: Partial<Record<'save' | 'delete', Gate>>,
): T =>
  new Proxy(real, {
    get(target, prop, receiver) {
      let gate: Gate | undefined;
      if (prop === 'save') {
        gate = gates.save;
      } else if (prop === 'delete') {
        gate = gates.delete;
      }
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
export const wrapTxManager = (
  dataSource: DataSource,
  gates: Partial<Record<'save' | 'delete', Gate>>,
): DataSource => {
  const wrapped = Object.create(dataSource) as DataSource;
  wrapped.transaction = ((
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
export const waitAnyEntry = async <K extends string>(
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
export const waitForRowLockWaiter = async (
  dataSource: DataSource,
  entityAlias: string,
  ms = 5000,
): Promise<number> => {
  const deadline = Date.now() + ms;
  const countLockWaiters = async (): Promise<number> => {
    const rows = await dataSource.query<Array<{ count: number }>>(
      `SELECT count(*)::int AS count
         FROM pg_stat_activity
        WHERE datname = current_database()
          AND wait_event_type = 'Lock'
          AND query ILIKE $1`,
      [`%"${entityAlias}"%`],
    );
    return rows[0]?.count ?? 0;
  };
  // Sonda sequencial por condição: cada consulta só agenda a próxima após o
  // intervalo, até o deadline — recursão no lugar de await dentro de loop.
  const poll = async (lastCount: number): Promise<number> => {
    if (Date.now() >= deadline) {
      throw new Error(
        `nenhuma sessão aguardando lock de "${entityAlias}" em ${ms}ms (último count=${lastCount})`,
      );
    }
    const count = await countLockWaiters();
    if (count > 0) return count;
    await new Promise((r) => setTimeout(r, 100));
    return poll(count);
  };
  return poll(0);
};
