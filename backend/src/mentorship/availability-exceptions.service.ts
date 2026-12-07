import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { EntityManager, In, MoreThanOrEqual, Raw, Repository } from 'typeorm';
import type { JwtPayload } from '../auth/jwt.strategy';
import { parseDateTimeLocal } from '../events/events.service';
import {
  addDays,
  exceptionBlocks,
  firstRelevantDate,
} from './availability-exceptions';
import { AvailabilityExceptionDto } from './dto/mentorship.dto';
import { MentorAvailability } from './entities/mentor-availability.entity';
import { MentorAvailabilityException } from './entities/mentor-availability-exception.entity';
import { MentorProfile } from './entities/mentor-profile.entity';
import {
  MentorshipSession,
  MentorshipSessionStatus,
} from './entities/mentorship-session.entity';

export type AvailabilityExceptionView = Pick<
  MentorAvailabilityException,
  | 'id'
  | 'startDate'
  | 'endDate'
  | 'startTime'
  | 'endTime'
  | 'timeZone'
  | 'reason'
>;

/** Exceção gravada e quantas sessões já marcadas caem dentro dela. */
export type SavedAvailabilityException = AvailabilityExceptionView & {
  scheduledSessions: number;
};

const MAX_RANGE_DAYS = 366;
/** Duração máxima de uma sessão (`durationMin` vai até 240). */
const MAX_SESSION_MS = 240 * 60_000;

const toView = (
  exception: MentorAvailabilityException,
): AvailabilityExceptionView => ({
  id: exception.id,
  startDate: exception.startDate,
  endDate: exception.endDate,
  startTime: exception.startTime,
  endTime: exception.endTime,
  timeZone: exception.timeZone,
  reason: exception.reason,
});

@Injectable()
export class AvailabilityExceptionsService {
  constructor(
    @InjectRepository(MentorAvailabilityException)
    private readonly exceptionRepo: Repository<MentorAvailabilityException>,
    @InjectRepository(MentorProfile)
    private readonly profileRepo: Repository<MentorProfile>,
  ) {}

  /** Exceções do próprio mentor que ainda não passaram, com o motivo. */
  async listMine(actor: JwtPayload): Promise<AvailabilityExceptionView[]> {
    const profile = await this.activeProfile(actor);
    const exceptions = await this.exceptionRepo.find({
      where: {
        mentorId: profile.id,
        endDate: MoreThanOrEqual(firstRelevantDate()),
      },
      order: { startDate: 'ASC', startTime: 'ASC' },
    });
    return exceptions.map(toView);
  }

  create(
    dto: AvailabilityExceptionDto,
    actor: JwtPayload,
  ): Promise<SavedAvailabilityException> {
    return this.save(null, dto, actor);
  }

  update(
    id: string,
    dto: AvailabilityExceptionDto,
    actor: JwtPayload,
  ): Promise<SavedAvailabilityException> {
    return this.save(id, dto, actor);
  }

  async remove(id: string, actor: JwtPayload): Promise<void> {
    const profile = await this.activeProfile(actor);
    const result = await this.exceptionRepo.delete({
      id,
      mentorId: profile.id,
    });
    if (!result.affected)
      throw new NotFoundException('Indisponibilidade não encontrada.');
  }

  private async save(
    id: string | null,
    dto: AvailabilityExceptionDto,
    actor: JwtPayload,
  ): Promise<SavedAvailabilityException> {
    const profile = await this.activeProfile(actor);
    const values = this.validated(dto);
    return this.exceptionRepo.manager.transaction(async (manager) => {
      // Mesma ordem de locks de replaceAvailability: perfil, depois regras.
      // A reserva trava a regra do horário. Com as regras travadas aqui, ela
      // ou termina antes (e a sessão entra na contagem abaixo) ou espera e
      // já encontra a exceção gravada.
      const locked = await manager.getRepository(MentorProfile).findOne({
        where: { id: profile.id },
        lock: { mode: 'pessimistic_write' },
      });
      if (!locked?.active)
        throw new ForbiddenException('É necessário ser um mentor ativo.');
      await manager.getRepository(MentorAvailability).find({
        where: { mentorId: profile.id },
        lock: { mode: 'pessimistic_write' },
      });

      const repo = manager.getRepository(MentorAvailabilityException);
      let exception: MentorAvailabilityException;
      if (id) {
        const existing = await repo.findOneBy({ id, mentorId: profile.id });
        if (!existing)
          throw new NotFoundException('Indisponibilidade não encontrada.');
        exception = Object.assign(existing, values);
      } else {
        exception = repo.create({ mentorId: profile.id, ...values });
      }
      const saved = await repo.save(exception);
      return {
        ...toView(saved),
        scheduledSessions: await this.countScheduledSessions(manager, saved),
      };
    });
  }

  private validated(
    dto: AvailabilityExceptionDto,
  ): Omit<AvailabilityExceptionView, 'id'> {
    const endDate = dto.endDate ?? dto.startDate;
    if (endDate < dto.startDate)
      throw new BadRequestException(
        'A data final deve ser igual ou posterior à inicial.',
      );
    if (addDays(dto.startDate, MAX_RANGE_DAYS) < endDate) {
      throw new BadRequestException('O intervalo pode ter no máximo um ano.');
    }
    const startTime = dto.startTime ?? null;
    const endTime = dto.endTime ?? null;
    if ((startTime === null) !== (endTime === null)) {
      throw new BadRequestException(
        'Informe o início e o fim do horário, ou nenhum dos dois para o dia inteiro.',
      );
    }
    if (startTime !== null && endTime !== null && startTime >= endTime) {
      throw new BadRequestException('O início deve ser anterior ao fim.');
    }
    return {
      startDate: dto.startDate,
      endDate,
      startTime,
      endTime,
      timeZone: dto.timeZone ?? 'America/Sao_Paulo',
      reason: dto.reason?.trim() || null,
    };
  }

  /** Sessões pedidas ou confirmadas dentro da exceção: continuam valendo, e o mentor é avisado. */
  private async countScheduledSessions(
    manager: EntityManager,
    exception: MentorAvailabilityException,
  ): Promise<number> {
    const from = new Date(
      parseDateTimeLocal(
        `${exception.startDate}T00:00`,
        exception.timeZone,
      ).getTime() - MAX_SESSION_MS,
    );
    const until = parseDateTimeLocal(
      `${addDays(exception.endDate, 1)}T00:00`,
      exception.timeZone,
    );
    const sessions = await manager.getRepository(MentorshipSession).find({
      where: {
        mentorId: exception.mentorId,
        status: In([
          MentorshipSessionStatus.REQUESTED,
          MentorshipSessionStatus.CONFIRMED,
        ]),
        scheduledAt: Raw((alias) => `${alias} >= :from AND ${alias} < :until`, {
          from,
          until,
        }),
      },
    });
    return sessions.filter((session) =>
      exceptionBlocks(
        exception,
        session.scheduledAt,
        new Date(session.scheduledAt.getTime() + session.durationMin * 60_000),
      ),
    ).length;
  }

  private async activeProfile(actor: JwtPayload): Promise<MentorProfile> {
    const profile = await this.profileRepo.findOneBy({
      memberId: actor.sub,
      active: true,
    });
    if (!profile)
      throw new ForbiddenException('É necessário ser um mentor ativo.');
    return profile;
  }
}
