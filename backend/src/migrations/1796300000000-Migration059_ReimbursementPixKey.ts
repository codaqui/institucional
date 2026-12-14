import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Chave PIX do pedido de reembolso (#695). Nullable: as solicitações
 * anteriores ao campo continuam válidas e ficam sem chave.
 */
export class Migration059ReimbursementPixKey1796300000000 implements MigrationInterface {
  name = 'Migration059ReimbursementPixKey1796300000000';

  async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      'ALTER TABLE "reimbursement_requests" ADD COLUMN "pixKey" character varying(77)',
    );
  }

  async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      'ALTER TABLE "reimbursement_requests" DROP COLUMN "pixKey"',
    );
  }
}
