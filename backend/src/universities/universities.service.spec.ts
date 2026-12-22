import { BadRequestException, ConflictException, ForbiddenException, NotFoundException } from '@nestjs/common';
import { AuditAction } from '../audit/entities/audit-log.entity';
import { ManagedEventStatus } from '../events/entities/managed-event.entity';
import { UniversitiesService } from './universities.service';
import type { JwtPayload } from '../auth/jwt.strategy';

const actor = (roles: string[]): JwtPayload => ({
  sub: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
  githubId: '1',
  handle: 'ana',
  name: 'Ana',
  email: 'ana@example.test',
  avatarUrl: '',
  roles,
} as JwtPayload);

const managerActor = actor(['membro', 'gestor_universitario']);
const adminActor = actor(['admin']);
const memberActor = actor(['membro']);

function createServiceFixture() {
  const cityRepo = {
    create: jest.fn((value) => value),
    save: jest.fn((value) => Promise.resolve({ id: 'city-1', ...value })),
    findOneBy: jest.fn().mockResolvedValue({ id: 'city-1', name: 'Maringá', uf: 'PR', isActive: true }),
  };
  const institutionRepo = {
    create: jest.fn((value) => value),
    save: jest.fn((value) => Promise.resolve({ id: 'ies-1', ...value })),
    findOneBy: jest.fn().mockResolvedValue({ id: 'ies-1', type: 'instituicao_ensino', isActive: true }),
    findBy: jest.fn().mockResolvedValue([]),
  };
  const designationRepo: Record<string, jest.Mock> = {
    create: jest.fn((value) => value),
    save: jest.fn((value) => Promise.resolve({ id: 'application-1', ...value })),
    findOne: jest.fn().mockResolvedValue(null),
    find: jest.fn().mockResolvedValue([]),
    manager: {
      transaction: jest.fn((callback) => callback({
        getRepository: () => designationRepo,
      })),
    },
  };
  const memberRepo = { findBy: jest.fn().mockResolvedValue([]) };
  const designations = { hasDesignation: jest.fn().mockResolvedValue(true), invalidateCache: jest.fn() };
  const audit = { log: jest.fn().mockResolvedValue(undefined) };
  const eventRepo = {
    find: jest.fn().mockResolvedValue([]),
    findOneBy: jest.fn().mockResolvedValue(null),
    findBy: jest.fn().mockResolvedValue([]),
  };
  const activityLinkRepo = {
    create: jest.fn((value) => value),
    save: jest.fn((value) => Promise.resolve({ id: 'link-1', ...value })),
    findOneBy: jest.fn().mockResolvedValue(null),
    findAndCount: jest.fn().mockResolvedValue([[], 0]),
    remove: jest.fn().mockResolvedValue(undefined),
  };
  const communityRepo = {
    find: jest.fn().mockResolvedValue([]),
    findOneBy: jest.fn().mockResolvedValue({
      id: '11111111-1111-4111-8111-111111111111',
      slug: 'devparana',
      name: 'DevParaná',
      level: 'integrada',
      status: 'active',
    }),
    findBy: jest.fn().mockResolvedValue([]),
  };
  const service = new UniversitiesService(
    cityRepo as any,
    institutionRepo as any,
    designationRepo as any,
    memberRepo as any,
    designations as any,
    audit as any,
    eventRepo as any,
    activityLinkRepo as any,
    communityRepo as any,
  );
  return {
    service,
    cityRepo,
    institutionRepo,
    designationRepo,
    memberRepo,
    designations,
    audit,
    eventRepo,
    activityLinkRepo,
    communityRepo,
  };
}

