import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { DataSource, In, IsNull, QueryRunner, Raw, Repository } from 'typeorm';
import { AuditService } from '../audit/audit.service';
import { AuditAction } from '../audit/entities/audit-log.entity';
import { PaginatedResultDto } from '../ledger/dto/paginated-result.dto';
import { Member, MemberRole } from '../members/entities/member.entity';
import { MentorProfile } from '../mentorship/entities/mentor-profile.entity';
import { designationTargetError } from './designation-target';
import {
  Designation,
  DesignationStatus,
  MemberDesignation,
  TargetType,
} from './entities/member-designation.entity';

export const DERIVED_ROLE_RULES = {
  diretor: [{ targetType: 'directorate', designation: 'director' }],
  voluntario: [
    { targetType: 'directorate', designation: 'volunteer' },
    { targetType: 'directorate', designation: 'director' },
  ],
  mentor: [
    { targetType: 'program', targetKey: 'mentoria', designation: 'mentor' },
    { targetType: 'extension_project', designation: 'mentor' },
  ],
  gestor_universitario: [
    {
      targetType: 'program',
      targetKey: 'universitario',
      designation: 'manager',
    },
  ],
} as const;

export interface DesignationActor {
  actorId: string;
  actorHandle: string;
}

export interface GrantDesignationInput {
  memberId: string;
  targetType: TargetType;
  targetId?: string;
  targetKey?: string;
  designation: Designation;
  appointedById: string;
  status?: DesignationStatus;
  validUntil?: Date | null;
  applicationNotes?: string | null;
}

export interface DesignationQuery {
  targetType: TargetType;
  targetId?: string;
  targetKey?: string;
  designation: Designation;
}

export interface ListDesignationsAdminQuery {
  memberId?: string;
  targetType?: TargetType;
  targetId?: string;
  targetKey?: string;
  designation?: Designation;
  status?: DesignationStatus;
  page?: number;
  limit?: number;
}

/** Linha da consulta administrativa — inclui identidade do membro para a UI. */
export interface AdminDesignationListItem {
  id: string;
  memberId: string;
  memberHandle: string | null;
  memberName: string | null;
  targetType: TargetType;
  targetId: string | null;
  targetKey: string | null;
  designation: Designation;
  status: DesignationStatus;
  appointedById: string;
  confirmedById: string | null;
  confirmedAt: Date | null;
  endedAt: Date | null;
  createdAt: Date;
}

type DerivedRole = keyof typeof DERIVED_ROLE_RULES;

export const DERIVED_ROLES = Object.keys(DERIVED_ROLE_RULES) as DerivedRole[];
const CACHE_TTL_MS = 60_000;
const SINGLE_TARGET_RULES = [
  { targetType: 'community', designation: 'responsible' },
  { targetType: 'ies', designation: 'ambassador' },
  { targetType: 'directorate', designation: 'director' },
  { targetType: 'extension_project', designation: 'mentor' },
  { targetType: 'company', designation: 'responsible' },
] as const;

@Injectable()
export class DesignationsService {
  private readonly cache = new Map<
    string,
    { value: boolean; expiresAt: number }
  >();

  constructor(
    @InjectRepository(MemberDesignation)
    private readonly repo: Repository<MemberDesignation>,
    @InjectRepository(Member)
    private readonly membersRepo: Repository<Member>,
    private readonly dataSource: DataSource,
    private readonly audit: AuditService,
  ) {}

  invalidateCache(): void {
    this.cache.clear();
  }

  async hasDesignation(
    memberId: string,
    query: DesignationQuery,
  ): Promise<boolean> {
    const key = JSON.stringify([
      memberId,
      query.targetType,
      query.targetId ?? null,
      query.targetKey ?? null,
      query.designation,
    ]);
    const cached = this.cache.get(key);
    if (cached && cached.expiresAt > Date.now()) return cached.value;

    const designation = await this.repo.findOne({
      where: {
        memberId,
        status: 'active',
        targetType: query.targetType,
        targetId: query.targetId ?? IsNull(),
        targetKey: query.targetKey ?? IsNull(),
        designation: query.designation,
        validUntil: Raw((alias) => `(${alias} IS NULL OR ${alias} > NOW())`),
      },
    });
    const value = !!designation;
    this.cache.set(key, { value, expiresAt: Date.now() + CACHE_TTL_MS });
    return value;
  }

