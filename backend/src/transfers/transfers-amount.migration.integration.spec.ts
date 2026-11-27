import { randomUUID } from 'node:crypto';
import { DataSource, QueryRunner } from 'typeorm';
import { Migration056TransferAmountNumeric1796000000000 } from '../migrations/1796000000000-Migration056_TransferAmountNumeric';

/**
 * Valida a migration 056 (account_transfer_requests.amount → numeric(10,2))
 * em PostgreSQL real e descartável, com dados sintéticos.
 *
 * Nunca executar o `down` fora de um banco descartável: valores com centavos
 * não podem ser representados pela coluna antiga `integer` e a migration
 * recusa a reversão nesse caso em vez de arredondar (perda de dados).
 */
const describePostgres = process.env.TEST_POSTGRES_URL
  ? describe
  : describe.skip;

describePostgres('Migration056 TransferAmountNumeric (PostgreSQL)', () => {
  let dataSource: DataSource;
  const schema = `transfer_migration_${randomUUID().replaceAll('-', '')}`;
  const migration = new Migration056TransferAmountNumeric1796000000000();
  const table = `"${schema}"."account_transfer_requests"`;

  interface AmountTypeRow {
    data_type: string;
    numeric_precision: number | null;
    numeric_scale: number | null;
  }
  interface AmountRow {
    amount: string | number;
  }

  const amountType = async (): Promise<AmountTypeRow> => {
    const rows = await dataSource.query<AmountTypeRow[]>(
      `SELECT data_type, numeric_precision, numeric_scale
         FROM information_schema.columns
         WHERE table_schema = '${schema}' AND table_name = 'account_transfer_requests'
           AND column_name = 'amount'`,
    );
    return rows[0];
  };

  /** Executa a migration num runner com search_path apontando para o schema. */
  const runMigration = async (
    direction: 'up' | 'down',
  ): Promise<QueryRunner> => {
    const runner = dataSource.createQueryRunner();
    await runner.query(`SET search_path TO "${schema}"`);
    await migration[direction](runner);
    await runner.release();
    return runner;
  };

  beforeAll(async () => {
    dataSource = new DataSource({
      type: 'postgres',
      url: process.env.TEST_POSTGRES_URL,
      schema,
    });
    await dataSource.initialize();
    await dataSource.query(`CREATE SCHEMA "${schema}"`);
    // Recria a forma antiga (pré-056): amount como integer, valores inteiros.
    await dataSource.query(
      `CREATE TABLE ${table} (
         id uuid PRIMARY KEY,
         amount integer NOT NULL,
         reason text NOT NULL
       )`,
    );
    await dataSource.query(
      `INSERT INTO ${table} (id, amount, reason) VALUES
         (gen_random_uuid(), 75, 'valor legado 75'),
         (gen_random_uuid(), 100, 'valor legado 100')`,
    );
  }, 60_000);

  afterAll(async () => {
    if (dataSource?.isInitialized) {
      await dataSource.query(`DROP SCHEMA IF EXISTS "${schema}" CASCADE`);
      await dataSource.destroy();
    }
  });

  it('up converte para numeric(10,2) preservando valores inteiros existentes', async () => {
    await runMigration('up');

    const type = await amountType();
    expect(type.data_type).toBe('numeric');
    expect(Number(type.numeric_precision)).toBe(10);
    expect(Number(type.numeric_scale)).toBe(2);

    const rows = await dataSource.query<AmountRow[]>(
      `SELECT amount FROM ${table} ORDER BY amount`,
    );
    expect(rows.map((r) => Number(r.amount))).toEqual([75, 100]);
  });

  it('up preserva centavos em valores novos', async () => {
    await dataSource.query(
      `INSERT INTO ${table} (id, amount, reason)
       VALUES (gen_random_uuid(), 75.55, 'valor com centavos')`,
    );
    const row = await dataSource.query<AmountRow[]>(
      `SELECT amount FROM ${table} WHERE amount = 75.55`,
    );
    expect(row).toHaveLength(1);
    expect(Number(row[0].amount)).toBe(75.55);
  });

  it('down recusa-se quando existem centavos (risco de perda documentado)', async () => {
    await expect(runMigration('down')).rejects.toThrow(/centavos/i);
    // tipo inalterado após a recusa
    const type = await amountType();
    expect(type.data_type).toBe('numeric');
  });

  it('down restaura integer quando só existem valores inteiros', async () => {
    await dataSource.query(
      `DELETE FROM ${table} WHERE amount <> floor(amount)`,
    );
    await runMigration('down');

    const type = await amountType();
    expect(type.data_type).toBe('integer');
    const rows = await dataSource.query<AmountRow[]>(
      `SELECT amount FROM ${table} ORDER BY amount`,
    );
    expect(rows.map((r) => Number(r.amount))).toEqual([75, 100]);
  });
});