describe('UniversitiesService — cities and institutions', () => {
  let service: UniversitiesService;
  let cityRepo: Record<string, jest.Mock>;
  let institutionRepo: Record<string, jest.Mock>;
  let designationRepo: Record<string, jest.Mock>;
  let memberRepo: Record<string, jest.Mock>;
  let designations: Record<string, jest.Mock>;
  let audit: Record<string, jest.Mock>;

  beforeEach(() => {
    ({ service, cityRepo, institutionRepo, designationRepo, memberRepo, designations, audit } = createServiceFixture());
  });

  it('rejects a member without the university manager designation', async () => {
    designations.hasDesignation.mockResolvedValue(false);
    await expect(service.createCity({ name: 'Maringá', uf: 'PR' }, memberActor))
      .rejects.toThrow(ForbiddenException);
    expect(cityRepo.save).not.toHaveBeenCalled();
  });

  it('normalizes city fields before saving', async () => {
    const city = await service.createCity({ name: '  Maringá  ', uf: 'pr' }, adminActor);
    expect(city).toMatchObject({ name: 'Maringá', uf: 'PR', isActive: true });
    expect(audit.log).toHaveBeenCalledWith(expect.objectContaining({ action: 'university.city_created' }));
  });

  it('creates an IES linked to an active city', async () => {
    const institution = await service.createInstitution({
      name: 'IES Exemplo',
      cityId: 'city-1',
      website: 'https://ies.example.test',
      contactEmail: 'contato@ies.example.test',
    }, managerActor);

    expect(institution).toMatchObject({
      id: 'ies-1',
      type: 'instituicao_ensino',
      cityId: 'city-1',
      registeredById: managerActor.sub,
    });
    expect(audit.log).toHaveBeenCalledWith(expect.objectContaining({ action: 'university.institution_created' }));
  });

  it('rejects an institution when the city does not exist or is inactive', async () => {
    cityRepo.findOneBy.mockResolvedValue(null);
    await expect(service.createInstitution({ name: 'IES Exemplo', cityId: 'missing' }, managerActor))
      .rejects.toThrow(NotFoundException);
    expect(institutionRepo.save).not.toHaveBeenCalled();
  });

  it('updates a city with normalized UF', async () => {
    const updated = await service.updateCity('city-1', { uf: 'sp' }, managerActor);
    expect(updated.uf).toBe('SP');
    expect(audit.log).toHaveBeenCalledWith(expect.objectContaining({ action: 'university.city_updated' }));
  });

  it('updates only entities with the IES type', async () => {
    await service.updateInstitution('ies-1', { name: 'IES Atualizada' }, managerActor);

    expect(institutionRepo.findOneBy).toHaveBeenCalledWith({ id: 'ies-1', type: 'instituicao_ensino' });

    institutionRepo.findOneBy.mockResolvedValue(null);
    await expect(service.updateInstitution('entity-1', { name: 'Não é IES' }, managerActor))
      .rejects.toThrow(NotFoundException);
    expect(institutionRepo.save).toHaveBeenCalledTimes(1);
  });

  it('preserves an unchanged historical city when reactivating an IES', async () => {
    institutionRepo.findOneBy.mockResolvedValue({
      id: 'ies-1',
      type: 'instituicao_ensino',
      cityId: 'city-inactive',
      isActive: false,
    });
    cityRepo.findOneBy.mockResolvedValue(null);

    await expect(service.updateInstitution('ies-1', {
      cityId: 'city-inactive',
      isActive: true,
    }, managerActor)).resolves.toMatchObject({ cityId: 'city-inactive', isActive: true });
    expect(cityRepo.findOneBy).not.toHaveBeenCalled();
  });

  it('rejects changing an IES to an inactive city', async () => {
    institutionRepo.findOneBy.mockResolvedValue({
      id: 'ies-1',
      type: 'instituicao_ensino',
      cityId: 'city-active',
      isActive: true,
    });
    cityRepo.findOneBy.mockResolvedValue(null);

    await expect(service.updateInstitution('ies-1', { cityId: 'city-inactive' }, managerActor))
      .rejects.toThrow(NotFoundException);
    expect(institutionRepo.save).not.toHaveBeenCalled();
  });
});

