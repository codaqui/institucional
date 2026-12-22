import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { FindOptionsWhere, In, Raw, Repository } from 'typeorm';
import { AuditService } from '../audit/audit.service';
import { AuditAction } from '../audit/entities/audit-log.entity';
import { JwtPayload } from '../auth/jwt.strategy';
import { Community } from '../communities/entities/community.entity';
import { MemberDesignation } from '../designations/entities/member-designation.entity';
import { DesignationsService } from '../designations/designations.service';
import { Institution } from '../entities/entities/institution.entity';
import { ManagedEvent, ManagedEventStatus } from '../events/entities/managed-event.entity';
import { entitySlug } from '../entities/entities.rules';
import { Member, MemberRole } from '../members/entities/member.entity';
import { City } from './entities/city.entity';
import {
  UniversityActivityLink,
  UniversityActivityRelationType,
} from './entities/university-activity-link.entity';
import {
  AmbassadorApplicationDto,
  ConfirmAmbassadorDto,
  CreateCityDto,
  CreateUniversityActivityLinkDto,
  CreateUniversityInstitutionDto,
  ListUniversityActivityLinksQueryDto,
  UpdateCityDto,
  UpdateUniversityInstitutionDto,
} from './dto/university.dto';

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const PUBLIC_EVENT_STATUSES = new Set<ManagedEventStatus>([
  ManagedEventStatus.PUBLISHED,
  ManagedEventStatus.COMPLETED,
]);

function resolveCommunitySlug(projectKey: string): string {
  return projectKey === 'campostech' ? 'campostechpg' : projectKey;
}

@Injectable()
export class UniversitiesService {
  constructor(
    @InjectRepository(City)
    private readonly cityRepo: Repository<City>,
    @InjectRepository(Institution)
    private readonly institutionRepo: Repository<Institution>,
    @InjectRepository(MemberDesignation)
    private readonly designationRepo: Repository<MemberDesignation>,
    @InjectRepository(Member)
    private readonly memberRepo: Repository<Member>,
    private readonly designations: DesignationsService,
    private readonly audit: AuditService,
    @InjectRepository(ManagedEvent)
    private readonly eventRepo: Repository<ManagedEvent>,
    @InjectRepository(UniversityActivityLink)
    private readonly activityLinkRepo: Repository<UniversityActivityLink>,
    @InjectRepository(Community)
    private readonly communityRepo: Repository<Community>,
  ) {}

  async createCity(dto: CreateCityDto, actor: JwtPayload): Promise<City> {
    await this.assertUniversityManager(actor);
    try {
      const city = await this.cityRepo.save(this.cityRepo.create({
        ...dto,
        name: dto.name.trim(),
        uf: dto.uf.toUpperCase(),
        isActive: dto.isActive ?? true,
      }));
      await this.audit.log({
        action: AuditAction.CITY_CREATED,
        actorId: actor.sub,
        actorHandle: actor.handle,
        targetId: city.id,
        targetType: 'city',
        details: { after: { ...city } },
      });
      return city;
    } catch (error) {
      if ((error as { code?: string }).code === '23505') {
        throw new ConflictException('Esta cidade já está cadastrada.');
      }
      throw error;
    }
  }

  async updateCity(id: string, dto: UpdateCityDto, actor: JwtPayload): Promise<City> {
    await this.assertUniversityManager(actor);
    const city = await this.cityRepo.findOneBy({ id });
    if (!city) throw new NotFoundException('Cidade não encontrada.');
    const before = { ...city };
    Object.assign(city, dto);
    if (dto.name !== undefined) city.name = dto.name.trim();
    if (dto.uf !== undefined) city.uf = dto.uf.toUpperCase();
    const updated = await this.cityRepo.save(city);
    await this.audit.log({
      action: AuditAction.CITY_UPDATED,
      actorId: actor.sub,
      actorHandle: actor.handle,
      targetId: id,
      targetType: 'city',
      details: { before, after: { ...updated } },
    });
    return updated;
  }

