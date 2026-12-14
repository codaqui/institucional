import { getMetadataArgsStorage } from 'typeorm';
import { Migration060MentorAvailabilityExceptions1796400000000 } from '../migrations/1796400000000-Migration060_MentorAvailabilityExceptions';
import { MentorAvailabilityException } from './entities/mentor-availability-exception.entity';

describe('Migration060_MentorAvailabilityExceptions', () => {
  const run = async (direction: 'up' | 'down') => {
    const queryRunner = { query: jest.fn().mockResolvedValue(undefined) };
    await new Migration060MentorAvailabilityExceptions1796400000000()[
      direction
    ](queryRunner as any);
    return queryRunner.query.mock.calls
      .map(([sql]) => sql as string)
      .join('\n');
  };

  it('creates only the exceptions table, tied to the mentor profile and guarded by checks', async () => {
    const sql = await run('up');

    expect(sql).toContain('CREATE TABLE "mentor_availability_exceptions"');
    expect(sql).toContain(
      'REFERENCES "mentor_profiles"("id") ON DELETE CASCADE',
    );
    expect(sql).toContain('CHECK ("endDate" >= "startDate")');
    expect(sql).toContain('"startTime" IS NULL AND "endTime" IS NULL');
    expect(sql).toContain('"startTime" < "endTime"');
    expect(sql).toContain(
      'ON "mentor_availability_exceptions" ("mentorId", "endDate")',
    );
    // As regras semanais e as sessões ficam como estão.
    expect(sql).not.toMatch(/ALTER TABLE|DROP TABLE|UPDATE "|DELETE FROM/);
  });

  it('drops only the exceptions table on the way down', async () => {
    await expect(run('down')).resolves.toBe(
      'DROP TABLE IF EXISTS "mentor_availability_exceptions"',
    );
  });

  // Sem o @Index na entidade, o próximo migration:generate apagaria o índice da 060.
  it('keeps the migration index declared on the entity', () => {
    const index = getMetadataArgsStorage().indices.find(
      (args) =>
        args.target === MentorAvailabilityException &&
        args.name === 'IDX_mentor_availability_exceptions_mentor',
    );

    expect(index?.columns).toEqual(['mentorId', 'endDate']);
  });
});
