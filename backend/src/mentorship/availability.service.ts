import { BadRequestException, ConflictException, ForbiddenException, Injectable, Logger } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { In, MoreThanOrEqual, Raw, Repository } from 'typeorm';
import { randomUUID } from 'node:crypto';
import type { JwtPayload } from '../auth/jwt.strategy';
import { EmailService } from '../notifications/email.service';
import { EMAIL_TEMPLATE_MENTORSHIP_REQUESTED_MENTOR } from '../notifications/default-templates';
import { parseDateTimeLocal } from '../events/events.service';
import { Member } from '../members/entities/member.entity';
import { MentorAvailability } from './entities/mentor-availability.entity';
import { MentorAvailabilityException } from './entities/mentor-availability-exception.entity';
import { MentorProfile } from './entities/mentor-profile.entity';
import { MentorshipSession, MentorshipSessionStatus } from './entities/mentorship-session.entity';
import { AvailabilityRuleDto, ReserveSlotDto } from './dto/mentorship.dto';
import { buildMentorshipCalendar } from './calendar';
import { exceptionBlocks, firstRelevantDate } from './availability-exceptions';

export interface AvailabilitySlot {
  scheduledAt: string;
  durationMin: number;
  timeZone: string;
}

@Injectable()
export class AvailabilityService {
  constructor(
    @InjectRepository(MentorAvailability)
    private readonly availabilityRepo: Repository<MentorAvailability>,
    @InjectRepository(MentorshipSession)
    private readonly sessionRepo: Repository<MentorshipSession>,
    @InjectRepository(MentorProfile)
    private readonly profileRepo: Repository<MentorProfile>,
    private readonly emailService: EmailService,
    @InjectRepository(Member)
    private readonly memberRepo: Repository<Member>,
    @InjectRepository(MentorAvailabilityException)
    private readonly exceptionRepo: Repository<MentorAvailabilityException>,
  ) {}

  async replaceAvailability(weekday: number, rules: AvailabilityRuleDto[], actor: JwtPayload) {
    const profile = await this.profileRepo.findOneBy({ memberId: actor.sub, active: true });
    if (!profile) throw new ForbiddenException('É necessário ser um mentor ativo.');
    if (!Number.isInteger(weekday) || weekday < 0 || weekday > 6) {
      throw new BadRequestException('Dia da semana inválido. Informe um inteiro entre 0 (domingo) e 6 (sábado).');
    }
    const validated: MentorAvailability[] = [];
    for (const rule of rules) {
      const duration = this.durationMinutes(rule.startTime, rule.endTime);
      if (duration <= 0) throw new ConflictException('O início deve ser anterior ao fim.');
      for (const other of validated) {
        if (this.timesOverlap(rule.startTime, rule.endTime, other.startTime, other.endTime)) {
          throw new ConflictException('As regras de disponibilidade se sobrepõem.');
        }
      }
      validated.push({ startTime: rule.startTime, endTime: rule.endTime } as MentorAvailability);
    }
    return this.availabilityRepo.manager.transaction(async (manager) => {
      const locked = await manager.getRepository(MentorProfile).findOne({
        where: { id: profile.id },
        lock: { mode: 'pessimistic_write' },
      });
      if (!locked?.active) throw new ForbiddenException('É necessário ser um mentor ativo.');
      const repo = manager.getRepository(MentorAvailability);
      await repo.delete({ mentorId: profile.id, weekday });
      return repo.save(rules.map((rule) => repo.create({
        mentorId: profile.id,
        weekday,
        startTime: rule.startTime,
        endTime: rule.endTime,
        timeZone: rule.timeZone ?? 'America/Sao_Paulo',
      })));
    });
  }