  async createInstitution(dto: CreateUniversityInstitutionDto, actor: JwtPayload): Promise<Institution> {
    await this.assertUniversityManager(actor);
    await this.requireActiveCity(dto.cityId);
    const institution = await this.institutionRepo.save(this.institutionRepo.create({
      ...dto,
      name: dto.name.trim(),
      slug: entitySlug(dto.slug ?? dto.name),
      type: 'instituicao_ensino',
      registeredById: actor.sub,
      isActive: dto.isActive ?? true,
    }));
    await this.audit.log({
      action: AuditAction.UNIVERSITY_INSTITUTION_CREATED,
      actorId: actor.sub,
      actorHandle: actor.handle,
      targetId: institution.id,
      targetType: 'entity',
      details: { after: { ...institution } },
    });
    return institution;
  }

  async updateInstitution(id: string, dto: UpdateUniversityInstitutionDto, actor: JwtPayload): Promise<Institution> {
    await this.assertUniversityManager(actor);
    const institution = await this.institutionRepo.findOneBy({ id, type: 'instituicao_ensino' });
    if (!institution) throw new NotFoundException('IES não encontrada.');
    if (dto.cityId !== undefined && dto.cityId !== institution.cityId) {
      await this.requireActiveCity(dto.cityId);
    }
    const before = { ...institution };
    Object.assign(institution, dto);
    if (dto.name !== undefined) institution.name = dto.name.trim();
    if (dto.slug !== undefined) institution.slug = entitySlug(dto.slug);
    const updated = await this.institutionRepo.save(institution);
    await this.audit.log({
      action: AuditAction.UNIVERSITY_INSTITUTION_UPDATED,
      actorId: actor.sub,
      actorHandle: actor.handle,
      targetId: id,
      targetType: 'entity',
      details: { before, after: { ...updated } },
    });
    return updated;
  }

  async getPublic() {
    return this.getSnapshot(false);
  }

  async getManage(actor: JwtPayload) {
    await this.assertUniversityManager(actor);
    return this.getSnapshot(true);
  }

