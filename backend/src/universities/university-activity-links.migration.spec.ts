import { Migration063UniversityActivityLinks1796700000000 } from '../migrations/1796700000000-Migration063_UniversityActivityLinks';

describe('Migration063_UniversityActivityLinks', () => {
  it('creates university_activity_links table, constraints, indexes, and runs idempotent backfill', async () => {
    const queryRunner = { query: jest.fn().mockResolvedValue([]) };
    const migration = new Migration063UniversityActivityLinks1796700000000();

    await migration.up(queryRunner as any);
    const sql = queryRunner.query.mock.calls.map(([query]) => query).join('\n');

    expect(sql).toContain('CREATE TABLE "university_activity_links"');
    expect(sql).toContain('"institutionId" uuid NOT NULL');
    expect(sql).toContain('"communityId" uuid,');
    expect(sql).toContain('"sourceKey" character varying(120) NOT NULL');
    expect(sql).toContain('"eventId" character varying(160) NOT NULL');
    expect(sql).toContain('"relationType" character varying(24) NOT NULL DEFAULT \'partner\'');
    expect(sql).toContain('CHECK ("relationType" IN (\'partner\', \'host\', \'sponsor\'))');
    expect(sql).toContain('"createdById" uuid,');
    expect(sql).toContain('FOREIGN KEY ("institutionId") REFERENCES "entities"("id") ON DELETE RESTRICT');
    expect(sql).toContain('FOREIGN KEY ("communityId") REFERENCES "communities"("id") ON DELETE RESTRICT');
    expect(sql).toContain('FOREIGN KEY ("createdById") REFERENCES "members"("id") ON DELETE SET NULL');
    expect(sql).toContain('CONSTRAINT "UQ_university_activity_link" UNIQUE ("institutionId", "sourceKey", "eventId", "relationType")');
    expect(sql).toContain('ON "university_activity_links" ("institutionId")');
    expect(sql).toContain('ON "university_activity_links" ("communityId")');
    expect(sql).toContain('ON "university_activity_links" ("sourceKey", "eventId")');

    // Backfill checks
    expect(sql).toContain('INSERT INTO "university_activity_links"');
    expect(sql).toContain('FROM "managed_events" e');
    expect(sql).toContain('LEFT JOIN "communities" c');
    expect(sql).toContain("WHEN e.\"communityProjectKey\" = 'campostech' THEN 'campostechpg'");
    expect(sql).toContain("WHERE e.\"institutionId\" IS NOT NULL");
    expect(sql).toContain('ON CONFLICT ("institutionId", "sourceKey", "eventId", "relationType") DO NOTHING');
    expect(sql).toContain("^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$");
    expect(sql).toContain('EXISTS (SELECT 1 FROM "members" m WHERE m."id" = e."createdByMemberId"::uuid)');
    expect(sql).toMatch(/THEN\s+CASE\s+WHEN\s+EXISTS\s*\(SELECT 1 FROM "members" m WHERE m\."id" = e\."createdByMemberId"::uuid\)/);
    expect(sql).not.toMatch(/~.*AND\s+EXISTS/s);
  });

  it('drops only university_activity_links on down without touching managed_events, entities, or communities', async () => {
    const queryRunner = { query: jest.fn().mockResolvedValue([]) };
    const migration = new Migration063UniversityActivityLinks1796700000000();

    await migration.down(queryRunner as any);
    const sql = queryRunner.query.mock.calls.map(([query]) => query).join('\n');

    expect(sql).toContain('DROP TABLE IF EXISTS "university_activity_links"');
    expect(sql).not.toContain('managed_events');
    expect(sql).not.toContain('entities');
    expect(sql).not.toContain('communities');
  });
});
