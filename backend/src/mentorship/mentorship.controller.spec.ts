import { ArgumentMetadata, BadRequestException, ParseArrayPipe } from '@nestjs/common';
import { GUARDS_METADATA } from '@nestjs/common/constants';
import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { TURNSTILE_ACTION_KEY } from '../common/turnstile/turnstile-action.decorator';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { OptionalJwtAuthGuard } from '../auth/guards/optional-jwt-auth.guard';
import { MentorshipController } from './mentorship.controller';
import { AvailabilityRuleDto, ConfirmSessionDto, ListMySessionsQueryDto, ReserveSlotDto, UpdateSessionMeetLinkDto } from './dto/mentorship.dto';
import { GuestTurnstileGuard } from './guest-turnstile.guard';
import { MemberRole } from '../members/entities/member.entity';
import type { JwtPayload } from '../auth/jwt.strategy';

const admin = {
  sub: 'admin-1', githubId: '1', handle: 'admin', name: 'Admin',
  email: 'admin@example.test', avatarUrl: '', roles: [MemberRole.ADMIN],
} as JwtPayload;

describe('MentorshipController sessions', () => {
  const mentorship = {
    listMentors: jest.fn(),
    updateMentor: jest.fn(),
  };
  const availability = {};
  const sessions = {
    confirm: jest.fn(),
    updateMeetLink: jest.fn(),
    cancel: jest.fn(),
    cancelByToken: jest.fn(),
    listForAdmin: jest.fn(),
    listForMentee: jest.fn(),
    getForMentee: jest.fn(),
    cancelByMentee: jest.fn(),
    rateByMentee: jest.fn(),
  };
  const controller = new MentorshipController(mentorship as any, availability as any, sessions as any, {} as any);

  beforeEach(() => jest.clearAllMocks());

  it('delegates session confirmation with or without meetLink', async () => {
    await controller.confirmSession('session-1', {}, { user: admin });
    await controller.confirmSession(
      'session-1',
      { meetLink: 'https://meet.example.test/sala' },
      { user: admin },
    );

    expect(sessions.confirm).toHaveBeenNthCalledWith(1, 'session-1', undefined, admin);
    expect(sessions.confirm).toHaveBeenNthCalledWith(
      2,
      'session-1',
      'https://meet.example.test/sala',
      admin,
    );
  });

  it('delegates meet link updates with JWT guard', async () => {
    await controller.updateSessionMeetLink(
      'session-1',
      { meetLink: 'https://meet.example.test/nova' },
      { user: admin },
    );

    expect(sessions.updateMeetLink).toHaveBeenCalledWith(
      'session-1',
      'https://meet.example.test/nova',
      admin,
    );
    expect(Reflect.getMetadata(
      GUARDS_METADATA,
      MentorshipController.prototype.updateSessionMeetLink,
    )).toEqual([JwtAuthGuard]);
  });

  it('validates ConfirmSessionDto and UpdateSessionMeetLinkDto', async () => {
    await expect(validate(plainToInstance(ConfirmSessionDto, {}))).resolves.toEqual([]);
    await expect(
      validate(plainToInstance(ConfirmSessionDto, { meetLink: 'https://meet.example.test/sala' })),
    ).resolves.toEqual([]);
    expect(
      await validate(plainToInstance(ConfirmSessionDto, { meetLink: null })),
    ).not.toHaveLength(0);
    expect(
      await validate(plainToInstance(ConfirmSessionDto, { meetLink: 123 })),
    ).not.toHaveLength(0);

    await expect(
      validate(plainToInstance(UpdateSessionMeetLinkDto, { meetLink: 'https://meet.example.test/sala' })),
    ).resolves.toEqual([]);
    expect(
      await validate(plainToInstance(UpdateSessionMeetLinkDto, {})),
    ).not.toHaveLength(0);
  });

  it('scopes authenticated cancellation by session id', async () => {
    await controller.cancelById('session-1', { reason: 'Conflito' }, { user: admin });

    expect(sessions.cancel).toHaveBeenCalledWith('session-1', 'Conflito', admin);
    expect(sessions.cancelByToken).not.toHaveBeenCalled();
  });

  it('cancels a guest session through the explicit token route', async () => {
    await controller.cancelByToken('token-1', { reason: 'Conflito' });

    expect(sessions.cancelByToken).toHaveBeenCalledWith('token-1', 'Conflito');
    expect(sessions.cancel).not.toHaveBeenCalled();
  });

  it('passes pagination to the admin session listing', async () => {
    await controller.listAdminSessions({ page: 2, limit: 25 }, { user: admin });

    expect(sessions.listForAdmin).toHaveBeenCalledWith(admin, 2, 25);
  });

  it('lists and details mentee sessions with the authenticated actor', async () => {
    const query = { page: 2, limit: 10, period: 'history' as const };
    await controller.listMySessions(query, { user: admin });
    await controller.getMySession('session-1', { user: admin });

    expect(sessions.listForMentee).toHaveBeenCalledWith(admin, query);
    expect(sessions.getForMentee).toHaveBeenCalledWith('session-1', admin);
  });

  it('cancels and rates through member-scoped service methods', async () => {
    await controller.cancelMySession('session-1', { reason: 'Conflito' }, { user: admin });
    await controller.rateMySession('session-1', { rating: 5, feedback: 'Ótima' }, { user: admin });

    expect(sessions.cancelByMentee).toHaveBeenCalledWith('session-1', 'Conflito', admin);
    expect(sessions.rateByMentee).toHaveBeenCalledWith('session-1', 5, 'Ótima', admin);
    expect(sessions.cancel).not.toHaveBeenCalled();
    expect(sessions.cancelByToken).not.toHaveBeenCalled();
  });

  it('protects mentee routes and declares reads before the token route', () => {
    for (const method of ['listMySessions', 'getMySession', 'cancelMySession', 'rateMySession'] as const) {
      expect(Reflect.getMetadata(
        GUARDS_METADATA,
        MentorshipController.prototype[method],
      )).toEqual([JwtAuthGuard]);
    }
    const methods = Object.getOwnPropertyNames(MentorshipController.prototype);
    expect(methods.indexOf('listMySessions')).toBeLessThan(methods.indexOf('getSession'));
    expect(methods.indexOf('getMySession')).toBeLessThan(methods.indexOf('getSession'));
  });
});