  private async getSnapshot(manage: boolean) {
    const [cities, institutions, designations, activityLinks, activeCommunities, events] = await Promise.all([
      this.cityRepo.find(manage
        ? { order: { name: 'ASC' } }
        : { where: { isActive: true }, order: { name: 'ASC' } }),
      this.institutionRepo.find({
        where: manage
          ? { type: 'instituicao_ensino' }
          : { type: 'instituicao_ensino', isActive: true },
        order: { name: 'ASC' },
      }),
      this.designationRepo.find({
        where: {
          targetType: 'ies',
          designation: 'ambassador',
          status: 'active',
          validUntil: Raw((alias) => `(${alias} IS NULL OR ${alias} > NOW())`),
        },
        order: { createdAt: 'ASC' },
      }),
      this.activityLinkRepo.find({
        order: { createdAt: 'ASC', id: 'ASC' },
      }),
      this.communityRepo.find({
        where: { status: 'active' },
      }),
      this.eventRepo.find({
        where: {
          status: In([ManagedEventStatus.PUBLISHED, ManagedEventStatus.COMPLETED]),
        },
        order: { startAt: 'ASC' },
      }),
    ]);
    const cityById = new Map(cities.map((city) => [city.id, city]));
    const activeInstitutionIds = new Set(
      institutions
        .filter((institution) => institution.isActive)
        .map((institution) => institution.id),
    );
    const activeCommunityById = new Map<string, Community>();
    const activeCommunityBySlug = new Map<string, Community>();
    for (const community of activeCommunities) {
      if (community.status !== 'active') continue;
      activeCommunityById.set(community.id, community);
      activeCommunityBySlug.set(community.slug, community);
    }
    const publicEventById = new Map<string, ManagedEvent>();
    for (const event of events) {
      if (!PUBLIC_EVENT_STATUSES.has(event.status)) continue;
      publicEventById.set(event.id.toLowerCase(), event);
    }

    const publicActivityLinks: Array<{
      id: string;
      institutionId: string;
      community: { slug: string; name: string } | null;
      sourceKey: string;
      eventId: string;
      relationType: UniversityActivityRelationType;
      event?: {
        id: string;
        slug: string;
        title: string;
        startAt: Date;
        status: ManagedEventStatus;
        location: string;
      };
    }> = [];
    const firstLinkByEventKey = new Map<string, (typeof publicActivityLinks)[number]>();

    for (const link of activityLinks) {
      if (!activeInstitutionIds.has(link.institutionId)) continue;

      let community: { slug: string; name: string } | null = null;
      if (link.communityId != null) {
        const activeCommunity = activeCommunityById.get(link.communityId);
        if (!activeCommunity) continue;
        community = { slug: activeCommunity.slug, name: activeCommunity.name };
      }

      if (link.sourceKey === 'internal:codaqui') {
        const normalizedEventId = link.eventId.toLowerCase();
        const internalEvent = publicEventById.get(normalizedEventId);
        if (!internalEvent) continue;
        const projectedLink = {
          id: link.id,
          institutionId: link.institutionId,
          community,
          sourceKey: link.sourceKey,
          eventId: link.eventId,
          relationType: link.relationType,
          event: {
            id: internalEvent.id,
            slug: internalEvent.slug,
            title: internalEvent.title,
            startAt: internalEvent.startAt,
            status: internalEvent.status,
            location: internalEvent.location,
          },
        };
        publicActivityLinks.push(projectedLink);
        const eventKey = `${link.institutionId}::internal:codaqui::${normalizedEventId}`;
        if (!firstLinkByEventKey.has(eventKey)) {
          firstLinkByEventKey.set(eventKey, projectedLink);
        }
        continue;
      }

      publicActivityLinks.push({
        id: link.id,
        institutionId: link.institutionId,
        community,
        sourceKey: link.sourceKey,
        eventId: link.eventId,
        relationType: link.relationType,
      });
    }

    const publicEvents = events
      .filter(
        (event) =>
          PUBLIC_EVENT_STATUSES.has(event.status) &&
          event.institutionId != null &&
          activeInstitutionIds.has(event.institutionId),
      )
      .map((event) => {
        const institutionId = event.institutionId as string;
        const eventKey = `${institutionId}::internal:codaqui::${event.id.toLowerCase()}`;
        const primaryLink = firstLinkByEventKey.get(eventKey);
        if (primaryLink) {
          return {
            id: event.id,
            slug: event.slug,
            title: event.title,
            startAt: event.startAt,
            status: event.status,
            location: event.location,
            institutionId,
            community: primaryLink.community
              ? { slug: primaryLink.community.slug, name: primaryLink.community.name }
              : null,
            relationType: primaryLink.relationType,
          };
        }
        const resolvedSlug = event.communityProjectKey
          ? resolveCommunitySlug(event.communityProjectKey)
          : '';
        const fallbackCommunity = resolvedSlug
          ? activeCommunityBySlug.get(resolvedSlug)
          : undefined;
        return {
          id: event.id,
          slug: event.slug,
          title: event.title,
          startAt: event.startAt,
          status: event.status,
          location: event.location,
          institutionId,
          community: fallbackCommunity
            ? { slug: fallbackCommunity.slug, name: fallbackCommunity.name }
            : null,
          relationType: 'partner' as UniversityActivityRelationType,
        };
      });

    const memberIds = [...new Set(designations.map((designation) => designation.memberId))];
    const members = memberIds.length > 0
      ? await this.memberRepo.findBy({ id: In(memberIds) })
      : [];
    const memberById = new Map(members.map((member) => [member.id, member]));
    return {
      generatedAt: new Date().toISOString(),
      cities,
      institutions: institutions.map((institution) => {
        const city = cityById.get(institution.cityId ?? '');
        const designation = designations.find(
          (candidate) => candidate.targetId === institution.id,
        );
        const member = designation ? memberById.get(designation.memberId) : undefined;
        return {
          id: institution.id,
          slug: institution.slug,
          name: institution.name,
          website: institution.website,
          city: city ? { id: city.id, name: city.name, uf: city.uf } : null,
          ...(manage ? {
            cityId: institution.cityId,
            contactEmail: institution.contactEmail,
            isActive: institution.isActive,
          } : {}),
          ambassador: designation && member
            ? {
                githubHandle: member.githubHandle,
                name: member.name,
                avatarUrl: member.avatarUrl,
                validUntil: designation.validUntil,
              }
            : null,
        };
      }),
      events: publicEvents,
      activityLinks: publicActivityLinks,
    };
  }

