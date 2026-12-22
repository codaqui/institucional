import { BadRequestException, ConflictException, ForbiddenException, Injectable, Logger, NotFoundException } from '@nestjs/common';
import { Cron } from '@nestjs/schedule';
import { InjectRepository } from '@nestjs/typeorm';
import { Between, In, IsNull, LessThan, LessThanOrEqual, Like, MoreThan, Not, Repository } from 'typeorm';
import type { JwtPayload } from '../auth/jwt.strategy';
import { HoursService } from '../hours/hours.service';
import { EmailService } from '../notifications/email.service';
import {
  EMAIL_TEMPLATE_MENTORSHIP_CANCELLED_MENTOR,
  EMAIL_TEMPLATE_MENTORSHIP_CONFIRMED_MENTOR,
  EMAIL_TEMPLATE_MENTORSHIP_CONFIRMED_PENDING_LINK,
  EMAIL_TEMPLATE_MENTORSHIP_CONFIRMED_PENDING_LINK_MENTOR,
  EMAIL_TEMPLATE_MENTORSHIP_MEET_LINK_UPDATED,
  EMAIL_TEMPLATE_MENTORSHIP_MEET_LINK_UPDATED_MENTOR,
  EMAIL_TEMPLATE_MENTORSHIP_REMINDER_D1_PENDING_LINK,
} from '../notifications/default-templates';
import { Member, MemberRole } from '../members/entities/member.entity';
import { buildMentorshipCalendar } from './calendar';
import { ListMySessionsQueryDto } from './dto/mentorship.dto';
import { MentorProfile } from './entities/mentor-profile.entity';
import { MentorshipSession, MentorshipSessionStatus } from './entities/mentorship-session.entity';
import { normalizeMentorshipMeetLink } from './meeting-link';

@Injectable()
export class SessionsService {
  constructor(
    @InjectRepository(MentorshipSession)
    private readonly sessionRepo: Repository<MentorshipSession>,
    @InjectRepository(MentorProfile)
    private readonly profileRepo: Repository<MentorProfile>,
    private readonly hours: HoursService,
    private readonly emailService: EmailService,
    @InjectRepository(Member)
    private readonly memberRepo: Repository<Member>,
  ) {}

  async getByToken(token: string) {
    const session = await this.sessionRepo.findOneBy({ token });
    if (!session) throw new NotFoundException('Sessão não encontrada.');
    return {
      scheduledAt: session.scheduledAt,
      durationMin: session.durationMin,
      timeZone: session.timeZone,
      status: session.status,
      meetLink: session.meetLink,
      menteeName: session.menteeName,
      menteeEmail: session.menteeEmail,
      topicTags: session.topicTags,
      rating: session.rating,
      feedback: session.feedback,
      cancelReason: session.cancelReason,
    };
  }

  async listForMentor(actor: JwtPayload) {
    await this.requireMentor(actor);
    const sessions = await this.sessionRepo.find({ where: { mentorId: (await this.requireMentor(actor)).id }, order: { scheduledAt: 'DESC' } });
    return this.withMenteeMembers(sessions);
  }

  async listForAdmin(actor: JwtPayload, page = 1, limit = 25) {
    if (!actor.roles?.includes(MemberRole.ADMIN)) throw new ForbiddenException('Somente admin pode listar todas as sessões.');
    const [sessions, total] = await this.sessionRepo.findAndCount({
      order: { scheduledAt: 'DESC' },
      skip: (page - 1) * limit,
      take: limit,
    });
    const data = await this.withMenteeMembers(sessions);
    return { data, total, page, totalPages: Math.ceil(total / limit), limit };
  }

  async listForMentee(actor: JwtPayload, query: ListMySessionsQueryDto) {
    const page = query.page ?? 1;
    const limit = query.limit ?? 10;
    const now = new Date();
    const where = query.period === 'history'
      ? [
          { menteeMemberId: actor.sub, scheduledAt: LessThanOrEqual(now) },
          {
            menteeMemberId: actor.sub,
            status: In([
              MentorshipSessionStatus.COMPLETED,
              MentorshipSessionStatus.CANCELED,
              MentorshipSessionStatus.NO_SHOW,
            ]),
          },
        ]
      : {
          menteeMemberId: actor.sub,
          status: In([MentorshipSessionStatus.REQUESTED, MentorshipSessionStatus.CONFIRMED]),
          scheduledAt: MoreThan(now),
        };
    const [sessions, total] = await this.sessionRepo.findAndCount({
      where,
      order: { scheduledAt: query.period === 'history' ? 'DESC' : 'ASC' },
      skip: (page - 1) * limit,
      take: limit,
    });
    const data = await this.withMentorSummaries(sessions);
    return { data, total, page, totalPages: Math.ceil(total / limit), limit };
  }

