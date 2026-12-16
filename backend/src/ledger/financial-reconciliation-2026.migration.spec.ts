import { QueryRunner } from 'typeorm';
import { Migration062FinancialReconciliation20261796600000000 } from '../migrations/1796600000000-Migration062_FinancialReconciliation2026';
import {
  amountCorrections,
  cdbInvestmentYield,
  ecrGrossCorrection,
  missingStripeFees,
  missingVendorPayments,
  sponsorshipReceipts,
  stoneInterestReceipts,
  stoneTariffPayments,
  tiSocialPixReceipts,
} from '../migrations/data/financial-reconciliation-2026.data';

interface Call {
  sql: string;
  params: unknown[];
}

function runnerWithExistingRecords(): { runner: QueryRunner; calls: Call[] } {
  const calls: Call[] = [];
  const query = jest.fn(
    async (sql: string, params: unknown[] = [], structured = false) => {
      calls.push({ sql, params });
      if (structured && sql.startsWith('UPDATE')) return { affected: 1 };
      if (sql.includes('entityAmount') && sql.includes('ledgerAmount')) {
        const correction = [...amountCorrections, ecrGrossCorrection].find(
          (row) => row.entityId === params[0],
        );
        return [
          {
            entityAmount:
              correction?.table === 'reimbursement_requests'
                ? (correction.amountCents / 100).toFixed(2)
                : correction?.amountCents,
            ledgerAmount: correction
              ? (correction.amountCents / 100).toFixed(2)
              : null,
          },
        ];
      }
      if (sql.includes('FROM "accounts"') && sql.startsWith('SELECT')) {
        return [{ id: `account:${params[0]}` }];
      }
      if (sql.includes('FROM "vendors"') && sql.startsWith('SELECT')) {
        return [
          {
            id: `vendor:${params[0]}`,
            accountId: `vendor-account:${params[0]}`,
          },
        ];
      }
      if (
        sql.includes('FROM "transactions"') &&
        sql.includes('destinationAccountId')
      ) {
        return [{ destinationAccountId: `donation-wallet:${params[0]}` }];
      }
      return [];
    },
  );
  return { runner: { query } as unknown as QueryRunner, calls };
}

