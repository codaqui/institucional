import { Migration054ReimbursementAmountNumeric1795700000000 } from '../migrations/1795700000000-Migration054_ReimbursementAmountNumeric';
import {
  createQueryRunnerMock,
  executedSql,
} from '../test-utils/migration-sql';

describe('Migration054_ReimbursementAmountNumeric', () => {
  it('converte amount para numeric(10,2) no up', async () => {
    const queryRunner = createQueryRunnerMock();
    const migration = new Migration054ReimbursementAmountNumeric1795700000000();

    await migration.up(queryRunner as never);
    const sql = executedSql(queryRunner);

    expect(sql).toContain(
      'ALTER TABLE "reimbursement_requests" ALTER COLUMN "amount" TYPE numeric(10,2)',
    );
  });

  it('restora integer no down', async () => {
    const queryRunner = createQueryRunnerMock();
    const migration = new Migration054ReimbursementAmountNumeric1795700000000();

    await migration.down(queryRunner as never);
    const sql = executedSql(queryRunner);

    expect(sql).toContain(
      'ALTER TABLE "reimbursement_requests" ALTER COLUMN "amount" TYPE integer',
    );
  });
});