  async getForMentee(id: string, actor: JwtPayload) {
    const session = await this.sessionRepo.findOneBy({ id, menteeMemberId: actor.sub });
    if (!session) throw new NotFoundException('Sessão não encontrada.');
    const [projected] = await this.withMentorSummaries([session]);
    return projected;
  }

  async assignMentee(id: string, memberId: string, actor: JwtPayload) {
    const session = await this.requireSession(id);
    await this.assertMentor(session, actor);
    const member = await this.memberRepo.findOneBy({ id: memberId, isActive: true });
    if (!member) throw new NotFoundException('Membro ativo não encontrado.');
    session.menteeMemberId = member.id;
    const saved = await this.sessionRepo.save(session);
    const [enriched] = await this.withMenteeMembers([saved]);
    return enriched;
  }

  async confirm(id: string, meetLink: string | undefined, actor: JwtPayload) {
    const normalizedLink = meetLink === undefined ? null : normalizeMentorshipMeetLink(meetLink);
    const { saved, profile } = await this.sessionRepo.manager.transaction(async (manager) => {
      const repo = manager.getRepository(MentorshipSession);
      const session = await repo.findOne({
        where: { id },
        lock: { mode: 'pessimistic_write' },
      });
      if (!session) throw new NotFoundException('Sessão não encontrada.');
      const mentorProfile = await this.assertMentor(session, actor);
      if (session.status !== MentorshipSessionStatus.REQUESTED) {
        throw new ConflictException('Somente sessões solicitadas podem ser confirmadas.');
      }
      session.status = MentorshipSessionStatus.CONFIRMED;
      session.meetLink = normalizedLink;
      const persisted = await repo.save(session);
      return { saved: persisted, profile: mentorProfile };
    });
    try {
      await this.notifyConfirmed(saved, profile);
    } catch (error) {
      Logger.warn(`Sessão ${saved.id} confirmada, mas a notificação falhou: ${String(error)}`, SessionsService.name);
    }
    return saved;
  }

  async updateMeetLink(id: string, meetLink: string, actor: JwtPayload) {
    const normalizedLink = normalizeMentorshipMeetLink(meetLink);
    const { saved, profile, changed } = await this.sessionRepo.manager.transaction(async (manager) => {
      const repo = manager.getRepository(MentorshipSession);
      const session = await repo.findOne({
        where: { id },
        lock: { mode: 'pessimistic_write' },
      });
      if (!session) throw new NotFoundException('Sessão não encontrada.');
      const mentorProfile = await this.assertMentor(session, actor);
      if (session.status !== MentorshipSessionStatus.CONFIRMED) {
        throw new ConflictException('Somente sessões confirmadas podem ter o link atualizado.');
      }
      let existingNormalized: string | null = null;
      if (session.meetLink) {
        try {
          existingNormalized = normalizeMentorshipMeetLink(session.meetLink);
        } catch {
          existingNormalized = session.meetLink.trim();
        }
      }
      if (existingNormalized === normalizedLink) {
        return { saved: session, profile: mentorProfile, changed: false };
      }
      session.meetLink = normalizedLink;
      const persisted = await repo.save(session);
      return { saved: persisted, profile: mentorProfile, changed: true };
    });
    if (changed) {
      try {
        await this.notifySessionParticipants(
          saved,
          profile,
          {
            mentee: EMAIL_TEMPLATE_MENTORSHIP_MEET_LINK_UPDATED,
            mentor: EMAIL_TEMPLATE_MENTORSHIP_MEET_LINK_UPDATED_MENTOR,
          },
          'atualizada com link',
        );
      } catch (error) {
        Logger.warn(`Sessão ${saved.id} atualizada com link, mas a notificação falhou: ${String(error)}`, SessionsService.name);
      }
    }
    return saved;
  }

  /** Avisa mentorado e mentor com o mesmo ICS; falha de um não bloqueia o outro. */
  private async notifyConfirmed(session: MentorshipSession, profile: MentorProfile): Promise<void> {
    const templates = session.meetLink
      ? {
          mentee: 'mentorship-confirmed',
          mentor: EMAIL_TEMPLATE_MENTORSHIP_CONFIRMED_MENTOR,
        }
      : {
          mentee: EMAIL_TEMPLATE_MENTORSHIP_CONFIRMED_PENDING_LINK,
          mentor: EMAIL_TEMPLATE_MENTORSHIP_CONFIRMED_PENDING_LINK_MENTOR,
        };
    await this.notifySessionParticipants(session, profile, templates, 'confirmada');
  }