describe('MentorshipController capabilities', () => {
  const mentorship = { getCapabilities: jest.fn() };
  const controller = new MentorshipController(mentorship as any, {} as any, {} as any, {} as any);

  beforeEach(() => jest.clearAllMocks());

  it('returns only the signed-in member program capability', async () => {
    mentorship.getCapabilities.mockResolvedValue({ canMentor: true });

    await expect(controller.getCapabilities({ user: admin })).resolves.toEqual({ canMentor: true });
    expect(mentorship.getCapabilities).toHaveBeenCalledWith(admin);
  });

  it('requires JWT and declares the static route before session tokens', () => {
    expect(Reflect.getMetadata(
      GUARDS_METADATA,
      MentorshipController.prototype.getCapabilities,
    )).toEqual([JwtAuthGuard]);
    const methods = Object.getOwnPropertyNames(MentorshipController.prototype);
    expect(methods.indexOf('getCapabilities')).toBeLessThan(methods.indexOf('getSession'));
  });
});

describe('MentorshipController availability', () => {
  const mentorship = {};
  const availability = {
    listMyAvailability: jest.fn(),
    replaceAvailability: jest.fn(),
  };
  const sessions = {};
  const controller = new MentorshipController(mentorship as any, availability as any, sessions as any, {} as any);
  const mentor = {
    sub: 'mentor-1', githubId: '2', handle: 'mentor', name: 'Mentor',
    email: 'mentor@example.test', avatarUrl: '', roles: [MemberRole.MENTOR],
  } as JwtPayload;

  beforeEach(() => jest.clearAllMocks());

  it('declares the authenticated availability/mine route before the public listing', () => {
    const methods = Object.getOwnPropertyNames(MentorshipController.prototype);

    expect(methods.indexOf('listMyAvailability')).toBeGreaterThan(-1);
    expect(methods.indexOf('listMyAvailability')).toBeLessThan(methods.indexOf('listAvailability'));
  });

  it('lists the signed-in mentor rules through the availability service', async () => {
    availability.listMyAvailability.mockResolvedValue([
      { weekday: 1, startTime: '19:00', endTime: '20:00', timeZone: 'America/Sao_Paulo' },
    ]);

    await controller.listMyAvailability({ user: mentor });

    expect(availability.listMyAvailability).toHaveBeenCalledWith(mentor);
  });

  it('passes the weekday and the parsed rules to the replace use case', async () => {
    const rules = [{ startTime: '19:00', endTime: '20:00', timeZone: 'America/Sao_Paulo' }];

    await controller.replaceAvailability(1, rules, { user: mentor });

    expect(availability.replaceAvailability).toHaveBeenCalledWith(1, rules, mentor);
  });
});

describe('MentorshipController availability exceptions', () => {
  const exceptions = {
    listMine: jest.fn(),
    create: jest.fn(),
    update: jest.fn(),
    remove: jest.fn(),
  };
  const controller = new MentorshipController(
    {} as any,
    {} as any,
    {} as any,
    exceptions as any,
  );
  const req = { user: admin };
  const dto = { startDate: '2026-12-25' };

  beforeEach(() => jest.clearAllMocks());

  it('hands each route to the exceptions service with the signed-in actor', async () => {
    await controller.listMyAvailabilityExceptions(req);
    await controller.createAvailabilityException(dto, req);
    await controller.updateAvailabilityException('exception-1', dto, req);
    await controller.removeAvailabilityException('exception-1', req);

    expect(exceptions.listMine).toHaveBeenCalledWith(admin);
    expect(exceptions.create).toHaveBeenCalledWith(dto, admin);
    expect(exceptions.update).toHaveBeenCalledWith('exception-1', dto, admin);
    expect(exceptions.remove).toHaveBeenCalledWith('exception-1', admin);
  });

  it('requires a signed-in user on every exception route and keeps the public listing open', () => {
    const guardsOf = (method: keyof MentorshipController) =>
      (Reflect.getMetadata(
        GUARDS_METADATA,
        MentorshipController.prototype[method],
      ) ?? []) as unknown[];

    for (const method of [
      'listMyAvailabilityExceptions',
      'createAvailabilityException',
      'updateAvailabilityException',
      'removeAvailabilityException',
    ] as const) {
      expect(guardsOf(method)).toEqual([JwtAuthGuard]);
    }
    expect(guardsOf('listAvailability')).toEqual([]);
  });
});

