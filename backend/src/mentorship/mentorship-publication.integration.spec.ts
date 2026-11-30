import { randomUUID } from 'node:crypto';
import { DataSource } from 'typeorm';
import { MemberRole } from '../members/entities/member.entity';
import type { JwtPayload } from '../auth/jwt.strategy';
import { MentorAvailability } from './entities/mentor-availability.entity';
import { MentorProfile } from './entities/mentor-profile.entity';
import { MentorshipService } from './mentorship.service';

const describePostgres = process.env.TEST_POSTGRES_URL ? describe : describe.skip;

describePostgres('MentorshipService publication status (PostgreSQL)', () => {
  let dataSource: DataSource;
  const schema = `mentorship_pub_test_${randomUUID().replaceAll('-', '')}`;

  const adminActor = {
    sub: randomUUID(),
    githubId: '1',
    handle: 'admin',
    name: 'Admin',
    email: 'admin@example.test',
    avatarUrl: '',
    roles: [MemberRole.ADMIN],
  } as JwtPayload;

  beforeAll(async () => {
    dataSource = new DataSource({
      type: 'postgres',
      url: process.env.TEST_POSTGRES_URL,
      schema,
      entities: [MentorProfile, MentorAvailability],
    });
    await dataSource.initialize();
    await dataSource.query(`CREATE SCHEMA "${schema}"`);
    await dataSource.synchronize();
  }, 30_000);

  afterAll(async () => {
    if (dataSource?.isInitialized) {
      await dataSource.dropDatabase();
      await dataSource.destroy();
    }
  });

  it('returns null when empty and the greatest updatedAt across both tables', async () => {
    const service = new MentorshipService(
      dataSource.getRepository(MentorProfile),
      {} as any,
      {} as any,
      {} as any,
      {} as any,
      dataSource.getRepository(MentorAvailability),
      {} as any,
      dataSource,
    );

    await expect(service.getPublicationStatus(adminActor)).resolves.toEqual({ latestMutationAt: null });

    await dataSource.query(
      `INSERT INTO "${schema}"."mentor_profiles" ("id", "memberId", "areas", "focus", "active", "approvedById", "updatedAt")
       VALUES ($1, $2, $3, $4, $5, $6, $7)`,
      [randomUUID(), randomUUID(), ['DevOps'], null, true, randomUUID(), '2026-11-28T14:00:00.000Z'],
    );

    await expect(service.getPublicationStatus(adminActor)).resolves.toEqual({
      latestMutationAt: '2026-11-28T14:00:00.000Z',
    });

    await dataSource.query(
      `INSERT INTO "${schema}"."mentor_availability" ("id", "mentorId", "weekday", "startTime", "endTime", "timeZone", "updatedAt")
       VALUES ($1, $2, $3, $4, $5, $6, $7)`,
      [randomUUID(), randomUUID(), 1, '19:00', '20:00', 'America/Sao_Paulo', '2026-11-29T18:30:00.000Z'],
    );

    await expect(service.getPublicationStatus(adminActor)).resolves.toEqual({
      latestMutationAt: '2026-11-29T18:30:00.000Z',
    });
  }, 30_000);
});
