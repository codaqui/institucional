import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Indisponibilidades pontuais do mentor (#690). Tabela nova: as regras
 * semanais de `mentor_availability` e as sessões não mudam.
 */
export class Migration060MentorAvailabilityExceptions1796400000000 implements MigrationInterface {
  name = 'Migration060MentorAvailabilityExceptions1796400000000';

  async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE "mentor_availability_exceptions" (
        "id" uuid NOT NULL DEFAULT uuid_generate_v4(),
        "mentorId" uuid NOT NULL,
        "startDate" date NOT NULL,
        "endDate" date NOT NULL,
        "startTime" character varying(5),
        "endTime" character varying(5),
        "timeZone" character varying(64) NOT NULL DEFAULT 'America/Sao_Paulo',
        "reason" character varying(200),
        "createdAt" timestamptz NOT NULL DEFAULT now(),
        "updatedAt" timestamptz NOT NULL DEFAULT now(),
        CONSTRAINT "PK_mentor_availability_exceptions_id" PRIMARY KEY ("id"),
        CONSTRAINT "FK_mentor_availability_exceptions_profile" FOREIGN KEY ("mentorId") REFERENCES "mentor_profiles"("id") ON DELETE CASCADE,
        CONSTRAINT "CK_mentor_availability_exceptions_dates" CHECK ("endDate" >= "startDate"),
        CONSTRAINT "CK_mentor_availability_exceptions_times" CHECK (
          ("startTime" IS NULL AND "endTime" IS NULL)
          OR ("startTime" IS NOT NULL AND "endTime" IS NOT NULL AND "startTime" < "endTime")
        )
      )
    `);
    await queryRunner.query(
      'CREATE INDEX "IDX_mentor_availability_exceptions_mentor" ON "mentor_availability_exceptions" ("mentorId", "endDate")',
    );
  }

  async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      'DROP TABLE IF EXISTS "mentor_availability_exceptions"',
    );
  }
}
