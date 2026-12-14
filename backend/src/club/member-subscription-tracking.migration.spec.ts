import { Migration061MemberSubscriptionTracking1796500000000 } from '../migrations/1796500000000-Migration061_MemberSubscriptionTracking';

describe('Migration061_MemberSubscriptionTracking', () => {
  const run = async (direction: 'up' | 'down') => {
    const queryRunner = { query: jest.fn().mockResolvedValue([]) };
    await new Migration061MemberSubscriptionTracking1796500000000()[direction](
      queryRunner as any,
    );
    return queryRunner.query.mock.calls
      .map(([query]: [string]) => query)
      .join('\n');
  };

  it('cria só a tabela nova, uma linha por assinatura, com os índices da carência', async () => {
    const sql = await run('up');

    expect(sql).toContain('CREATE TABLE "member_subscription_tracking"');
    expect(sql).toContain('UNIQUE ("stripeSubscriptionId")');
    expect(sql).toContain('ON "member_subscription_tracking" ("memberId")');
    expect(sql).toContain(
      'ON "member_subscription_tracking" ("status", "statusChangedAt")',
    );
    expect(sql).not.toMatch(/ALTER TABLE|DROP TABLE|UPDATE "|DELETE FROM/);
  });

  it('o down apaga só a tabela nova', async () => {
    expect(await run('down')).toBe(
      'DROP TABLE IF EXISTS "member_subscription_tracking"',
    );
  });
});