  async hasAnyDesignation(
    memberId: string,
    query: Pick<DesignationQuery, 'targetType' | 'designation'>,
  ): Promise<boolean> {
    const key = JSON.stringify([
      'any-target',
      memberId,
      query.targetType,
      query.designation,
    ]);
    const cached = this.cache.get(key);
    if (cached && cached.expiresAt > Date.now()) return cached.value;

    const designation = await this.repo.findOne({
      where: {
        memberId,
        status: 'active',
        targetType: query.targetType,
        designation: query.designation,
      },
    });
    const value = !!designation;
    this.cache.set(key, { value, expiresAt: Date.now() + CACHE_TTL_MS });
    return value;
  }

  async grant(
    input: GrantDesignationInput,
    actor: DesignationActor,
    queryRunner?: QueryRunner,
  ): Promise<MemberDesignation> {
    const targetError = designationTargetError(input);
    if (targetError) throw new BadRequestException(targetError);

    let wrote = false;
    const work = async (runner: QueryRunner) => {
      const repo = this.designationRepo(runner);
      const existing = await repo.findOne({
        where: this.activeIdentityWhere(input),
      });
      if (existing?.memberId === input.memberId) return existing;

      if ((input.status ?? 'active') === 'active') {
        await this.assertNoActiveConflict(repo, input);
      }

      const designation = repo.create({
        ...input,
        targetId: input.targetId ?? null,
        targetKey: input.targetKey ?? null,
        status: input.status ?? 'active',
      });
      const created = await repo.save(designation);
      wrote = true;
      await this.syncMemberWithRunner(runner, input.memberId, actor);
      return created;
    };
    const saved = queryRunner
      ? await work(queryRunner)
      : await this.inTransaction(work);

    if (!wrote) return saved;
    this.cache.clear();
    await this.audit.log({
      action: AuditAction.DESIGNATION_GRANTED,
      actorId: actor.actorId,
      actorHandle: actor.actorHandle,
      targetId: input.memberId,
      targetType: 'member',
      details: {
        designationId: saved.id,
        targetType: input.targetType,
        targetId: input.targetId ?? null,
        targetKey: input.targetKey ?? null,
        designation: input.designation,
        status: saved.status,
      },
    });
    return saved;
  }

  async confirm(
    id: string,
    actor: DesignationActor,
  ): Promise<MemberDesignation> {
    const { designation: saved, transitioned } = await this.inTransaction(
      async (queryRunner) => {
        const repo = this.designationRepo(queryRunner);
        const designation = await this.requireDesignation(repo, id);
        if (designation.status === 'active') {
          return { designation, transitioned: false };
        }
        if (designation.status !== 'pending') {
          throw new ConflictException(
            'Somente designações pendentes podem ser confirmadas.',
          );
        }

        await this.assertNoActiveConflict(repo, designation, designation.id);
        designation.status = 'active';
        designation.confirmedAt = new Date();
        designation.confirmedById = actor.actorId;
        const confirmed = await repo.save(designation);
        await this.syncMemberWithRunner(
          queryRunner,
          designation.memberId,
          actor,
        );
        return { designation: confirmed, transitioned: true };
      },
    );

    if (transitioned) {
      this.cache.clear();
      await this.audit.log({
        action: AuditAction.DESIGNATION_CONFIRMED,
        actorId: actor.actorId,
        actorHandle: actor.actorHandle,
        targetId: saved.memberId,
        targetType: 'member',
        details: { designationId: saved.id, status: saved.status },
      });
    }
    return saved;
  }