describe('MentorshipController publication status', () => {
  const mentorship = { getPublicationStatus: jest.fn() };
  const controller = new MentorshipController(mentorship as any, {} as any, {} as any, {} as any);

  beforeEach(() => jest.clearAllMocks());

  it('delegates the publication status read to the service with the actor', async () => {
    mentorship.getPublicationStatus.mockResolvedValue({ latestMutationAt: '2026-11-29T14:00:00.000Z' });

    await expect(controller.getPublicationStatus({ user: admin })).resolves.toEqual({
      latestMutationAt: '2026-11-29T14:00:00.000Z',
    });
    expect(mentorship.getPublicationStatus).toHaveBeenCalledWith(admin);
  });

  it('declares the publication status route before the parameterized admin routes', () => {
    const methods = Object.getOwnPropertyNames(MentorshipController.prototype);

    expect(methods.indexOf('getPublicationStatus')).toBeGreaterThan(-1);
    expect(methods.indexOf('getPublicationStatus')).toBeLessThan(methods.indexOf('updateMentor'));
  });
});

describe('MentorshipController guest reservation protection', () => {
  it('composes optional authentication and guest-only Turnstile with the mentorship action', () => {
    expect(Reflect.getMetadata(
      GUARDS_METADATA,
      MentorshipController.prototype.reserveSlot,
    )).toEqual([OptionalJwtAuthGuard, GuestTurnstileGuard]);
    expect(Reflect.getMetadata(
      TURNSTILE_ACTION_KEY,
      MentorshipController.prototype.reserveSlot,
    )).toBe('mentorship_request');
  });
});

describe('ReserveSlotDto Turnstile contract', () => {
  const validPayload = {
    mentorId: '0a3e4f53-47a7-49b1-ae8f-ee02af25a38d',
    scheduledAt: '2026-12-20T19:00',
    durationMin: 60,
    menteeName: 'Participante',
    menteeEmail: 'participante@example.test',
    topicTags: ['DevOps'],
  };

  it.each([
    ['omitted', undefined],
    ['present', 'turnstile-token'],
  ])('accepts a valid payload with the token %s', async (_label, turnstileToken) => {
    const dto = plainToInstance(ReserveSlotDto, { ...validPayload, turnstileToken });

    await expect(validate(dto)).resolves.toEqual([]);
  });

  it.each([
    ['non-string', 123],
    ['over 2048 characters', 'x'.repeat(2049)],
  ])('rejects a %s token', async (_label, turnstileToken) => {
    const dto = plainToInstance(ReserveSlotDto, { ...validPayload, turnstileToken });
    const errors = await validate(dto);

    expect(errors.map((error) => error.property)).toContain('turnstileToken');
  });
});

describe('ListMySessionsQueryDto contract', () => {
  it('defaults to the first page of ten upcoming sessions', async () => {
    const query = plainToInstance(ListMySessionsQueryDto, {});

    await expect(validate(query)).resolves.toEqual([]);
    expect(query).toMatchObject({ page: 1, limit: 10, period: 'upcoming' });
  });

  it.each([
    [{ period: 'all' }],
    [{ page: 0 }],
    [{ limit: 101 }],
  ])('rejects invalid mentee listing query %j', async (payload) => {
    const query = plainToInstance(ListMySessionsQueryDto, payload);

    expect(await validate(query)).not.toHaveLength(0);
  });
});

describe('AvailabilityRuleDto contracts', () => {
  const metadata: ArgumentMetadata = { type: 'body' };
  const pipe = new ParseArrayPipe({
    items: AvailabilityRuleDto,
    whitelist: true,
    forbidNonWhitelisted: true,
  });

  it('accepts valid availability windows', async () => {
    await expect(pipe.transform([
      { startTime: '19:00', endTime: '20:00', timeZone: 'America/Sao_Paulo' },
    ], metadata)).resolves.toEqual([
      expect.objectContaining({ startTime: '19:00', endTime: '20:00', timeZone: 'America/Sao_Paulo' }),
    ]);
  });

  it.each([
    [{ startTime: '25:00', endTime: '20:00' }],
    [{ startTime: '19:00', endTime: '9:00' }],
    [{ startTime: '19:00', endTime: '20:00', timeZone: 'America/Inexistente' }],
    [{ startTime: '19:00', endTime: '20:00', timeZone: 'GMT-3' }],
    [{ startTime: '19:00', endTime: '20:00', extraField: 'x' }],
    '19:00,20:00',
  ])('rejects invalid availability payloads: %j', async (payload: unknown) => {
    await expect(pipe.transform(payload, metadata)).rejects.toThrow(BadRequestException);
  });
});