  async listMyAvailability(actor: JwtPayload): Promise<Array<Pick<MentorAvailability, 'weekday' | 'startTime' | 'endTime' | 'timeZone'>>> {
    const profile = await this.profileRepo.findOneBy({ memberId: actor.sub, active: true });
    if (!profile) throw new ForbiddenException('É necessário ser um mentor ativo.');
    const rules = await this.availabilityRepo.find({
      where: { mentorId: profile.id },
      order: { weekday: 'ASC', startTime: 'ASC' },
    });
    return rules.map(({ weekday, startTime, endTime, timeZone }) => ({ weekday, startTime, endTime, timeZone }));
  }

  async listAvailability(mentorId: string, from = new Date()): Promise<AvailabilitySlot[]> {
    const rules = await this.availabilityRepo.find({ where: { mentorId } });
    const until = new Date(from.getTime() + 28 * 86_400_000);
    const sessions = await this.sessionRepo.find({
      where: {
        mentorId,
        status: In([MentorshipSessionStatus.REQUESTED, MentorshipSessionStatus.CONFIRMED]),
        scheduledAt: Raw((alias) => `${alias} >= :from AND ${alias} < :until`, { from, until }),
      },
    });
    // Indisponibilidades pontuais do mentor: valem por cima das regras semanais.
    const exceptions = await this.exceptionRepo.find({
      where: { mentorId, endDate: MoreThanOrEqual(firstRelevantDate(from)) },
    });
    const slots: AvailabilitySlot[] = [];
    const weekdays: Record<string, number> = { Sun: 0, Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6 };
    for (const rule of rules) {
      const formatter = new Intl.DateTimeFormat('en-US', { timeZone: rule.timeZone, weekday: 'short' });
      for (let day = 0; day < 28; day += 1) {
        const date = new Date(from.getTime() + day * 86_400_000);
        const localDate = date.toLocaleDateString('en-CA', { timeZone: rule.timeZone });
        const weekdayName = formatter.formatToParts(date).find((part) => part.type === 'weekday')?.value;
        if (weekdayName === undefined || weekdays[weekdayName] !== rule.weekday) continue;
        const scheduledAt = `${localDate}T${rule.startTime}`;
        const startAt = parseDateTimeLocal(scheduledAt, rule.timeZone);
        if (startAt <= from) continue;
        const durationMin = this.durationMinutes(rule.startTime, rule.endTime);
        const endAt = new Date(startAt.getTime() + durationMin * 60_000);
        const occupied = sessions.some((session) => session.scheduledAt < endAt
          && new Date(session.scheduledAt.getTime() + session.durationMin * 60_000) > startAt);
        const blocked = exceptions.some((exception) =>
          exceptionBlocks(exception, startAt, endAt),
        );
        if (!occupied && !blocked)
          slots.push({ scheduledAt, durationMin, timeZone: rule.timeZone });
      }
    }
    return slots;
  }

