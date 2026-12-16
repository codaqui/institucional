import { MigrationInterface, QueryRunner } from 'typeorm';
import {
  amountCorrections,
  cdbInvestmentYield,
  ecrGrossCorrection,
  identifiedMiscReceipts,
  missingStripeFees,
  missingVendorPayments,
  reconciliationUuid,
  reconciliationVendors,
  sponsorshipReceipts,
  stoneInterestReceipts,
  stoneTariffPayments,
  tiSocialPixReceipts,
  VendorPaymentSeed,
  VendorReceiptSeed,
  VendorSeed,
} from './data/financial-reconciliation-2026.data';

const REGISTERED_BY = 'cb624416-77e3-4f8f-a6be-70e7487eec65';
const receipts = [
  ...sponsorshipReceipts,
  ...tiSocialPixReceipts,
  ...stoneInterestReceipts,
  ...identifiedMiscReceipts,
];
const payments = [...stoneTariffPayments, ...missingVendorPayments];
const corrections = [...amountCorrections, ecrGrossCorrection];

function reais(cents: number): string {
  return (cents / 100).toFixed(2);
}

async function findAccount(
  queryRunner: QueryRunner,
  projectKey: string,
): Promise<string | undefined> {
  const rows = await queryRunner.query(
    'SELECT id FROM "accounts" WHERE "projectKey" = $1',
    [projectKey],
  );
  return rows[0]?.id;
}

async function requireAccount(
  queryRunner: QueryRunner,
  projectKey: string,
): Promise<string> {
  const id = await findAccount(queryRunner, projectKey);
  if (!id) throw new Error(`Conta obrigatória ausente: ${projectKey}`);
  return id;
}

async function ensureAccount(
  queryRunner: QueryRunner,
  projectKey: string,
  name: string,
  type: 'EXTERNAL',
  id: string,
): Promise<string> {
  const existing = await findAccount(queryRunner, projectKey);
  if (existing) return existing;
  await queryRunner.query(
    `INSERT INTO "accounts" (id, name, type, "projectKey")
     VALUES ($1, $2, $3, $4)
     ON CONFLICT ("projectKey") DO NOTHING`,
    [id, name, type, projectKey],
  );
  return (await findAccount(queryRunner, projectKey)) ?? id;
}

async function ensureVendor(
  queryRunner: QueryRunner,
  seed: VendorSeed,
): Promise<{ id: string; accountId: string; name: string }> {
  const accountId = await ensureAccount(
    queryRunner,
    seed.projectKey,
    `Fornecedor: ${seed.name}`,
    'EXTERNAL',
    seed.accountId,
  );
  const rows = await queryRunner.query(
    `SELECT id, "accountId" FROM "vendors"
     WHERE "accountId" = $1 OR ($2::text IS NOT NULL AND document = $2)
     LIMIT 1`,
    [accountId, seed.document],
  );
  if (rows[0]) return { ...rows[0], name: seed.name };
  await queryRunner.query(
    `INSERT INTO "vendors" (id, name, document, website, "accountId")
     VALUES ($1, $2, $3, $4, $5)
     ON CONFLICT DO NOTHING`,
    [seed.vendorId, seed.name, seed.document, seed.website, accountId],
  );
  return { id: seed.vendorId, accountId, name: seed.name };
}

async function insertTransaction(
  queryRunner: QueryRunner,
  id: string,
  amountCents: number,
  description: string,
  referenceId: string,
  sourceAccountId: string,
  destinationAccountId: string,
  createdAt: string,
): Promise<void> {
  await queryRunner.query(
    `INSERT INTO "transactions"
       (id, amount, description, "referenceId", "sourceAccountId", "destinationAccountId", metadata, "createdAt")
     VALUES ($1, $2, $3, $4, $5, $6, NULL, $7)
     ON CONFLICT DO NOTHING`,
    [
      id,
      reais(amountCents),
      description,
      referenceId,
      sourceAccountId,
      destinationAccountId,
      createdAt,
    ],
  );
}

