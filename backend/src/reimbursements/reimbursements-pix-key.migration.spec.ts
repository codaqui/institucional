import { Migration059ReimbursementPixKey1796300000000 } from '../migrations/1796300000000-Migration059_ReimbursementPixKey';
import {
  createQueryRunnerMock,
  executedSql,
} from '../test-utils/migration-sql';

describe('Migration059_ReimbursementPixKey', () => {
  const run = async (direction: 'up' | 'down') => {
    const queryRunner = createQueryRunnerMock();
    await new Migration059ReimbursementPixKey1796300000000()[direction](
      queryRunner as never,
    );
    return executedSql(queryRunner);
  };

  it('cria pixKey sem NOT NULL nem valor padrão, preservando o histórico', async () => {
    const sql = await run('up');

    expect(sql).toBe(
      'ALTER TABLE "reimbursement_requests" ADD COLUMN "pixKey" character varying(77)',
    );
  });

  it('remove a coluna no down', async () => {
    expect(await run('down')).toBe(
      'ALTER TABLE "reimbursement_requests" DROP COLUMN "pixKey"',
    );
  });
});