describe('UniversitiesService — ambassador applications', () => {
  let service: UniversitiesService;
  let cityRepo: Record<string, jest.Mock>;
  let institutionRepo: Record<string, jest.Mock>;
  let designationRepo: Record<string, jest.Mock>;
  let memberRepo: Record<string, jest.Mock>;
  let designations: Record<string, jest.Mock>;
  let audit: Record<string, jest.Mock>;

  beforeEach(() => {
    ({ service, cityRepo, institutionRepo, designationRepo, memberRepo, designations, audit } = createServiceFixture());
  });

  it('creates a pending application and rejects duplicates', async () => {
    designations.hasDesignation.mockResolvedValue(false);
    const pending = await service.applyAmbassador('ies-1', { applicationNotes: 'Quero contribuir' }, memberActor);
    expect(pending).toMatchObject({
      status: 'pending',
      targetType: 'ies',
      targetId: 'ies-1',
      designation: 'ambassador',
    });

    designationRepo.findOne.mockResolvedValue(pending);
    await expect(service.applyAmbassador('ies-1', { applicationNotes: 'Outra candidatura' }, memberActor))
      .rejects.toThrow(ConflictException);
  });

  it('allows only admin to confirm an application', async () => {
    const pending = {
      id: 'application-1',
      memberId: memberActor.sub,
      targetType: 'ies',
      targetId: 'ies-1',
      designation: 'ambassador',
      status: 'pending',
    };
    designationRepo.findOneBy = jest.fn().mockResolvedValue(pending);

    await expect(service.confirmApplication('application-1', {}, managerActor))
      .rejects.toThrow(ForbiddenException);

    const confirmed = await service.confirmApplication('application-1', { validUntil: '2027-11-09' }, adminActor);
    expect(confirmed).toMatchObject({
      status: 'active',
      confirmedById: adminActor.sub,
      validUntil: new Date('2027-11-09'),
    });
    expect(designations.invalidateCache).toHaveBeenCalledTimes(1);
  });

  it('lets the manager reject a pending application', async () => {
    designationRepo.findOneBy = jest.fn().mockResolvedValue({
      id: 'application-1',
      memberId: memberActor.sub,
      targetType: 'ies',
      targetId: 'ies-1',
      designation: 'ambassador',
      status: 'pending',
    });

    const rejected = await service.rejectApplication('application-1', managerActor);
    expect(rejected).toMatchObject({ status: 'removed', endedAt: expect.any(Date) });
    expect(designations.invalidateCache).toHaveBeenCalledTimes(1);
  });
});