async function insertReceipt(
  queryRunner: QueryRunner,
  entry: VendorReceiptSeed,
  vendors: Map<string, { id: string; accountId: string; name: string }>,
): Promise<void> {
  const vendor = vendors.get(entry.vendorProjectKey);
  if (!vendor) throw new Error(`Fornecedor ausente: ${entry.vendorProjectKey}`);
  const destinationAccountId = await requireAccount(
    queryRunner,
    entry.destinationAccountKey,
  );
  await queryRunner.query(
    `INSERT INTO "vendor_receipts"
       (id, "vendorId", "destinationAccountId", amount, description, "receiptUrl", "internalReceiptUrl", "registeredByUserId", "occurredAt", "createdAt")
     VALUES ($1, $2, $3, $4, $5, NULL, NULL, $6, $7, $7)
     ON CONFLICT DO NOTHING`,
    [
      entry.id,
      vendor.id,
      destinationAccountId,
      entry.amountCents,
      entry.description,
      REGISTERED_BY,
      entry.occurredAt,
    ],
  );
  await insertTransaction(
    queryRunner,
    reconciliationUuid(`transaction:vendor-receipt:${entry.id}`),
    entry.amountCents,
    `Recebimento de fornecedor: ${vendor.name} — ${entry.description}`,
    `vendor-receipt:${entry.id}`,
    vendor.accountId,
    destinationAccountId,
    entry.occurredAt,
  );
}

async function insertPayment(
  queryRunner: QueryRunner,
  entry: VendorPaymentSeed,
  vendors: Map<string, { id: string; accountId: string; name: string }>,
): Promise<void> {
  const vendor = vendors.get(entry.vendorProjectKey);
  if (!vendor) throw new Error(`Fornecedor ausente: ${entry.vendorProjectKey}`);
  const sourceAccountId = await requireAccount(
    queryRunner,
    entry.sourceAccountKey,
  );
  await queryRunner.query(
    `INSERT INTO "vendor_payments"
       (id, "vendorId", "sourceAccountId", amount, description, "receiptUrl", "internalReceiptUrl", "registeredByUserId", "occurredAt", "createdAt")
     VALUES ($1, $2, $3, $4, $5, NULL, NULL, $6, $7, $7)
     ON CONFLICT DO NOTHING`,
    [
      entry.id,
      vendor.id,
      sourceAccountId,
      entry.amountCents,
      entry.description,
      REGISTERED_BY,
      entry.occurredAt,
    ],
  );
  await insertTransaction(
    queryRunner,
    reconciliationUuid(`transaction:vendor-payment:${entry.id}`),
    entry.amountCents,
    `Pagamento a fornecedor: ${vendor.name} — ${entry.description}`,
    `vendor-payment:${entry.id}`,
    sourceAccountId,
    vendor.accountId,
    entry.occurredAt,
  );
}

async function applyCorrection(
  queryRunner: QueryRunner,
  correction: (typeof corrections)[number],
  fromCents: number,
  toCents: number,
): Promise<void> {
  const entityAmount =
    correction.table === 'reimbursement_requests' ? reais(toCents) : toCents;
  const previousEntityAmount =
    correction.table === 'reimbursement_requests'
      ? reais(fromCents)
      : fromCents;
  const entityUpdate = (await queryRunner.query(
    `UPDATE "${correction.table}" SET amount = $1 WHERE id = $2 AND amount = $3`,
    [entityAmount, correction.entityId, previousEntityAmount],
    true,
  )) as { affected?: number };
  const ledgerUpdate = (await queryRunner.query(
    'UPDATE "transactions" SET amount = $1 WHERE "referenceId" = $2 AND amount = $3',
    [reais(toCents), correction.referenceId, reais(fromCents)],
    true,
  )) as { affected?: number };
  if (entityUpdate.affected === 1 && ledgerUpdate.affected === 1) return;

  const current = await queryRunner.query(
    `SELECT
      (SELECT amount FROM "${correction.table}" WHERE id = $1) AS "entityAmount",
      (SELECT amount FROM "transactions" WHERE "referenceId" = $2) AS "ledgerAmount"`,
    [correction.entityId, correction.referenceId],
  );
  const targetEntityAmount = Number(entityAmount);
  const targetLedgerAmount = Number(reais(toCents));
  if (
    Number(current[0]?.entityAmount) === targetEntityAmount &&
    Number(current[0]?.ledgerAmount) === targetLedgerAmount
  ) {
    return;
  }
  throw new Error(
    `Correção divergente para ${correction.referenceId}: entidade=${current[0]?.entityAmount ?? 'ausente'}, ledger=${current[0]?.ledgerAmount ?? 'ausente'}`,
  );
}

export class Migration062FinancialReconciliation20261796600000000 implements MigrationInterface {
  name = 'Migration062FinancialReconciliation20261796600000000';