describe('Migration062FinancialReconciliation2026', () => {
  it('writes every bank movement once with its entity and retroactive ledger transaction', async () => {
    const { runner, calls } = runnerWithExistingRecords();
    await new Migration062FinancialReconciliation20261796600000000().up(runner);

    const receiptRows = calls.filter((call) =>
      call.sql.startsWith('INSERT INTO "vendor_receipts"'),
    );
    const paymentRows = calls.filter((call) =>
      call.sql.startsWith('INSERT INTO "vendor_payments"'),
    );
    const transactionRows = calls.filter((call) =>
      call.sql.startsWith('INSERT INTO "transactions"'),
    );
    expect(receiptRows).toHaveLength(43);
    expect(paymentRows).toHaveLength(9);
    expect(transactionRows).toHaveLength(70);

    const allBankEntries = [
      ...sponsorshipReceipts,
      ...tiSocialPixReceipts,
      ...stoneInterestReceipts,
    ];
    for (const entry of allBankEntries) {
      expect(receiptRows.some((call) => call.params[0] === entry.id)).toBe(
        true,
      );
      expect(
        transactionRows.some(
          (call) =>
            call.params[3] === `vendor-receipt:${entry.id}` &&
            call.params.at(-1) === entry.occurredAt,
        ),
      ).toBe(true);
    }
    for (const entry of [...stoneTariffPayments, ...missingVendorPayments]) {
      expect(paymentRows.some((call) => call.params[0] === entry.id)).toBe(
        true,
      );
      expect(
        transactionRows.some(
          (call) =>
            call.params[3] === `vendor-payment:${entry.id}` &&
            call.params.at(-1) === entry.occurredAt,
        ),
      ).toBe(true);
    }
  });

  it('uses actual Stripe balance transactions and the original donation wallet', async () => {
    const { runner, calls } = runnerWithExistingRecords();
    await new Migration062FinancialReconciliation20261796600000000().up(runner);
    const transactionRows = calls.filter((call) =>
      call.sql.startsWith('INSERT INTO "transactions"'),
    );

    for (const fee of missingStripeFees) {
      const call = transactionRows.find(
        (row) => row.params[3] === `stripe-fee:${fee.balanceTransactionId}`,
      );
      expect(call).toBeDefined();
      expect(call?.params[1]).toBe((fee.feeCents / 100).toFixed(2));
      expect(call?.params[4]).toBe(`donation-wallet:${fee.paymentIntentId}`);
      expect(call?.params[5]).toBe('account:stripe_fees');
      expect(call?.params[2]).toContain(fee.chargeId);
      expect(call?.params.at(-1)).toBe(fee.createdAt);
    }
  });

  it('corrects entity and ledger only when the original amounts still match', async () => {
    const { runner, calls } = runnerWithExistingRecords();
    await new Migration062FinancialReconciliation20261796600000000().up(runner);

    for (const correction of [...amountCorrections, ecrGrossCorrection]) {
      const updates = calls.filter(
        (call) =>
          call.sql.startsWith('UPDATE') &&
          (call.params.includes(correction.entityId) ||
            call.params.includes(correction.referenceId)),
      );
      expect(updates).toHaveLength(2);
      expect(updates.every((call) => call.sql.includes('amount'))).toBe(true);
      const entityAmount =
        correction.table === 'reimbursement_requests'
          ? (correction.amountCents / 100).toFixed(2)
          : correction.amountCents;
      expect(updates.some((call) => call.params[0] === entityAmount)).toBe(
        true,
      );
      expect(
        updates.some(
          (call) =>
            call.params[0] === (correction.amountCents / 100).toFixed(2),
        ),
      ).toBe(true);
    }
  });

  it('accepts a correction when both sides already have the target amount', async () => {
    const { runner } = runnerWithExistingRecords();
    const query = runner.query as jest.Mock;
    const original = query.getMockImplementation();
    query.mockImplementation(
      async (sql: string, params: unknown[] = [], structured = false) => {
        if (structured && sql.startsWith('UPDATE')) return { affected: 0 };
        return original?.(sql, params, structured);
      },
    );

    await expect(
      new Migration062FinancialReconciliation20261796600000000().up(runner),
    ).resolves.toBeUndefined();
  });

  it('rejects a correction when entity and ledger diverge from both expected amounts', async () => {
    const { runner } = runnerWithExistingRecords();
    const query = runner.query as jest.Mock;
    const original = query.getMockImplementation();
    query.mockImplementation(
      async (sql: string, params: unknown[] = [], structured = false) => {
        if (structured && sql.startsWith('UPDATE')) return { affected: 0 };
        if (sql.includes('entityAmount') && sql.includes('ledgerAmount')) {
          return [{ entityAmount: '999', ledgerAmount: '999' }];
        }
        return original?.(sql, params, structured);
      },
    );

    await expect(
      new Migration062FinancialReconciliation20261796600000000().up(runner),
    ).rejects.toThrow(/Correção divergente.*vendor-payment:ed3ca195/);
  });

  it('creates the CDB yield and reverses created rows and corrected amounts', async () => {
    const { runner, calls } = runnerWithExistingRecords();
    const migration =
      new Migration062FinancialReconciliation20261796600000000();
    await migration.up(runner);

    const yieldInsert = calls.find(
      (call) =>
        call.sql.startsWith('INSERT INTO "transactions"') &&
        call.params[3] === cdbInvestmentYield.referenceId,
    );
    expect(yieldInsert?.params[1]).toBe('311.38');
    expect(yieldInsert?.params[4]).toBe(cdbInvestmentYield.sourceAccountId);
    expect(yieldInsert?.params[5]).toBe('account:tesouro-geral');

    await migration.down(runner);
    const downCalls = calls.slice(
      calls.findIndex((call) =>
        call.sql.startsWith('DELETE FROM "transactions"'),
      ),
    );
    expect(
      downCalls.some((call) =>
        call.sql.startsWith('DELETE FROM "transactions"'),
      ),
    ).toBe(true);
    expect(
      downCalls.some((call) =>
        call.sql.startsWith('DELETE FROM "vendor_receipts"'),
      ),
    ).toBe(true);
    expect(
      downCalls.some((call) =>
        call.sql.startsWith('DELETE FROM "vendor_payments"'),
      ),
    ).toBe(true);
    for (const correction of [...amountCorrections, ecrGrossCorrection]) {
      const entityAmount =
        correction.table === 'reimbursement_requests'
          ? (correction.previousAmountCents / 100).toFixed(2)
          : correction.previousAmountCents;
      expect(
        downCalls.some(
          (call) =>
            call.sql.startsWith('UPDATE') && call.params[0] === entityAmount,
        ),
      ).toBe(true);
      expect(
        downCalls.some(
          (call) =>
            call.sql.startsWith('UPDATE') &&
            call.params[0] ===
              (correction.previousAmountCents / 100).toFixed(2),
        ),
      ).toBe(true);
    }
  });
});