describe('UniversitiesService — activity options and links', () => {
  const iesId = '11111111-1111-4111-8111-111111111111';
  const communityId = '22222222-2222-4222-8222-222222222222';
  const eventId = '33333333-3333-4333-8333-333333333333';
  const linkId = '44444444-4444-4444-8444-444444444444';

  let service: UniversitiesService;
  let institutionRepo: Record<string, jest.Mock>;
  let designations: Record<string, jest.Mock>;
  let audit: Record<string, jest.Mock>;
  let eventRepo: Record<string, jest.Mock>;
  let activityLinkRepo: Record<string, jest.Mock>;
  let communityRepo: Record<string, jest.Mock>;

  beforeEach(() => {
    ({
      service,
      institutionRepo,
      designations,
      audit,
      eventRepo,
      activityLinkRepo,
      communityRepo,
    } = createServiceFixture());
  });

  describe('getActivityOptions', () => {
    it('allows admin and manager, rejecting common members with 403', async () => {
      designations.hasDesignation.mockResolvedValue(false);
      await expect(service.getActivityOptions(memberActor)).rejects.toThrow(ForbiddenException);

      await expect(service.getActivityOptions(adminActor)).resolves.toEqual({
        communities: [],
        internalEvents: [],
      });

      designations.hasDesignation.mockResolvedValue(true);
      await expect(service.getActivityOptions(managerActor)).resolves.toEqual({
        communities: [],
        internalEvents: [],
      });
    });

    it('returns only active communities and draft/published/completed internal events without private fields', async () => {
      communityRepo.find.mockResolvedValue([
        {
          id: communityId,
          slug: 'devparana',
          name: 'DevParaná',
          level: 'integrada',
          status: 'active',
          description: 'privado',
          sealNotes: 'notas internas',
        },
      ]);
      eventRepo.find.mockResolvedValue([
        {
          id: eventId,
          slug: 'oficina-git',
          title: 'Oficina Git',
          startAt: new Date('2026-11-10T18:00:00Z'),
          status: ManagedEventStatus.DRAFT,
          location: 'Maringá',
          institutionId: iesId,
          createdByMemberId: 'member-private',
          communityProjectKey: 'devparana',
        },
      ]);

      const result = await service.getActivityOptions(managerActor);

      expect(communityRepo.find).toHaveBeenCalledWith({
        where: { status: 'active' },
        order: { name: 'ASC' },
      });
      const eventFindArg = eventRepo.find.mock.calls[0][0];
      expect(eventFindArg.where.status.value).toEqual([
        ManagedEventStatus.DRAFT,
        ManagedEventStatus.PUBLISHED,
        ManagedEventStatus.COMPLETED,
      ]);
      expect(result.communities).toEqual([
        { id: communityId, slug: 'devparana', name: 'DevParaná', level: 'integrada' },
      ]);
      expect(result.internalEvents).toEqual([
        {
          id: eventId,
          slug: 'oficina-git',
          title: 'Oficina Git',
          startAt: new Date('2026-11-10T18:00:00Z'),
          status: ManagedEventStatus.DRAFT,
          location: 'Maringá',
          institutionId: iesId,
        },
      ]);
    });
  });

  describe('listActivityLinks', () => {
    it('rejects members without manager designation or admin role', async () => {
      designations.hasDesignation.mockResolvedValue(false);
      await expect(service.listActivityLinks({}, memberActor)).rejects.toThrow(ForbiddenException);
      expect(activityLinkRepo.findAndCount).not.toHaveBeenCalled();
    });

    it('applies filters, pagination, and batch-enriches institution, community, and internalEvent without N+1', async () => {
      const link1 = {
        id: linkId,
        institutionId: iesId,
        communityId,
        sourceKey: 'internal:codaqui',
        eventId,
        relationType: 'host',
        createdById: adminActor.sub,
      };
      const link2 = {
        id: '55555555-5555-4555-8555-555555555555',
        institutionId: iesId,
        communityId,
        sourceKey: 'meetup:devparana',
        eventId: '226163759',
        relationType: 'partner',
        createdById: adminActor.sub,
      };
      activityLinkRepo.findAndCount.mockResolvedValue([[link1, link2], 27]);
      institutionRepo.findBy.mockResolvedValue([
        { id: iesId, slug: 'uem', name: 'UEM', contactEmail: 'privado@uem.test' },
      ]);
      communityRepo.findBy.mockResolvedValue([
        { id: communityId, slug: 'devparana', name: 'DevParaná', level: 'integrada' },
      ]);
      eventRepo.findBy.mockResolvedValue([
        {
          id: eventId,
          slug: 'oficina-git',
          title: 'Oficina Git',
          startAt: new Date('2026-11-10T18:00:00Z'),
          status: ManagedEventStatus.PUBLISHED,
          location: 'Campus',
          institutionId: iesId,
        },
      ]);

      const result = await service.listActivityLinks(
        { page: 2, limit: 10, institutionId: iesId, communityId, sourceKey: 'internal:codaqui' },
        managerActor,
      );

      expect(activityLinkRepo.findAndCount).toHaveBeenCalledWith({
        where: { institutionId: iesId, communityId, sourceKey: 'internal:codaqui' },
        order: { createdAt: 'DESC' },
        skip: 10,
        take: 10,
      });
      expect(institutionRepo.findBy).toHaveBeenCalledTimes(1);
      expect(communityRepo.findBy).toHaveBeenCalledTimes(1);
      expect(eventRepo.findBy).toHaveBeenCalledTimes(1);
      expect(result).toMatchObject({
        total: 27,
        page: 2,
        totalPages: 3,
        limit: 10,
      });
      expect(result.data[0]).toMatchObject({
        id: linkId,
        institution: { id: iesId, slug: 'uem', name: 'UEM' },
        community: { id: communityId, slug: 'devparana', name: 'DevParaná', level: 'integrada' },
        internalEvent: {
          id: eventId,
          slug: 'oficina-git',
          title: 'Oficina Git',
          status: ManagedEventStatus.PUBLISHED,
          location: 'Campus',
        },
      });
      expect(result.data[1]).toMatchObject({
        id: link2.id,
        institution: { id: iesId, slug: 'uem', name: 'UEM' },
        community: { id: communityId, slug: 'devparana', name: 'DevParaná', level: 'integrada' },
        internalEvent: null,
      });
    });

    it('resolves internalEvent for a link stored with an uppercase internal UUID', async () => {
      const mixedEventId = '33333333-3333-4333-8333-3333333333AB';
      const lowerEventId = mixedEventId.toLowerCase();
      activityLinkRepo.findAndCount.mockResolvedValue([
        [
          {
            id: linkId,
            institutionId: iesId,
            communityId,
            sourceKey: 'internal:codaqui',
            eventId: mixedEventId,
            relationType: 'host',
            createdById: adminActor.sub,
          },
        ],
        1,
      ]);
      eventRepo.findBy.mockResolvedValue([
        {
          id: lowerEventId,
          slug: 'oficina-git',
          title: 'Oficina Git',
          startAt: new Date('2026-11-10T18:00:00Z'),
          status: ManagedEventStatus.PUBLISHED,
          location: 'Campus',
          institutionId: iesId,
        },
      ]);

      const result = await service.listActivityLinks({}, managerActor);

      const findByArg = eventRepo.findBy.mock.calls[0][0];
      expect(findByArg.id.value).toEqual([lowerEventId]);
      expect(result.data[0].internalEvent).toMatchObject({
        id: lowerEventId,
        slug: 'oficina-git',
        title: 'Oficina Git',
      });
    });
  });

  describe('createActivityLink', () => {
    it('normalizes internal:codaqui eventId to lowercase before validation, duplicate lookup, save, and audit', async () => {
      const lowerEventId = '33333333-3333-4333-8333-3333333333ab';
      const upperEventId = '  33333333-3333-4333-8333-3333333333AB  ';
      eventRepo.findOneBy.mockResolvedValue({ id: lowerEventId, status: ManagedEventStatus.PUBLISHED });

      const created = await service.createActivityLink({
        institutionId: iesId,
        communityId,
        sourceKey: 'internal:codaqui',
        eventId: upperEventId,
        relationType: 'host',
      }, managerActor);

      expect(eventRepo.findOneBy).toHaveBeenCalledWith({ id: lowerEventId });
      expect(activityLinkRepo.findOneBy).toHaveBeenCalledWith({
        institutionId: iesId,
        sourceKey: 'internal:codaqui',
        eventId: lowerEventId,
        relationType: 'host',
      });
      expect(created.eventId).toBe(lowerEventId);
      expect(audit.log).toHaveBeenCalledWith(expect.objectContaining({
        action: AuditAction.UNIVERSITY_ACTIVITY_LINK_CREATED,
        details: { after: expect.objectContaining({ eventId: lowerEventId }) },
      }));
    });

    it('returns 409 for a mixed-case duplicate internal:codaqui eventId', async () => {
      const lowerEventId = '33333333-3333-4333-8333-3333333333ab';
      eventRepo.findOneBy.mockResolvedValue({ id: lowerEventId, status: ManagedEventStatus.PUBLISHED });
      activityLinkRepo.findOneBy.mockResolvedValue({ id: linkId, eventId: lowerEventId });

      await expect(service.createActivityLink({
        institutionId: iesId,
        communityId,
        sourceKey: 'internal:codaqui',
        eventId: '33333333-3333-4333-8333-3333333333Ab',
        relationType: 'host',
      }, managerActor)).rejects.toThrow(ConflictException);

      expect(activityLinkRepo.findOneBy).toHaveBeenCalledWith({
        institutionId: iesId,
        sourceKey: 'internal:codaqui',
        eventId: lowerEventId,
        relationType: 'host',
      });
      expect(activityLinkRepo.save).not.toHaveBeenCalled();
    });

    it('creates a valid external link and logs audit', async () => {
      const created = await service.createActivityLink({
        institutionId: iesId,
        communityId,
        sourceKey: 'meetup:devparana',
        eventId: '  226163759  ',
        relationType: 'partner',
      }, managerActor);

      expect(created).toMatchObject({
        institutionId: iesId,
        communityId,
        sourceKey: 'meetup:devparana',
        eventId: '226163759',
        relationType: 'partner',
        createdById: managerActor.sub,
      });
      expect(eventRepo.findOneBy).not.toHaveBeenCalled();
      expect(audit.log).toHaveBeenCalledWith(expect.objectContaining({
        action: AuditAction.UNIVERSITY_ACTIVITY_LINK_CREATED,
        actorId: managerActor.sub,
        targetId: 'link-1',
        details: { after: expect.objectContaining({ eventId: '226163759' }) },
      }));
    });

    it.each([
      ManagedEventStatus.DRAFT,
      ManagedEventStatus.PUBLISHED,
      ManagedEventStatus.COMPLETED,
    ])('creates a valid internal link when internal event status is %s', async (status) => {
      eventRepo.findOneBy.mockResolvedValue({ id: eventId, status });

      const created = await service.createActivityLink({
        institutionId: iesId,
        communityId,
        sourceKey: 'internal:codaqui',
        eventId,
        relationType: 'host',
      }, adminActor);

      expect(eventRepo.findOneBy).toHaveBeenCalledWith({ id: eventId });
      expect(created).toMatchObject({
        sourceKey: 'internal:codaqui',
        eventId,
        relationType: 'host',
      });
      expect(audit.log).toHaveBeenCalledWith(expect.objectContaining({
        action: AuditAction.UNIVERSITY_ACTIVITY_LINK_CREATED,
      }));
    });

    it('rejects 403 without permission', async () => {
      designations.hasDesignation.mockResolvedValue(false);
      await expect(service.createActivityLink({
        institutionId: iesId,
        communityId,
        sourceKey: 'meetup:devparana',
        eventId: '226163759',
        relationType: 'partner',
      }, memberActor)).rejects.toThrow(ForbiddenException);
      expect(activityLinkRepo.save).not.toHaveBeenCalled();
    });

    it('rejects 404 when IES is inactive or not instituicao_ensino', async () => {
      institutionRepo.findOneBy.mockResolvedValue(null);
      await expect(service.createActivityLink({
        institutionId: iesId,
        communityId,
        sourceKey: 'meetup:devparana',
        eventId: '226163759',
        relationType: 'partner',
      }, managerActor)).rejects.toThrow(NotFoundException);

      institutionRepo.findOneBy.mockResolvedValue({ id: iesId, type: 'empresa', isActive: true });
      await expect(service.createActivityLink({
        institutionId: iesId,
        communityId,
        sourceKey: 'meetup:devparana',
        eventId: '226163759',
        relationType: 'partner',
      }, managerActor)).rejects.toThrow(NotFoundException);
    });

    it('rejects 404 when community is not active', async () => {
      communityRepo.findOneBy.mockResolvedValue(null);
      await expect(service.createActivityLink({
        institutionId: iesId,
        communityId,
        sourceKey: 'meetup:devparana',
        eventId: '226163759',
        relationType: 'partner',
      }, managerActor)).rejects.toThrow(NotFoundException);
      expect(communityRepo.findOneBy).toHaveBeenCalledWith({ id: communityId, status: 'active' });
    });

    it('rejects 400 for internal:codaqui with non-UUID eventId', async () => {
      await expect(service.createActivityLink({
        institutionId: iesId,
        communityId,
        sourceKey: 'internal:codaqui',
        eventId: '226163759',
        relationType: 'host',
      }, managerActor)).rejects.toThrow(BadRequestException);
      expect(eventRepo.findOneBy).not.toHaveBeenCalled();
    });

    it('rejects 404 when internal event does not exist', async () => {
      eventRepo.findOneBy.mockResolvedValue(null);
      await expect(service.createActivityLink({
        institutionId: iesId,
        communityId,
        sourceKey: 'internal:codaqui',
        eventId,
        relationType: 'host',
      }, managerActor)).rejects.toThrow(NotFoundException);
    });

    it('rejects 400 when internal event is canceled', async () => {
      eventRepo.findOneBy.mockResolvedValue({ id: eventId, status: ManagedEventStatus.CANCELED });
      await expect(service.createActivityLink({
        institutionId: iesId,
        communityId,
        sourceKey: 'internal:codaqui',
        eventId,
        relationType: 'host',
      }, managerActor)).rejects.toThrow(BadRequestException);
    });

    it('rejects 409 on duplicate detected by prior query or PG 23505', async () => {
      activityLinkRepo.findOneBy.mockResolvedValue({ id: linkId });
      await expect(service.createActivityLink({
        institutionId: iesId,
        communityId,
        sourceKey: 'meetup:devparana',
        eventId: '226163759',
        relationType: 'partner',
      }, managerActor)).rejects.toThrow(ConflictException);

      activityLinkRepo.findOneBy.mockResolvedValue(null);
      activityLinkRepo.save.mockRejectedValue({ code: '23505' });
      await expect(service.createActivityLink({
        institutionId: iesId,
        communityId,
        sourceKey: 'meetup:devparana',
        eventId: '226163759',
        relationType: 'partner',
      }, managerActor)).rejects.toThrow(ConflictException);
    });
  });

  describe('removeActivityLink', () => {
    it('removes an existing link and logs audit with before snapshot', async () => {
      const existing = {
        id: linkId,
        institutionId: iesId,
        communityId,
        sourceKey: 'meetup:devparana',
        eventId: '226163759',
        relationType: 'partner',
      };
      activityLinkRepo.findOneBy.mockResolvedValue(existing);

      await service.removeActivityLink(linkId, managerActor);

      expect(activityLinkRepo.remove).toHaveBeenCalledWith(existing);
      expect(audit.log).toHaveBeenCalledWith(expect.objectContaining({
        action: AuditAction.UNIVERSITY_ACTIVITY_LINK_REMOVED,
        actorId: managerActor.sub,
        targetId: linkId,
        details: { before: existing },
      }));
    });

    it('rejects 404 when link does not exist and 403 without permission', async () => {
      activityLinkRepo.findOneBy.mockResolvedValue(null);
      await expect(service.removeActivityLink(linkId, managerActor)).rejects.toThrow(NotFoundException);

      designations.hasDesignation.mockResolvedValue(false);
      await expect(service.removeActivityLink(linkId, memberActor)).rejects.toThrow(ForbiddenException);
    });
  });
});