  async applyAmbassador(
    institutionId: string,
    dto: AmbassadorApplicationDto,
    actor: JwtPayload,
  ): Promise<MemberDesignation> {
    await this.requireInstitution(institutionId);
    if (await this.designations.hasDesignation(actor.sub, {
      targetType: 'ies',
      targetId: institutionId,
      designation: 'ambassador',
    })) {
      throw new ConflictException('Você já é embaixador desta IES.');
    }
    try {
      const application = await this.designationRepo.manager.transaction(async (manager) => {
        const repo = manager.getRepository(MemberDesignation);
        const duplicate = await repo.findOne({
          where: {
            memberId: actor.sub,
            targetType: 'ies',
            targetId: institutionId,
            designation: 'ambassador',
            status: 'pending',
          },
        });
        if (duplicate) {
          throw new ConflictException('Já existe uma candidatura pendente nesta IES.');
        }
        return repo.save(repo.create({
          memberId: actor.sub,
          targetType: 'ies',
          targetId: institutionId,
          designation: 'ambassador',
          status: 'pending',
          appointedById: actor.sub,
          applicationNotes: dto.applicationNotes.trim(),
        }));
      });
      await this.audit.log({
        action: AuditAction.UNIVERSITY_AMBASSADOR_APPLIED,
        actorId: actor.sub,
        actorHandle: actor.handle,
        targetId: application.id,
        targetType: 'member-designation',
        details: { institutionId },
      });
      return application;
    } catch (error) {
      if ((error as { code?: string }).code === '23505') {
        throw new ConflictException('Já existe uma candidatura pendente nesta IES.');
      }
      throw error;
    }
  }

  async listApplications(actor: JwtPayload) {
    await this.assertUniversityManager(actor);
    const applications = await this.designationRepo.find({
      where: { targetType: 'ies', designation: 'ambassador', status: 'pending' },
      order: { createdAt: 'ASC' },
    });
    const memberIds = [...new Set(applications.map((application) => application.memberId))];
    const members = memberIds.length > 0
      ? await this.memberRepo.findBy({ id: In(memberIds) })
      : [];
    const memberById = new Map(members.map((member) => [member.id, member]));
    return applications.map((application) => {
      const member = memberById.get(application.memberId);
      return {
        ...application,
        member: member
          ? {
              id: member.id,
              name: member.name,
              githubHandle: member.githubHandle,
              avatarUrl: member.avatarUrl,
            }
          : null,
      };
    });
  }

  listMyApplications(actor: JwtPayload) {
    return this.designationRepo.find({
      where: { memberId: actor.sub, targetType: 'ies', designation: 'ambassador' },
      order: { createdAt: 'DESC' },
    });
  }

  async rejectApplication(id: string, actor: JwtPayload): Promise<MemberDesignation> {
    await this.assertUniversityManager(actor);
    const application = await this.designationRepo.findOneBy({ id });
    if (!application) throw new NotFoundException('Candidatura não encontrada.');
    if (application.status !== 'pending') {
      throw new ConflictException('Somente candidaturas pendentes podem ser rejeitadas.');
    }
    application.status = 'removed';
    application.endedAt = new Date();
    const rejected = await this.designationRepo.save(application);
    this.designations.invalidateCache();
    await this.audit.log({
      action: AuditAction.UNIVERSITY_AMBASSADOR_REJECTED,
      actorId: actor.sub,
      actorHandle: actor.handle,
      targetId: id,
      targetType: 'member-designation',
      details: { institutionId: application.targetId },
    });
    return rejected;
  }

