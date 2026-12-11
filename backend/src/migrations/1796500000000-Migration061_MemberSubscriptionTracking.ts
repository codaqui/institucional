import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Status das assinaturas pessoais (#697), para aplicar a carência de 3 dias em
 * `past_due` antes de congelar os SortCoins. Tabela nova: carteiras, ledger e
 * assinaturas de empresa não mudam.
 */
export class Migration061MemberSubscriptionTracking1796500000000 implements MigrationInterface {
  name = 'Migration061MemberSubscriptionTracking1796500000000';

  async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE "member_subscription_tracking" (
        "id" uuid NOT NULL DEFAULT uuid_generate_v4(),
        "memberId" uuid NOT NULL,
        "stripeSubscriptionId" character varying(255) NOT NULL,
        "status" character varying(32) NOT NULL,
        "statusChangedAt" timestamptz NOT NULL,
        "frozenAt" timestamptz,
        "createdAt" timestamptz NOT NULL DEFAULT now(),
        "updatedAt" timestamptz NOT NULL DEFAULT now(),
        CONSTRAINT "PK_member_subscription_tracking_id" PRIMARY KEY ("id"),
        CONSTRAINT "UQ_member_subscription_tracking_subscription" UNIQUE ("stripeSubscriptionId")
      )
    `);
    await queryRunner.query(
      'CREATE INDEX "IDX_member_subscription_tracking_memberId" ON "member_subscription_tracking" ("memberId")',
    );
    await queryRunner.query(
      'CREATE INDEX "IDX_member_subscription_tracking_status" ON "member_subscription_tracking" ("status", "statusChangedAt")',
    );
  }

  async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      'DROP TABLE IF EXISTS "member_subscription_tracking"',
    );
  }
}
