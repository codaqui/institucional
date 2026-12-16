import { randomUUID } from 'node:crypto';
import { DataSource, QueryRunner } from 'typeorm';
import { Migration062FinancialReconciliation20261796600000000 } from '../migrations/1796600000000-Migration062_FinancialReconciliation2026';
import {
  amountCorrections,
  ecrGrossCorrection,
  missingStripeFees,
  missingVendorPayments,
  sponsorshipReceipts,
  stoneInterestReceipts,
  stoneTariffPayments,
  tiSocialPixReceipts,
} from '../migrations/data/financial-reconciliation-2026.data';

const describePostgres = process.env.TEST_POSTGRES_URL
  ? describe
  : describe.skip;
const migration = new Migration062FinancialReconciliation20261796600000000();

describePostgres('Migration062 financial reconciliation (PostgreSQL)', () => {
  let dataSource: DataSource;
  const schema = `financial_reconciliation_${randomUUID().replaceAll('-', '')}`;
  const table = (name: string) => `"${schema}"."${name}"`;

  const runMigration = async (direction: 'up' | 'down'): Promise<void> => {
    const runner: QueryRunner = dataSource.createQueryRunner();
    try {
      await runner.query(`SET search_path TO "${schema}"`);
      await migration[direction](runner);
    } finally {
      await runner.release();
    }
  };

  const rows = async (name: string) =>
    dataSource.query(`SELECT * FROM ${table(name)} ORDER BY id`);

  const balances = async () =>
    dataSource.query<Array<{ projectKey: string; balance: string }>>(`
      SELECT a."projectKey",
        COALESCE(SUM(CASE WHEN t."destinationAccountId" = a.id THEN t.amount ELSE 0 END), 0)
        - COALESCE(SUM(CASE WHEN t."sourceAccountId" = a.id THEN t.amount ELSE 0 END), 0) AS balance
      FROM ${table('accounts')} a
      LEFT JOIN ${table('transactions')} t
        ON t."sourceAccountId" = a.id OR t."destinationAccountId" = a.id
      WHERE a.type = 'VIRTUAL_WALLET'
      GROUP BY a.id, a."projectKey"
      ORDER BY a."projectKey"
    `);

  beforeAll(async () => {
    dataSource = new DataSource({
      type: 'postgres',
      url: process.env.TEST_POSTGRES_URL,
      schema,
    });
    await dataSource.initialize();
    await dataSource.query(`CREATE SCHEMA "${schema}"`);
    await dataSource.query(`
      CREATE TABLE ${table('accounts')} (
        id uuid PRIMARY KEY,
        name varchar NOT NULL,
        type varchar NOT NULL,
        "projectKey" varchar UNIQUE,
        "createdAt" timestamp NOT NULL DEFAULT now()
      );
      CREATE TABLE ${table('transactions')} (
        id uuid PRIMARY KEY,
        amount numeric(10,2) NOT NULL,
        description varchar NOT NULL,
        "referenceId" varchar UNIQUE,
        "createdAt" timestamp NOT NULL,
        "sourceAccountId" uuid,
        "destinationAccountId" uuid,
        metadata jsonb
      );
      CREATE TABLE ${table('vendors')} (
        id uuid PRIMARY KEY,
        name varchar NOT NULL,
        document varchar,
        website varchar,
        "accountId" uuid NOT NULL,
        "isActive" boolean NOT NULL DEFAULT true,
        "createdAt" timestamp NOT NULL DEFAULT now(),
        "updatedAt" timestamp NOT NULL DEFAULT now()
      );
      CREATE TABLE ${table('vendor_payments')} (
        id uuid PRIMARY KEY,
        "vendorId" uuid NOT NULL,
        "sourceAccountId" uuid NOT NULL,
        amount integer NOT NULL,
        description text NOT NULL,
        "receiptUrl" varchar,
        "internalReceiptUrl" varchar,
        "registeredByUserId" varchar NOT NULL,
        "occurredAt" timestamp NOT NULL,
        "createdAt" timestamp NOT NULL
      );
      CREATE TABLE ${table('vendor_receipts')} (
        id uuid PRIMARY KEY,
        "vendorId" uuid NOT NULL,
        "destinationAccountId" uuid NOT NULL,
        amount integer NOT NULL,
        description text NOT NULL,
        "receiptUrl" varchar,
        "internalReceiptUrl" varchar,
        "registeredByUserId" varchar NOT NULL,
        "occurredAt" timestamp NOT NULL,
        "createdAt" timestamp NOT NULL
      );
      CREATE TABLE ${table('reimbursement_requests')} (
        id uuid PRIMARY KEY,
        amount numeric(10,2) NOT NULL
      );
    `);

    const wallets = ['devparana', 'tisocial', 'tesouro-geral', 'elasnocodigo'];
    for (const key of [...wallets, 'stripe_fees']) {
      await dataSource.query(
        `INSERT INTO ${table('accounts')} (id, name, type, "projectKey") VALUES ($1, $2, $3, $4)`,
        [
          randomUUID(),
          key,
          key === 'stripe_fees' ? 'EXTERNAL' : 'VIRTUAL_WALLET',
          key,
        ],
      );
    }
    for (const fee of missingStripeFees) {
      const projectKey =
        fee.paymentIntentId === 'pi_3TSH5vFtPCSoiGky1dk7Mqqc'
          ? 'elasnocodigo'
          : fee.paymentIntentId === 'pi_3UdX30FtPCSoiGky0llF58i2'
            ? 'tisocial'
            : fee.paymentIntentId.startsWith('pi_3UdZ')
              ? 'devparana'
              : 'tesouro-geral';
      await dataSource.query(
        `INSERT INTO ${table('transactions')}
         (id, amount, description, "referenceId", "createdAt", "sourceAccountId", "destinationAccountId")
         VALUES ($1, 100, 'Doação original', $2, '2026-01-01', NULL, (SELECT id FROM ${table('accounts')} WHERE "projectKey" = $3))`,
        [randomUUID(), fee.paymentIntentId, projectKey],
      );
    }

    await dataSource.query(
      `INSERT INTO ${table('accounts')} (id, name, type, "projectKey")
       VALUES ('dd63cdba-d008-43e4-9548-476df4eb4a0d', 'Fornecedor: ECR', 'EXTERNAL', 'vendor-ecr-tecnologia-ltda');
       INSERT INTO ${table('vendors')} (id, name, document, "accountId")
       VALUES ('2ff63295-b432-43e1-af20-ba69bf1e32a2', 'ECR TECNOLOGIA LTDA', '52318212000115', 'dd63cdba-d008-43e4-9548-476df4eb4a0d')`,
    );

    for (const correction of [...amountCorrections, ecrGrossCorrection]) {
      const walletId = `(SELECT id FROM ${table('accounts')} WHERE "projectKey" = 'devparana')`;
      const isReceipt = correction.table === 'vendor_receipts';
      if (correction.table === 'reimbursement_requests') {
        await dataSource.query(
          `INSERT INTO ${table('reimbursement_requests')} (id, amount) VALUES ($1, $2)`,
          [correction.entityId, correction.previousAmountCents / 100],
        );
      } else {
        await dataSource.query(
          `INSERT INTO ${table(correction.table)}
           (id, "vendorId", "${isReceipt ? 'destinationAccountId' : 'sourceAccountId'}", amount, description, "registeredByUserId", "occurredAt", "createdAt")
           VALUES ($1, '2ff63295-b432-43e1-af20-ba69bf1e32a2', ${walletId}, $2, 'original', 'admin', '2026-01-01', '2026-01-01')`,
          [correction.entityId, correction.previousAmountCents],
        );
      }
      await dataSource.query(
        `INSERT INTO ${table('transactions')}
         (id, amount, description, "referenceId", "createdAt", "sourceAccountId", "destinationAccountId")
         VALUES ($1, $2, 'original', $3, '2026-01-01', ${
           isReceipt
             ? `'dd63cdba-d008-43e4-9548-476df4eb4a0d', ${walletId}`
             : `${walletId}, 'dd63cdba-d008-43e4-9548-476df4eb4a0d'`
         })`,
        [
          randomUUID(),
          correction.previousAmountCents / 100,
          correction.referenceId,
        ],
      );
    }
  }, 60_000);

  afterAll(async () => {
    if (dataSource?.isInitialized) {
      await dataSource.query(`DROP SCHEMA IF EXISTS "${schema}" CASCADE`);
      await dataSource.destroy();
    }
  });

  it('reconciles, is idempotent, preserves later changes and reverts cleanly', async () => {
    const snapshot = {
      accounts: await rows('accounts'),
      vendors: await rows('vendors'),
      transactions: await rows('transactions'),
      receipts: await rows('vendor_receipts'),
      payments: await rows('vendor_payments'),
      reimbursements: await rows('reimbursement_requests'),
    };
    const balancesBefore = await balances();

    await runMigration('up');

    expect(
      (await rows('vendor_receipts')).filter((row) =>
        [
          ...sponsorshipReceipts,
          ...tiSocialPixReceipts,
          ...stoneInterestReceipts,
        ].some((entry) => entry.id === row.id),
      ),
    ).toHaveLength(42);
    expect(
      (await rows('vendor_payments')).filter((row) =>
        [...stoneTariffPayments, ...missingVendorPayments].some(
          (entry) => entry.id === row.id,
        ),
      ),
    ).toHaveLength(9);
    for (const correction of [...amountCorrections, ecrGrossCorrection]) {
      const entity = await dataSource.query(
        `SELECT amount FROM ${table(correction.table)} WHERE id = $1`,
        [correction.entityId],
      );
      expect(Number(entity[0].amount)).toBe(
        correction.table === 'reimbursement_requests'
          ? correction.amountCents / 100
          : correction.amountCents,
      );
      const transaction = await dataSource.query(
        `SELECT amount FROM ${table('transactions')} WHERE "referenceId" = $1`,
        [correction.referenceId],
      );
      expect(Number(transaction[0].amount)).toBe(correction.amountCents / 100);
    }
    for (const fee of missingStripeFees) {
      const transaction = await dataSource.query(
        `SELECT amount, "createdAt" FROM ${table('transactions')} WHERE "referenceId" = $1`,
        [`stripe-fee:${fee.balanceTransactionId}`],
      );
      expect(Number(transaction[0].amount)).toBe(fee.feeCents / 100);
    }

    const balancesAfter = await balances();
    const totalDelta = balancesAfter.reduce((total, row) => {
      const before = balancesBefore.find(
        (item) => item.projectKey === row.projectKey,
      );
      return total + Number(row.balance) - Number(before?.balance ?? 0);
    }, 0);
    expect(totalDelta).toBeCloseTo(15_591.71, 2);

    const firstState = await rows('transactions');
    await runMigration('up');
    expect(await rows('transactions')).toEqual(firstState);

    const correction = amountCorrections[0];
    await dataSource.query(
      `UPDATE ${table(correction.table)} SET amount = 26000 WHERE id = $1`,
      [correction.entityId],
    );
    await dataSource.query(
      `UPDATE ${table('transactions')} SET amount = 260 WHERE "referenceId" = $1`,
      [correction.referenceId],
    );
    await expect(runMigration('up')).rejects.toThrow(/Correção divergente/);
    expect(
      Number(
        (
          await dataSource.query(
            `SELECT amount FROM ${table(correction.table)} WHERE id = $1`,
            [correction.entityId],
          )
        )[0].amount,
      ),
    ).toBe(26_000);
    expect(
      Number(
        (
          await dataSource.query(
            `SELECT amount FROM ${table('transactions')} WHERE "referenceId" = $1`,
            [correction.referenceId],
          )
        )[0].amount,
      ),
    ).toBe(260);

    await dataSource.query(
      `UPDATE ${table(correction.table)} SET amount = 25524 WHERE id = $1`,
      [correction.entityId],
    );
    await dataSource.query(
      `UPDATE ${table('transactions')} SET amount = 255.24 WHERE "referenceId" = $1`,
      [correction.referenceId],
    );

    await runMigration('down');
    expect(await rows('accounts')).toEqual(snapshot.accounts);
    expect(await rows('vendors')).toEqual(snapshot.vendors);
    expect(await rows('transactions')).toEqual(snapshot.transactions);
    expect(await rows('vendor_receipts')).toEqual(snapshot.receipts);
    expect(await rows('vendor_payments')).toEqual(snapshot.payments);
    expect(await rows('reimbursement_requests')).toEqual(
      snapshot.reimbursements,
    );
  }, 60_000);
});