  async confirmApplication(
    id: string,
    dto: ConfirmAmbassadorDto,
    actor: JwtPayload,
  ): Promise<MemberDesignation> {
    if (!actor.roles?.includes(MemberRole.ADMIN)) {
      throw new ForbiddenException('Somente admin pode confirmar embaixadores.');
    }
    const application = await this.designationRepo.findOneBy({ id });
    if (!application) throw new NotFoundException('Candidatura não encontrada.');
    if (application.status !== 'pending') {
      throw new ConflictException('Somente candidaturas pendentes podem ser confirmadas.');
    }
    application.status = 'active';
    application.confirmedById = actor.sub;
    application.confirmedAt = new Date();
    application.validUntil = dto.validUntil ? new Date(dto.validUntil) : null;
    try {
      const confirmed = await this.designationRepo.save(application);
      this.designations.invalidateCache();
      await this.audit.log({
        action: AuditAction.UNIVERSITY_AMBASSADOR_CONFIRMED,
        actorId: actor.sub,
        actorHandle: actor.handle,
        targetId: id,
        targetType: 'member-designation',
        details: { institutionId: application.targetId, validUntil: application.validUntil },
      });
      return confirmed;
    } catch (error) {
      if ((error as { code?: string }).code === '23505') {
        throw new ConflictException('Esta IES já possui um embaixador ativo.');
      }
      throw error;
    }
  }

  private async requireInstitution(id: string): Promise<Institution> {
    const institution = await this.institutionRepo.findOneBy({ id, isActive: true });
    if (institution?.type !== 'instituicao_ensino') {
      throw new NotFoundException('IES ativa não encontrada.');
    }
    return institution;
  }

  private async requireActiveCity(cityId: string): Promise<City> {
    const city = await this.cityRepo.findOneBy({ id: cityId, isActive: true });
    if (!city) throw new NotFoundException('Cidade ativa não encontrada.');
    return city;
  }

  private async assertUniversityManager(actor: JwtPayload): Promise<void> {
    if (actor.roles?.includes(MemberRole.ADMIN)) return;
    const allowed = await this.designations.hasDesignation(actor.sub, {
      targetType: 'program',
      targetKey: 'universitario',
      designation: 'manager',
    });
    if (!allowed) {
      throw new ForbiddenException('Requer gestor do Codaqui Universitário.');
    }
  }

  async getActivityOptions(actor: JwtPayload) {
    await this.assertUniversityManager(actor);
    const [communities, internalEvents] = await Promise.all([
      this.communityRepo.find({
        where: { status: 'active' },
        order: { name: 'ASC' },
      }),
      this.eventRepo.find({
        where: {
          status: In([
            ManagedEventStatus.DRAFT,
            ManagedEventStatus.PUBLISHED,
            ManagedEventStatus.COMPLETED,
          ]),
        },
        order: { startAt: 'DESC' },
      }),
    ]);

    return {
      communities: communities.map((community) => ({
        id: community.id,
        slug: community.slug,
        name: community.name,
        level: community.level,
      })),
      internalEvents: internalEvents.map((event) => ({
        id: event.id,
        slug: event.slug,
        title: event.title,
        startAt: event.startAt,
        status: event.status,
        location: event.location,
        institutionId: event.institutionId,
      })),
    };
  }

  async listActivityLinks(query: ListUniversityActivityLinksQueryDto, actor: JwtPayload) {
    await this.assertUniversityManager(actor);
    const page = Math.max(1, Math.floor(query.page ?? 1));
    const limit = Math.min(Math.max(1, Math.floor(query.limit ?? 25)), 100);
    const where: FindOptionsWhere<UniversityActivityLink> = {};
    if (query.institutionId) where.institutionId = query.institutionId;
    if (query.communityId) where.communityId = query.communityId;
    if (query.sourceKey) where.sourceKey = query.sourceKey;

    const [links, total] = await this.activityLinkRepo.findAndCount({
      where,
      order: { createdAt: 'DESC' },
      skip: (page - 1) * limit,
      take: limit,
    });

    const institutionIds = [...new Set(links.map((link) => link.institutionId))];
    const communityIds = [
      ...new Set(links.map((link) => link.communityId).filter((id): id is string => Boolean(id))),
    ];
    const internalEventIds = [
      ...new Set(
        links
          .filter((link) => link.sourceKey === 'internal:codaqui' && UUID_REGEX.test(link.eventId))
          .map((link) => link.eventId.toLowerCase()),
      ),
    ];

    const [institutions, communities, internalEvents] = await Promise.all([
      institutionIds.length > 0 ? this.institutionRepo.findBy({ id: In(institutionIds) }) : Promise.resolve([]),
      communityIds.length > 0 ? this.communityRepo.findBy({ id: In(communityIds) }) : Promise.resolve([]),
      internalEventIds.length > 0 ? this.eventRepo.findBy({ id: In(internalEventIds) }) : Promise.resolve([]),
    ]);

    const institutionById = new Map(institutions.map((item) => [item.id, item]));
    const communityById = new Map(communities.map((item) => [item.id, item]));
    const eventById = new Map(internalEvents.map((item) => [item.id.toLowerCase(), item]));

    const data = links.map((link) => {
      const institution = institutionById.get(link.institutionId);
      const community = link.communityId ? communityById.get(link.communityId) : undefined;
      const internalEvent = link.sourceKey === 'internal:codaqui'
        ? eventById.get(link.eventId.toLowerCase())
        : undefined;
      return {
        ...link,
        institution: institution
          ? { id: institution.id, slug: institution.slug, name: institution.name }
          : null,
        community: community
          ? { id: community.id, slug: community.slug, name: community.name, level: community.level }
          : null,
        internalEvent: internalEvent
          ? {
              id: internalEvent.id,
              slug: internalEvent.slug,
              title: internalEvent.title,
              startAt: internalEvent.startAt,
              status: internalEvent.status,
              location: internalEvent.location,
              institutionId: internalEvent.institutionId,
            }
          : null,
      };
    });

    return {
      data,
      total,
      page,
      totalPages: Math.ceil(total / limit),
      limit,
    };
  }