  async revoke(
    id: string,
    actor: DesignationActor,
  ): Promise<MemberDesignation> {
    const { designation: saved, transitioned } = await this.inTransaction(
      async (queryRunner) => {
        const repo = this.designationRepo(queryRunner);
        const designation = await this.requireDesignation(repo, id);
        if (
          designation.status === 'removed' ||
          designation.status === 'ended'
        ) {
          return { designation, transitioned: false };
        }

        designation.status = 'removed';
        designation.endedAt = new Date();
        const revoked = await repo.save(designation);
        await this.syncMemberWithRunner(
          queryRunner,
          designation.memberId,
          actor,
        );
        return { designation: revoked, transitioned: true };
      },
    );

    if (transitioned) {
      this.cache.clear();
      await this.audit.log({
        action: AuditAction.DESIGNATION_REVOKED,
        actorId: actor.actorId,
        actorHandle: actor.actorHandle,
        targetId: saved.memberId,
        targetType: 'member',
        details: { designationId: saved.id, status: saved.status },
      });
    }
    return saved;
  }

  listActive(memberId: string): Promise<MemberDesignation[]> {
    return this.repo.find({
      where: { memberId, status: 'active' },
      order: { createdAt: 'ASC' },
    });
  }

  /**
   * Consulta administrativa paginada — autorizada com o mesmo escopo da
   * revogação (admin). Enriquece as linhas com handle/nome do membro para a
   * UI sem expor campos internos (tokens, e-mails secundários, opt-ins).
   */
  async listAdmin(
    query: ListDesignationsAdminQuery,
  ): Promise<PaginatedResultDto<AdminDesignationListItem>> {
    const page = Math.max(1, Math.floor(query.page ?? 1));
    const limit = Math.min(Math.max(1, Math.floor(query.limit ?? 50)), 100);
    const where: Record<string, unknown> = {};
    if (query.memberId) where.memberId = query.memberId;
    if (query.targetType) where.targetType = query.targetType;
    if (query.targetId) where.targetId = query.targetId;
    if (query.targetKey) where.targetKey = query.targetKey;
    if (query.designation) where.designation = query.designation;
    if (query.status) where.status = query.status;

    const [rows, total] = await this.repo.findAndCount({
      where,
      order: { createdAt: 'DESC' },
      skip: (page - 1) * limit,
      take: limit,
    });

    const memberIds = [...new Set(rows.map((row) => row.memberId))];
    const members = memberIds.length
      ? await this.membersRepo.find({
          where: { id: In(memberIds) },
          select: ['id', 'githubHandle', 'name'],
        })
      : [];
    const memberById = new Map(members.map((m) => [m.id, m]));

    return {
      data: rows.map((row) => ({
        id: row.id,
        memberId: row.memberId,
        memberHandle: memberById.get(row.memberId)?.githubHandle ?? null,
        memberName: memberById.get(row.memberId)?.name ?? null,
        targetType: row.targetType,
        targetId: row.targetId,
        targetKey: row.targetKey,
        designation: row.designation,
        status: row.status,
        appointedById: row.appointedById,
        confirmedById: row.confirmedById,
        confirmedAt: row.confirmedAt,
        endedAt: row.endedAt,
        createdAt: row.createdAt,
      })),
      total,
      page,
      limit,
      totalPages: Math.ceil(total / limit),
    };
  }

  async syncMember(memberId: string): Promise<void> {
    await this.inTransaction(async (queryRunner) => {
      await this.syncMemberWithRunner(queryRunner, memberId);
    });
  }

