import { BadRequestException, ConflictException, ForbiddenException, Logger, NotFoundException } from '@nestjs/common';
import { SessionsService } from './sessions.service';
import { MentorshipSessionStatus } from './entities/mentorship-session.entity';
import type { JwtPayload } from '../auth/jwt.strategy';
import { MemberRole } from '../members/entities/member.entity';

const mentorActor: JwtPayload = {
  sub: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', githubId: '1', handle: 'ana', name: 'Ana', email: 'ana@example.test', avatarUrl: '', roles: ['mentor'],
};
const otherMentor = { ...mentorActor, sub: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb' };
const participant: JwtPayload = {
  ...mentorActor,
  sub: 'cccccccc-cccc-4ccc-8ccc-cccccccccccc',
  handle: 'participante',
  roles: ['membro'],
};

describe('SessionsService', () => {
  let service: SessionsService;
  let sessionRepo: Record<string, jest.Mock>;
  let txManager: { getRepository: jest.Mock };
  let profileRepo: Record<string, jest.Mock>;
  let hours: Record<string, jest.Mock>;
  let emailService: Record<string, jest.Mock>;
  let memberRepo: Record<string, jest.Mock>;

  const session = {
    id: 'session-1',
    mentorId: 'mentor-1',
    menteeName: 'Ana',
    menteeEmail: 'ana@example.test',
    topicTags: ['DevOps'],
    scheduledAt: new Date(Date.now() - 60_000),
    durationMin: 60,
    timeZone: 'America/Sao_Paulo',
    status: MentorshipSessionStatus.REQUESTED,
    token: 'token-1',
  };

  beforeEach(() => {
    txManager = { getRepository: jest.fn(() => sessionRepo) };
    sessionRepo = {
      findOneBy: jest.fn().mockImplementation(() => Promise.resolve({ ...session })),
      findOne: jest.fn().mockImplementation(() => Promise.resolve({ ...session })),
      find: jest.fn().mockResolvedValue([]),
      findAndCount: jest.fn().mockResolvedValue([[], 0]),
      save: jest.fn((value) => Promise.resolve(value)),
      manager: {
        transaction: jest.fn((callback) => callback(txManager)),
      },
    };
    profileRepo = {
      findOneBy: jest.fn().mockImplementation(({ id, memberId }) => Promise.resolve(
        id === 'mentor-1' || memberId === mentorActor.sub
          ? { id: 'mentor-1', memberId: mentorActor.sub, active: true }
          : { id: 'mentor-2', memberId: memberId ?? otherMentor.sub, active: true },
      )),
      findBy: jest.fn().mockResolvedValue([]),
    };
    hours = { recordMentorshipSession: jest.fn().mockResolvedValue({ id: 'hour-1' }) };
    emailService = { sendTemplate: jest.fn().mockResolvedValue({ status: 'sent' }) };
    memberRepo = {
      findOneBy: jest.fn().mockImplementation(({ id }: { id?: string }) => Promise.resolve(
        id === mentorActor.sub
          ? { id: mentorActor.sub, name: 'Ana Mentor', email: 'mentor@example.test', githubHandle: 'ana', avatarUrl: 'avatar', isActive: true }
          : { id: 'member-1', name: 'Ana', githubHandle: 'ana', avatarUrl: 'avatar', isActive: true },
      )),
      findBy: jest.fn().mockResolvedValue([{ id: 'member-1', name: 'Ana', githubHandle: 'ana', avatarUrl: 'avatar', isActive: true }]),
    };
    service = new SessionsService(sessionRepo as any, profileRepo as any, hours as any, emailService as any, memberRepo as any);
  });

  it('confirms without a meet link and sends pending-link templates with ICS without LOCATION', async () => {
    const confirmed = await service.confirm('session-1', undefined, mentorActor);
    expect(confirmed.status).toBe(MentorshipSessionStatus.CONFIRMED);
    expect(confirmed.meetLink).toBeNull();
    expect(emailService.sendTemplate).toHaveBeenCalledTimes(2);
    expect(sessionRepo.findOne).toHaveBeenCalledWith({
      where: { id: 'session-1' },
      lock: { mode: 'pessimistic_write' },
    });
    const icsAttachment = expect.objectContaining({
      filename: 'convite-mentoria.ics',
      content: expect.stringContaining('UID:session-1@codaqui.dev'),
      contentType: 'text/calendar; charset=utf-8; method=PUBLISH',
    });
    const sessionUrl = expect.stringContaining('/mentoria/sessao/token-1');
    const calendarUrl = expect.stringContaining('https://calendar.google.com/calendar/render');
    expect(emailService.sendTemplate).toHaveBeenCalledWith(
      'mentorship-confirmed-pending-link',
      session.menteeEmail,
      expect.objectContaining({
        attendeeName: session.menteeName,
        sessionUrl,
        calendarUrl,
      }),
      expect.objectContaining({ registrationId: 'session-1' }),
      [icsAttachment],
    );
    expect(emailService.sendTemplate).toHaveBeenCalledWith(
      'mentorship-confirmed-pending-link-mentor',
      'mentor@example.test',
      expect.objectContaining({
        attendeeName: 'Ana Mentor',
        menteeName: session.menteeName,
        sessionUrl,
        calendarUrl,
      }),
      expect.objectContaining({ registrationId: 'session-1' }),
      [icsAttachment],
    );
    const sentContext = emailService.sendTemplate.mock.calls[0][2] as Record<string, unknown>;
    expect(sentContext).not.toHaveProperty('meetLink');
    const sentAttachment = emailService.sendTemplate.mock.calls[0][4][0] as { content: string };
    expect(sentAttachment.content).not.toContain('LOCATION:');
  });

  it('rejects invalid meet links on confirm without saving or notifying', async () => {
    for (const invalid of ['', '   ', 'http://insecure.test', 'https://user:pass@meet.example.test/sala']) {
      await expect(service.confirm('session-1', invalid, mentorActor)).rejects.toThrow(BadRequestException);
    }
    expect(sessionRepo.save).not.toHaveBeenCalled();
    expect(emailService.sendTemplate).not.toHaveBeenCalled();
  });

  it('rejects confirming an already confirmed session without duplicating notifications', async () => {
    sessionRepo.findOne.mockResolvedValue({
      ...session,
      status: MentorshipSessionStatus.CONFIRMED,
      meetLink: null,
    });
    await expect(service.confirm('session-1', undefined, mentorActor)).rejects.toThrow(ConflictException);
    expect(sessionRepo.save).not.toHaveBeenCalled();
    expect(emailService.sendTemplate).not.toHaveBeenCalled();
  });

  it('confirms only with an HTTPS meet link and notifies mentee and mentor', async () => {
    await expect(service.confirm('session-1', 'http://insecure.test', mentorActor)).rejects.toThrow(BadRequestException);

    const confirmed = await service.confirm('session-1', 'https://meet.example.test/session', mentorActor);
    expect(confirmed.status).toBe(MentorshipSessionStatus.CONFIRMED);
    expect(emailService.sendTemplate).toHaveBeenCalledTimes(2);
    const icsAttachment = expect.objectContaining({
      filename: 'convite-mentoria.ics',
      content: expect.stringContaining('UID:session-1@codaqui.dev'),
      contentType: 'text/calendar; charset=utf-8; method=PUBLISH',
    });
    const sessionUrl = expect.stringContaining('/mentoria/sessao/token-1');
    const calendarUrl = expect.stringContaining('https://calendar.google.com/calendar/render');
    expect(emailService.sendTemplate).toHaveBeenCalledWith(
      'mentorship-confirmed',
      session.menteeEmail,
      expect.objectContaining({
        meetLink: 'https://meet.example.test/session',
        sessionUrl,
        calendarUrl,
      }),
      expect.objectContaining({ registrationId: 'session-1' }),
      [icsAttachment],
    );
    expect(emailService.sendTemplate).toHaveBeenCalledWith(
      'mentorship-confirmed-mentor',
      'mentor@example.test',
      expect.objectContaining({
        attendeeName: 'Ana Mentor',
        menteeName: session.menteeName,
        sessionUrl,
        calendarUrl,
      }),
      expect.objectContaining({ registrationId: 'session-1' }),
      [icsAttachment],
    );
  });

  it('still notifies the mentee when the mentor lookup fails on confirm', async () => {
    const warnSpy = jest.spyOn(Logger, 'warn').mockImplementation(() => undefined);
    try {
      memberRepo.findOneBy.mockRejectedValue(new Error('db down'));
      await expect(service.confirm('session-1', undefined, mentorActor))
        .resolves.toMatchObject({ status: MentorshipSessionStatus.CONFIRMED, meetLink: null });
      expect(emailService.sendTemplate).toHaveBeenCalledTimes(1);
      expect(warnSpy).toHaveBeenCalled();
    } finally {
      warnSpy.mockRestore();
    }
  });

  it('still notifies the mentor when the mentee notification fails', async () => {
    emailService.sendTemplate
      .mockRejectedValueOnce(new Error('template unavailable'))
      .mockResolvedValue({ status: 'sent' });

    await expect(service.confirm('session-1', 'https://meet.example.test/session', mentorActor))
      .resolves.toMatchObject({ status: MentorshipSessionStatus.CONFIRMED });
    expect(emailService.sendTemplate).toHaveBeenCalledTimes(2);
    expect(emailService.sendTemplate).toHaveBeenLastCalledWith(
      'mentorship-confirmed-mentor',
      'mentor@example.test',
      expect.objectContaining({ menteeName: session.menteeName }),
      expect.anything(),
      expect.any(Array),
    );
  });

  it('confirms without mentor notification when the mentor has no email', async () => {
    memberRepo.findOneBy.mockResolvedValue({ id: mentorActor.sub, name: 'Ana Mentor', email: null });

    await expect(service.confirm('session-1', 'https://meet.example.test/session', mentorActor))
      .resolves.toMatchObject({ status: MentorshipSessionStatus.CONFIRMED });
    expect(emailService.sendTemplate).toHaveBeenCalledTimes(1);
    expect(emailService.sendTemplate).toHaveBeenCalledWith(
      'mentorship-confirmed',
      session.menteeEmail,
      expect.anything(),
      expect.anything(),
      expect.any(Array),
    );
  });

  it('persists confirmation even when the email renderer fails', async () => {
    emailService.sendTemplate.mockRejectedValue(new Error('template unavailable'));

    await expect(service.confirm('session-1', 'https://meet.example.test/session', mentorActor))
      .resolves.toMatchObject({ status: MentorshipSessionStatus.CONFIRMED });
    expect(sessionRepo.save).toHaveBeenCalledWith(expect.objectContaining({
      status: MentorshipSessionStatus.CONFIRMED,
    }));
  });

  it('updates meet link on a confirmed session and sends update emails with same ICS UID', async () => {
    sessionRepo.findOne.mockResolvedValue({
      ...session,
      status: MentorshipSessionStatus.CONFIRMED,
      meetLink: null,
    });

    const updated = await service.updateMeetLink(
      'session-1',
      '  https://MEET.Example.Test/nova-sala  ',
      mentorActor,
    );

    expect(updated.meetLink).toBe('https://meet.example.test/nova-sala');
    expect(sessionRepo.save.mock.invocationCallOrder[0]).toBeLessThan(
      emailService.sendTemplate.mock.invocationCallOrder[0],
    );
    expect(emailService.sendTemplate).toHaveBeenCalledTimes(2);
    const icsAttachment = expect.objectContaining({
      filename: 'convite-mentoria.ics',
      content: expect.stringContaining('UID:session-1@codaqui.dev'),
      contentType: 'text/calendar; charset=utf-8; method=PUBLISH',
    });
    expect(emailService.sendTemplate).toHaveBeenCalledWith(
      'mentorship-meet-link-updated',
      session.menteeEmail,
      expect.objectContaining({
        meetLink: 'https://meet.example.test/nova-sala',
        sessionUrl: expect.stringContaining('/mentoria/sessao/token-1'),
        calendarUrl: expect.stringContaining('https://calendar.google.com/calendar/render'),
      }),
      expect.objectContaining({ registrationId: 'session-1' }),
      [icsAttachment],
    );
    expect(emailService.sendTemplate).toHaveBeenCalledWith(
      'mentorship-meet-link-updated-mentor',
      'mentor@example.test',
      expect.objectContaining({
        attendeeName: 'Ana Mentor',
        menteeName: session.menteeName,
        meetLink: 'https://meet.example.test/nova-sala',
      }),
      expect.objectContaining({ registrationId: 'session-1' }),
      [icsAttachment],
    );
    const sentAttachment = emailService.sendTemplate.mock.calls[0][4][0] as { content: string };
    expect(sentAttachment.content).toContain('LOCATION:https://meet.example.test/nova-sala');
  });

  it('allows an admin to update meet link of a confirmed session', async () => {
    const admin = { ...otherMentor, roles: [MemberRole.ADMIN] };
    sessionRepo.findOne.mockResolvedValue({
      ...session,
      status: MentorshipSessionStatus.CONFIRMED,
      meetLink: null,
    });

    const updated = await service.updateMeetLink('session-1', 'https://meet.example.test/admin', admin);
    expect(updated.meetLink).toBe('https://meet.example.test/admin');
    expect(emailService.sendTemplate).toHaveBeenCalledTimes(2);
  });

  it('rejects updating meet link for another mentor or missing session', async () => {
    sessionRepo.findOne.mockResolvedValue({
      ...session,
      status: MentorshipSessionStatus.CONFIRMED,
      meetLink: null,
    });
    await expect(
      service.updateMeetLink('session-1', 'https://meet.example.test/sala', otherMentor),
    ).rejects.toThrow(ForbiddenException);

    sessionRepo.findOne.mockResolvedValue(null);
    await expect(
      service.updateMeetLink('missing', 'https://meet.example.test/sala', mentorActor),
    ).rejects.toThrow(NotFoundException);
    expect(sessionRepo.save).not.toHaveBeenCalled();
    expect(emailService.sendTemplate).not.toHaveBeenCalled();
  });

  it.each([
    MentorshipSessionStatus.REQUESTED,
    MentorshipSessionStatus.COMPLETED,
    MentorshipSessionStatus.CANCELED,
    MentorshipSessionStatus.NO_SHOW,
  ])('rejects updating meet link when status is %s', async (status) => {
    sessionRepo.findOne.mockResolvedValue({ ...session, status, meetLink: null });
    await expect(
      service.updateMeetLink('session-1', 'https://meet.example.test/sala', mentorActor),
    ).rejects.toThrow(ConflictException);
    expect(sessionRepo.save).not.toHaveBeenCalled();
    expect(emailService.sendTemplate).not.toHaveBeenCalled();
  });

  it('rejects invalid URLs on updateMeetLink without mutating or notifying', async () => {
    await expect(
      service.updateMeetLink('session-1', 'http://insecure.test', mentorActor),
    ).rejects.toThrow(BadRequestException);
    expect(sessionRepo.manager.transaction).not.toHaveBeenCalled();
    expect(emailService.sendTemplate).not.toHaveBeenCalled();
  });

  it('is idempotent when updating to the same normalized meet link', async () => {
    sessionRepo.findOne.mockResolvedValue({
      ...session,
      status: MentorshipSessionStatus.CONFIRMED,
      meetLink: 'https://meet.example.test/sala',
    });

    const result = await service.updateMeetLink(
      'session-1',
      '  https://MEET.example.test/sala  ',
      mentorActor,
    );
    expect(result.meetLink).toBe('https://meet.example.test/sala');
    expect(sessionRepo.save).not.toHaveBeenCalled();
    expect(emailService.sendTemplate).not.toHaveBeenCalled();
  });

  it('persists updated meet link and still tries mentor when mentee email fails', async () => {
    sessionRepo.findOne.mockResolvedValue({
      ...session,
      status: MentorshipSessionStatus.CONFIRMED,
      meetLink: null,
    });
    emailService.sendTemplate
      .mockRejectedValueOnce(new Error('smtp fail'))
      .mockResolvedValue({ status: 'sent' });

    const updated = await service.updateMeetLink(
      'session-1',
      'https://meet.example.test/resilient',
      mentorActor,
    );
    expect(updated.meetLink).toBe('https://meet.example.test/resilient');
    expect(emailService.sendTemplate).toHaveBeenCalledTimes(2);
    expect(emailService.sendTemplate).toHaveBeenLastCalledWith(
      'mentorship-meet-link-updated-mentor',
      'mentor@example.test',
      expect.objectContaining({ meetLink: 'https://meet.example.test/resilient' }),
      expect.anything(),
      expect.any(Array),
    );
  });

  it('rejects completion by another mentor and before the scheduled time', async () => {
    await expect(service.complete('session-1', otherMentor)).rejects.toThrow(ForbiddenException);
    sessionRepo.findOne.mockResolvedValue({ ...session, status: MentorshipSessionStatus.CONFIRMED, scheduledAt: new Date(Date.now() + 60_000) });
    await expect(service.complete('session-1', mentorActor)).rejects.toThrow(ConflictException);
  });

  it('completes once and credits hours only once', async () => {
    sessionRepo.findOne.mockResolvedValue({ ...session, status: MentorshipSessionStatus.CONFIRMED });
    const completed = await service.complete('session-1', mentorActor);
    expect(completed.status).toBe(MentorshipSessionStatus.COMPLETED);
    expect(hours.recordMentorshipSession).toHaveBeenCalledWith(
      expect.objectContaining({ id: 'session-1', durationMin: 60 }),
      expect.anything(),
    );

    sessionRepo.findOne.mockResolvedValue({ ...session, status: MentorshipSessionStatus.COMPLETED });
    await expect(service.complete('session-1', mentorActor)).rejects.toThrow(ConflictException);
    expect(hours.recordMentorshipSession).toHaveBeenCalledTimes(1);
  });

  it('locks the session row and records hours in the same transaction', async () => {
    sessionRepo.findOne.mockResolvedValue({ ...session, status: MentorshipSessionStatus.CONFIRMED });

    await service.complete('session-1', mentorActor);

    expect(sessionRepo.manager.transaction).toHaveBeenCalledTimes(1);
    expect(sessionRepo.findOne).toHaveBeenCalledWith({
      where: { id: 'session-1' },
      lock: { mode: 'pessimistic_write' },
    });
    expect(hours.recordMentorshipSession).toHaveBeenCalledWith(
      expect.objectContaining({ id: 'session-1', durationMin: 60 }),
      txManager,
    );
  });

  it('propagates hour credit failure so the completion transaction rolls back', async () => {
    sessionRepo.findOne.mockResolvedValue({ ...session, status: MentorshipSessionStatus.CONFIRMED });
    hours.recordMentorshipSession.mockRejectedValue(new Error('hour insert failed'));

    await expect(service.complete('session-1', mentorActor)).rejects.toThrow('hour insert failed');

    expect(sessionRepo.manager.transaction).toHaveBeenCalledTimes(1);
    expect(sessionRepo.save).toHaveBeenCalledWith(expect.objectContaining({
      status: MentorshipSessionStatus.COMPLETED,
    }));
  });

  it('cancels with a reason and allows no-show without hours', async () => {
    const canceled = await service.cancel('session-1', 'Conflito de agenda', mentorActor);
    expect(canceled).toMatchObject({ status: MentorshipSessionStatus.CANCELED, cancelReason: 'Conflito de agenda' });

    sessionRepo.findOneBy.mockResolvedValue({ ...session, status: MentorshipSessionStatus.CONFIRMED });
    const noShow = await service.noShow('session-1', mentorActor);
    expect(noShow.status).toBe(MentorshipSessionStatus.NO_SHOW);
    expect(hours.recordMentorshipSession).not.toHaveBeenCalled();
  });

  it('persists cancellation even when the email renderer fails', async () => {
    emailService.sendTemplate.mockRejectedValue(new Error('template unavailable'));

    await expect(service.cancel('session-1', 'Conflito de agenda', mentorActor))
      .resolves.toMatchObject({ status: MentorshipSessionStatus.CANCELED });
    expect(sessionRepo.save).toHaveBeenCalledWith(expect.objectContaining({
      status: MentorshipSessionStatus.CANCELED,
    }));
  });

  it('rates a completed session by token', async () => {
    sessionRepo.findOneBy.mockResolvedValue({ ...session, status: MentorshipSessionStatus.COMPLETED });
    const rated = await service.rate('token-1', 5, 'Ótima sessão');
    expect(rated).toMatchObject({ rating: 5, feedback: 'Ótima sessão' });
    expect(rated).not.toHaveProperty('mentorId');
    expect(rated).not.toHaveProperty('menteeMemberId');
    expect(rated).not.toHaveProperty('notes');
    expect(rated).not.toHaveProperty('token');
  });

  it('cancels a guest session by token without exposing actor ids', async () => {
    const persisted = { ...session };
    sessionRepo.findOneBy.mockResolvedValue(persisted);
    sessionRepo.findOne.mockResolvedValue(persisted);

    const canceled = await service.cancelByToken('token-1', 'Mudança de agenda');

    expect(canceled.status).toBe(MentorshipSessionStatus.CANCELED);
    expect(canceled).not.toHaveProperty('mentorId');
    expect(canceled).not.toHaveProperty('menteeMemberId');
  });

  it('notifies mentee and mentor after committing the cancellation', async () => {
    const canceled = await service.cancel('session-1', 'Conflito de agenda', mentorActor);

    expect(canceled.status).toBe(MentorshipSessionStatus.CANCELED);
    // a notificação só acontece depois do commit do cancelamento
    expect(sessionRepo.save.mock.invocationCallOrder[0]).toBeLessThan(
      emailService.sendTemplate.mock.invocationCallOrder[0],
    );
    expect(emailService.sendTemplate).toHaveBeenCalledTimes(2);
    expect(emailService.sendTemplate).toHaveBeenCalledWith(
      'mentorship-cancelled',
      session.menteeEmail,
      expect.objectContaining({
        attendeeName: session.menteeName,
        cancelReason: 'Conflito de agenda',
      }),
      expect.objectContaining({ registrationId: 'session-1' }),
    );
    expect(emailService.sendTemplate).toHaveBeenCalledWith(
      'mentorship-cancelled-mentor',
      'mentor@example.test',
      expect.objectContaining({
        attendeeName: 'Ana Mentor',
        menteeName: session.menteeName,
        cancelReason: 'Conflito de agenda',
      }),
      expect.objectContaining({ registrationId: 'session-1' }),
    );
  });

  it('still notifies the mentor when the mentee cancellation email fails', async () => {
    emailService.sendTemplate
      .mockRejectedValueOnce(new Error('template unavailable'))
      .mockResolvedValue({ status: 'sent' });

    await expect(
      service.cancel('session-1', 'Conflito de agenda', mentorActor),
    ).resolves.toMatchObject({ status: MentorshipSessionStatus.CANCELED });
    expect(emailService.sendTemplate).toHaveBeenCalledTimes(2);
    expect(emailService.sendTemplate).toHaveBeenLastCalledWith(
      'mentorship-cancelled-mentor',
      'mentor@example.test',
      expect.objectContaining({ menteeName: session.menteeName }),
      expect.anything(),
    );
  });

  it('notifies only the mentee when the mentor has no email on record', async () => {
    memberRepo.findOneBy.mockResolvedValue({ id: mentorActor.sub, name: 'Ana Mentor', email: null });

    await service.cancel('session-1', 'Conflito de agenda', mentorActor);

    expect(emailService.sendTemplate).toHaveBeenCalledTimes(1);
    expect(emailService.sendTemplate).toHaveBeenCalledWith(
      'mentorship-cancelled',
      session.menteeEmail,
      expect.anything(),
      expect.anything(),
    );
  });

  it('a retry after cancellation does not duplicate notification emails', async () => {
    await service.cancel('session-1', 'Conflito de agenda', mentorActor);
    expect(emailService.sendTemplate).toHaveBeenCalledTimes(2);

    sessionRepo.findOneBy.mockResolvedValue({ ...session, status: MentorshipSessionStatus.CANCELED });
    sessionRepo.findOne.mockResolvedValue({ ...session, status: MentorshipSessionStatus.CANCELED });

    await expect(
      service.cancel('session-1', 'Conflito de agenda', mentorActor),
    ).rejects.toThrow(ConflictException);
    await expect(
      service.cancelByToken('token-1', 'Conflito de agenda'),
    ).rejects.toThrow(ConflictException);
    expect(emailService.sendTemplate).toHaveBeenCalledTimes(2);
  });

  it('resolves the cancellation even when the post-commit mentor lookup fails', async () => {
    const warnSpy = jest.spyOn(Logger, 'warn').mockImplementation(() => undefined);
    try {
      // pós-commit: a consulta do perfil do mentor (por id) rejeita — o
      // cancelamento já persistiu e não pode virar 500 nem derrubar o
      // e-mail do mentorado.
      profileRepo.findOneBy.mockImplementation(
        ({ id, memberId }: { id?: string; memberId?: string }) =>
          id === 'mentor-1'
            ? Promise.reject(new Error('db down'))
            : Promise.resolve({
                id: 'mentor-1',
                memberId: memberId ?? mentorActor.sub,
                active: true,
              }),
      );

      await expect(
        service.cancel('session-1', 'Conflito de agenda', mentorActor),
      ).resolves.toMatchObject({ status: MentorshipSessionStatus.CANCELED });
      expect(sessionRepo.save).toHaveBeenCalledWith(expect.objectContaining({
        status: MentorshipSessionStatus.CANCELED,
      }));
      // mentorado notificado normalmente; e-mail do mentor omitido sem rejeitar
      expect(emailService.sendTemplate).toHaveBeenCalledTimes(1);
      expect(emailService.sendTemplate).toHaveBeenCalledWith(
        'mentorship-cancelled',
        session.menteeEmail,
        expect.anything(),
        expect.anything(),
      );
      expect(warnSpy).toHaveBeenCalled();

      // retry segue 409 e não duplica e-mails
      sessionRepo.findOne.mockResolvedValue({ ...session, status: MentorshipSessionStatus.CANCELED });
      await expect(
        service.cancel('session-1', 'Conflito de agenda', mentorActor),
      ).rejects.toThrow(ConflictException);
      expect(emailService.sendTemplate).toHaveBeenCalledTimes(1);
    } finally {
      warnSpy.mockRestore();
    }
  });

  it('resolves the cancellation even when the post-commit member lookup fails', async () => {
    const warnSpy = jest.spyOn(Logger, 'warn').mockImplementation(() => undefined);
    try {
      memberRepo.findOneBy.mockRejectedValue(new Error('db down'));

      await expect(
        service.cancel('session-1', 'Conflito de agenda', mentorActor),
      ).resolves.toMatchObject({ status: MentorshipSessionStatus.CANCELED });
      expect(emailService.sendTemplate).toHaveBeenCalledTimes(1);
      expect(warnSpy).toHaveBeenCalled();
    } finally {
      warnSpy.mockRestore();
    }
  });

  it('serializes concurrent cancellations with a row lock so only one commits', async () => {
    await service.cancel('session-1', 'Conflito de agenda', mentorActor);
    expect(emailService.sendTemplate).toHaveBeenCalledTimes(2);

    // quem chega depois do commit enxerga a linha já cancelada
    sessionRepo.findOne.mockResolvedValue({ ...session, status: MentorshipSessionStatus.CANCELED });

    await expect(
      service.cancel('session-1', 'Conflito de agenda', mentorActor),
    ).rejects.toThrow(ConflictException);
    expect(sessionRepo.findOne).toHaveBeenCalledWith({
      where: { id: 'session-1' },
      lock: { mode: 'pessimistic_write' },
    });
    expect(emailService.sendTemplate).toHaveBeenCalledTimes(2);
  });

  it('allows an admin to complete and credits the session mentor', async () => {
    const admin = { ...otherMentor, roles: [MemberRole.ADMIN] };
    sessionRepo.findOne.mockResolvedValue({ ...session, status: MentorshipSessionStatus.CONFIRMED });

    await service.complete('session-1', admin);

    expect(hours.recordMentorshipSession).toHaveBeenCalledWith(
      expect.objectContaining({ mentorId: mentorActor.sub }),
      expect.anything(),
    );
  });

  it('sends the confirmed meet link in the day-before reminder', async () => {
    sessionRepo.find.mockResolvedValue([{
      ...session,
      status: MentorshipSessionStatus.CONFIRMED,
      meetLink: 'https://meet.example.test/session',
    }]);

    await service.sendDayBeforeReminders();

    expect(emailService.sendTemplate).toHaveBeenCalledWith(
      'mentorship-reminder-d1',
      session.menteeEmail,
      expect.objectContaining({
        meetLink: 'https://meet.example.test/session',
        sessionUrl: expect.stringContaining('/mentoria/sessao/token-1'),
        calendarUrl: expect.stringContaining('https://calendar.google.com/calendar/render'),
      }),
      expect.objectContaining({ registrationId: session.id }),
    );
  });

  it('sends the pending-link day-before reminder only to the mentee when meetLink is null', async () => {
    sessionRepo.find.mockResolvedValue([{
      ...session,
      status: MentorshipSessionStatus.CONFIRMED,
      meetLink: null,
    }]);

    await service.sendDayBeforeReminders();

    expect(emailService.sendTemplate).toHaveBeenCalledTimes(1);
    expect(emailService.sendTemplate).toHaveBeenCalledWith(
      'mentorship-reminder-d1-pending-link',
      session.menteeEmail,
      expect.objectContaining({
        attendeeName: session.menteeName,
        sessionUrl: expect.stringContaining('/mentoria/sessao/token-1'),
        calendarUrl: expect.stringContaining('https://calendar.google.com/calendar/render'),
      }),
      expect.objectContaining({ registrationId: session.id }),
    );
    const sentContext = emailService.sendTemplate.mock.calls[0][2] as Record<string, unknown>;
    expect(sentContext).not.toHaveProperty('meetLink');
  });

  it('anonymizes only expired guests without a linked member', async () => {
    sessionRepo.find.mockResolvedValue([{ ...session, menteeMemberId: null }]);

    await service.anonymizeExpiredGuests();

    expect(sessionRepo.save).toHaveBeenCalledWith(expect.objectContaining({
      id: session.id,
      menteeName: 'Participante anonimizado',
      menteeEmail: `anon-${session.id}@anon.invalid`,
    }));
  });

  it('links only the menteeMemberId and returns public member data', async () => {
    const linked = await service.assignMentee(session.id, 'member-1', mentorActor);

    expect(sessionRepo.save).toHaveBeenCalledWith(expect.objectContaining({
      id: session.id,
      menteeMemberId: 'member-1',
      menteeName: session.menteeName,
      menteeEmail: session.menteeEmail,
    }));
    expect(linked.menteeMember).toEqual({
      id: 'member-1', name: 'Ana', githubHandle: 'ana', avatarUrl: 'avatar',
    });
    expect(linked.menteeEmail).toBe(session.menteeEmail);
  });

  it('rejects assignment by another mentor and to an inactive member', async () => {
    await expect(service.assignMentee(session.id, 'member-1', otherMentor)).rejects.toThrow(ForbiddenException);

    memberRepo.findOneBy.mockResolvedValue(null);
    await expect(service.assignMentee(session.id, 'inactive-member', mentorActor)).rejects.toThrow(NotFoundException);
  });

  it('enriches mentor and admin session lists with one batched member query each', async () => {
    sessionRepo.find.mockResolvedValue([{ ...session, menteeMemberId: 'member-1' }]);
    sessionRepo.findAndCount.mockResolvedValue([[{ ...session, menteeMemberId: 'member-1' }], 1]);

    const mentorSessions = await service.listForMentor(mentorActor);
    const adminSessions = await service.listForAdmin({ ...mentorActor, roles: ['admin'] });

    expect(mentorSessions[0].menteeMember).toEqual({
      id: 'member-1', name: 'Ana', githubHandle: 'ana', avatarUrl: 'avatar',
    });
    expect(adminSessions.data[0].menteeMember).toEqual({
      id: 'member-1', name: 'Ana', githubHandle: 'ana', avatarUrl: 'avatar',
    });
    expect(memberRepo.findBy).toHaveBeenCalledTimes(2);
  });

  const ownSession = {
    ...session,
    menteeMemberId: participant.sub,
    status: MentorshipSessionStatus.CONFIRMED,
    meetLink: 'https://meet.example.test/session',
    rating: null,
    feedback: null,
    cancelReason: null,
    createdAt: new Date('2026-12-01T12:00:00Z'),
    updatedAt: new Date('2026-12-02T12:00:00Z'),
  };

  const mockMentorProjection = () => {
    profileRepo.findBy.mockResolvedValue([{ id: 'mentor-1', memberId: mentorActor.sub }]);
    memberRepo.findBy.mockResolvedValue([{
      id: mentorActor.sub,
      name: 'Ana Mentor',
      githubHandle: 'ana',
      avatarUrl: 'avatar',
    }]);
  };

  it('lists upcoming mentee sessions with pagination and one batched mentor query', async () => {
    sessionRepo.findAndCount.mockResolvedValue([[ownSession], 23]);
    mockMentorProjection();

    const result = await service.listForMentee(participant, {
      page: 2,
      limit: 10,
      period: 'upcoming',
    });

    expect(sessionRepo.findAndCount).toHaveBeenCalledWith({
      where: {
        menteeMemberId: participant.sub,
        status: expect.anything(),
        scheduledAt: expect.anything(),
      },
      order: { scheduledAt: 'ASC' },
      skip: 10,
      take: 10,
    });
    expect(result).toMatchObject({ total: 23, page: 2, totalPages: 3, limit: 10 });
    expect(result.data).toEqual([{
      id: 'session-1',
      mentor: { name: 'Ana Mentor', handle: 'ana', avatarUrl: 'avatar' },
      topicTags: ['DevOps'],
      scheduledAt: ownSession.scheduledAt,
      durationMin: 60,
      timeZone: 'America/Sao_Paulo',
      status: MentorshipSessionStatus.CONFIRMED,
      meetLink: 'https://meet.example.test/session',
      rating: null,
      feedback: null,
      cancelReason: null,
      createdAt: ownSession.createdAt,
      updatedAt: ownSession.updatedAt,
    }]);
    expect(profileRepo.findBy).toHaveBeenCalledTimes(1);
    expect(memberRepo.findBy).toHaveBeenCalledTimes(1);
    expect(JSON.stringify(result)).not.toContain('token-1');
    expect(JSON.stringify(result)).not.toContain('ana@example.test');
  });

  it('lists past or terminal mentee sessions in descending order', async () => {
    sessionRepo.findAndCount.mockResolvedValue([[], 0]);

    await service.listForMentee(participant, { page: 1, limit: 10, period: 'history' });

    expect(sessionRepo.findAndCount).toHaveBeenCalledWith({
      where: [
        { menteeMemberId: participant.sub, scheduledAt: expect.anything() },
        { menteeMemberId: participant.sub, status: expect.anything() },
      ],
      order: { scheduledAt: 'DESC' },
      skip: 0,
      take: 10,
    });
  });

  it('returns only the participant projection for an own session detail', async () => {
    sessionRepo.findOneBy.mockResolvedValue(ownSession);
    mockMentorProjection();

    const result = await service.getForMentee('session-1', participant);

    expect(sessionRepo.findOneBy).toHaveBeenCalledWith({
      id: 'session-1',
      menteeMemberId: participant.sub,
    });
    expect(result).toMatchObject({
      id: 'session-1',
      mentor: { name: 'Ana Mentor', handle: 'ana', avatarUrl: 'avatar' },
      status: MentorshipSessionStatus.CONFIRMED,
    });
    expect(result).not.toHaveProperty('token');
    expect(result).not.toHaveProperty('menteeMemberId');
    expect(result).not.toHaveProperty('menteeEmail');
    expect(result).not.toHaveProperty('mentorId');
  });

  it.each(['another-member-session', 'missing-session'])(
    'returns 404 for %s without exposing its data',
    async (id) => {
      sessionRepo.findOneBy.mockResolvedValue(null);

      await expect(service.getForMentee(id, participant)).rejects.toThrow(NotFoundException);
      expect(profileRepo.findBy).not.toHaveBeenCalled();
      expect(memberRepo.findBy).not.toHaveBeenCalled();
    },
  );

  it.each([MentorshipSessionStatus.REQUESTED, MentorshipSessionStatus.CONFIRMED])(
    'cancels an own %s session through the member account',
    async (status) => {
      sessionRepo.findOne.mockResolvedValue({ ...ownSession, status });
      sessionRepo.findOneBy.mockResolvedValue({
        ...ownSession,
        status: MentorshipSessionStatus.CANCELED,
        cancelReason: 'Conflito de agenda',
      });
      mockMentorProjection();

      const result = await service.cancelByMentee('session-1', 'Conflito de agenda', participant);

      expect(sessionRepo.findOne).toHaveBeenCalledWith({
        where: { id: 'session-1' },
        lock: { mode: 'pessimistic_write' },
      });
      expect(sessionRepo.save).toHaveBeenCalledWith(expect.objectContaining({
        status: MentorshipSessionStatus.CANCELED,
        cancelReason: 'Conflito de agenda',
      }));
      expect(result.status).toBe(MentorshipSessionStatus.CANCELED);
      expect(result).not.toHaveProperty('token');
      expect(emailService.sendTemplate).toHaveBeenCalledTimes(2);
    },
  );

  it('returns 404 when canceling a session owned by another account', async () => {
    sessionRepo.findOne.mockResolvedValue({ ...ownSession, menteeMemberId: otherMentor.sub });

    await expect(
      service.cancelByMentee('session-1', 'Conflito de agenda', participant),
    ).rejects.toThrow(NotFoundException);
    expect(sessionRepo.save).not.toHaveBeenCalled();
    expect(emailService.sendTemplate).not.toHaveBeenCalled();
  });

  it.each(['  ', 'x'.repeat(501)])('rejects an invalid member cancellation reason', async (reason) => {
    await expect(service.cancelByMentee('session-1', reason, participant)).rejects.toThrow(BadRequestException);
    expect(sessionRepo.manager.transaction).not.toHaveBeenCalled();
  });

  it('keeps trying the mentor notification when the mentee notification fails', async () => {
    sessionRepo.findOne.mockResolvedValue({ ...ownSession });
    sessionRepo.findOneBy.mockResolvedValue({
      ...ownSession,
      status: MentorshipSessionStatus.CANCELED,
      cancelReason: 'Conflito de agenda',
    });
    mockMentorProjection();
    emailService.sendTemplate
      .mockRejectedValueOnce(new Error('template unavailable'))
      .mockResolvedValue({ status: 'sent' });

    await expect(
      service.cancelByMentee('session-1', 'Conflito de agenda', participant),
    ).resolves.toMatchObject({ status: MentorshipSessionStatus.CANCELED });
    expect(emailService.sendTemplate).toHaveBeenCalledTimes(2);
  });

  it('rates an own completed session and returns the safe member projection', async () => {
    sessionRepo.findOneBy.mockResolvedValue({
      ...ownSession,
      status: MentorshipSessionStatus.COMPLETED,
      rating: 5,
      feedback: 'Ótima sessão',
    });
    mockMentorProjection();

    const result = await service.rateByMentee('session-1', 5, 'Ótima sessão', participant);

    expect(sessionRepo.save).toHaveBeenCalledWith(expect.objectContaining({
      rating: 5,
      feedback: 'Ótima sessão',
    }));
    expect(result).toMatchObject({ rating: 5, feedback: 'Ótima sessão' });
    expect(result).not.toHaveProperty('token');
    expect(result).not.toHaveProperty('menteeEmail');
  });

  it.each([0, 6, 1.5])('rejects invalid member rating %s', async (rating) => {
    await expect(
      service.rateByMentee('session-1', rating, undefined, participant),
    ).rejects.toThrow(BadRequestException);
    expect(sessionRepo.save).not.toHaveBeenCalled();
  });

  it('rates only completed sessions owned by the authenticated member', async () => {
    sessionRepo.findOneBy.mockResolvedValue({ ...ownSession, status: MentorshipSessionStatus.REQUESTED });
    await expect(
      service.rateByMentee('session-1', 5, undefined, participant),
    ).rejects.toThrow(ConflictException);

    sessionRepo.findOneBy.mockResolvedValue(null);
    await expect(
      service.rateByMentee('another-session', 5, undefined, participant),
    ).rejects.toThrow(NotFoundException);
    expect(sessionRepo.save).not.toHaveBeenCalled();
  });
});