  async createActivityLink(
    dto: CreateUniversityActivityLinkDto,
    actor: JwtPayload,
  ): Promise<UniversityActivityLink> {
    await this.assertUniversityManager(actor);
    await this.requireInstitution(dto.institutionId);

    const community = await this.communityRepo.findOneBy({ id: dto.communityId, status: 'active' });
    if (!community) {
      throw new NotFoundException('Comunidade ativa não encontrada.');
    }

    const rawEventId = dto.eventId.trim();
    const eventId = dto.sourceKey === 'internal:codaqui' ? rawEventId.toLowerCase() : rawEventId;
    if (dto.sourceKey === 'internal:codaqui') {
      if (!UUID_REGEX.test(eventId)) {
        throw new BadRequestException('eventId deve ser um UUID válido para eventos internos.');
      }
      const event = await this.eventRepo.findOneBy({ id: eventId });
      if (!event) {
        throw new NotFoundException('Evento interno não encontrado.');
      }
      if (event.status === ManagedEventStatus.CANCELED) {
        throw new BadRequestException('Não é possível vincular um evento interno cancelado.');
      }
    }

    const duplicate = await this.activityLinkRepo.findOneBy({
      institutionId: dto.institutionId,
      sourceKey: dto.sourceKey,
      eventId,
      relationType: dto.relationType,
    });
    if (duplicate) {
      throw new ConflictException('Este vínculo de atividade já está cadastrado.');
    }

    try {
      const saved = await this.activityLinkRepo.save(this.activityLinkRepo.create({
        institutionId: dto.institutionId,
        communityId: dto.communityId,
        sourceKey: dto.sourceKey,
        eventId,
        relationType: dto.relationType,
        createdById: actor.sub,
      }));

      await this.audit.log({
        action: AuditAction.UNIVERSITY_ACTIVITY_LINK_CREATED,
        actorId: actor.sub,
        actorHandle: actor.handle,
        targetId: saved.id,
        targetType: 'university-activity-link',
        details: { after: { ...saved } },
      });

      return saved;
    } catch (error) {
      if ((error as { code?: string }).code === '23505') {
        throw new ConflictException('Este vínculo de atividade já está cadastrado.');
      }
      throw error;
    }
  }

  async removeActivityLink(id: string, actor: JwtPayload): Promise<void> {
    await this.assertUniversityManager(actor);
    const link = await this.activityLinkRepo.findOneBy({ id });
    if (!link) {
      throw new NotFoundException('Vínculo de atividade não encontrado.');
    }

    const before = { ...link };
    await this.activityLinkRepo.remove(link);
    await this.audit.log({
      action: AuditAction.UNIVERSITY_ACTIVITY_LINK_REMOVED,
      actorId: actor.sub,
      actorHandle: actor.handle,
      targetId: id,
      targetType: 'university-activity-link',
      details: { before },
    });
  }
}