  private async syncMemberWithRunner(
    queryRunner: QueryRunner,
    memberId: string,
    actor?: DesignationActor,
  ): Promise<void> {
    await queryRunner.query('SELECT pg_advisory_xact_lock(hashtext($1))', [
      memberId,
    ]);
    const designations = await this.designationRepo(queryRunner).find({
      where: {
        memberId,
        status: 'active',
        validUntil: Raw((alias) => `(${alias} IS NULL OR ${alias} > NOW())`),
      },
    });
    const membersRepo = queryRunner.manager.getRepository(Member);
    const member = await membersRepo.findOne({ where: { id: memberId } });
    if (!member) throw new NotFoundException('Membro não encontrado.');

    const isMentor = designations.some(
      (designation) =>
        designation.targetType === 'program' &&
        designation.targetKey === 'mentoria' &&
        designation.designation === 'mentor',
    );
    const mentorProfilesRepo = queryRunner.manager.getRepository(MentorProfile);
    let mentorProfile = await mentorProfilesRepo.findOneBy({ memberId });
    if (isMentor) {
      if (!mentorProfile) {
        mentorProfile = mentorProfilesRepo.create({
          memberId,
          areas: [],
          focus: null,
          active: true,
          approvedById: actor?.actorId ?? memberId,
        });
      }
      mentorProfile.active = true;
      await mentorProfilesRepo.save(mentorProfile);
    } else if (mentorProfile?.active) {
      mentorProfile.active = false;
      await mentorProfilesRepo.save(mentorProfile);
    }

    const derivedRoles = DERIVED_ROLES.filter((role) =>
      DERIVED_ROLE_RULES[role].some((rule) =>
        designations.some(
          (designation) =>
            designation.targetType === rule.targetType &&
            designation.designation === rule.designation &&
            (!('targetKey' in rule) ||
              designation.targetKey === rule.targetKey),
        ),
      ),
    );
    const manualRoles = member.roles.filter(
      (role) => !DERIVED_ROLES.includes(role as DerivedRole),
    );
    const roles = [
      ...manualRoles,
      ...derivedRoles.filter(
        (role) => !manualRoles.includes(role as MemberRole),
      ),
    ] as MemberRole[];

    if (
      roles.length === member.roles.length &&
      roles.every((role, index) => role === member.roles[index])
    ) {
      return;
    }

    const previousRoles = [...member.roles];
    member.roles = roles;
    await membersRepo.save(member);
    const auditActor = actor ?? {
      actorId: member.id,
      actorHandle: member.githubHandle,
    };
    await this.audit.log({
      action: AuditAction.ROLE_DERIVED,
      actorId: auditActor.actorId,
      actorHandle: auditActor.actorHandle,
      targetId: member.id,
      targetType: 'member',
      details: { previousRoles, roles, derivedRoles },
    });
  }

  private activeIdentityWhere(input: GrantDesignationInput) {
    return {
      memberId: input.memberId,
      targetType: input.targetType,
      targetId: input.targetId ?? IsNull(),
      targetKey: input.targetKey ?? IsNull(),
      designation: input.designation,
      status: 'active' as const,
    };
  }

  private async assertNoActiveConflict(
    repo: Repository<MemberDesignation>,
    input: GrantDesignationInput | MemberDesignation,
    excludeId?: string,
  ): Promise<void> {
    const singleTarget = SINGLE_TARGET_RULES.some(
      (rule) =>
        rule.targetType === input.targetType &&
        rule.designation === input.designation,
    );
    if (singleTarget) {
      const existing = await repo.findOne({
        where: {
          targetType: input.targetType,
          targetId: input.targetId ?? IsNull(),
          designation: input.designation,
          status: 'active',
        },
      });
      if (existing && existing.id !== excludeId) {
        throw new ConflictException(
          'Já existe uma designação ativa para este destino.',
        );
      }
    }

    if (
      input.targetType === 'program' &&
      input.targetKey === 'mentoria' &&
      input.designation === 'mentor'
    ) {
      const existing = await repo.findOne({
        where: {
          memberId: input.memberId,
          targetType: 'program',
          targetKey: 'mentoria',
          designation: 'mentor',
          status: 'active',
        },
      });
      if (existing && existing.id !== excludeId) {
        throw new ConflictException(
          'O membro já possui mentoria ativa neste programa.',
        );
      }
    }
  }

  private async requireDesignation(
    repo: Repository<MemberDesignation>,
    id: string,
  ): Promise<MemberDesignation> {
    const designation = await repo.findOne({ where: { id } });
    if (!designation) throw new NotFoundException('Designação não encontrada.');
    return designation;
  }

  private designationRepo(
    queryRunner: QueryRunner,
  ): Repository<MemberDesignation> {
    return queryRunner.manager.getRepository(MemberDesignation);
  }

  private async inTransaction<T>(
    work: (queryRunner: QueryRunner) => Promise<T>,
  ): Promise<T> {
    const queryRunner = this.dataSource.createQueryRunner();
    await queryRunner.connect();
    await queryRunner.startTransaction();
    try {
      const result = await work(queryRunner);
      await queryRunner.commitTransaction();
      return result;
    } catch (error) {
      await queryRunner.rollbackTransaction();
      throw error;
    } finally {
      await queryRunner.release();
    }
  }
}
