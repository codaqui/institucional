import { ManagedEventStatus } from '../events/entities/managed-event.entity';
import { UniversitiesService } from './universities.service';
import type { JwtPayload } from '../auth/jwt.strategy';

const manager = { sub: 'manager-1', roles: ['gestor_universitario'] } as JwtPayload;

function createPublicServiceFixture(overrides: {
  cities?: unknown[];
  institutions?: unknown[];
  designations?: unknown[];
  members?: unknown[];
  events?: unknown[];
  activityLinks?: unknown[];
  communities?: unknown[];
} = {}) {
  const cityRepo = { find: jest.fn().mockResolvedValue(overrides.cities ?? []) };
  const institutionRepo = { find: jest.fn().mockResolvedValue(overrides.institutions ?? []) };
  const designationRepo = { find: jest.fn().mockResolvedValue(overrides.designations ?? []) };
  const memberRepo = { findBy: jest.fn().mockResolvedValue(overrides.members ?? []) };
  const designations = { hasDesignation: jest.fn().mockResolvedValue(true) };
  const audit = { log: jest.fn() };
  const eventRepo = { find: jest.fn().mockResolvedValue(overrides.events ?? []) };
  const activityLinkRepo = { find: jest.fn().mockResolvedValue(overrides.activityLinks ?? []) };
  const communityRepo = { find: jest.fn().mockResolvedValue(overrides.communities ?? []) };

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

describe('UniversitiesService — public snapshot', () => {
  it('projects only public city, IES, ambassador and event fields', async () => {
    const city = { id: 'city-1', name: 'Maringá', uf: 'PR', isActive: true };
    const ies = {
      id: 'ies-1',
      slug: 'ies-exemplo',
      name: 'IES Exemplo',
      type: 'instituicao_ensino',
      website: 'https://ies.example.test',
      cityId: 'city-1',
      isActive: true,
    };
    const member = {
      id: 'member-1',
      name: 'Ana',
      githubHandle: 'ana',
      avatarUrl: 'avatar',
      email: 'ana@example.test',
    };
    const designation = {
      id: 'application-1',
      memberId: member.id,
      targetType: 'ies',
      targetId: ies.id,
      designation: 'ambassador',
      status: 'active',
      applicationNotes: 'motivação privada',
      validUntil: null,
    };
    const event = {
      id: 'event-1',
      slug: 'evento-ies',
      title: 'Evento IES',
      startAt: new Date('2026-11-10T18:00:00Z'),
      status: ManagedEventStatus.PUBLISHED,
      location: 'Maringá',
      institutionId: ies.id,
      communityProjectKey: 'codaqui',
    };
    const { service } = createPublicServiceFixture({
      cities: [city],
      institutions: [ies],
      designations: [designation],
      members: [member],
      events: [event],
    });

    const payload = await service.getPublic();
    expect(payload.cities).toEqual([city]);
    expect(payload.institutions[0].ambassador).toEqual({
      githubHandle: 'ana',
      name: 'Ana',
      avatarUrl: 'avatar',
      validUntil: null,
    });
    expect(payload.institutions[0]).not.toHaveProperty('applicationNotes');
    expect(payload.institutions[0]).not.toHaveProperty('contactEmail');
    expect(payload.institutions[0]).not.toHaveProperty('isActive');
    expect(payload.institutions[0]).not.toHaveProperty('cityId');
    expect(payload).not.toHaveProperty('applications');
    expect(payload.events).toEqual([{
      id: event.id,
      slug: event.slug,
      title: event.title,
      startAt: event.startAt,
      status: event.status,
      location: event.location,
      institutionId: ies.id,
      community: null,
      relationType: 'partner',
    }]);
    expect(payload.activityLinks).toEqual([]);
  });

  it('includes published and completed internal links with active community and enriches events without duplication', async () => {
    const ies = {
      id: 'ies-1',
      slug: 'uem',
      name: 'UEM',
      type: 'instituicao_ensino',
      website: 'https://uem.example.test',
      cityId: 'city-1',
      isActive: true,
    };
    const community = {
      id: 'comm-1',
      slug: 'devparana',
      name: 'DevParaná',
      status: 'active',
    };
    const publishedEvent = {
      id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
      slug: 'evento-publicado',
      title: 'Evento Publicado',
      startAt: new Date('2026-11-10T18:00:00Z'),
      status: ManagedEventStatus.PUBLISHED,
      location: 'Maringá',
      institutionId: ies.id,
      communityProjectKey: 'codaqui',
      createdByMemberId: 'private-member',
    };
    const completedEvent = {
      id: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',
      slug: 'evento-concluido',
      title: 'Evento Concluído',
      startAt: new Date('2026-10-05T18:00:00Z'),
      status: ManagedEventStatus.COMPLETED,
      location: 'Campus',
      institutionId: ies.id,
      communityProjectKey: 'codaqui',
    };
    const unlinkedColumnEvent = {
      id: 'cccccccc-cccc-4ccc-8ccc-cccccccccccc',
      slug: 'evento-sem-ies-legada',
      title: 'Evento Via ActivityLink',
      startAt: new Date('2026-12-01T18:00:00Z'),
      status: ManagedEventStatus.PUBLISHED,
      location: 'Online',
      institutionId: null,
      communityProjectKey: 'devparana',
    };
    const publishedLink = {
      id: 'link-1',
      institutionId: ies.id,
      communityId: community.id,
      sourceKey: 'internal:codaqui',
      eventId: publishedEvent.id.toUpperCase(),
      relationType: 'host',
      createdById: 'actor-private',
      createdAt: new Date('2026-10-01T10:00:00Z'),
    };
    const completedLink = {
      id: 'link-2',
      institutionId: ies.id,
      communityId: community.id,
      sourceKey: 'internal:codaqui',
      eventId: completedEvent.id,
      relationType: 'sponsor',
      createdById: 'actor-private',
      createdAt: new Date('2026-10-02T10:00:00Z'),
    };
    const unlinkedColumnLink = {
      id: 'link-3',
      institutionId: ies.id,
      communityId: null,
      sourceKey: 'internal:codaqui',
      eventId: unlinkedColumnEvent.id,
      relationType: 'partner',
      createdById: 'actor-private',
      createdAt: new Date('2026-10-03T10:00:00Z'),
    };

    const { service, activityLinkRepo, communityRepo, eventRepo } = createPublicServiceFixture({
      institutions: [ies],
      communities: [community],
      events: [completedEvent, publishedEvent, unlinkedColumnEvent],
      activityLinks: [publishedLink, completedLink, unlinkedColumnLink],
    });

    const payload = await service.getPublic();

    expect(activityLinkRepo.find).toHaveBeenCalledWith({
      order: { createdAt: 'ASC', id: 'ASC' },
    });
    expect(communityRepo.find).toHaveBeenCalledWith({
      where: { status: 'active' },
    });
    const eventQuery = eventRepo.find.mock.calls[0][0];
    expect(eventQuery.where.status.value).toEqual([
      ManagedEventStatus.PUBLISHED,
      ManagedEventStatus.COMPLETED,
    ]);
    expect(eventQuery.where).not.toHaveProperty('institutionId');
    expect(eventQuery.order).toEqual({ startAt: 'ASC' });

    expect(payload.activityLinks).toEqual([
      {
        id: 'link-1',
        institutionId: ies.id,
        community: { slug: 'devparana', name: 'DevParaná' },
        sourceKey: 'internal:codaqui',
        eventId: publishedEvent.id.toUpperCase(),
        relationType: 'host',
        event: {
          id: publishedEvent.id,
          slug: publishedEvent.slug,
          title: publishedEvent.title,
          startAt: publishedEvent.startAt,
          status: ManagedEventStatus.PUBLISHED,
          location: publishedEvent.location,
        },
      },
      {
        id: 'link-2',
        institutionId: ies.id,
        community: { slug: 'devparana', name: 'DevParaná' },
        sourceKey: 'internal:codaqui',
        eventId: completedEvent.id,
        relationType: 'sponsor',
        event: {
          id: completedEvent.id,
          slug: completedEvent.slug,
          title: completedEvent.title,
          startAt: completedEvent.startAt,
          status: ManagedEventStatus.COMPLETED,
          location: completedEvent.location,
        },
      },
      {
        id: 'link-3',
        institutionId: ies.id,
        community: null,
        sourceKey: 'internal:codaqui',
        eventId: unlinkedColumnEvent.id,
        relationType: 'partner',
        event: {
          id: unlinkedColumnEvent.id,
          slug: unlinkedColumnEvent.slug,
          title: unlinkedColumnEvent.title,
          startAt: unlinkedColumnEvent.startAt,
          status: ManagedEventStatus.PUBLISHED,
          location: unlinkedColumnEvent.location,
        },
      },
    ]);
    expect(payload.events).toEqual([
      {
        id: completedEvent.id,
        slug: completedEvent.slug,
        title: completedEvent.title,
        startAt: completedEvent.startAt,
        status: ManagedEventStatus.COMPLETED,
        location: completedEvent.location,
        institutionId: ies.id,
        community: { slug: 'devparana', name: 'DevParaná' },
        relationType: 'sponsor',
      },
      {
        id: publishedEvent.id,
        slug: publishedEvent.slug,
        title: publishedEvent.title,
        startAt: publishedEvent.startAt,
        status: ManagedEventStatus.PUBLISHED,
        location: publishedEvent.location,
        institutionId: ies.id,
        community: { slug: 'devparana', name: 'DevParaná' },
        relationType: 'host',
      },
    ]);
    expect(payload.activityLinks[0]).not.toHaveProperty('createdById');
    expect(payload.activityLinks[0].event).not.toHaveProperty('institutionId');
  });

  it('omits draft/canceled internal events and links belonging to inactive IES', async () => {
    const activeIes = {
      id: 'ies-active',
      slug: 'uem',
      name: 'UEM',
      type: 'instituicao_ensino',
      website: null,
      cityId: null,
      isActive: true,
    };
    const inactiveIes = {
      id: 'ies-inactive',
      slug: 'inativa',
      name: 'IES Inativa',
      type: 'instituicao_ensino',
      website: null,
      cityId: null,
      isActive: false,
    };
    const community = {
      id: 'comm-1',
      slug: 'devparana',
      name: 'DevParaná',
      status: 'active',
    };
    const draftEvent = {
      id: 'evt-draft',
      slug: 'rascunho',
      title: 'Rascunho',
      startAt: new Date('2026-11-10T18:00:00Z'),
      status: ManagedEventStatus.DRAFT,
      location: 'Maringá',
      institutionId: activeIes.id,
      communityProjectKey: 'devparana',
    };
    const canceledEvent = {
      id: 'evt-canceled',
      slug: 'cancelado',
      title: 'Cancelado',
      startAt: new Date('2026-11-11T18:00:00Z'),
      status: ManagedEventStatus.CANCELED,
      location: 'Maringá',
      institutionId: activeIes.id,
      communityProjectKey: 'devparana',
    };
    const inactiveIesEvent = {
      id: 'evt-inactive-ies',
      slug: 'ies-inativa',
      title: 'Evento IES Inativa',
      startAt: new Date('2026-11-12T18:00:00Z'),
      status: ManagedEventStatus.PUBLISHED,
      location: 'Maringá',
      institutionId: inactiveIes.id,
      communityProjectKey: 'devparana',
    };

    const { service } = createPublicServiceFixture({
      institutions: [activeIes, inactiveIes],
      communities: [community],
      events: [draftEvent, canceledEvent, inactiveIesEvent],
      activityLinks: [
        {
          id: 'link-draft',
          institutionId: activeIes.id,
          communityId: community.id,
          sourceKey: 'internal:codaqui',
          eventId: draftEvent.id,
          relationType: 'host',
        },
        {
          id: 'link-canceled',
          institutionId: activeIes.id,
          communityId: community.id,
          sourceKey: 'internal:codaqui',
          eventId: canceledEvent.id,
          relationType: 'partner',
        },
        {
          id: 'link-inactive-ies',
          institutionId: inactiveIes.id,
          communityId: community.id,
          sourceKey: 'internal:codaqui',
          eventId: inactiveIesEvent.id,
          relationType: 'partner',
        },
        {
          id: 'link-ext-inactive-ies',
          institutionId: inactiveIes.id,
          communityId: community.id,
          sourceKey: 'meetup:devparana',
          eventId: '99999',
          relationType: 'partner',
        },
      ],
    });

    const payload = await service.getPublic();
    expect(payload.activityLinks).toEqual([]);
    expect(payload.events).toEqual([]);
  });

  it('keeps multiple explicit relations in activityLinks while picking the oldest link for events without duplication', async () => {
    const ies = {
      id: 'ies-1',
      slug: 'uem',
      name: 'UEM',
      type: 'instituicao_ensino',
      website: null,
      cityId: null,
      isActive: true,
    };
    const commA = { id: 'comm-a', slug: 'devparana', name: 'DevParaná', status: 'active' };
    const commB = { id: 'comm-b', slug: 'tisocial', name: 'TI Social', status: 'active' };
    const event = {
      id: 'evt-multi',
      slug: 'evento-multi',
      title: 'Evento Multi',
      startAt: new Date('2026-11-10T18:00:00Z'),
      status: ManagedEventStatus.PUBLISHED,
      location: 'Auditório',
      institutionId: ies.id,
      communityProjectKey: 'codaqui',
    };
    const oldestLink = {
      id: 'link-a',
      institutionId: ies.id,
      communityId: commA.id,
      sourceKey: 'internal:codaqui',
      eventId: event.id,
      relationType: 'host',
      createdAt: new Date('2026-10-01T10:00:00Z'),
    };
    const newerLink = {
      id: 'link-b',
      institutionId: ies.id,
      communityId: commB.id,
      sourceKey: 'internal:codaqui',
      eventId: event.id,
      relationType: 'partner',
      createdAt: new Date('2026-10-02T10:00:00Z'),
    };

    const { service } = createPublicServiceFixture({
      institutions: [ies],
      communities: [commA, commB],
      events: [event],
      activityLinks: [oldestLink, newerLink],
    });

    const payload = await service.getPublic();
    expect(payload.activityLinks).toHaveLength(2);
    expect(payload.activityLinks.map((item) => ({
      id: item.id,
      community: item.community,
      relationType: item.relationType,
    }))).toEqual([
      { id: 'link-a', community: { slug: 'devparana', name: 'DevParaná' }, relationType: 'host' },
      { id: 'link-b', community: { slug: 'tisocial', name: 'TI Social' }, relationType: 'partner' },
    ]);
    expect(payload.events).toEqual([
      {
        id: event.id,
        slug: event.slug,
        title: event.title,
        startAt: event.startAt,
        status: ManagedEventStatus.PUBLISHED,
        location: event.location,
        institutionId: ies.id,
        community: { slug: 'devparana', name: 'DevParaná' },
        relationType: 'host',
      },
    ]);
  });

  it('resolves legacy fallback community via communityProjectKey including campostech alias or null', async () => {
    const ies = {
      id: 'ies-1',
      slug: 'utfpr',
      name: 'UTFPR',
      type: 'instituicao_ensino',
      website: null,
      cityId: null,
      isActive: true,
    };
    const camposTech = {
      id: 'comm-ct',
      slug: 'campostechpg',
      name: 'CamposTech',
      status: 'active',
    };
    const aliasEvent = {
      id: 'evt-ct',
      slug: 'encontro-ct',
      title: 'Encontro CamposTech',
      startAt: new Date('2026-11-01T18:00:00Z'),
      status: ManagedEventStatus.PUBLISHED,
      location: 'Ponta Grossa',
      institutionId: ies.id,
      communityProjectKey: 'campostech',
    };
    const codaquiEvent = {
      id: 'evt-codaqui',
      slug: 'encontro-codaqui',
      title: 'Encontro Codaqui',
      startAt: new Date('2026-11-02T18:00:00Z'),
      status: ManagedEventStatus.PUBLISHED,
      location: 'Online',
      institutionId: ies.id,
      communityProjectKey: 'tesouro-geral',
    };

    const { service } = createPublicServiceFixture({
      institutions: [ies],
      communities: [camposTech],
      events: [aliasEvent, codaquiEvent],
    });

    const payload = await service.getPublic();
    expect(payload.activityLinks).toEqual([]);
    expect(payload.events).toEqual([
      {
        id: aliasEvent.id,
        slug: aliasEvent.slug,
        title: aliasEvent.title,
        startAt: aliasEvent.startAt,
        status: ManagedEventStatus.PUBLISHED,
        location: aliasEvent.location,
        institutionId: ies.id,
        community: { slug: 'campostechpg', name: 'CamposTech' },
        relationType: 'partner',
      },
      {
        id: codaquiEvent.id,
        slug: codaquiEvent.slug,
        title: codaquiEvent.title,
        startAt: codaquiEvent.startAt,
        status: ManagedEventStatus.PUBLISHED,
        location: codaquiEvent.location,
        institutionId: ies.id,
        community: null,
        relationType: 'partner',
      },
    ]);
  });

  it('omits links whose community is suspended or exited and falls back to community null for active IES events', async () => {
    const ies = {
      id: 'ies-1',
      slug: 'uem',
      name: 'UEM',
      type: 'instituicao_ensino',
      website: null,
      cityId: null,
      isActive: true,
    };
    const suspendedCommunity = {
      id: 'comm-suspended',
      slug: 'suspensa',
      name: 'Comunidade Suspensa',
      status: 'suspended',
    };
    const exitedCommunity = {
      id: 'comm-exited',
      slug: 'saida',
      name: 'Comunidade Saída',
      status: 'exited',
    };
    const event = {
      id: 'evt-susp',
      slug: 'evento-suspensa',
      title: 'Evento da Suspensa',
      startAt: new Date('2026-11-10T18:00:00Z'),
      status: ManagedEventStatus.PUBLISHED,
      location: 'Maringá',
      institutionId: ies.id,
      communityProjectKey: 'suspensa',
    };

    const { service } = createPublicServiceFixture({
      institutions: [ies],
      communities: [suspendedCommunity, exitedCommunity],
      events: [event],
      activityLinks: [
        {
          id: 'link-susp',
          institutionId: ies.id,
          communityId: suspendedCommunity.id,
          sourceKey: 'internal:codaqui',
          eventId: event.id,
          relationType: 'host',
        },
        {
          id: 'link-exit',
          institutionId: ies.id,
          communityId: exitedCommunity.id,
          sourceKey: 'meetup:saida',
          eventId: 'ext-1',
          relationType: 'partner',
        },
      ],
    });

    const payload = await service.getPublic();
    expect(payload.activityLinks).toEqual([]);
    expect(payload.events).toEqual([
      {
        id: event.id,
        slug: event.slug,
        title: event.title,
        startAt: event.startAt,
        status: ManagedEventStatus.PUBLISHED,
        location: event.location,
        institutionId: ies.id,
        community: null,
        relationType: 'partner',
      },
    ]);
  });

  it('projects external activityLinks with active community without event or private fields', async () => {
    const ies = {
      id: 'ies-1',
      slug: 'uem',
      name: 'UEM',
      type: 'instituicao_ensino',
      website: null,
      contactEmail: 'privado@uem.example.test',
      cityId: null,
      isActive: true,
    };
    const community = {
      id: 'comm-1',
      slug: 'devparana',
      name: 'DevParaná',
      status: 'active',
    };
    const externalLink = {
      id: 'link-ext',
      institutionId: ies.id,
      communityId: community.id,
      sourceKey: 'meetup:devparana',
      eventId: '226163759',
      relationType: 'partner',
      createdById: 'actor-private',
      contactEmail: 'privado@example.test',
      registeredById: 'reg-private',
      applicationNotes: 'nota privada',
      applications: [],
    };

    const { service } = createPublicServiceFixture({
      institutions: [ies],
      communities: [community],
      activityLinks: [externalLink],
    });

    const payload = await service.getPublic();
    expect(payload.activityLinks).toEqual([
      {
        id: 'link-ext',
        institutionId: ies.id,
        community: { slug: 'devparana', name: 'DevParaná' },
        sourceKey: 'meetup:devparana',
        eventId: '226163759',
        relationType: 'partner',
      },
    ]);
    expect(payload.activityLinks[0]).not.toHaveProperty('event');
    expect(payload.activityLinks[0]).not.toHaveProperty('createdById');
    expect(payload.activityLinks[0]).not.toHaveProperty('contactEmail');
    expect(payload.activityLinks[0]).not.toHaveProperty('registeredById');
    expect(payload.activityLinks[0]).not.toHaveProperty('applicationNotes');
    expect(payload.activityLinks[0]).not.toHaveProperty('applications');
  });

  it('includes inactive records and editing fields only in the management projection', async () => {
    const inactiveCity = { id: 'city-inactive', name: 'Cidade Histórica', uf: 'PR', isActive: false };
    const inactiveIes = {
      id: 'ies-inactive',
      slug: 'ies-inactive',
      name: 'IES Inativa',
      type: 'instituicao_ensino',
      website: null,
      contactEmail: 'contato@ies.example.test',
      cityId: inactiveCity.id,
      isActive: false,
    };
    const { service, cityRepo, institutionRepo } = createPublicServiceFixture({
      cities: [inactiveCity],
      institutions: [inactiveIes],
    });

    const payload = await service.getManage(manager);

    expect(cityRepo.find).toHaveBeenCalledWith({ order: { name: 'ASC' } });
    expect(institutionRepo.find).toHaveBeenCalledWith({
      where: { type: 'instituicao_ensino' },
      order: { name: 'ASC' },
    });
    expect(payload.cities).toEqual([inactiveCity]);
    expect(payload.institutions).toEqual([{
      id: inactiveIes.id,
      slug: inactiveIes.slug,
      name: inactiveIes.name,
      website: null,
      city: { id: inactiveCity.id, name: inactiveCity.name, uf: inactiveCity.uf },
      cityId: inactiveCity.id,
      contactEmail: inactiveIes.contactEmail,
      isActive: false,
      ambassador: null,
    }]);
  });

  it('requires the manager designation for the management projection', async () => {
    const { service } = createPublicServiceFixture();

    await expect(service.getManage(manager)).resolves.toMatchObject({
      cities: [],
      institutions: [],
      events: [],
      activityLinks: [],
    });
  });
});
