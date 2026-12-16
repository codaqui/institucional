import {
  amountCorrections,
  cdbInvestmentYield,
  ecrGrossCorrection,
  identifiedMiscReceipts,
  missingStripeFees,
  missingVendorPayments,
  reconciliationUuid,
  sponsorshipReceipts,
  stoneInterestReceipts,
  stoneTariffPayments,
  stripeFeeAssessments,
  tiSocialPixReceipts,
} from '../migrations/data/financial-reconciliation-2026.data';

const cents = (rows: Array<{ amountCents: number }>) =>
  rows.reduce((total, row) => total + row.amountCents, 0);

describe('financial reconciliation 2026 data', () => {
  it('contains the confirmed bank movements and corrections', () => {
    expect(sponsorshipReceipts).toHaveLength(4);
    expect(cents(sponsorshipReceipts)).toBe(1_560_666);
    expect(stoneTariffPayments).toHaveLength(5);
    expect(cents(stoneTariffPayments)).toBe(995);
    expect(tiSocialPixReceipts).toHaveLength(27);
    expect(cents(tiSocialPixReceipts)).toBe(117_000);
    expect(missingVendorPayments).toHaveLength(4);
    expect(cents(missingVendorPayments)).toBe(141_379);
    expect(amountCorrections).toHaveLength(5);
    expect(ecrGrossCorrection.previousAmountCents).toBe(249_801);
    expect(ecrGrossCorrection.amountCents).toBe(250_000);
    expect(stoneInterestReceipts).toHaveLength(11);
    expect(cents(stoneInterestReceipts)).toBe(14);
    expect(cents(identifiedMiscReceipts)).toBe(1);
    expect(cdbInvestmentYield.amountCents).toBe(31_138);
  });

  it('contains an explicit Stripe assessment for every missing donation', () => {
    expect(stripeFeeAssessments).toHaveLength(17);
    expect(
      new Set(stripeFeeAssessments.map((row) => row.paymentIntentId)).size,
    ).toBe(17);
    expect(missingStripeFees).toEqual(
      stripeFeeAssessments.filter((row) => row.feeCents > 0),
    );
    for (const fee of missingStripeFees) {
      expect(fee.balanceTransactionId).toMatch(/^txn_/);
      expect(fee.chargeId).toMatch(/^(ch|py)_/);
      expect(fee.feeCents).toBeGreaterThan(0);
      expect(Number.isNaN(Date.parse(fee.createdAt))).toBe(false);
    }
  });

  it('uses deterministic, valid and unique UUIDs', () => {
    const key = 'vendor:db1-labs';
    expect(reconciliationUuid(key)).toBe(reconciliationUuid(key));
    expect(reconciliationUuid(key)).toMatch(
      /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/,
    );
    expect(reconciliationUuid('vendor:four-pixel')).not.toBe(
      reconciliationUuid(key),
    );

    const rows = [
      ...sponsorshipReceipts,
      ...stoneTariffPayments,
      ...tiSocialPixReceipts,
      ...missingVendorPayments,
      ...stoneInterestReceipts,
      ...identifiedMiscReceipts,
    ];
    expect(new Set(rows.map((row) => row.id)).size).toBe(rows.length);
  });
});