  private async notifySessionParticipants(
    session: MentorshipSession,
    profile: MentorProfile,
    templates: { mentee: string; mentor: string },
    actionLabel: string,
  ): Promise<void> {
    const calendar = buildMentorshipCalendar(session);
    const refs = { eventId: null, registrationId: session.id };
    const attachments = [calendar.attachment];
    const baseContext = {
      eventTitle: 'Mentoria Codaqui',
      eventStartAt: session.scheduledAt,
      eventTimeZone: session.timeZone,
      ...(session.meetLink ? { meetLink: session.meetLink } : {}),
      sessionUrl: calendar.sessionUrl,
      calendarUrl: calendar.calendarUrl,
    };
    try {
      await this.emailService.sendTemplate(
        templates.mentee,
        session.menteeEmail,
        {
          attendeeName: session.menteeName,
          ...baseContext,
        },
        refs,
        attachments,
      );
    } catch (error) {
      Logger.warn(`Sessão ${session.id} ${actionLabel}, mas a notificação ao mentorado falhou: ${String(error)}`, SessionsService.name);
    }
    try {
      const mentor = await this.memberRepo.findOneBy({ id: profile.memberId });
      if (!mentor?.email) return;
      await this.emailService.sendTemplate(
        templates.mentor,
        mentor.email,
        {
          attendeeName: mentor.name,
          menteeName: session.menteeName,
          ...baseContext,
        },
        refs,
        attachments,
      );
    } catch (error) {
      Logger.warn(`Sessão ${session.id} ${actionLabel}, mas a notificação ao mentor falhou: ${String(error)}`, SessionsService.name);
    }
  }

  complete(id: string, actor: JwtPayload) {
    return this.sessionRepo.manager.transaction(async (manager) => {
      const repo = manager.getRepository(MentorshipSession);
      const session = await repo.findOne({
        where: { id },
        lock: { mode: 'pessimistic_write' },
      });
      if (!session) throw new NotFoundException('Sessão não encontrada.');
      const profile = await this.assertMentor(session, actor);
      if (session.status !== MentorshipSessionStatus.CONFIRMED) {
        throw new ConflictException('Somente sessões confirmadas podem ser concluídas.');
      }
      if (session.scheduledAt > new Date()) throw new ConflictException('A sessão ainda não ocorreu.');
      session.status = MentorshipSessionStatus.COMPLETED;
      session.completedAt = new Date();
      const saved = await repo.save(session);
      await this.hours.recordMentorshipSession({ ...saved, mentorId: profile.memberId }, manager);
      return saved;
    });
  }

  async noShow(id: string, actor: JwtPayload) {
    const session = await this.requireSession(id);
    await this.assertMentor(session, actor);
    if (session.status !== MentorshipSessionStatus.CONFIRMED) {
      throw new ConflictException('Somente sessões confirmadas podem virar no-show.');
    }
    if (session.scheduledAt > new Date()) throw new ConflictException('A sessão ainda não ocorreu.');
    session.status = MentorshipSessionStatus.NO_SHOW;
    return this.sessionRepo.save(session);
  }

  async cancel(id: string, reason: string, actor?: JwtPayload) {
    return this.cancelWithAuthorization(
      id,
      reason,
      actor ? async (session) => { await this.assertMentor(session, actor); } : undefined,
    );
  }

  async cancelByMentee(id: string, reason: string, actor: JwtPayload) {
    await this.cancelWithAuthorization(id, reason, async (session) => {
      if (session.menteeMemberId !== actor.sub) {
        throw new NotFoundException('Sessão não encontrada.');
      }
    });
    return this.getForMentee(id, actor);
  }

  private async cancelWithAuthorization(
    id: string,
    reason: string,
    authorize?: (session: MentorshipSession) => Promise<void>,
  ) {
    if (reason.trim().length < 3 || reason.trim().length > 500) {
      throw new BadRequestException('Informe um motivo de 3 a 500 caracteres.');
    }
    // Transição serializada (mesmo padrão do complete): o lock da linha
    // garante que retry/concorrência enxergue o status CANCELED e não
    // duplique notificações.
    const saved = await this.sessionRepo.manager.transaction(async (manager) => {
      const repo = manager.getRepository(MentorshipSession);
      const session = await repo.findOne({
        where: { id },
        lock: { mode: 'pessimistic_write' },
      });
      if (!session) throw new NotFoundException('Sessão não encontrada.');
      if (authorize) await authorize(session);
      if (![MentorshipSessionStatus.REQUESTED, MentorshipSessionStatus.CONFIRMED].includes(session.status)) {
        throw new ConflictException('Esta sessão não pode mais ser cancelada.');
      }
      session.status = MentorshipSessionStatus.CANCELED;
      session.cancelReason = reason.trim();
      return repo.save(session);
    });
    // Pós-commit: falha de notificação não desfaz o cancelamento.
    await this.notifyCancelled(saved);
    return saved;
  }