  async up(queryRunner: QueryRunner): Promise<void> {
    const vendors = new Map<
      string,
      { id: string; accountId: string; name: string }
    >();
    for (const seed of reconciliationVendors) {
      vendors.set(seed.projectKey, await ensureVendor(queryRunner, seed));
    }

    for (const entry of receipts)
      await insertReceipt(queryRunner, entry, vendors);
    for (const entry of payments)
      await insertPayment(queryRunner, entry, vendors);
    for (const correction of corrections) {
      await applyCorrection(
        queryRunner,
        correction,
        correction.previousAmountCents,
        correction.amountCents,
      );
    }

    const stripeFeesAccountId = await requireAccount(
      queryRunner,
      'stripe_fees',
    );
    for (const fee of missingStripeFees) {
      const referenceId = `stripe-fee:${fee.balanceTransactionId}`;
      const existing = await queryRunner.query(
        'SELECT id FROM "transactions" WHERE "referenceId" = $1',
        [referenceId],
      );
      if (existing.length > 0) continue;
      const donations = await queryRunner.query(
        'SELECT "destinationAccountId" FROM "transactions" WHERE "referenceId" = $1',
        [fee.paymentIntentId],
      );
      if (!donations[0]?.destinationAccountId) {
        throw new Error(`Doação original ausente: ${fee.paymentIntentId}`);
      }
      await insertTransaction(
        queryRunner,
        reconciliationUuid(`transaction:${referenceId}`),
        fee.feeCents,
        `Taxa Stripe — Charge ${fee.chargeId} (referente a ${fee.paymentIntentId})`,
        referenceId,
        donations[0].destinationAccountId,
        stripeFeesAccountId,
        fee.createdAt,
      );
    }

    await ensureAccount(
      queryRunner,
      cdbInvestmentYield.sourceAccountKey,
      'Investimento: CDB Stone Pagamentos',
      'EXTERNAL',
      cdbInvestmentYield.sourceAccountId,
    );
    await insertTransaction(
      queryRunner,
      cdbInvestmentYield.id,
      cdbInvestmentYield.amountCents,
      cdbInvestmentYield.description,
      cdbInvestmentYield.referenceId,
      cdbInvestmentYield.sourceAccountId,
      await requireAccount(
        queryRunner,
        cdbInvestmentYield.destinationAccountKey,
      ),
      cdbInvestmentYield.createdAt,
    );
  }

  async down(queryRunner: QueryRunner): Promise<void> {
    const transactionIds = [
      ...receipts.map((entry) =>
        reconciliationUuid(`transaction:vendor-receipt:${entry.id}`),
      ),
      ...payments.map((entry) =>
        reconciliationUuid(`transaction:vendor-payment:${entry.id}`),
      ),
      ...missingStripeFees.map((fee) =>
        reconciliationUuid(
          `transaction:stripe-fee:${fee.balanceTransactionId}`,
        ),
      ),
      cdbInvestmentYield.id,
    ];
    await queryRunner.query(
      'DELETE FROM "transactions" WHERE id = ANY($1::uuid[])',
      [transactionIds],
    );
    await queryRunner.query(
      'DELETE FROM "vendor_receipts" WHERE id = ANY($1::uuid[])',
      [receipts.map((entry) => entry.id)],
    );
    await queryRunner.query(
      'DELETE FROM "vendor_payments" WHERE id = ANY($1::uuid[])',
      [payments.map((entry) => entry.id)],
    );

    for (const correction of corrections) {
      await applyCorrection(
        queryRunner,
        correction,
        correction.amountCents,
        correction.previousAmountCents,
      );
    }

    for (const seed of reconciliationVendors) {
      await queryRunner.query(
        `DELETE FROM "vendors" WHERE id = $1
         AND NOT EXISTS (SELECT 1 FROM "vendor_receipts" WHERE "vendorId" = $1)
         AND NOT EXISTS (SELECT 1 FROM "vendor_payments" WHERE "vendorId" = $1)`,
        [seed.vendorId],
      );
      await queryRunner.query(
        `DELETE FROM "accounts" WHERE id = $1
         AND NOT EXISTS (SELECT 1 FROM "vendors" WHERE "accountId" = $1)
         AND NOT EXISTS (SELECT 1 FROM "transactions" WHERE "sourceAccountId" = $1 OR "destinationAccountId" = $1)`,
        [seed.accountId],
      );
    }
    await queryRunner.query(
      'DELETE FROM "accounts" WHERE id = $1 AND NOT EXISTS (SELECT 1 FROM "transactions" WHERE "sourceAccountId" = $1 OR "destinationAccountId" = $1)',
      [cdbInvestmentYield.sourceAccountId],
    );
  }
}
