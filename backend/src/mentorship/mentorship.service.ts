import { ConflictException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { DataSource, In, Raw, Repository } from 'typeorm';
import { AuditService } from '../audit/audit.service';
import { AuditAction } from '../audit/entities/audit-log.entity';
import type { JwtPayload } from '../auth/jwt.strategy';
import { DesignationsService } from '../designations/designations.service';
import { MemberDesignation } from '../designations/entities/member-designation.entity';
import { Member, MemberRole } from '../members/entities/member.entity';
import { MentorApplicationDto, UpdateMentorAdminDto, UpdateMentorProfileDto } from './dto/mentorship.dto';
import { MentorProfile } from './entities/mentor-profile.entity';
import { MentorAvailability } from './entities/mentor-availability.entity';
import { MentorshipSession, MentorshipSessionStatus } from './entities/mentorship-session.entity';

const LIKE_ESCAPE = String.fromCodePoint(92);

@Injectable()
export class MentorshipService {
  constructor(
    @InjectRepository(MentorProfile)
    private readonly profileRepo: Repository<MentorProfile>,
    @InjectRepository(MemberDesignation)
    private readonly designationRepo: Repository<MemberDesignation>,
    private readonly designations: DesignationsService,
    private readonly audit: AuditService,
    @InjectRepository(Member)
    private readonly memberRepo: Repository<Member>,
    @InjectRepository(MentorAvailability)
    private readonly availabilityRepo: Repository<MentorAvailability>,
    @InjectRepository(MentorshipSession)
    private readonly sessionRepo: Repository<MentorshipSession>,
    private readonly dataSource: DataSource,
  ) {}

  async apply(dto: MentorApplicationDto, user: JwtPayload) {
    const alreadyActive = await this.designations.hasDesignation(user.sub, {
      targetType: 'program',
      targetKey: 'mentoria',
      designation: 'mentor',
    });
    if (alreadyActive) {
      throw new ConflictException('Você já possui uma mentoria ativa neste programa.');
    }

    const queryRunner = this.dataSource.createQueryRunner();
    await queryRunner.connect();
    await queryRunner.startTransaction();
    try {
      const designationsRepo = queryRunner.manager.getRepository(MemberDesignation);
      const duplicate = await designationsRepo.findOneBy({
        memberId: user.sub,
        targetType: 'program',
        targetKey: 'mentoria',
        designation: 'mentor',
        status: 'pending',
      });
      if (duplicate) throw new ConflictException('Já existe uma candidatura de mentor pendente.');

      const application = await this.designations.grant({
        memberId: user.sub,
        targetType: 'program',
        targetKey: 'mentoria',
        designation: 'mentor',
        appointedById: user.sub,
        status: 'pending',
      }, { actorId: user.sub, actorHandle: user.handle }, queryRunner);

      const profilesRepo = queryRunner.manager.getRepository(MentorProfile);
      const existing = await profilesRepo.findOneBy({ memberId: user.sub });
      const profile = existing ?? profilesRepo.create({
        memberId: user.sub,
        approvedById: user.sub,
      });
      profile.areas = dto.areas;
      profile.focus = dto.focus?.trim() || null;
      profile.active = false;
      await profilesRepo.save(profile);
      await queryRunner.commitTransaction();
      return application;
    } catch (error) {
      await queryRunner.rollbackTransaction();
      throw error;
    } finally {
      await queryRunner.release();
    }
  }

  listMyApplications(user: JwtPayload) {
    return this.designationRepo.find({
      where: { memberId: user.sub, targetType: 'program', targetKey: 'mentoria', designation: 'mentor' },
      order: { createdAt: 'DESC' },
    });
  }

  async listApplications(actor: JwtPayload) {
    this.assertAdmin(actor);
    const applications = await this.designationRepo.find({
      where: { targetType: 'program', targetKey: 'mentoria', designation: 'mentor', status: 'pending' },
      order: { createdAt: 'ASC' },
    });
    if (applications.length === 0) return [];
    const members = await this.memberRepo.findBy({
      id: In(applications.map((application) => application.memberId)),
      isActive: true,
    });
    const activeMembers = new Map(members.map((member) => [member.id, member]));
    const profiles = await this.profileRepo.find({
      where: { memberId: In(members.map((member) => member.id)) },
    });
    const profilesByMember = new Map(profiles.map((profile) => [profile.memberId, profile]));
    return applications.flatMap((application) => {
      const member = activeMembers.get(application.memberId);
      if (!member) return [];
      const profile = profilesByMember.get(application.memberId);
      return [{
        ...application,
        name: member.name,
        githubHandle: member.githubHandle,
        avatarUrl: member.avatarUrl,
        areas: profile?.areas ?? [],
        focus: profile?.focus ?? null,
      }];
    });
  }

  async confirmApplication(id: string, actor: JwtPayload): Promise<MentorProfile> {
    this.assertAdmin(actor);
    const application = await this.designationRepo.findOneBy({
      id,
      targetType: 'program',
      targetKey: 'mentoria',
      designation: 'mentor',
    });
    if (!application) throw new NotFoundException('Candidatura de mentor não encontrada.');
    if (application.status !== 'pending') {
      throw new ConflictException('Somente candidaturas pendentes podem ser confirmadas.');
    }
    const profile = await this.profileRepo.findOneBy({ memberId: application.memberId });
    if (!profile) throw new NotFoundException('Perfil de mentor não encontrado.');
    await this.designations.confirm(id, { actorId: actor.sub, actorHandle: actor.handle });
    this.designations.invalidateCache();
    profile.active = true;
    profile.approvedById = actor.sub;
    await this.audit.log({
      action: AuditAction.DESIGNATION_CONFIRMED,
      actorId: actor.sub,
      actorHandle: actor.handle,
      targetId: application.memberId,
      targetType: 'member',
      details: { designationId: id, mentorProfileId: profile.id },
    });
    return this.profileRepo.save(profile);
  }

  async listMentors(actor: JwtPayload, page = 1, limit = 50) {
    this.assertAdmin(actor);
    const [profiles, total] = await this.profileRepo.findAndCount({
      order: { createdAt: 'ASC' },
      skip: (page - 1) * limit,
      take: limit,
    });
    const members = await this.memberRepo.findBy({ id: In(profiles.map((profile) => profile.memberId)) });
    const membersById = new Map(members.map((member) => [member.id, member]));
    return {
      data: profiles.map((profile) => {
        const member = membersById.get(profile.memberId)!;
        return {
          id: profile.id,
          memberId: profile.memberId,
          name: member.name,
          githubHandle: member.githubHandle,
          avatarUrl: member.avatarUrl,
          areas: profile.areas,
          focus: profile.focus,
          active: profile.active,
          isPlaceholder: !member.isActive && member.email.endsWith('@anon.invalid'),
        };
      }),
      total,
      page,
      totalPages: Math.ceil(total / limit),
      limit,
    };
  }

  async updateMentor(id: string, dto: UpdateMentorAdminDto, actor: JwtPayload): Promise<MentorProfile> {
    this.assertAdmin(actor);
    const { profile, memberIds, audit: auditDetails } = await this.profileRepo.manager.transaction(async (manager) => {
      const profiles = manager.getRepository(MentorProfile);
      const members = manager.getRepository(Member);
      const designations = manager.getRepository(MemberDesignation);
      const current = await profiles.findOneBy({ id });
      if (!current) throw new NotFoundException('Perfil de mentor não encontrado.');
      const targetMember = await members.findOneBy({ id: dto.memberId, isActive: true });
      if (!targetMember) throw new NotFoundException('Membro ativo não encontrado.');
      const conflict = await profiles.findOneBy({ memberId: dto.memberId });
      if (conflict && conflict.id !== id) {
        throw new ConflictException('O membro já possui um perfil de mentor.');
      }

      const before = {
        memberId: current.memberId,
        areas: [...current.areas],
        focus: current.focus,
        active: current.active,
      };
      const previousMemberId = current.memberId;
      const affectedMemberIds = [...new Set([previousMemberId, dto.memberId])];
      const mentorshipDesignations = await designations.find({
        where: {
          memberId: In(affectedMemberIds),
          targetType: 'program',
          targetKey: 'mentoria',
          designation: 'mentor',
        },
      });
      const reassigned = previousMemberId !== dto.memberId;
      for (const designation of mentorshipDesignations) {
        if (designation.memberId === previousMemberId
          && (reassigned || !dto.active)
          && ['pending', 'active'].includes(designation.status)) {
          designation.status = 'removed';
          designation.endedAt = new Date();
          await designations.save(designation); // NOSONAR -- a transação usa uma única conexão PostgreSQL.
        }
      }
      if (dto.active) {
        let targetDesignation = mentorshipDesignations.find((designation) => designation.memberId === dto.memberId);
        if (!targetDesignation) {
          targetDesignation = designations.create({
            memberId: dto.memberId,
            targetType: 'program',
            targetKey: 'mentoria',
            designation: 'mentor',
            appointedById: actor.sub,
          });
        }
        targetDesignation.status = 'active';
        targetDesignation.confirmedById = actor.sub;
        targetDesignation.confirmedAt = new Date();
        targetDesignation.endedAt = null;
        await designations.save(targetDesignation);
      }

      current.memberId = dto.memberId;
      current.areas = dto.areas;
      current.focus = dto.focus?.trim() || null;
      current.active = dto.active;
      current.approvedById = actor.sub;
      const saved = await profiles.save(current);
      return {
        profile: saved,
        memberIds: affectedMemberIds,
        audit: {
          before,
          after: {
            memberId: saved.memberId,
            areas: saved.areas,
            focus: saved.focus,
            active: saved.active,
          },
        },
      };
    });
    for (const memberId of memberIds) {
      await this.designations.syncMember(memberId); // NOSONAR -- cada sincronização usa lock transacional por membro.
    }
    this.designations.invalidateCache();
    await this.audit.log({
      action: AuditAction.MENTOR_PROFILE_UPDATED,
      actorId: actor.sub,
      actorHandle: actor.handle,
      targetId: profile.memberId,
      targetType: 'member',
      details: { mentorProfileId: profile.id, ...auditDetails },
    });
    return profile;
  }

  async getCapabilities(actor: JwtPayload): Promise<{ canMentor: boolean }> {
    const { profiles } = await this.listPubliclyEligibleProfiles();
    return { canMentor: profiles.some((profile) => profile.memberId === actor.sub) };
  }

  async getProfile(actor: JwtPayload): Promise<MentorProfile> {
    return this.requireActiveProfile(actor);
  }

  async updateProfile(dto: UpdateMentorProfileDto, actor: JwtPayload): Promise<MentorProfile> {
    const profile = await this.requireActiveProfile(actor);
    profile.areas = dto.areas;
    profile.focus = dto.focus?.trim() || null;
    return this.profileRepo.save(profile);
  }

  async searchMemberOptions(search = '') {
    const term = search.trim();
    const query = this.memberRepo.createQueryBuilder('member')
      .select(['member.id', 'member.name', 'member.githubHandle', 'member.avatarUrl'])
      .where('member.isActive = true');
    if (term) {
      const escaped = term
        .replaceAll(LIKE_ESCAPE, LIKE_ESCAPE.repeat(2))
        .replaceAll('%', `${LIKE_ESCAPE}%`)
        .replaceAll('_', `${LIKE_ESCAPE}_`);
      query.andWhere('(member.name ILIKE :term OR member.githubHandle ILIKE :term)', {
        term: `%${escaped}%`,
      });
    }
    const members = await query.orderBy('member.name', 'ASC').take(10).getMany();
    return members.map((member) => ({
      id: member.id,
      name: member.name,
      githubHandle: member.githubHandle,
      avatarUrl: member.avatarUrl,
    }));
  }

  async listPublic() {
    const { sessions: _sessions, ...payload } = await this.buildSnapshot();
    return payload;
  }

  private async buildSnapshot() {
    const { profiles: activeProfiles, membersById } = await this.listPubliclyEligibleProfiles();
    if (activeProfiles.length === 0) {
      return {
        mentors: [],
        insights: { completed: 0, activeMentors: 0, areas: [], noShowRate: 0 },
        sessions: [],
      };
    }
    const profileIds = activeProfiles.map((profile) => profile.id);
    const [availability, sessions] = await Promise.all([
      this.availabilityRepo.find({ where: { mentorId: In(profileIds) } }),
      this.sessionRepo.find({
        where: { mentorId: In(profileIds) },
        select: { mentorId: true, status: true },
      }),
    ]);
    const mentors = activeProfiles.map((profile) => {
      const member = membersById.get(profile.memberId)!;
      return {
        id: profile.id,
        handle: member.githubHandle,
        name: member.name,
        avatarUrl: member.avatarUrl,
        areas: profile.areas,
        focus: profile.focus,
        availability: availability
          .filter((rule) => rule.mentorId === profile.id)
          .map((rule) => ({
            weekday: rule.weekday,
            startTime: rule.startTime,
            endTime: rule.endTime,
            timeZone: rule.timeZone,
          })),
      };
    });
    const completed = sessions.filter((session) => session.status === MentorshipSessionStatus.COMPLETED).length;
    const noShow = sessions.filter((session) => session.status === MentorshipSessionStatus.NO_SHOW).length;
    const areas = [...new Set(activeProfiles.flatMap((profile) => profile.areas))]
      .sort((left, right) => left.localeCompare(right))
      .map((area) => {
        const areaProfileIds = activeProfiles
          .filter((profile) => profile.areas.includes(area))
          .map((profile) => profile.id);
        return {
          area,
          mentors: areaProfileIds.length,
          completed: sessions.filter((session) => session.status === MentorshipSessionStatus.COMPLETED
            && areaProfileIds.includes(session.mentorId)).length,
        };
      });
    return {
      mentors,
      insights: {
        completed,
        activeMentors: mentors.length,
        areas,
        noShowRate: completed + noShow === 0 ? 0 : Number((noShow / (completed + noShow)).toFixed(4)),
      },
      sessions,
    };
  }

  async listInsights(actor: JwtPayload) {
    this.assertAdmin(actor);
    const { sessions, ...publicPayload } = await this.buildSnapshot();
    const count = (status: MentorshipSessionStatus) => sessions
      .filter((session) => session.status === status).length;
    return {
      ...publicPayload.insights,
      requested: count(MentorshipSessionStatus.REQUESTED),
      confirmed: count(MentorshipSessionStatus.CONFIRMED),
      completed: count(MentorshipSessionStatus.COMPLETED),
      canceled: count(MentorshipSessionStatus.CANCELED),
      noShow: count(MentorshipSessionStatus.NO_SHOW),
    };
  }

  async getPublicationStatus(actor: JwtPayload): Promise<{ latestMutationAt: string | null }> {
    this.assertAdmin(actor);
    const { profiles } = await this.listPubliclyEligibleProfiles();
    if (profiles.length === 0) return { latestMutationAt: null };
    const profileIds = profiles.map((profile) => profile.id);
    const [profile, availability] = await Promise.all([
      this.profileRepo.createQueryBuilder('profile')
        .select('MAX(profile.updatedAt)', 'max')
        .where('profile.id IN (:...profileIds)', { profileIds })
        .getRawOne<{ max: Date | string | null }>(),
      this.availabilityRepo.createQueryBuilder('availability')
        .select('MAX(availability.updatedAt)', 'max')
        .where('availability.mentorId IN (:...profileIds)', { profileIds })
        .getRawOne<{ max: Date | string | null }>(),
    ]);
    const mutations = [profile?.max, availability?.max]
      .filter((value): value is Date | string => value !== null && value !== undefined)
      .map((value) => (value instanceof Date ? value : new Date(value)));
    if (mutations.length === 0) return { latestMutationAt: null };
    return { latestMutationAt: new Date(Math.max(...mutations.map((value) => value.getTime()))).toISOString() };
  }

  private async listPubliclyEligibleProfiles(): Promise<{
    profiles: MentorProfile[];
    membersById: Map<string, Member>;
  }> {
    const profiles = await this.profileRepo.find({ where: { active: true }, order: { createdAt: 'ASC' } });
    if (profiles.length === 0) return { profiles: [], membersById: new Map() };
    const members = await this.memberRepo.findBy({
      id: In(profiles.map((profile) => profile.memberId)),
      isActive: true,
    });
    const membersById = new Map(members.map((member) => [member.id, member]));
    const validDesignations = await this.designationRepo.find({
      where: {
        memberId: In(profiles.map((profile) => profile.memberId)),
        targetType: 'program',
        targetKey: 'mentoria',
        designation: 'mentor',
        status: 'active',
        validUntil: Raw((alias) => `(${alias} IS NULL OR ${alias} > NOW())`),
      },
    });
    const validMemberIds = new Set(validDesignations.map((designation) => designation.memberId));
    return {
      profiles: profiles.filter(
        (profile) => membersById.has(profile.memberId) && validMemberIds.has(profile.memberId),
      ),
      membersById,
    };
  }

  private async requireActiveProfile(actor: JwtPayload): Promise<MentorProfile> {
    const profile = await this.profileRepo.findOneBy({ memberId: actor.sub, active: true });
    if (!profile) throw new ForbiddenException('É necessário ser um mentor ativo.');
    return profile;
  }

  private assertAdmin(actor: JwtPayload): void {
    if (!actor.roles?.includes(MemberRole.ADMIN)) {
      throw new ForbiddenException('Somente admin pode gerenciar candidaturas de mentores.');
    }
  }
}
