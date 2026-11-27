import { Migration056TransferAmountNumeric1796000000000 } from '../migrations/1796000000000-Migration056_TransferAmountNumeric';

describe('Migration056_TransferAmountNumeric', () => {
  const createQueryRunner = () => ({
    query: jest
      .fn<(query: string) => Promise<void>>()
      .mockResolvedValue(undefined),
  });

  const executedSql = (queryRunner: {
    query: { mock: { calls: unknown[] } };
  }): string =>
    (queryRunner.query.mock.calls as string[][])
      .map(([query]) => query)
      .join('\n');

  it('converte amount para numeric(10,2) no up', async () => {
    const queryRunner = createQueryRunner();
    const migration = new Migration056TransferAmountNumeric1796000000000();

    await migration.up(queryRunner as never);
    const sql = executedSql(queryRunner);

    expect(sql).toContain(
      'ALTER TABLE "account_transfer_requests" ALTER COLUMN "amount" TYPE numeric(10,2)',
    );
  });

  it('documenta o risco de perda no down e bloqueia com centavos', async () => {
    const queryRunner = createQueryRunner();
    const migration = new Migration056TransferAmountNumeric1796000000000();

    await migration.down(queryRunner as never);
    const sql = executedSql(queryRunner);

    // O down precisa recusar a reversão quando existem centavos — a coluna
    // antiga integer não representa centavos e arredondar esconderia a
    // perda de dados.
    expect(sql).toMatch(/RAISE EXCEPTION/);
    expect(sql).toMatch(/amount <> floor\(amount\)/);
    expect(sql).toContain(
      'ALTER TABLE "account_transfer_requests" ALTER COLUMN "amount" TYPE integer',
    );
    // guarda executada antes da conversão
    expect(sql.indexOf('RAISE EXCEPTION')).toBeLessThan(
      sql.indexOf('TYPE integer'),
    );
  });
});