  /**
   * Avisa mentorado e mentor do cancelamento; falha de um não bloqueia o
   * outro. Todo o caminho pós-commit é log-and-continue: uma rejeição aqui
   * não pode desfazer o cancelamento persistido nem virar 500 para o cliente.
   */
  private async notifyCancelled(session: MentorshipSession): Promise<void> {
    const refs = { eventId: null, registrationId: session.id };
    try {
      await this.emailService.sendTemplate(
        'mentorship-cancelled',
        session.menteeEmail,
        {
          attendeeName: session.menteeName,
          eventTitle: 'Mentoria Codaqui',
          eventStartAt: session.scheduledAt,
          eventTimeZone: session.timeZone,
          cancelReason: session.cancelReason,
        },
        refs,
      );
    } catch (error) {
      Logger.warn(`Sessão ${session.id} cancelada, mas a notificação ao mentorado falhou: ${String(error)}`, SessionsService.name);
    }
    try {
      const profile = await this.profileRepo.findOneBy({ id: session.mentorId });
      const mentor = profile
        ? await this.memberRepo.findOneBy({ id: profile.memberId })
        : null;
      if (!mentor?.email) return;
      await this.emailService.sendTemplate(
        EMAIL_TEMPLATE_MENTORSHIP_CANCELLED_MENTOR,
        mentor.email,
        {
          attendeeName: mentor.name,
          menteeName: session.menteeName,
          eventTitle: 'Mentoria Codaqui',
          eventStartAt: session.scheduledAt,
          eventTimeZone: session.timeZone,
          cancelReason: session.cancelReason,
        },
        refs,
      );
    } catch (error) {
      Logger.warn(`Sessão ${session.id} cancelada, mas a notificação ao mentor falhou: ${String(error)}`, SessionsService.name);
    }
  }

  async rate(token: string, rating: number, feedback?: string) {
    this.assertValidRating(rating);
    const session = await this.sessionRepo.findOneBy({ token });
    if (!session) throw new NotFoundException('Sessão não encontrada.');
    await this.persistRating(session, rating, feedback);
    return this.getByToken(token);
  }

  async rateByMentee(id: string, rating: number, feedback: string | undefined, actor: JwtPayload) {
    this.assertValidRating(rating);
    const session = await this.sessionRepo.findOneBy({ id, menteeMemberId: actor.sub });
    if (!session) throw new NotFoundException('Sessão não encontrada.');
    await this.persistRating(session, rating, feedback);
    return this.getForMentee(id, actor);
  }

  private assertValidRating(rating: number): void {
    if (!Number.isInteger(rating) || rating < 1 || rating > 5) {
      throw new BadRequestException('A avaliação deve ser entre 1 e 5.');
    }
  }

  private async persistRating(session: MentorshipSession, rating: number, feedback?: string) {
    if (session.status !== MentorshipSessionStatus.COMPLETED) {
      throw new ConflictException('Somente sessões concluídas podem ser avaliadas.');
    }
    session.rating = rating;
    session.feedback = feedback?.trim() || null;
    await this.sessionRepo.save(session);
  }

  async cancelByToken(token: string, reason: string) {
    const session = await this.sessionRepo.findOneBy({ token });
    if (!session) throw new NotFoundException('Sessão não encontrada.');
    await this.cancel(session.id, reason);
    return this.getByToken(token);
  }

