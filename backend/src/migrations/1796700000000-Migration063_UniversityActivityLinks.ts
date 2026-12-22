import { MigrationInterface, QueryRunner } from 'typeorm';

export class Migration063UniversityActivityLinks1796700000000
  implements MigrationInterface
{
  name = 'Migration063UniversityActivityLinks1796700000000';

  async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE "university_activity_links" (
        "id" uuid NOT NULL DEFAULT uuid_generate_v4(),
        "institutionId" uuid NOT NULL,
        "communityId" uuid,
        "sourceKey" character varying(120) NOT NULL,
        "eventId" character varying(160) NOT NULL,
        "relationType" character varying(24) NOT NULL DEFAULT 'partner',
        "createdById" uuid,
        "createdAt" timestamptz NOT NULL DEFAULT now(),
        "updatedAt" timestamptz NOT NULL DEFAULT now(),
        CONSTRAINT "PK_university_activity_links" PRIMARY KEY ("id"),
        CONSTRAINT "UQ_university_activity_link" UNIQUE ("institutionId", "sourceKey", "eventId", "relationType"),
        CONSTRAINT "CK_university_activity_links_relationType" CHECK ("relationType" IN ('partner', 'host', 'sponsor')),
        CONSTRAINT "FK_university_activity_links_institution" FOREIGN KEY ("institutionId") REFERENCES "entities"("id") ON DELETE RESTRICT,
        CONSTRAINT "FK_university_activity_links_community" FOREIGN KEY ("communityId") REFERENCES "communities"("id") ON DELETE RESTRICT,
        CONSTRAINT "FK_university_activity_links_createdBy" FOREIGN KEY ("createdById") REFERENCES "members"("id") ON DELETE SET NULL
      )
    `);

    await queryRunner.query(
      'CREATE INDEX "IDX_university_activity_links_institution" ON "university_activity_links" ("institutionId")',
    );
    await queryRunner.query(
      'CREATE INDEX "IDX_university_activity_links_community" ON "university_activity_links" ("communityId")',
    );
    await queryRunner.query(
      'CREATE INDEX "IDX_university_activity_links_source_event" ON "university_activity_links" ("sourceKey", "eventId")',
    );

    await queryRunner.query(`
      INSERT INTO "university_activity_links" (
        "institutionId",
        "communityId",
        "sourceKey",
        "eventId",
        "relationType",
        "createdById"
      )
      SELECT
        e."institutionId",
        c."id",
        'internal:codaqui',
        e."id"::text,
        'partner',
        CASE
          WHEN e."createdByMemberId" ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
          THEN CASE
            WHEN EXISTS (SELECT 1 FROM "members" m WHERE m."id" = e."createdByMemberId"::uuid)
            THEN e."createdByMemberId"::uuid
            ELSE NULL
          END
          ELSE NULL
        END
      FROM "managed_events" e
      LEFT JOIN "communities" c
        ON c."slug" = CASE
          WHEN e."communityProjectKey" = 'campostech' THEN 'campostechpg'
          ELSE e."communityProjectKey"
        END
      WHERE e."institutionId" IS NOT NULL
      ON CONFLICT ("institutionId", "sourceKey", "eventId", "relationType") DO NOTHING
    `);
  }

  async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      'DROP INDEX IF EXISTS "IDX_university_activity_links_source_event"',
    );
    await queryRunner.query(
      'DROP INDEX IF EXISTS "IDX_university_activity_links_community"',
    );
    await queryRunner.query(
      'DROP INDEX IF EXISTS "IDX_university_activity_links_institution"',
    );
    await queryRunner.query('DROP TABLE IF EXISTS "university_activity_links"');
  }
}