  async reserveSlot(input: ReserveSlotDto, actor?: JwtPayload): Promise<MentorshipSession> {
    const profile = await this.profileRepo.findOneBy({ id: input.mentorId, active: true });
    if (!profile) throw new ConflictException('Mentor indisponível.');
    if (!actor && !input.guestConsentAt) throw new ConflictException('Consentimento obrigatório.');
    const weekday = new Date(`${input.scheduledAt.slice(0, 10)}T12:00:00Z`).getUTCDay();

    let session: MentorshipSession;
    try {
      session = await this.sessionRepo.manager.transaction(async (manager) => {
        const repo = manager.getRepository(MentorshipSession);
        const rule = await manager.getRepository(MentorAvailability).findOne({
          where: {
            mentorId: input.mentorId,
            weekday,
            startTime: input.scheduledAt.slice(11, 16),
            endTime: this.endTime(input.scheduledAt, input.durationMin),
          },
          lock: { mode: 'pessimistic_write' },
        });
        if (!rule) throw new ConflictException('Este horário não está disponível.');
        const startAt = parseDateTimeLocal(input.scheduledAt, rule.timeZone);
        if (startAt <= new Date()) throw new ConflictException('Escolha um horário futuro.');
        const endAt = new Date(startAt.getTime() + input.durationMin * 60_000);
        // Lida depois do lock da regra: uma exceção gravada em paralelo trava as
        // regras do mentor, então aqui ela já está visível ou ainda não existe.
        const exceptions = await manager
          .getRepository(MentorAvailabilityException)
          .find({
            where: {
              mentorId: input.mentorId,
              endDate: MoreThanOrEqual(firstRelevantDate(startAt)),
            },
          });
        if (
          exceptions.some((exception) =>
            exceptionBlocks(exception, startAt, endAt),
          )
        ) {
          throw new ConflictException('Este horário não está disponível.');
        }
        const conflict = await repo.findOne({
          where: {
            mentorId: input.mentorId,
            status: In([MentorshipSessionStatus.REQUESTED, MentorshipSessionStatus.CONFIRMED]),
            scheduledAt: Raw((alias) => `${alias} < :endAt AND (${alias} + ("durationMin" * INTERVAL '1 minute')) > :startAt`, { startAt, endAt }),
          },
        });
        if (conflict) throw new ConflictException('Este horário já está reservado.');
        return repo.save(repo.create({
          mentorId: input.mentorId,
          menteeName: input.menteeName.trim(),
          menteeEmail: input.menteeEmail.trim().toLowerCase(),
          menteeMemberId: actor?.sub ?? null,
          topicTags: input.topicTags,
          scheduledAt: startAt,
          durationMin: input.durationMin,
          timeZone: rule.timeZone,
          status: MentorshipSessionStatus.REQUESTED,
          token: randomUUID(),
          guestConsentAt: actor ? null : input.guestConsentAt,
        }));
      });
    } catch (error) {
      if ((error as { code?: string }).code === '23505') {
        throw new ConflictException('Este horário já está reservado.');
      }
      throw error;
    }
    await this.notifyRequested(session, profile);
    return session;
  }

  private async notifyRequested(session: MentorshipSession, profile: MentorProfile): Promise<void> {
    const mentor = await this.memberRepo.findOneBy({ id: profile.memberId });
    const calendar = buildMentorshipCalendar(session);
    const refs = { eventId: null, registrationId: session.id };
    try {
      await this.emailService.sendTemplate(
        'mentorship-requested', session.menteeEmail,
        {
          attendeeName: session.menteeName,
          eventTitle: 'Mentoria Codaqui',
          eventStartAt: session.scheduledAt,
          eventTimeZone: session.timeZone,
          sessionUrl: calendar.sessionUrl,
        },
        refs,
      );
    } catch (error) {
      Logger.warn(`Sessão ${session.id} salva, mas a notificação ao mentorado falhou: ${String(error)}`, AvailabilityService.name);
    }
    if (!mentor?.email) return;
    try {
      await this.emailService.sendTemplate(
        EMAIL_TEMPLATE_MENTORSHIP_REQUESTED_MENTOR, mentor.email,
        {
          attendeeName: mentor.name,
          menteeName: session.menteeName,
          eventTitle: 'Mentoria Codaqui',
          eventStartAt: session.scheduledAt,
          eventTimeZone: session.timeZone,
          sessionUrl: calendar.sessionUrl,
        },
        refs,
      );
    } catch (error) {
      Logger.warn(`Sessão ${session.id} salva, mas a notificação ao mentor falhou: ${String(error)}`, AvailabilityService.name);
    }
  }

  private durationMinutes(startTime: string, endTime: string): number {
    const [startHour, startMinute] = startTime.split(':').map(Number);
    const [endHour, endMinute] = endTime.split(':').map(Number);
    return (endHour * 60 + endMinute) - (startHour * 60 + startMinute);
  }

  private endTime(scheduledAt: string, durationMin: number): string {
    const [hour, minute] = scheduledAt.slice(11, 16).split(':').map(Number);
    const total = hour * 60 + minute + durationMin;
    return `${String(Math.floor(total / 60)).padStart(2, '0')}:${String(total % 60).padStart(2, '0')}`;
  }

  private timesOverlap(startA: string, endA: string, startB: string, endB: string): boolean {
    return startA < endB && endA > startB;
  }
}
