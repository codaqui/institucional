import {
  BadRequestException,
  ForbiddenException,
  NotFoundException,
} from '@nestjs/common';
import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { MoreThanOrEqual } from 'typeorm';
import type { JwtPayload } from '../auth/jwt.strategy';
import { AvailabilityExceptionsService } from './availability-exceptions.service';
import { AvailabilityExceptionDto } from './dto/mentorship.dto';
import { MentorAvailability } from './entities/mentor-availability.entity';
import { MentorAvailabilityException } from './entities/mentor-availability-exception.entity';
import { MentorProfile } from './entities/mentor-profile.entity';
import { MentorshipSession } from './entities/mentorship-session.entity';

const mentor = {
  sub: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
  githubId: '1',
  handle: 'maria',
  name: 'Maria Exemplo',
  email: 'maria@exemplo.example',
  avatarUrl: '',
  roles: ['mentor'],
} as JwtPayload;
const EXCEPTION_ID = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
const stored = {
  id: EXCEPTION_ID,
  mentorId: 'mentor-1',
  startDate: '2026-12-25',
  endDate: '2026-12-25',
  startTime: null,
  endTime: null,
  timeZone: 'America/Sao_Paulo',
  reason: 'Natal',
};

describe('AvailabilityExceptionsService', () => {
  let service: AvailabilityExceptionsService;
  let profileRepo: Record<string, jest.Mock>;
  let exceptionRepo: {
    find: jest.Mock;
    delete: jest.Mock;
    manager: { transaction: jest.Mock };
  };
  let lockedProfileRepo: Record<string, jest.Mock>;
  let ruleRepo: Record<string, jest.Mock>;
  let txExceptionRepo: Record<string, jest.Mock>;
  let sessionRepo: Record<string, jest.Mock>;

  beforeEach(() => {
    profileRepo = {
      findOneBy: jest.fn().mockResolvedValue({
        id: 'mentor-1',
        memberId: mentor.sub,
        active: true,
      }),
    };
    lockedProfileRepo = {
      findOne: jest.fn().mockResolvedValue({ id: 'mentor-1', active: true }),
    };
    ruleRepo = { find: jest.fn().mockResolvedValue([]) };
    txExceptionRepo = {
      findOneBy: jest.fn().mockResolvedValue({ ...stored }),
      create: jest.fn((value: unknown) => value),
      save: jest.fn((value: object) =>
        Promise.resolve({ id: EXCEPTION_ID, ...value }),
      ),
    };
    sessionRepo = {
      find: jest.fn().mockResolvedValue([]),
      save: jest.fn(),
      update: jest.fn(),
    };
    const repositories = new Map<unknown, unknown>([
      [MentorProfile, lockedProfileRepo],
      [MentorAvailability, ruleRepo],
      [MentorAvailabilityException, txExceptionRepo],
      [MentorshipSession, sessionRepo],
    ]);
    exceptionRepo = {
      find: jest.fn().mockResolvedValue([]),
      delete: jest.fn().mockResolvedValue({ affected: 1 }),
      manager: {
        transaction: jest.fn((callback: (manager: unknown) => unknown) =>
          callback({
            getRepository: (entity: unknown) => repositories.get(entity),
          }),
        ),
      },
    };
    service = new AvailabilityExceptionsService(
      exceptionRepo as any,
      profileRepo as any,
    );
  });

  afterEach(() => jest.useRealTimers());

  it('lists only the signed-in mentor exceptions that have not ended, with the reason', async () => {
    jest.useFakeTimers().setSystemTime(new Date('2026-06-10T12:00:00Z'));
    exceptionRepo.find.mockResolvedValue([
      { ...stored, createdAt: new Date(), updatedAt: new Date() },
    ]);

    await expect(service.listMine(mentor)).resolves.toEqual([
      {
        id: EXCEPTION_ID,
        startDate: '2026-12-25',
        endDate: '2026-12-25',
        startTime: null,
        endTime: null,
        timeZone: 'America/Sao_Paulo',
        reason: 'Natal',
      },
    ]);
    expect(profileRepo.findOneBy).toHaveBeenCalledWith({
      memberId: mentor.sub,
      active: true,
    });
    expect(exceptionRepo.find).toHaveBeenCalledWith({
      where: { mentorId: 'mentor-1', endDate: MoreThanOrEqual('2026-06-09') },
      order: { startDate: 'ASC', startTime: 'ASC' },
    });
  });

  it('refuses every operation to someone who is not an active mentor', async () => {
    profileRepo.findOneBy.mockResolvedValue(null);
    const dto = { startDate: '2026-12-25' };

    await expect(service.listMine(mentor)).rejects.toThrow(ForbiddenException);
    await expect(service.create(dto, mentor)).rejects.toThrow(
      ForbiddenException,
    );
    await expect(service.update(EXCEPTION_ID, dto, mentor)).rejects.toThrow(
      ForbiddenException,
    );
    await expect(service.remove(EXCEPTION_ID, mentor)).rejects.toThrow(
      ForbiddenException,
    );
    expect(exceptionRepo.manager.transaction).not.toHaveBeenCalled();
    expect(exceptionRepo.delete).not.toHaveBeenCalled();
  });

  it('creates a full-day exception for one date with the defaults and a trimmed reason', async () => {
    await expect(
      service.create({ startDate: '2026-12-25', reason: '  Natal  ' }, mentor),
    ).resolves.toEqual({
      id: EXCEPTION_ID,
      startDate: '2026-12-25',
      endDate: '2026-12-25',
      startTime: null,
      endTime: null,
      timeZone: 'America/Sao_Paulo',
      reason: 'Natal',
      scheduledSessions: 0,
    });
    expect(txExceptionRepo.save).toHaveBeenCalledWith(
      expect.objectContaining({ mentorId: 'mentor-1' }),
    );
  });

  it('creates a partial window over a date range in the given time zone and stores a blank reason as null', async () => {
    const saved = await service.create(
      {
        startDate: '2026-08-10',
        endDate: '2026-08-14',
        startTime: '12:00',
        endTime: '13:00',
        timeZone: 'America/New_York',
        reason: '   ',
      },
      mentor,
    );

    expect(saved).toMatchObject({
      startDate: '2026-08-10',
      endDate: '2026-08-14',
      startTime: '12:00',
      endTime: '13:00',
      timeZone: 'America/New_York',
      reason: null,
    });
  });

  it.each([
    [
      'an end date before the start',
      { startDate: '2026-12-25', endDate: '2026-12-24' },
    ],
    [
      'a range longer than one year',
      { startDate: '2026-01-01', endDate: '2027-01-03' },
    ],
    [
      'a start time without an end time',
      { startDate: '2026-12-25', startTime: '09:00' },
    ],
    [
      'an end time without a start time',
      { startDate: '2026-12-25', endTime: '10:00' },
    ],
    [
      'a window that ends before it starts',
      { startDate: '2026-12-25', startTime: '10:00', endTime: '09:00' },
    ],
    [
      'an empty window',
      { startDate: '2026-12-25', startTime: '10:00', endTime: '10:00' },
    ],
  ])('rejects %s without opening a transaction', async (_case, dto) => {
    await expect(service.create(dto, mentor)).rejects.toThrow(
      BadRequestException,
    );
    await expect(service.update(EXCEPTION_ID, dto, mentor)).rejects.toThrow(
      BadRequestException,
    );
    expect(exceptionRepo.manager.transaction).not.toHaveBeenCalled();
  });

  it('accepts a range of exactly one year', async () => {
    await expect(
      service.create(
        { startDate: '2026-01-01', endDate: '2027-01-02' },
        mentor,
      ),
    ).resolves.toMatchObject({ endDate: '2027-01-02' });
  });

  it('updates only an exception of the signed-in mentor and replaces every field', async () => {
    const saved = await service.update(
      EXCEPTION_ID,
      { startDate: '2026-12-31', startTime: '08:00', endTime: '12:00' },
      mentor,
    );

    expect(txExceptionRepo.findOneBy).toHaveBeenCalledWith({
      id: EXCEPTION_ID,
      mentorId: 'mentor-1',
    });
    expect(saved).toMatchObject({
      id: EXCEPTION_ID,
      startDate: '2026-12-31',
      endDate: '2026-12-31',
      startTime: '08:00',
      endTime: '12:00',
      reason: null,
    });
    expect(txExceptionRepo.create).not.toHaveBeenCalled();
  });

  it('answers not found when the exception belongs to another mentor', async () => {
    txExceptionRepo.findOneBy.mockResolvedValue(null);
    exceptionRepo.delete.mockResolvedValue({ affected: 0 });

    await expect(
      service.update(EXCEPTION_ID, { startDate: '2026-12-31' }, mentor),
    ).rejects.toThrow(NotFoundException);
    await expect(service.remove(EXCEPTION_ID, mentor)).rejects.toThrow(
      NotFoundException,
    );
    expect(txExceptionRepo.save).not.toHaveBeenCalled();
  });

  it('removes only an exception of the signed-in mentor', async () => {
    await expect(service.remove(EXCEPTION_ID, mentor)).resolves.toBeUndefined();

    expect(exceptionRepo.delete).toHaveBeenCalledWith({
      id: EXCEPTION_ID,
      mentorId: 'mentor-1',
    });
  });

  it('locks the profile and then the weekly rules before saving, so a reservation cannot slip in between', async () => {
    await service.create({ startDate: '2026-12-25' }, mentor);

    const lock = { mode: 'pessimistic_write' };
    expect(lockedProfileRepo.findOne).toHaveBeenCalledWith({
      where: { id: 'mentor-1' },
      lock,
    });
    expect(ruleRepo.find).toHaveBeenCalledWith({
      where: { mentorId: 'mentor-1' },
      lock,
    });
    const [profileLock] = lockedProfileRepo.findOne.mock.invocationCallOrder;
    const [rulesLock] = ruleRepo.find.mock.invocationCallOrder;
    const [save] = txExceptionRepo.save.mock.invocationCallOrder;
    expect(profileLock).toBeLessThan(rulesLock);
    expect(rulesLock).toBeLessThan(save);
  });

  it('saves nothing when the profile was deactivated before the lock', async () => {
    lockedProfileRepo.findOne.mockResolvedValue({
      id: 'mentor-1',
      active: false,
    });

    await expect(
      service.create({ startDate: '2026-12-25' }, mentor),
    ).rejects.toThrow(ForbiddenException);
    expect(txExceptionRepo.save).not.toHaveBeenCalled();
  });

  it('counts the sessions already scheduled inside the exception and leaves them untouched', async () => {
    // Janela das 14:00 às 16:00 em São Paulo (17:00Z a 19:00Z) no dia 12/08.
    sessionRepo.find.mockResolvedValue([
      {
        id: 'inside',
        scheduledAt: new Date('2026-08-12T17:30:00Z'),
        durationMin: 60,
      },
      {
        id: 'crosses-in',
        scheduledAt: new Date('2026-08-12T16:30:00Z'),
        durationMin: 60,
      },
      {
        id: 'same-day-outside',
        scheduledAt: new Date('2026-08-12T22:00:00Z'),
        durationMin: 60,
      },
    ]);

    const saved = await service.create(
      { startDate: '2026-08-12', startTime: '14:00', endTime: '16:00' },
      mentor,
    );

    expect(saved.scheduledSessions).toBe(2);
    const [query] = sessionRepo.find.mock.calls[0] as [
      { where: Record<string, unknown> },
    ];
    expect(query.where).toMatchObject({ mentorId: 'mentor-1' });
    expect(query.where).toHaveProperty('status');
    expect(sessionRepo.save).not.toHaveBeenCalled();
    expect(sessionRepo.update).not.toHaveBeenCalled();
  });
});