  @Cron('20 9 * * *')
  async sendDayBeforeReminders(): Promise<void> {
    const now = Date.now();
    const sessions = await this.sessionRepo.find({
      where: {
        status: MentorshipSessionStatus.CONFIRMED,
        scheduledAt: Between(
          new Date(now + 12 * 3_600_000),
          new Date(now + 36 * 3_600_000),
        ),
      },
    });
    await Promise.all(sessions.map((session) => {
      const calendar = buildMentorshipCalendar(session);
      const meetLink = session.meetLink?.trim() || null;
      return this.emailService.sendTemplate(
        meetLink
          ? 'mentorship-reminder-d1'
          : EMAIL_TEMPLATE_MENTORSHIP_REMINDER_D1_PENDING_LINK,
        session.menteeEmail,
        {
          attendeeName: session.menteeName,
          eventTitle: 'Mentoria Codaqui',
          eventStartAt: session.scheduledAt,
          eventTimeZone: session.timeZone,
          ...(meetLink ? { meetLink } : {}),
          sessionUrl: calendar.sessionUrl,
          calendarUrl: calendar.calendarUrl,
        },
        { eventId: null, registrationId: session.id },
      );
    }));
  }

  @Cron('30 3 * * *')
  async anonymizeExpiredGuests(): Promise<void> {
    const cutoff = new Date(Date.now() - 365 * 24 * 3_600_000);
    const guests = await this.sessionRepo.find({
      where: {
        menteeMemberId: IsNull(),
        scheduledAt: LessThan(cutoff),
        menteeEmail: Not(Like('anon-%@anon.invalid')),
      },
    });
    await Promise.all(guests.map((guest) => {
      guest.menteeName = 'Participante anonimizado';
      guest.menteeEmail = `anon-${guest.id}@anon.invalid`;
      return this.sessionRepo.save(guest);
    }));
    if (guests.length > 0) {
      Logger.log(`${guests.length} sessões de convidados anonimizadas após 12 meses.`, SessionsService.name);
    }
  }

  private async withMentorSummaries(sessions: MentorshipSession[]) {
    if (sessions.length === 0) return [];
    const profileIds = [...new Set(sessions.map((session) => session.mentorId))];
    const profiles = await this.profileRepo.findBy({ id: In(profileIds) });
    const memberIds = [...new Set(profiles.map((profile) => profile.memberId))];
    const members = memberIds.length
      ? await this.memberRepo.findBy({ id: In(memberIds) })
      : [];
    const profilesById = new Map(profiles.map((profile) => [profile.id, profile]));
    const membersById = new Map(members.map((member) => [member.id, member]));
    return sessions.map((session) => {
      const profile = profilesById.get(session.mentorId);
      const member = profile ? membersById.get(profile.memberId) : undefined;
      return {
        id: session.id,
        mentor: {
          name: member?.name ?? 'Mentor',
          handle: member?.githubHandle ?? '',
          avatarUrl: member?.avatarUrl ?? null,
        },
        topicTags: session.topicTags,
        scheduledAt: session.scheduledAt,
        durationMin: session.durationMin,
        timeZone: session.timeZone,
        status: session.status,
        meetLink: session.meetLink,
        rating: session.rating,
        feedback: session.feedback,
        cancelReason: session.cancelReason,
        createdAt: session.createdAt,
        updatedAt: session.updatedAt,
      };
    });
  }

  private async withMenteeMembers(sessions: MentorshipSession[]) {
    const memberIds = [
      ...new Set(
        sessions
          .map((session) => session.menteeMemberId)
          .filter((id): id is string => Boolean(id)),
      ),
    ];
    const members = memberIds.length
      ? await this.memberRepo.findBy({ id: In(memberIds), isActive: true })
      : [];
    const membersById = new Map(members.map((member) => [member.id, member]));
    return sessions.map((session) => {
      const member = session.menteeMemberId
        ? membersById.get(session.menteeMemberId)
        : undefined;
      return {
        ...session,
        menteeMember: member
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

  private async requireSession(id: string): Promise<MentorshipSession> {
    const session = await this.sessionRepo.findOneBy({ id });
    if (!session) throw new NotFoundException('Sessão não encontrada.');
    return session;
  }

  private async requireMentor(actor: JwtPayload): Promise<MentorProfile> {
    const profile = await this.profileRepo.findOneBy({ memberId: actor.sub, active: true });
    if (!profile) throw new ForbiddenException('É necessário ser um mentor ativo.');
    return profile;
  }

  private async assertMentor(session: MentorshipSession, actor: JwtPayload): Promise<MentorProfile> {
    if (actor.roles?.includes(MemberRole.ADMIN)) {
      const profile = await this.profileRepo.findOneBy({ id: session.mentorId, active: true });
      if (!profile) throw new ForbiddenException('O mentor da sessão não está ativo.');
      return profile;
    }
    const profile = await this.requireMentor(actor);
    if (session.mentorId !== profile.id) {
      throw new ForbiddenException('Somente o mentor da sessão pode executar esta ação.');
    }
    return profile;
  }
}
