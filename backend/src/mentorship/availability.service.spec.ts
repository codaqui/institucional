import { BadRequestException, ConflictException, ForbiddenException } from '@nestjs/common';
import { MoreThanOrEqual } from 'typeorm';
import { AvailabilityService } from './availability.service';
import type { JwtPayload } from '../auth/jwt.strategy';
import { MentorAvailability } from './entities/mentor-availability.entity';
import { MentorAvailabilityException } from './entities/mentor-availability-exception.entity';
import { MentorProfile } from './entities/mentor-profile.entity';
import { MentorshipSession } from './entities/mentorship-session.entity';

const mentorActor: JwtPayload = {
  sub: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', githubId: '1', handle: 'ana', name: 'Ana', email: 'ana@example.test', avatarUrl: '', roles: ['mentor'],
};
const nextMonday = () => {
  const date = new Date();
  date.setUTCDate(date.getUTCDate() + ((8 - date.getUTCDay()) % 7 || 7));
  date.setUTCHours(22, 0, 0, 0);
  return date.toISOString().slice(0, 16);
};

describe('AvailabilityService', () => {
  let service: AvailabilityService;
  let availabilityRepo: Record<string, jest.Mock>;
  let txManager: { getRepository: jest.Mock };
  let sessionRepo: Record<string, jest.Mock>;
  let profileRepo: Record<string, jest.Mock>;
  let emailService: Record<string, jest.Mock>;
  let memberRepo: Record<string, jest.Mock>;
  let exceptionRepo: Record<string, jest.Mock>;

  beforeEach(() => {
    exceptionRepo = { find: jest.fn().mockResolvedValue([]) };
    profileRepo = {
      findOneBy: jest.fn().mockResolvedValue({ id: 'mentor-1', memberId: mentorActor.sub, active: true }),
      findOne: jest.fn().mockResolvedValue({ id: 'mentor-1', memberId: mentorActor.sub, active: true }),
    };
    txManager = {
      getRepository: jest.fn((entity: unknown) => {
        if (entity === MentorAvailability) return availabilityRepo;
        if (entity === MentorProfile) return profileRepo;
        throw new Error('Repositório inesperado');
      }),
    };
    availabilityRepo = {
      findOneBy: jest.fn().mockResolvedValue({ id: 'availability-1', weekday: 1, startTime: '19:00', endTime: '20:00', timeZone: 'America/Sao_Paulo' }),
      findOne: jest.fn().mockResolvedValue({ id: 'availability-1', weekday: 1, startTime: '19:00', endTime: '20:00', timeZone: 'America/Sao_Paulo' }),
      find: jest.fn().mockResolvedValue([]),
      create: jest.fn((value) => value),
      save: jest.fn((value) => Promise.resolve(value)),
      delete: jest.fn().mockResolvedValue({ affected: 1 }),
      manager: { transaction: jest.fn((callback) => callback(txManager)) },
    };
    const reservationRepository = (entity: unknown) => {
      if (entity === MentorAvailability) return availabilityRepo;
      return entity === MentorAvailabilityException
        ? exceptionRepo
        : sessionRepo;
    };
    sessionRepo = {
      findOne: jest.fn().mockResolvedValue(null),
      find: jest.fn().mockResolvedValue([]),
      create: jest.fn((value) => value),
      save: jest.fn((value) => Promise.resolve({ id: 'session-1', ...value })),
      manager: {
        transaction: jest.fn((callback) => callback({
          getRepository: reservationRepository,
        })),
      },
    };
    memberRepo = { findOneBy: jest.fn().mockResolvedValue({ id: mentorActor.sub, name: 'Ana Mentor', email: 'mentor@example.test' }) };
    emailService = { sendTemplate: jest.fn().mockResolvedValue({ status: 'sent' }) };
    service = new AvailabilityService(availabilityRepo as any, sessionRepo as any, profileRepo as any, emailService as any, memberRepo as any, exceptionRepo as any);
  });

  it('rejects invalid rules and overlaps only between the replacement rules', async () => {
    await expect(service.replaceAvailability(1, [{ startTime: '20:00', endTime: '19:00', timeZone: 'America/Sao_Paulo' }], mentorActor))
      .rejects.toThrow(ConflictException);
    await expect(service.replaceAvailability(1, [
      { startTime: '19:00', endTime: '20:00', timeZone: 'America/Sao_Paulo' },
      { startTime: '19:30', endTime: '20:30', timeZone: 'America/Sao_Paulo' },
    ], mentorActor)).rejects.toThrow(ConflictException);
  });

  it('rejects weekdays outside 0-6 before touching the persisted day', async () => {
    for (const weekday of [-1, 7]) {
      await expect(service.replaceAvailability(weekday, [{ startTime: '19:00', endTime: '20:00', timeZone: 'America/Sao_Paulo' }], mentorActor))
        .rejects.toThrow(BadRequestException);
    }

    expect(availabilityRepo.delete).not.toHaveBeenCalled();
    expect(availabilityRepo.save).not.toHaveBeenCalled();
  });

  it('clears only the authenticated mentor rules for the given weekday with an empty array', async () => {
    await expect(service.replaceAvailability(1, [], mentorActor)).resolves.toEqual([]);

    expect(availabilityRepo.delete).toHaveBeenCalledWith({ mentorId: 'mentor-1', weekday: 1 });
    expect(availabilityRepo.save).toHaveBeenCalledWith([]);
    expect(sessionRepo.save).not.toHaveBeenCalled();
  });

  it('preserves the persisted day when the replacement rules overlap', async () => {
    await expect(service.replaceAvailability(1, [
      { startTime: '19:00', endTime: '20:00', timeZone: 'America/Sao_Paulo' },
      { startTime: '19:30', endTime: '20:30', timeZone: 'America/Sao_Paulo' },
    ], mentorActor)).rejects.toThrow(ConflictException);

    expect(availabilityRepo.delete).not.toHaveBeenCalled();
    expect(availabilityRepo.save).not.toHaveBeenCalled();
  });

  it('lists the mentor own availability rules ordered by weekday and start time', async () => {
    const persisted = [
      { id: 'rule-3', mentorId: 'mentor-1', weekday: 2, startTime: '19:00', endTime: '20:00', timeZone: 'America/Sao_Paulo' },
      { id: 'rule-1', mentorId: 'mentor-1', weekday: 1, startTime: '20:00', endTime: '21:00', timeZone: 'UTC' },
      { id: 'rule-2', mentorId: 'mentor-1', weekday: 1, startTime: '19:00', endTime: '20:00', timeZone: 'America/Sao_Paulo' },
    ];
    availabilityRepo.find.mockImplementation(() =>
      Promise.resolve([...persisted].sort(
        (left, right) => left.weekday - right.weekday || left.startTime.localeCompare(right.startTime),
      )));

    await expect(service.listMyAvailability(mentorActor)).resolves.toEqual([
      { weekday: 1, startTime: '19:00', endTime: '20:00', timeZone: 'America/Sao_Paulo' },
      { weekday: 1, startTime: '20:00', endTime: '21:00', timeZone: 'UTC' },
      { weekday: 2, startTime: '19:00', endTime: '20:00', timeZone: 'America/Sao_Paulo' },
    ]);
    expect(availabilityRepo.find).toHaveBeenCalledWith({
      where: { mentorId: 'mentor-1' },
      order: { weekday: 'ASC', startTime: 'ASC' },
    });
  });

  it('scopes my availability to the actor profile and rejects non-mentors', async () => {
    profileRepo.findOneBy.mockResolvedValue(null);

    await expect(service.listMyAvailability(mentorActor)).rejects.toThrow(ForbiddenException);
    expect(availabilityRepo.find).not.toHaveBeenCalled();
  });

  it('allows a replacement that overlaps the previous persisted rule', async () => {
    availabilityRepo.find.mockResolvedValue([{ startTime: '19:30', endTime: '20:30' }]);

    await expect(service.replaceAvailability(1, [{ startTime: '19:00', endTime: '20:00', timeZone: 'America/Sao_Paulo' }], mentorActor))
      .resolves.toEqual([expect.objectContaining({ startTime: '19:00', endTime: '20:00' })]);
    expect(availabilityRepo.delete).toHaveBeenCalledWith({ mentorId: 'mentor-1', weekday: 1 });
  });

  it('executes delete and save in one transaction holding the mentor lock', async () => {
    await expect(service.replaceAvailability(1, [
      { startTime: '19:00', endTime: '20:00', timeZone: 'America/Sao_Paulo' },
    ], mentorActor)).resolves.toHaveLength(1);

    expect(availabilityRepo.manager.transaction).toHaveBeenCalledTimes(1);
    expect(profileRepo.findOne).toHaveBeenCalledWith({
      where: { id: 'mentor-1' },
      lock: { mode: 'pessimistic_write' },
    });
    expect(availabilityRepo.delete).toHaveBeenCalledWith({ mentorId: 'mentor-1', weekday: 1 });
    expect(availabilityRepo.save).toHaveBeenCalledWith([
      expect.objectContaining({ mentorId: 'mentor-1', weekday: 1, startTime: '19:00', endTime: '20:00' }),
    ]);
    expect(availabilityRepo.delete.mock.invocationCallOrder[0])
      .toBeLessThan(availabilityRepo.save.mock.invocationCallOrder[0]);
  });

  it('keeps the previous rules when saving the replacement fails', async () => {
    availabilityRepo.save.mockRejectedValue(new Error('insert failed'));

    await expect(service.replaceAvailability(1, [
      { startTime: '19:00', endTime: '20:00', timeZone: 'America/Sao_Paulo' },
    ], mentorActor)).rejects.toThrow('insert failed');

    expect(availabilityRepo.manager.transaction).toHaveBeenCalledTimes(1);
    expect(availabilityRepo.delete).toHaveBeenCalledTimes(1);
    expect(availabilityRepo.save).toHaveBeenCalledTimes(1);
  });

  it('rejects the replacement when the profile is deactivated before the lock', async () => {
    profileRepo.findOne.mockResolvedValue({ id: 'mentor-1', memberId: mentorActor.sub, active: false });

    await expect(service.replaceAvailability(1, [
      { startTime: '19:00', endTime: '20:00', timeZone: 'America/Sao_Paulo' },
    ], mentorActor)).rejects.toThrow(ForbiddenException);

    expect(availabilityRepo.delete).not.toHaveBeenCalled();
    expect(availabilityRepo.save).not.toHaveBeenCalled();
  });

  it('locks the rule, saves and notifies both participants before rejecting a conflict without email', async () => {
    const scheduledAt = nextMonday();
    const input = {
      mentorId: 'mentor-1', scheduledAt, durationMin: 60,
      menteeName: 'Ana', menteeEmail: 'ana@example.test', topicTags: ['DevOps'], guestConsentAt: new Date(),
    };

    await expect(service.reserveSlot(input)).resolves.toMatchObject({ status: 'requested', scheduledAt: new Date(`${scheduledAt}:00-03:00`) });
    expect(availabilityRepo.findOne).toHaveBeenCalledWith(expect.objectContaining({
      lock: { mode: 'pessimistic_write' },
    }));
    expect(emailService.sendTemplate).toHaveBeenCalledTimes(2);
    const sessionUrl = expect.stringContaining('/mentoria/sessao/');
    expect(emailService.sendTemplate).toHaveBeenCalledWith(
      'mentorship-requested',
      'ana@example.test',
      expect.objectContaining({ attendeeName: 'Ana', sessionUrl }),
      expect.objectContaining({ registrationId: 'session-1' }),
    );
    expect(emailService.sendTemplate).toHaveBeenCalledWith(
      'mentorship-requested-mentor',
      'mentor@example.test',
      expect.objectContaining({
        attendeeName: 'Ana Mentor',
        menteeName: 'Ana',
        sessionUrl,
      }),
      expect.objectContaining({ registrationId: 'session-1' }),
    );

    emailService.sendTemplate.mockClear();
    sessionRepo.findOne.mockResolvedValue({ id: 'existing-session' });
    await expect(service.reserveSlot(input)).rejects.toThrow(ConflictException);
    expect(emailService.sendTemplate).not.toHaveBeenCalled();
  });

  it('still notifies the mentor when the mentee notification fails', async () => {
    const scheduledAt = nextMonday();
    emailService.sendTemplate
      .mockRejectedValueOnce(new Error('template unavailable'))
      .mockResolvedValue({ status: 'sent' });

    await expect(service.reserveSlot({
      mentorId: 'mentor-1', scheduledAt, durationMin: 60,
      menteeName: 'Ana', menteeEmail: 'ana@example.test', topicTags: ['DevOps'], guestConsentAt: new Date(),
    })).resolves.toMatchObject({ status: 'requested' });

    expect(emailService.sendTemplate).toHaveBeenCalledTimes(2);
    expect(emailService.sendTemplate).toHaveBeenLastCalledWith(
      'mentorship-requested-mentor',
      'mentor@example.test',
      expect.objectContaining({ attendeeName: 'Ana Mentor' }),
      expect.anything(),
    );
  });

  it('notifies only the mentee when the mentor has no email', async () => {
    const scheduledAt = nextMonday();
    memberRepo.findOneBy.mockResolvedValue({ id: mentorActor.sub, name: 'Ana Mentor', email: null });

    await expect(service.reserveSlot({
      mentorId: 'mentor-1', scheduledAt, durationMin: 60,
      menteeName: 'Ana', menteeEmail: 'ana@example.test', topicTags: ['DevOps'], guestConsentAt: new Date(),
    })).resolves.toMatchObject({ status: 'requested' });

    expect(emailService.sendTemplate).toHaveBeenCalledTimes(1);
    expect(emailService.sendTemplate).toHaveBeenCalledWith(
      'mentorship-requested',
      'ana@example.test',
      expect.anything(),
      expect.anything(),
    );
  });

  it('uses the availability rule timezone instead of a fixed timezone', async () => {
    const scheduledAt = nextMonday();
    availabilityRepo.findOne.mockResolvedValue({
      id: 'availability-1', weekday: 1, startTime: '19:00', endTime: '20:00', timeZone: 'UTC',
    });

    const reserved = await service.reserveSlot({
      mentorId: 'mentor-1', scheduledAt, durationMin: 60,
      menteeName: 'Ana', menteeEmail: 'ana@example.test', topicTags: ['DevOps'], guestConsentAt: new Date(),
    });

    expect(reserved.scheduledAt).toEqual(new Date(`${scheduledAt}:00Z`));
    expect(reserved.timeZone).toBe('UTC');
  });

  it('derives the weekday in the rule timezone across a day boundary', async () => {
    availabilityRepo.find.mockResolvedValue([{
      id: 'availability-1', mentorId: 'mentor-1', weekday: 1,
      startTime: '19:00', endTime: '20:00', timeZone: 'Pacific/Kiritimati',
    }]);

    const slots = await service.listAvailability('mentor-1', new Date('2026-11-15T23:30:00Z'));

    expect(slots).toContainEqual({
      scheduledAt: '2026-11-16T19:00', durationMin: 60, timeZone: 'Pacific/Kiritimati',
    });
  });

  it('rejects a slot outside the weekly availability', async () => {
    const scheduledAt = nextMonday();
    availabilityRepo.findOne.mockResolvedValue(null);
    await expect(service.reserveSlot({
      mentorId: 'mentor-1', scheduledAt, durationMin: 60,
      menteeName: 'Ana', menteeEmail: 'ana@example.test', topicTags: ['DevOps'], guestConsentAt: new Date(),
    })).rejects.toThrow(ConflictException);
  });

  describe('date exceptions', () => {
    const mondayRule = {
      id: 'availability-1',
      mentorId: 'mentor-1',
      weekday: 1,
      startTime: '19:00',
      endTime: '20:00',
      timeZone: 'America/Sao_Paulo',
    };
    const exception = (
      startDate: string,
      startTime: string | null = null,
      endTime: string | null = null,
    ) => ({
      id: `exception-${startDate}`,
      mentorId: 'mentor-1',
      startDate,
      endDate: startDate,
      startTime,
      endTime,
      timeZone: 'America/Sao_Paulo',
      reason: 'Motivo que não sai daqui',
    });
    const reservation = () => ({
      mentorId: 'mentor-1',
      scheduledAt: nextMonday(),
      durationMin: 60,
      menteeName: 'Ana',
      menteeEmail: 'ana@example.test',
      topicTags: ['DevOps'],
      guestConsentAt: new Date(),
    });

    it('stops offering the slots an exception covers and keeps the weekly rule', async () => {
      availabilityRepo.find.mockResolvedValue([mondayRule]);
      exceptionRepo.find.mockResolvedValue([
        exception('2026-11-23'), // feriado: o dia inteiro
        exception('2026-11-30', '19:30', '21:00'), // evento que pega metade do horário
        exception('2026-12-07', '20:00', '21:00'), // começa quando o horário termina
      ]);

      const slots = await service.listAvailability(
        'mentor-1',
        new Date('2026-11-15T23:30:00Z'),
      );

      expect(slots.map((slot) => slot.scheduledAt)).toEqual([
        '2026-11-16T19:00',
        '2026-12-07T19:00',
      ]);
      expect(JSON.stringify(slots)).not.toContain('Motivo');
      expect(exceptionRepo.find).toHaveBeenCalledWith({
        where: { mentorId: 'mentor-1', endDate: MoreThanOrEqual('2026-11-14') },
      });
      expect(availabilityRepo.delete).not.toHaveBeenCalled();
      expect(availabilityRepo.save).not.toHaveBeenCalled();
    });

    it.each([
      ['a full-day exception', null, null],
      ['a partial window over the slot', '22:30', '23:30'],
    ])(
      'rejects a reservation inside %s without saving or notifying',
      async (_case, startTime, endTime) => {
        const input = reservation();
        exceptionRepo.find.mockResolvedValue([
          exception(input.scheduledAt.slice(0, 10), startTime, endTime),
        ]);

        await expect(service.reserveSlot(input)).rejects.toThrow(
          new ConflictException('Este horário não está disponível.'),
        );

        expect(sessionRepo.save).not.toHaveBeenCalled();
        expect(emailService.sendTemplate).not.toHaveBeenCalled();
      },
    );

    it('reads the exceptions only after locking the rule of the slot', async () => {
      await service.reserveSlot(reservation());

      const [ruleLock] = availabilityRepo.findOne.mock.invocationCallOrder;
      const [exceptionRead] = exceptionRepo.find.mock.invocationCallOrder;
      const [save] = sessionRepo.save.mock.invocationCallOrder;
      expect(ruleLock).toBeLessThan(exceptionRead);
      expect(exceptionRead).toBeLessThan(save);
    });

    it('accepts a reservation next to an exception that does not touch the slot', async () => {
      const input = reservation();
      const day = input.scheduledAt.slice(0, 10);
      exceptionRepo.find.mockResolvedValue([
        exception(day, '20:00', '22:00'),
        exception(day, '23:00', '23:30'),
      ]);

      await expect(service.reserveSlot(input)).resolves.toMatchObject({
        status: 'requested',
      });
    });
  });
});
