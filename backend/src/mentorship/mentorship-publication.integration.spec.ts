import { randomUUID } from 'node:crypto';
import { DataSource } from 'typeorm';
import { Member, MemberRole } from '../members/entities/member.entity';
import { MemberDesignation } from '../designations/entities/member-designation.entity';
import type { JwtPayload } from '../auth/jwt.strategy';
import { MentorAvailability } from './entities/mentor-availability.entity';
import { MentorProfile } from './entities/mentor-profile.entity';
import { MentorshipService } from './mentorship.service';

const describePostgres = process.env.TEST_POSTGRES_URL ? describe : describe.skip;

describePostgres('MentorshipService publication status (PostgreSQL)', () => {
  let dataSource: DataSource;
  let service: MentorshipService;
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

  const insertMember = async (id: string, isActive = true) => {
    await dataSource.query(
      `INSERT INTO "${schema}"."members" ("id", "githubId", "githubHandle", "name", "email", "isActive")
       VALUES ($1, $2, $3, $4, $5, $6)`,
      [id, randomUUID(), `handle-${id.slice(0, 8)}`, 'Member', `${id}@example.test`, isActive],
    );
  };

  const insertDesignation = async (memberId: string, validUntil: string | null = null) => {
    await dataSource.query(
      `INSERT INTO "${schema}"."member_designations" ("id", "memberId", "targetType", "targetKey", "designation", "status", "appointedById", "validUntil")
       VALUES ($1, $2, 'program', 'mentoria', 'mentor', 'active', $3, $4)`,
      [randomUUID(), memberId, randomUUID(), validUntil],
    );
  };

  const insertProfile = async (memberId: string, active: boolean, updatedAt: string): Promise<string> => {
    const id = randomUUID();
    await dataSource.query(
      `INSERT INTO "${schema}"."mentor_profiles" ("id", "memberId", "areas", "focus", "active", "approvedById", "updatedAt")
       VALUES ($1, $2, $3, $4, $5, $6, $7)`,
      [id, memberId, ['DevOps'], null, active, randomUUID(), updatedAt],
    );
    return id;
  };

  const insertAvailability = async (mentorId: string, updatedAt: string) => {
    await dataSource.query(
      `INSERT INTO "${schema}"."mentor_availability" ("id", "mentorId", "weekday", "startTime", "endTime", "timeZone", "updatedAt")
       VALUES ($1, $2, 1, '19:00', '20:00', 'America/Sao_Paulo', $3)`,
      [randomUUID(), mentorId, updatedAt],
    );
  };

  beforeAll(async () => {
    dataSource = new DataSource({
      type: 'postgres',
      url: process.env.TEST_POSTGRES_URL,
      schema,
      entities: [MentorProfile, MentorAvailability, Member, MemberDesignation],
    });
    await dataSource.initialize();
    await dataSource.query(`CREATE SCHEMA "${schema}"`);
    await dataSource.synchronize();
    service = new MentorshipService(
      dataSource.getRepository(MentorProfile),
      dataSource.getRepository(MemberDesignation),
      {} as any,
      {} as any,
      dataSource.getRepository(Member),
      dataSource.getRepository(MentorAvailability),
      {} as any,
      dataSource,
    );
  }, 30_000);

  afterAll(async () => {
    if (dataSource?.isInitialized) {
      await dataSource.dropDatabase();
      await dataSource.destroy();
    }
  });

  beforeEach(async () => {
    await dataSource.query(
      `TRUNCATE "${schema}"."mentor_availability", "${schema}"."mentor_profiles", "${schema}"."member_designations", "${schema}"."members"`,
    );
  });

  it('returns null when empty and the greatest updatedAt across both tables', async () => {
    await expect(service.getPublicationStatus(adminActor)).resolves.toEqual({ latestMutationAt: null });

    const memberId = randomUUID();
    await insertMember(memberId);
    await insertDesignation(memberId);
    const profileId = await insertProfile(memberId, true, '2026-11-28T14:00:00.000Z');

    await expect(service.getPublicationStatus(adminActor)).resolves.toEqual({
      latestMutationAt: '2026-11-28T14:00:00.000Z',
    });

    await insertAvailability(profileId, '2026-11-29T18:30:00.000Z');

    await expect(service.getPublicationStatus(adminActor)).resolves.toEqual({
      latestMutationAt: '2026-11-29T18:30:00.000Z',
    });
  }, 30_000);

  it('ignores newer mutations from profiles outside the public projection', async () => {
    const publicMemberId = randomUUID();
    await insertMember(publicMemberId);
    await insertDesignation(publicMemberId);
    await insertProfile(publicMemberId, true, '2026-11-28T14:00:00.000Z');

    const inactiveMemberId = randomUUID();
    await insertMember(inactiveMemberId);
    await insertDesignation(inactiveMemberId);
    await insertProfile(inactiveMemberId, false, '2026-11-30T10:00:00.000Z');

    const placeholderMemberId = randomUUID();
    await insertMember(placeholderMemberId, false);
    await insertDesignation(placeholderMemberId);
    const placeholderProfileId = await insertProfile(placeholderMemberId, true, '2026-11-30T11:00:00.000Z');
    await insertAvailability(placeholderProfileId, '2026-11-30T12:00:00.000Z');

    const expiredMemberId = randomUUID();
    await insertMember(expiredMemberId);
    await insertDesignation(expiredMemberId, '2020-01-01T00:00:00.000Z');
    await insertProfile(expiredMemberId, true, '2026-11-30T13:00:00.000Z');

    const undesignatedMemberId = randomUUID();
    await insertMember(undesignatedMemberId);
    const undesignatedProfileId = await insertProfile(undesignatedMemberId, true, '2026-11-30T14:00:00.000Z');
    await insertAvailability(undesignatedProfileId, '2026-11-30T15:00:00.000Z');

    await expect(service.getPublicationStatus(adminActor)).resolves.toEqual({
      latestMutationAt: '2026-11-28T14:00:00.000Z',
    });
  }, 30_000);

  it('returns null when only non-public profiles have mutations', async () => {
    const placeholderMemberId = randomUUID();
    await insertMember(placeholderMemberId, false);
    const placeholderProfileId = await insertProfile(placeholderMemberId, true, '2026-11-30T14:00:00.000Z');
    await insertAvailability(placeholderProfileId, '2026-11-30T15:00:00.000Z');

    await expect(service.getPublicationStatus(adminActor)).resolves.toEqual({ latestMutationAt: null });
  }, 30_000);
});
