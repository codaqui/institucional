import {
  BadRequestException,
  ConflictException,
  NotFoundException,
} from '@nestjs/common';
import { AuditAction } from '../audit/entities/audit-log.entity';
import { Member } from '../members/entities/member.entity';
import { MentorProfile } from '../mentorship/entities/mentor-profile.entity';
import { createQueryRunnerLifecycleMock } from '../test-utils/query-runner';
import { MemberDesignation } from './entities/member-designation.entity';
import { DesignationsService } from './designations.service';

describe('DesignationsService', () => {
  let service: DesignationsService;
  let repo: Record<string, jest.Mock>;
  let membersRepo: Record<string, jest.Mock>;
  let mentorProfileRepo: Record<string, jest.Mock>;
  let dataSource: Record<string, jest.Mock>;
  let queryRunner: Record<string, jest.Mock>;
  let audit: Record<string, jest.Mock>;
  let member: Member;

  const actor = { actorId: 'admin-1', actorHandle: 'admin' };
  const directorInput = {
    memberId: 'member-1',
    targetType: 'directorate',
    targetId: 'directorate-1',
    designation: 'director',
    appointedById: 'admin-1',
  } as const;

  beforeEach(() => {
    member = {
      id: 'member-1',
      roles: ['membro', 'admin'],
    } as Member;

    repo = {
      findOne: jest.fn().mockResolvedValue(null),
      find: jest.fn().mockResolvedValue([]),
      findAndCount: jest.fn().mockResolvedValue([[], 0]),
      create: jest.fn().mockImplementation((value) => ({ ...value })),
      save: jest.fn().mockImplementation(async (value) => ({
        ...value,
        id: value.id ?? 'designation-1',
      })),
    };
    membersRepo = {
      findOne: jest.fn().mockResolvedValue(member),
      find: jest.fn().mockResolvedValue([]),
      save: jest.fn().mockImplementation(async (value) => value),
    };
    mentorProfileRepo = {
      findOneBy: jest.fn().mockResolvedValue(null),
      create: jest.fn().mockImplementation((value) => ({ ...value })),
      save: jest.fn().mockImplementation(async (value) => ({ id: 'profile-1', ...value })),
    };
    queryRunner = {
      ...createQueryRunnerLifecycleMock(),
      query: jest.fn().mockResolvedValue(undefined),
      manager: {
        getRepository: jest.fn().mockImplementation((entity) => {
          if (entity === MemberDesignation) return repo;
          if (entity === Member) return membersRepo;
          if (entity === MentorProfile) return mentorProfileRepo;
          throw new Error('Repositório inesperado');
        }),
      },
    };
    dataSource = {
      createQueryRunner: jest.fn().mockReturnValue(queryRunner),
    };
    audit = { log: jest.fn().mockResolvedValue(undefined) };

    service = new DesignationsService(
      repo as any,
      membersRepo as any,
      dataSource as any,
      audit as any,
    );
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  it('requires validUntil to be null or in the future when checking a designation', async () => {
    await service.hasDesignation('member-1', {
      targetType: 'ies',
      targetId: 'ies-1',
      designation: 'ambassador',
    });

    expect(repo.findOne).toHaveBeenCalledWith({
      where: expect.objectContaining({ validUntil: expect.anything() }),
    });
  });

  describe('listAdmin', () => {
    it('paginates with defaults, orders by most recent and joins the member handle', async () => {
      repo.findAndCount.mockResolvedValue([
        [{ id: 'designation-1', memberId: 'member-1' }],
        1,
      ]);
      membersRepo.find.mockResolvedValue([
        { id: 'member-1', githubHandle: 'octo', name: 'Octo' },
      ]);

      const result = await service.listAdmin({});

      expect(repo.findAndCount).toHaveBeenCalledWith(
        expect.objectContaining({
          where: {},
          order: { createdAt: 'DESC' },
          skip: 0,
          take: 50,
        }),
      );
      expect(result).toEqual({
        data: [
          expect.objectContaining({
            id: 'designation-1',
            memberId: 'member-1',
            memberHandle: 'octo',
            memberName: 'Octo',
          }),
        ],
        total: 1,
        page: 1,
        limit: 50,
        totalPages: 1,
      });
    });

    it('applies member, target, designation and status filters', async () => {
      await service.listAdmin({
        memberId: 'member-1',
        targetType: 'community',
        targetId: 'community-1',
        designation: 'responsible',
        status: 'active',
      });

      expect(repo.findAndCount).toHaveBeenCalledWith(
        expect.objectContaining({
          where: {
            memberId: 'member-1',
            targetType: 'community',
            targetId: 'community-1',
            designation: 'responsible',
            status: 'active',
          },
        }),
      );
    });

    it('clamps pagination to sane ranges', async () => {
      await service.listAdmin({ page: 0, limit: 500 });

      expect(repo.findAndCount).toHaveBeenCalledWith(
        expect.objectContaining({ skip: 0, take: 100 }),
      );
    });

    it('skips the member lookup when the page is empty', async () => {
      repo.findAndCount.mockResolvedValue([[], 0]);

      const result = await service.listAdmin({});

      expect(membersRepo.find).not.toHaveBeenCalled();
      expect(result.data).toEqual([]);
      expect(result.totalPages).toBe(0);
    });
  });

  it('grants a director and derives both organizational roles', async () => {
    repo.find.mockResolvedValue([{ ...directorInput, status: 'active' }]);

    const designation = await service.grant(directorInput, actor);

    expect(designation.status).toBe('active');
    expect(membersRepo.save).toHaveBeenCalledWith(
      expect.objectContaining({
        roles: expect.arrayContaining(['membro', 'diretor', 'voluntario']),
      }),
    );
    expect(audit.log).toHaveBeenCalledWith(
      expect.objectContaining({ action: AuditAction.DESIGNATION_GRANTED }),
    );
    expect(audit.log).toHaveBeenCalledWith(
      expect.objectContaining({ action: AuditAction.ROLE_DERIVED }),
    );
    expect(queryRunner.startTransaction).toHaveBeenCalledTimes(1);
    expect(queryRunner.query).toHaveBeenCalledWith(
      'SELECT pg_advisory_xact_lock(hashtext($1))',
      ['member-1'],
    );
    expect(queryRunner.commitTransaction).toHaveBeenCalledTimes(1);
    expect(queryRunner.release).toHaveBeenCalledTimes(1);
  });

  it('rejects an invalid target and designation combination in the service', async () => {
    await expect(
      service.grant({ ...directorInput, targetId: undefined }, actor),
    ).rejects.toThrow(BadRequestException);
    expect(repo.save).not.toHaveBeenCalled();
  });

  it('does not grant a second active responsible for the same community', async () => {
    repo.findOne.mockResolvedValue({ id: 'existing', status: 'active' });

    await expect(
      service.grant(
        {
          memberId: 'member-2',
          targetType: 'community',
          targetId: 'community-1',
          designation: 'responsible',
          appointedById: 'admin-1',
        },
        actor,
      ),
    ).rejects.toThrow(ConflictException);

    expect(repo.save).not.toHaveBeenCalled();
    expect(queryRunner.rollbackTransaction).toHaveBeenCalledTimes(1);
    expect(queryRunner.release).toHaveBeenCalledTimes(1);
  });

  it('returns an existing active designation without writing again', async () => {
    const existing = {
      ...directorInput,
      id: 'designation-1',
      status: 'active',
    };
    repo.findOne.mockResolvedValue(existing);

    await expect(service.grant(directorInput, actor)).resolves.toBe(existing);

    expect(repo.save).not.toHaveBeenCalled();
    expect(membersRepo.save).not.toHaveBeenCalled();
    expect(audit.log).not.toHaveBeenCalled();
  });

  it('accepts a pending grant without deriving roles', async () => {
    const designation = await service.grant(
      { ...directorInput, status: 'pending' },
      actor,
    );

    expect(designation.status).toBe('pending');
    expect(membersRepo.save).not.toHaveBeenCalled();
    expect(audit.log).toHaveBeenCalledTimes(1);
    expect(audit.log).toHaveBeenCalledWith(
      expect.objectContaining({ action: AuditAction.DESIGNATION_GRANTED }),
    );
  });

  it('confirms a pending designation and derives its roles', async () => {
    const pending = {
      ...directorInput,
      id: 'designation-1',
      status: 'pending',
    };
    repo.findOne.mockResolvedValueOnce(pending).mockResolvedValue(null);
    repo.find.mockResolvedValue([{ ...pending, status: 'active' }]);

    const designation = await service.confirm('designation-1', actor);

    expect(designation.status).toBe('active');
    expect(designation.confirmedById).toBe('admin-1');
    expect(designation.confirmedAt).toBeInstanceOf(Date);
    expect(membersRepo.save).toHaveBeenCalledWith(
      expect.objectContaining({
        roles: expect.arrayContaining(['diretor', 'voluntario']),
      }),
    );
    expect(audit.log).toHaveBeenCalledWith(
      expect.objectContaining({ action: AuditAction.DESIGNATION_CONFIRMED }),
    );
  });

  it('returns an active designation when confirmation is repeated', async () => {
    const active = { ...directorInput, id: 'designation-1', status: 'active' };
    repo.findOne.mockResolvedValue(active);

    await expect(service.confirm('designation-1', actor)).resolves.toBe(active);

    expect(repo.save).not.toHaveBeenCalled();
    expect(queryRunner.query).not.toHaveBeenCalled();
    expect(membersRepo.save).not.toHaveBeenCalled();
    expect(audit.log).not.toHaveBeenCalled();
  });

  it('rejects confirmation of a revoked designation', async () => {
    repo.findOne.mockResolvedValue({
      ...directorInput,
      id: 'designation-1',
      status: 'removed',
    });

    await expect(service.confirm('designation-1', actor)).rejects.toThrow(
      ConflictException,
    );
    expect(repo.save).not.toHaveBeenCalled();
  });

  it('revokes a designation and removes only its derived roles', async () => {
    member.roles = [
      'membro',
      'admin',
      'diretor',
      'voluntario',
      'mentor',
      'gestor_universitario',
    ] as Member['roles'];
    repo.findOne.mockResolvedValue({
      ...directorInput,
      id: 'designation-1',
      status: 'active',
    });
    repo.find.mockResolvedValue([]);

    const designation = await service.revoke('designation-1', actor);

    expect(designation.status).toBe('removed');
    expect(designation.endedAt).toBeInstanceOf(Date);
    expect(membersRepo.save).toHaveBeenCalledWith(
      expect.objectContaining({ roles: ['membro', 'admin'] }),
    );
    expect(audit.log).toHaveBeenCalledWith(
      expect.objectContaining({ action: AuditAction.DESIGNATION_REVOKED }),
    );
  });

  it('returns a removed designation when revocation is repeated', async () => {
    const removed = {
      ...directorInput,
      id: 'designation-1',
      status: 'removed',
    };
    repo.findOne.mockResolvedValue(removed);

    await expect(service.revoke('designation-1', actor)).resolves.toBe(removed);

    expect(repo.save).not.toHaveBeenCalled();
    expect(audit.log).not.toHaveBeenCalled();
  });

  it('returns an ended designation when revocation is repeated', async () => {
    const ended = {
      ...directorInput,
      id: 'designation-1',
      status: 'ended',
    };
    repo.findOne.mockResolvedValue(ended);

    await expect(service.revoke('designation-1', actor)).resolves.toBe(ended);

    expect(repo.save).not.toHaveBeenCalled();
    expect(queryRunner.query).not.toHaveBeenCalled();
    expect(membersRepo.save).not.toHaveBeenCalled();
    expect(audit.log).not.toHaveBeenCalled();
  });

  it('throws when confirming an unknown designation', async () => {
    await expect(service.confirm('missing', actor)).rejects.toThrow(
      NotFoundException,
    );
    expect(queryRunner.rollbackTransaction).toHaveBeenCalledTimes(1);
  });

  it('lists only active designations for a member', async () => {
    const active = [{ ...directorInput, status: 'active' }];
    repo.find.mockResolvedValue(active);

    await expect(service.listActive('member-1')).resolves.toBe(active);
    expect(repo.find).toHaveBeenCalledWith({
      where: { memberId: 'member-1', status: 'active' },
      order: { createdAt: 'ASC' },
    });
  });

  it.each([
    {
      name: 'volunteer directorate',
      designation: {
        targetType: 'directorate',
        targetId: 'directorate-1',
        designation: 'volunteer',
      },
      roles: ['voluntario'],
    },
    {
      name: 'mentoring program',
      designation: {
        targetType: 'program',
        targetKey: 'mentoria',
        designation: 'mentor',
      },
      roles: ['mentor'],
    },
    {
      name: 'extension project mentor',
      designation: {
        targetType: 'extension_project',
        targetId: 'project-1',
        designation: 'mentor',
      },
      roles: ['mentor'],
    },
    {
      name: 'university program manager',
      designation: {
        targetType: 'program',
        targetKey: 'universitario',
        designation: 'manager',
      },
      roles: ['gestor_universitario'],
    },
  ])('derives roles from $name', async ({ designation, roles }) => {
    repo.find.mockResolvedValue([
      { memberId: 'member-1', status: 'active', ...designation },
    ]);

    await service.syncMember('member-1');

    expect(membersRepo.save).toHaveBeenCalledWith(
      expect.objectContaining({
        roles: expect.arrayContaining(roles),
      }),
    );
  });

  it('does not derive mentor from another program', async () => {
    member.roles = ['membro', 'mentor'] as Member['roles'];
    repo.find.mockResolvedValue([
      {
        memberId: 'member-1',
        targetType: 'program',
        targetKey: 'outro',
        designation: 'mentor',
        status: 'active',
      },
    ]);

    await service.syncMember('member-1');

    expect(membersRepo.save).toHaveBeenCalledWith(
      expect.objectContaining({ roles: ['membro'] }),
    );
  });

  it('throws when synchronizing an unknown member', async () => {
    membersRepo.findOne.mockResolvedValue(null);

    await expect(service.syncMember('missing')).rejects.toThrow(
      NotFoundException,
    );
  });

  it('finds an active designation on any concrete target without null filters', async () => {
    repo.findOne.mockResolvedValue({ id: 'designation-1', status: 'active' });

    await expect(
      service.hasAnyDesignation('member-1', {
        targetType: 'directorate',
        designation: 'director',
      }),
    ).resolves.toBe(true);
    expect(repo.findOne).toHaveBeenCalledWith({
      where: {
        memberId: 'member-1',
        status: 'active',
        targetType: 'directorate',
        designation: 'director',
      },
    });
  });

  it('caches designation checks for 60 seconds', async () => {
    jest.useFakeTimers().setSystemTime(new Date('2026-10-30T12:00:00Z'));
    repo.findOne.mockResolvedValue({ id: 'designation-1', status: 'active' });
    const query = {
      targetType: 'directorate',
      targetId: 'directorate-1',
      designation: 'director',
    } as const;

    await expect(service.hasDesignation('member-1', query)).resolves.toBe(true);
    await expect(service.hasDesignation('member-1', query)).resolves.toBe(true);
    expect(repo.findOne).toHaveBeenCalledTimes(1);

    jest.advanceTimersByTime(60_001);
    await expect(service.hasDesignation('member-1', query)).resolves.toBe(true);
    expect(repo.findOne).toHaveBeenCalledTimes(2);
  });

  it('invalidates cached designation checks after a write', async () => {
    const query = {
      targetType: 'event',
      targetId: 'event-1',
      designation: 'organizer',
    } as const;
    repo.findOne
      .mockResolvedValueOnce({ id: 'existing', status: 'active' })
      .mockResolvedValueOnce(null)
      .mockResolvedValueOnce({ id: 'designation-1', status: 'active' });

    await service.hasDesignation('member-1', query);
    await service.grant(
      { memberId: 'member-1', ...query, appointedById: 'admin-1' },
      actor,
    );
    await service.hasDesignation('member-1', query);

    expect(repo.findOne).toHaveBeenCalledTimes(3);
  });

describe('DesignationsService — mentor profile synchronization', () => {
  const mentorInput = {
    memberId: 'member-1',
    targetType: 'program',
    targetKey: 'mentoria',
    designation: 'mentor',
    appointedById: 'admin-1',
  } as const;

  it('creates an active empty profile when confirming a mentor without one', async () => {
    repo.findOne.mockResolvedValue({ ...mentorInput, id: 'designation-1', status: 'pending' });
    repo.find.mockResolvedValue([{ ...mentorInput, status: 'active' }]);

    await service.confirm('designation-1', actor);

    expect(mentorProfileRepo.create).toHaveBeenCalledWith({
      memberId: 'member-1',
      areas: [],
      focus: null,
      active: true,
      approvedById: actor.actorId,
    });
    expect(mentorProfileRepo.save).toHaveBeenCalledWith(
      expect.objectContaining({ active: true, approvedById: actor.actorId }),
    );
  });

  it('deactivates the profile on revoke and preserves approvedById', async () => {
    repo.findOne.mockResolvedValue({ ...mentorInput, id: 'designation-1', status: 'active' });
    repo.find.mockResolvedValue([]);
    mentorProfileRepo.findOneBy.mockResolvedValue({
      id: 'profile-1',
      memberId: 'member-1',
      active: true,
      approvedById: 'original-admin',
    });

    await service.revoke('designation-1', actor);

    expect(mentorProfileRepo.save).toHaveBeenCalledWith(
      expect.objectContaining({ active: false, approvedById: 'original-admin' }),
    );
  });

  it('synchronizes the profile even when derived roles do not change', async () => {
    member.roles = ['membro'];
    repo.findOne.mockResolvedValue({ ...mentorInput, id: 'designation-1', status: 'active' });
    repo.find.mockResolvedValue([]);
    mentorProfileRepo.findOneBy.mockResolvedValue({
      id: 'profile-1',
      memberId: 'member-1',
      active: true,
      approvedById: 'original-admin',
    });

    await service.revoke('designation-1', actor);

    expect(membersRepo.save).not.toHaveBeenCalled();
    expect(mentorProfileRepo.save).toHaveBeenCalledWith(
      expect.objectContaining({ active: false }),
    );
  });

  it('does not activate the profile for an expired mentor designation', async () => {
    const validUntil = new Date(Date.now() - 60_000);
    repo.findOne.mockResolvedValue({ ...mentorInput, id: 'designation-1', status: 'pending', validUntil });
    repo.find.mockImplementation(({ where }) =>
      where.validUntil ? [] : [{ ...mentorInput, status: 'active', validUntil }],
    );

    await service.confirm('designation-1', actor);

    expect(repo.find).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({ validUntil: expect.anything() }),
      }),
    );
    expect(mentorProfileRepo.create).not.toHaveBeenCalled();
    expect(mentorProfileRepo.save).not.toHaveBeenCalled();
  });

  it('activates the profile for a mentor designation valid in the future', async () => {
    const validUntil = new Date(Date.now() + 60_000);
    repo.findOne.mockResolvedValue({ ...mentorInput, id: 'designation-1', status: 'pending', validUntil });
    repo.find.mockResolvedValue([{ ...mentorInput, status: 'active', validUntil }]);

    await service.confirm('designation-1', actor);

    expect(mentorProfileRepo.create).toHaveBeenCalledWith(
      expect.objectContaining({ active: true, approvedById: actor.actorId }),
    );
  });
});

});