describe('AvailabilityExceptionDto', () => {
  const errorsOf = async (payload: Record<string, unknown>) =>
    (await validate(plainToInstance(AvailabilityExceptionDto, payload))).map(
      (error) => error.property,
    );

  it('accepts a single date and a complete exception', async () => {
    await expect(errorsOf({ startDate: '2026-12-25' })).resolves.toEqual([]);
    await expect(
      errorsOf({
        startDate: '2026-08-10',
        endDate: '2026-08-14',
        startTime: '12:00',
        endTime: '13:00',
        timeZone: 'America/Sao_Paulo',
        reason: 'Evento da comunidade',
      }),
    ).resolves.toEqual([]);
    await expect(
      errorsOf({
        startDate: '2026-12-25',
        endDate: null,
        startTime: null,
        endTime: null,
        reason: null,
      }),
    ).resolves.toEqual([]);
  });

  it.each([
    ['startDate', { startDate: '25/12/2026' }],
    ['startDate', { startDate: '2026-02-30' }],
    ['startDate', { startDate: '2026-12-25T10:00:00Z' }],
    ['startDate', {}],
    ['endDate', { startDate: '2026-12-25', endDate: '2026-13-01' }],
    [
      'startTime',
      { startDate: '2026-12-25', startTime: '25:00', endTime: '26:00' },
    ],
    ['endTime', { startDate: '2026-12-25', startTime: '09:00', endTime: '9h' }],
    ['timeZone', { startDate: '2026-12-25', timeZone: 'Marte/Olympus' }],
    ['reason', { startDate: '2026-12-25', reason: 'x'.repeat(201) }],
  ])('rejects an invalid %s: %j', async (property, payload) => {
    await expect(errorsOf(payload)).resolves.toContain(property);
  });
});
