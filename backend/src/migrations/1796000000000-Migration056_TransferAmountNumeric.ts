import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Converte account_transfer_requests.amount de integer para numeric(10,2)
 * para preservar centavos (ex.: 75,50).
 *
 * O `up` é exato para os valores inteiros legados (75 → 75.00).
 *
 * ATENÇÃO no `down`: a coluna antiga `integer` NÃO representa centavos.
 * A reversão recusa-se a arredondar valores com centavos — arredondar
 * esconderia perda de dados. Execute o `down` apenas em banco descartável
 * e apenas quando todos os valores forem inteiros.
 */
export class Migration056TransferAmountNumeric1796000000000 implements MigrationInterface {
  name = 'Migration056TransferAmountNumeric1796000000000';

  async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      'ALTER TABLE "account_transfer_requests" ALTER COLUMN "amount" TYPE numeric(10,2)',
    );
  }

  async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      DO $$
      BEGIN
        IF EXISTS (
          SELECT 1 FROM "account_transfer_requests"
          WHERE amount <> floor(amount)
        ) THEN
          RAISE EXCEPTION
            'account_transfer_requests.amount contém centavos; a coluna integer antiga não os representa e a reversão perderia dados. Remova ou ajuste esses registros antes do down.';
        END IF;
      END $$;
    `);
    await queryRunner.query(
      'ALTER TABLE "account_transfer_requests" ALTER COLUMN "amount" TYPE integer',
    );
  }
}
