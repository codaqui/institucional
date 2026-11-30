import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  NotFoundException,
} from '@nestjs/common';
import { createEventsService } from '../../test/events-service.factory';
import { RegistrationStatus } from './entities/event-registration.entity';
import type { JwtPayload } from '../auth/jwt.strategy';

const uuid = (n: number) =>
  `${String(n).padStart(8, '0')}-0000-0000-0000-000000000000`;

const EVENT_KEY = 'sympla:elasnocodigo:3321444';

const user = (overrides: Partial<JwtPayload> = {}): JwtPayload =>
  ({
    sub: uuid(1),
    githubId: '1',
    handle: 'ana',
    name: 'Ana',
    email: 'ana@x.dev',
    avatarUrl: '',
    roles: ['membro'],
    ...overrides,
  }) as JwtPayload;

const checkerUser = user({ sub: uuid(2), roles: ['membro', 'event_checker'] });
const adminUser = user({ sub: uuid(90), roles: ['membro', 'admin'] });

const makeEvent = () => ({
  id: uuid(10),
  slug: 'evento-x',
  title: 'Evento X',
  startAt: new Date('2026-08-10T13:00:00Z'),
  endAt: new Date('2026-08-10T17:00:00Z'),
  timezone: 'America/Sao_Paulo',
  communityProjectKey: 'devparana',
});

const makeActivation = (overrides: Record<string, unknown> = {}) => ({
  id: uuid(70),
  eventKey: EVENT_KEY,
  features: ['checkin'],
  communityProjectKey: 'elasnocodigo',
  title: 'Meetup Elas',
  enabledByMemberId: uuid(1),
  createdAt: new Date(),
  ...overrides,
});

const makeCertificateGuest = (overrides: Record<string, unknown> = {}) => makeRegistration({
  eventId: null,
  externalActivationId: uuid(70),
  memberId: null,
  status: RegistrationStatus.PENDING_GUEST,
  isGuest: true,
  certificateInvitedAt: null,
  ...overrides,
});

const makeRegistration = (overrides: Record<string, unknown> = {}) => ({
  id: uuid(40),
  eventId: uuid(10),
  externalActivationId: null,
  externalSource: null,
  externalId: null,
  ticketTypeId: uuid(20),
  orderId: null,
  memberId: uuid(1),
  attendeeName: 'Ana',
  attendeeEmail: 'ana@x.dev',
  checkinToken: 'aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee',
  checkedInAt: null,
  checkedInByMemberId: null,
  certificateGrantedAt: null,
  certificateGrantedByMemberId: null,
  certificateInvitedAt: null,
  status: RegistrationStatus.CONFIRMED,
  createdAt: new Date(),
  ...overrides,
  certificateGrantedAt: overrides.certificateGrantedAt === undefined ? overrides.checkedInAt ?? null : overrides.certificateGrantedAt,
  certificateGrantedByMemberId: overrides.certificateGrantedByMemberId === undefined ? overrides.checkedInByMemberId ?? null : overrides.certificateGrantedByMemberId,
});

describe('EventsService — 2c/2d (check-in, certificados, externos)', () => {
  let service: EventsService;
  let eventRepo: Record<string, jest.Mock>;
  let ticketTypeRepo: Record<string, jest.Mock>;
  let orderRepo: Record<string, jest.Mock>;
  let registrationRepo: Record<string, jest.Mock>;
  let staffRepo: Record<string, jest.Mock>;
  let memberRepo: Record<string, jest.Mock>;
  let activationRepo: Record<string, jest.Mock>;
  let txRepo: Record<string, jest.Mock>;
  let stripeService: Record<string, jest.Mock>;
  let ledgerService: Record<string, jest.Mock>;
  let auditService: Record<string, jest.Mock>;
  let emailService: Record<string, jest.Mock>;
  let eventOrganizerService: Record<string, jest.Mock>;
  let githubDb: Record<string, jest.Mock>;
  let eventOverridesService: Record<string, jest.Mock>;
  let reimbursementsService: Record<string, jest.Mock>;
  let hoursService: Record<string, jest.Mock>;

  const mockMemberQb = (members: unknown[]) => {
    memberRepo.createQueryBuilder.mockReturnValue({
      where: jest.fn().mockReturnThis(),
      andWhere: jest.fn().mockReturnThis(),
      getMany: jest.fn().mockResolvedValue(members),
      getOne: jest.fn().mockResolvedValue(members[0] ?? null),
    });
  };

  beforeEach(() => {
    eventRepo = {
      findOneBy: jest.fn().mockResolvedValue(makeEvent()),
      findBy: jest.fn().mockResolvedValue([makeEvent()]),
    };
    ticketTypeRepo = {
      findOneBy: jest.fn().mockResolvedValue(null),
      findBy: jest.fn().mockResolvedValue([]),
      create: jest.fn((d) => ({ ...d })),
      save: jest.fn((t) => Promise.resolve({ id: uuid(21), ...t })),
      query: jest.fn().mockResolvedValue([]),
    };
    orderRepo = {
      create: jest.fn((d) => ({ ...d })),
      save: jest.fn((o) => Promise.resolve({ id: uuid(30), ...o })),
      createQueryBuilder: jest.fn().mockReturnValue({
        select: jest.fn().mockReturnThis(),
        addSelect: jest.fn().mockReturnThis(),
        where: jest.fn().mockReturnThis(),
        andWhere: jest.fn().mockReturnThis(),
        groupBy: jest.fn().mockReturnThis(),
        getRawMany: jest.fn().mockResolvedValue([]),
      }),
    };
    registrationRepo = {
      findOneBy: jest.fn(),
      findBy: jest.fn().mockResolvedValue([]),
      find: jest.fn().mockResolvedValue([]),
      create: jest.fn((d) => ({ ...d })),
      save: jest.fn((r) =>
        Promise.resolve(Array.isArray(r) ? r : { id: uuid(40), ...r }),
      ),
      update: jest.fn().mockResolvedValue({ affected: 1 }),
      delete: jest.fn().mockResolvedValue({ affected: 1 }),
      createQueryBuilder: jest.fn(),
      manager: {
        transaction: jest.fn((cb: (em: unknown) => unknown) => cb({
          getRepository: () => ({
            findOne: registrationRepo.findOneBy,
            update: registrationRepo.update,
            delete: registrationRepo.delete,
          }),
          query: ticketTypeRepo.query,
        })),
      } as unknown as jest.Mock,
    };
    staffRepo = { findBy: jest.fn().mockResolvedValue([]) };
    memberRepo = {
      findOneBy: jest.fn(),
      findBy: jest.fn().mockResolvedValue([]),
      createQueryBuilder: jest.fn(),
    };
    memberRepo.findOne = memberRepo.findOneBy;
    mockMemberQb([]);
    activationRepo = {
      findOneBy: jest.fn(),
      find: jest.fn().mockResolvedValue([]),
      findBy: jest.fn().mockResolvedValue([]),
      create: jest.fn((d) => ({ ...d })),
      save: jest.fn((a) => Promise.resolve({ id: uuid(70), ...a })),
    };
    txRepo = { find: jest.fn().mockResolvedValue([]) };
    stripeService = {};
    ledgerService = {};
    auditService = { log: jest.fn().mockResolvedValue(undefined) };
    emailService = {
      sendRegistrationConfirmation: jest.fn().mockResolvedValue(undefined),
    };
    eventOrganizerService = {
      assertCanManage: jest.fn().mockResolvedValue(undefined),
      requireUserToken: jest.fn().mockResolvedValue('gho_user-token'),
      getOwnedScopes: jest.fn().mockResolvedValue([]),
    };
    githubDb = {
      readFile: jest.fn().mockResolvedValue(null),
      listDir: jest.fn().mockResolvedValue(null),
      createPRWithFiles: jest
        .fn()
        .mockResolvedValue({ prNumber: 88, prUrl: 'https://pr/88' }),
    };
    eventOverridesService = {
      findByKeys: jest.fn().mockResolvedValue([]),
      findBySourceKey: jest.fn().mockResolvedValue([]),
      upsert: jest.fn().mockResolvedValue({}),
    };
    reimbursementsService = {
      createFromEvent: jest.fn().mockResolvedValue({}),
    };
    hoursService = { recordEventCheckin: jest.fn().mockResolvedValue(undefined) };

    service = createEventsService({
      eventRepo,
      ticketTypeRepo,
      orderRepo,
      registrationRepo,
      staffRepo,
      memberRepo,
      activationRepo,
      emailLogRepo: { findOne: jest.fn().mockResolvedValue(null) },
      txRepo,
      stripeService,
      ledgerService,
      auditService,
      emailService,
      eventOrganizerService,
      githubDb,
      eventOverridesService,
      reimbursementsService,
      hoursService,
    } as any);
  });

  // ── Check-in (2c) ─────────────────────────────────────────────────────────

  describe('checkin', () => {
    it('primeira leitura → checked_in; segunda → already_checked_in (idempotente)', async () => {
      const registration = makeRegistration();
      registrationRepo.findOneBy.mockResolvedValue(registration);

      const first = await service.checkin(
        uuid(10),
        registration.checkinToken,
        checkerUser,
      );
      expect(first.status).toBe('checked_in');
      expect(first.registration.checkedInAt).toBeInstanceOf(Date);
      expect(registration.checkedInByMemberId).toBe(checkerUser.sub);
      expect(auditService.log).toHaveBeenCalledWith(
        expect.objectContaining({ action: 'event.checkin' }),
      );

      // Segunda leitura: o repo devolve a registration já marcada
      registrationRepo.findOneBy.mockResolvedValue({
        ...registration,
        checkedInAt: registration.checkedInAt,
      });
      const second = await service.checkin(
        uuid(10),
        registration.checkinToken,
        checkerUser,
      );
      expect(second.status).toBe('already_checked_in');
    });

    it('token inválido (ou de outro evento) → 404', async () => {
      registrationRepo.findOneBy.mockResolvedValue(null);
      await expect(
        service.checkin(uuid(10), 'token-inexistente', checkerUser),
      ).rejects.toThrow(NotFoundException);
    });

    it('membro comum sem staff → 403', async () => {
      await expect(
        service.checkin(uuid(10), 'qualquer', user()),
      ).rejects.toThrow(ForbiddenException);
    });

    it('inscrição estornada → 400 (check-in não permitido)', async () => {
      registrationRepo.findOneBy.mockResolvedValue(
        makeRegistration({ status: RegistrationStatus.REFUNDED }),
      );
      await expect(
        service.checkin(uuid(10), 'token', checkerUser),
      ).rejects.toThrow(BadRequestException);
      expect(registrationRepo.save).not.toHaveBeenCalled();
    });

    it('inscrição cancelada → 400 (check-in não permitido)', async () => {
      registrationRepo.findOneBy.mockResolvedValue(
        makeRegistration({ status: RegistrationStatus.CANCELLED }),
      );
      await expect(
        service.checkin(uuid(10), 'token', checkerUser),
      ).rejects.toThrow(BadRequestException);
    });
  });

  // ── Certificados (2c) ─────────────────────────────────────────────────────

  describe('getCertificate', () => {
    it('403 quando a inscrição ainda não tem concessão de certificado', async () => {
      registrationRepo.findOneBy.mockResolvedValue(makeRegistration());
      await expect(service.getCertificate(uuid(40), user())).rejects.toThrow(
        ForbiddenException,
      );
    });

    it('dono com concessão e sem check-in recebe código e data de emissão estáveis', async () => {
      const grantedAt = new Date('2026-08-10T13:05:00.000Z');
      registrationRepo.findOneBy.mockResolvedValue(
        makeRegistration({ checkedInAt: null, certificateGrantedAt: grantedAt }),
      );

      const first = await service.getCertificate(uuid(40), user());
      const second = await service.getCertificate(uuid(40), user());

      expect(first.checkedInAt).toBeNull();
      expect(first.issuedAt).toBe(grantedAt.toISOString());
      expect(second.issuedAt).toBe(first.issuedAt);
      expect(second.verificationCode).toBe(first.verificationCode);
      expect(first.verificationCode).toBe('CRT-aaaaaaaa-bbb');
    });

    it('dono com check-in recebe certificado com verificationCode e carga horária', async () => {
      registrationRepo.findOneBy.mockResolvedValue(
        makeRegistration({ checkedInAt: new Date('2026-08-10T13:05:00Z') }),
      );
      const cert = await service.getCertificate(uuid(40), user());
      expect(cert.attendeeName).toBe('Ana');
      expect(cert.eventTitle).toBe('Evento X');
      expect(cert.workloadMinutes).toBe(240);
      expect(cert.communityProjectKey).toBe('devparana');
      expect(cert.verificationCode).toBe('CRT-aaaaaaaa-bbb');
    });

    it('managed: workloadMinutes explícita sobrepõe a duração do evento', async () => {
      eventRepo.findOneBy.mockResolvedValue({
        ...makeEvent(),
        workloadMinutes: 300,
      });
      registrationRepo.findOneBy.mockResolvedValue(
        makeRegistration({ checkedInAt: new Date('2026-08-10T13:05:00Z') }),
      );
      const cert = await service.getCertificate(uuid(40), user());
      expect(cert.workloadMinutes).toBe(300);
    });

    it('managed: workloadMinutes null cai na duração; sem endAt → null', async () => {
      eventRepo.findOneBy.mockResolvedValue({
        ...makeEvent(),
        workloadMinutes: null,
        endAt: null,
      });
      registrationRepo.findOneBy.mockResolvedValue(
        makeRegistration({ checkedInAt: new Date('2026-08-10T13:05:00Z') }),
      );
      const cert = await service.getCertificate(uuid(40), user());
      expect(cert.workloadMinutes).toBeNull();
    });

    it('outro membro (não dono, não admin) → 403', async () => {
      registrationRepo.findOneBy.mockResolvedValue(
        makeRegistration({ checkedInAt: new Date() }),
      );
      await expect(
        service.getCertificate(uuid(40), user({ sub: uuid(99) })),
      ).rejects.toThrow(ForbiddenException);
    });

    it('inscrição estornada (mesmo com check-in) → 403', async () => {
      registrationRepo.findOneBy.mockResolvedValue(
        makeRegistration({
          checkedInAt: new Date(),
          status: RegistrationStatus.REFUNDED,
        }),
      );
      await expect(service.getCertificate(uuid(40), user())).rejects.toThrow(
        ForbiddenException,
      );
    });

    it('inscrição cancelada (mesmo com check-in) → 403', async () => {
      registrationRepo.findOneBy.mockResolvedValue(
        makeRegistration({
          checkedInAt: new Date(),
          status: RegistrationStatus.CANCELLED,
        }),
      );
      await expect(service.getCertificate(uuid(40), user())).rejects.toThrow(
        ForbiddenException,
      );
    });

    it('externo: carga horária vem do override em event_overrides', async () => {
      registrationRepo.findOneBy.mockResolvedValue(
        makeRegistration({
          eventId: null,
          externalActivationId: uuid(70),
          checkedInAt: new Date('2026-08-10T13:05:00Z'),
        }),
      );
      activationRepo.findOneBy.mockResolvedValue(
        makeActivation({ features: ['certificates'] }),
      );
      eventOverridesService.findByKeys.mockResolvedValue([
        {
          sourceKey: 'sympla:elasnocodigo',
          eventId: '3321444',
          payload: JSON.stringify({ workloadMinutes: 120 }),
        },
      ]);

      const cert = await service.getCertificate(uuid(40), user());
      expect(cert.eventTitle).toBe('Meetup Elas');
      expect(cert.workloadMinutes).toBe(120);
      expect(githubDb.readFile).not.toHaveBeenCalled();
    });

    it('externo: sem override → workloadMinutes null', async () => {
      registrationRepo.findOneBy.mockResolvedValue(
        makeRegistration({
          eventId: null,
          externalActivationId: uuid(70),
          checkedInAt: new Date(),
        }),
      );
      activationRepo.findOneBy.mockResolvedValue(
        makeActivation({ features: ['certificates'] }),
      );
      eventOverridesService.findByKeys.mockResolvedValue([]);

      const cert = await service.getCertificate(uuid(40), user());
      expect(cert.workloadMinutes).toBeNull();
    });

    it('externo: payload inválido → workloadMinutes null (não derruba emissão)', async () => {
      registrationRepo.findOneBy.mockResolvedValue(
        makeRegistration({
          eventId: null,
          externalActivationId: uuid(70),
          checkedInAt: new Date(),
        }),
      );
      activationRepo.findOneBy.mockResolvedValue(
        makeActivation({ features: ['certificates'] }),
      );
      eventOverridesService.findByKeys.mockResolvedValue([
        {
          sourceKey: 'sympla:elasnocodigo',
          eventId: '3321444',
          payload: '{json-quebrado',
        },
      ]);

      const cert = await service.getCertificate(uuid(40), user());
      expect(cert.workloadMinutes).toBeNull();
    });
  });

  describe('verifyCertificate (público)', () => {
    const mockVerifyQb = (found: unknown) => {
      registrationRepo.createQueryBuilder.mockReturnValue({
        where: jest.fn().mockReturnThis(),
        andWhere: jest.fn().mockReturnThis(),
        getOne: jest.fn().mockResolvedValue(found),
      });
    };

    it('código válido → dados públicos do certificado', async () => {
      mockVerifyQb(makeRegistration({ checkedInAt: new Date() }));
      const result = await service.verifyCertificate('CRT-aaaaaaaa-bb');
      expect(result.valid).toBe(true);
      expect(result.attendeeName).toBe('Ana');
      expect(result.eventTitle).toBe('Evento X');
      expect(result.communityProjectKey).toBe('devparana');
    });

    it('certificado oculto pelo membro → valid: false sem dados pessoais', async () => {
      mockVerifyQb(makeRegistration({ checkedInAt: new Date() }));
      memberRepo.findOneBy.mockResolvedValue({
        id: uuid(1),
        profileVisibility: { certificates: false },
      });

      const result = await service.verifyCertificate('CRT-aaaaaaaa-bb');

      expect(result).toEqual({ valid: false });
      expect(result).not.toHaveProperty('attendeeName');
    });

    it('código inexistente → valid: false', async () => {
      mockVerifyQb(null);
      const result = await service.verifyCertificate('CRT-zzzzzzzzzzzz');
      expect(result.valid).toBe(false);
    });
  });

  describe('certificate invitations', () => {
    it('invites pending_match, requires an account and rejects the legacy guest claim', async () => {
      const registration = makeRegistration({
        eventId: null,
        externalActivationId: uuid(70),
        status: RegistrationStatus.PENDING_MATCH,
        isGuest: false,
        certificateGrantedAt: new Date(),
      });
      registrationRepo.findOneBy.mockResolvedValue(registration);
      activationRepo.findOneBy.mockResolvedValue(makeActivation({ features: ['certificates'] }));
      emailService.sendCertificatePendingRegistration = jest.fn().mockResolvedValue({ status: 'sent' });

      const [invitation] = await service.inviteCertificates([registration.id], checkerUser);
      expect(invitation.status).toBe('sent');
      expect(registration.status).toBe(RegistrationStatus.PENDING_GUEST);
      expect(registration.certificateInvitedAt).toBeInstanceOf(Date);

      const publicInvite = await service.getGuestInvite(registration.checkinToken);
      expect(publicInvite.eventTitle).toBe('Meetup Elas');
      expect(publicInvite.requiresAccount).toBe(true);
      expect(publicInvite.registrationId).toBe(registration.id);
      expect(publicInvite.certificateGranted).toBe(true);
      await expect(service.claimGuestRegistration({
        token: registration.checkinToken,
        name: 'Ana',
        email: 'ana@x.dev',
        consent: true,
        turnstileToken: 'development',
      })).rejects.toThrow('Este convite de certificado exige login com GitHub.');
      expect(registration.status).toBe(RegistrationStatus.PENDING_GUEST);
    });

    it('reconciles a sent email without an invitation timestamp', async () => {
      const sentAt = new Date('2026-11-09T22:25:26.828Z');
      const registration = makeCertificateGuest();
      registrationRepo.findOneBy.mockResolvedValue(registration);
      activationRepo.findOneBy.mockResolvedValue(makeActivation({ features: ['certificates'] }));
      (service as any).emailLogRepo.findOne.mockResolvedValue({ createdAt: sentAt });

      const invite = await service.getGuestInvite(registration.checkinToken);

      expect(invite.requiresAccount).toBe(true);
      expect(registration.certificateInvitedAt).toBe(sentAt);
      expect(registrationRepo.update).toHaveBeenCalledWith(
        { id: registration.id, certificateInvitedAt: expect.anything() },
        { certificateInvitedAt: sentAt },
      );
    });

    it('prevents another invitation after reconciling a sent email', async () => {
      const sentAt = new Date('2026-11-09T22:25:26.828Z');
      const registration = makeCertificateGuest();
      registrationRepo.findOneBy.mockResolvedValue(registration);
      activationRepo.findOneBy.mockResolvedValue(makeActivation({ features: ['certificates'] }));
      (service as any).emailLogRepo.findOne.mockResolvedValue({ createdAt: sentAt });
      emailService.sendCertificatePendingRegistration = jest.fn();

      const [invitation] = await service.inviteCertificates([registration.id], checkerUser);

      expect(invitation.status).toBe('already_invited');
      expect(registration.certificateInvitedAt).toBe(sentAt);
      expect(emailService.sendCertificatePendingRegistration).not.toHaveBeenCalled();
    });

    it('links an external certificate invitation to the authenticated GitHub account', async () => {
      const grantedAt = new Date('2026-11-08T12:00:00.000Z');
      const registration = makeCertificateGuest({
        certificateInvitedAt: new Date(),
        certificateGrantedAt: grantedAt,
      });
      registrationRepo.findOneBy.mockResolvedValue(registration);
      registrationRepo.update.mockImplementation((_where, values) => {
        Object.assign(registration, values);
        return { affected: 1 };
      });
      activationRepo.findOneBy.mockResolvedValue(makeActivation({ features: ['certificates'] }));
      memberRepo.findOneBy.mockResolvedValue({
        id: uuid(1), name: 'Ana GitHub', isActive: true,
        secondaryEmails: ['ANA@X.DEV'],
      });

      const result = await service.claimCertificateWithAccount({
        token: registration.checkinToken,
        consent: true,
      }, user());

      expect(result).toMatchObject({
        status: RegistrationStatus.CONFIRMED,
        attendeeName: 'Ana GitHub',
        requiresAccount: true,
        registrationId: registration.id,
        certificateGranted: true,
      });
      expect(registration.memberId).toBe(uuid(1));
      expect(memberRepo.findOne).toHaveBeenCalledWith({
        where: { id: uuid(1), isActive: true },
        select: { id: true, name: true, githubHandle: true, secondaryEmails: true },
      });
      expect(registration.certificateGrantedAt).toBe(grantedAt);
      expect(registrationRepo.update).toHaveBeenCalledWith(
        { id: registration.id },
        expect.objectContaining({
          memberId: uuid(1),
          attendeeEmail: 'ana@x.dev',
          status: RegistrationStatus.CONFIRMED,
        }),
      );
    });

    it.each([
      {
        title: 'email is not verified in the GitHub account',
        memberId: null,
        secondaryEmails: ['other@x.dev'],
        error: 'e-mail do convite precisa estar verificado no GitHub',
      },
      {
        title: 'invitation is already linked to another account',
        memberId: uuid(99),
        secondaryEmails: ['ana@x.dev'],
        error: 'Convite já vinculado a outra conta.',
      },
    ])('rejects the account claim when $title', async ({ memberId, secondaryEmails, error }) => {
      const registration = makeCertificateGuest({
        memberId,
        status: memberId ? RegistrationStatus.CONFIRMED : RegistrationStatus.PENDING_GUEST,
        certificateInvitedAt: new Date(),
      });
      registrationRepo.findOneBy.mockResolvedValue(registration);
      memberRepo.findOneBy.mockResolvedValue({
        id: uuid(1), isActive: true, secondaryEmails,
      });

      await expect(service.claimCertificateWithAccount({
        token: registration.checkinToken,
        consent: true,
      }, user())).rejects.toThrow(error);
      expect(registrationRepo.update).not.toHaveBeenCalled();
    });

    it('returns an already linked invitation without another mutation', async () => {
      const registration = makeCertificateGuest({
        memberId: uuid(1),
        status: RegistrationStatus.CONFIRMED,
        certificateInvitedAt: new Date(),
      });
      registrationRepo.findOneBy.mockResolvedValue(registration);
      activationRepo.findOneBy.mockResolvedValue(makeActivation({ features: ['certificates'] }));
      memberRepo.findOneBy.mockResolvedValue({
        id: uuid(1), isActive: true, secondaryEmails: ['ana@x.dev'],
      });

      const result = await service.claimCertificateWithAccount({
        token: registration.checkinToken,
        consent: true,
      }, user());

      expect(result.status).toBe(RegistrationStatus.CONFIRMED);
      expect(registrationRepo.update).not.toHaveBeenCalled();
    });

    it('requires consent before loading the account', async () => {
      await expect(service.claimCertificateWithAccount({
        token: 'guest-token',
        consent: false,
      }, user())).rejects.toThrow('Consentimento obrigatório.');
      expect(memberRepo.findOneBy).not.toHaveBeenCalled();
    });
  });

  describe('certificate grants and batch check-in', () => {
    it('grants and verifies a certificate without check-in', async () => {
      const registration = makeRegistration();
      registrationRepo.findOneBy.mockResolvedValue(registration);
      registrationRepo.createQueryBuilder.mockReturnValue({
        where: jest.fn().mockReturnThis(),
        andWhere: jest.fn().mockReturnThis(),
        getOne: jest.fn().mockResolvedValue(registration),
      });

      const granted = await service.grantCertificate(registration.id, adminUser);
      expect(granted.certificateGrantedAt).toBeInstanceOf(Date);
      expect(granted.checkedInAt).toBeNull();
      const verified = await service.verifyCertificate('CRT-aaaaaaaa-bb');
      expect(verified.valid).toBe(true);
    });

    it('does not overwrite a certificate grant that wins the race', async () => {
      const grantedAt = new Date('2026-11-09T12:00:00.000Z');
      const stale = makeRegistration({ certificateGrantedAt: null });
      const current = makeRegistration({
        certificateGrantedAt: grantedAt,
        certificateGrantedByMemberId: uuid(99),
      });
      registrationRepo.findOneBy
        .mockResolvedValueOnce(stale)
        .mockResolvedValueOnce(current);
      registrationRepo.update.mockResolvedValue({ affected: 0 });

      const result = await service.grantCertificate(stale.id, adminUser);

      expect(result.certificateGrantedAt).toBe(grantedAt);
      expect(result.certificateGrantedByMemberId).toBe(uuid(99));
      expect(registrationRepo.save).not.toHaveBeenCalled();
    });

    it('checks in a batch independently and reports pending_match', async () => {
      const first = makeRegistration({ id: uuid(41), checkinToken: 'first' });
      const second = makeRegistration({ id: uuid(42), checkinToken: 'second', checkedInAt: new Date() });
      const pending = makeRegistration({ id: uuid(43), checkinToken: 'pending', status: RegistrationStatus.PENDING_MATCH });
      registrationRepo.findOneBy.mockImplementation(async ({ checkinToken }) =>
        [first, second, pending].find((item) => item.checkinToken === checkinToken) ?? null,
      );

      const result = await service.checkinBatch(uuid(10), ['first', 'second', 'pending'], checkerUser);

      expect(result).toEqual([
        { token: 'first', status: 'checked_in' },
        { token: 'second', status: 'already_checked_in' },
        { token: 'pending', status: 'invalid' },
      ]);
    });
  });

  // ── Ativação externa (2d) ─────────────────────────────────────────────────

  describe('activateExternal', () => {
    const dto = {
      features: ['checkin'],
      communityProjectKey: 'elasnocodigo',
      title: 'Meetup Elas',
      workloadMinutes: 90,
    };

    it('não-owner → 403 (assertCanManage rejeita)', async () => {
      eventOrganizerService.assertCanManage.mockRejectedValue(
        new ForbiddenException('Sem ownership sobre este evento ou fonte.'),
      );
      await expect(
        service.activateExternal(EVENT_KEY, dto, user()),
      ).rejects.toThrow(ForbiddenException);
      expect(activationRepo.save).not.toHaveBeenCalled();
    });

    it('sem communityProjectKey → 400', async () => {
      await expect(
        service.activateExternal(
          EVENT_KEY,
          { ...dto, communityProjectKey: '' },
          user(),
        ),
      ).rejects.toThrow(BadRequestException);
    });

    it('feature inválida → 400', async () => {
      await expect(
        service.activateExternal(
          EVENT_KEY,
          { ...dto, features: ['streaming'] },
          user(),
        ),
      ).rejects.toThrow(BadRequestException);
    });

    it('rejeita alterar C4P pelo endpoint genérico de features', async () => {
      await expect(
        service.activateExternal(
          EVENT_KEY,
          { ...dto, features: ['checkin', 'c4p'] },
          user(),
        ),
      ).rejects.toThrow(BadRequestException);
      expect(activationRepo.save).not.toHaveBeenCalled();
    });

    it('preserva C4P existente ao atualizar as demais features', async () => {
      activationRepo.findOneBy.mockResolvedValue({
        id: uuid(70), eventKey: EVENT_KEY, features: ['c4p'],
        communityProjectKey: 'devparana', title: 'Título antigo',
      });

      const saved = await service.activateExternal(EVENT_KEY, dto, user());

      expect(saved.features).toEqual(['checkin', 'c4p']);
    });

    it('preserva atualização de ativação legada sem carga horária', async () => {
      activationRepo.findOneBy.mockResolvedValue({
        id: uuid(70), eventKey: EVENT_KEY, features: ['checkin'],
        communityProjectKey: 'devparana', title: 'Título antigo',
      });
      eventOverridesService.findByKeys.mockResolvedValue([]);

      const saved = await service.activateExternal(
        EVENT_KEY,
        { ...dto, workloadMinutes: undefined, title: 'Título atualizado' },
        user(),
      );

      expect(saved.title).toBe('Título atualizado');
      expect(eventOverridesService.upsert).not.toHaveBeenCalled();
    });

    it('certificates não implica checkin', async () => {
      activationRepo.findOneBy.mockResolvedValue(null);
      const saved = await service.activateExternal(
        EVENT_KEY,
        { ...dto, features: ['certificates'] },
        user(),
      );
      expect(saved.features).toEqual(['certificates']);
      expect(auditService.log).toHaveBeenCalledWith(
        expect.objectContaining({ action: 'event.activation_saved' }),
      );
    });

    it('eventKey malformado → 400', async () => {
      await expect(
        service.activateExternal('sympla:elasnocodigo', dto, user()),
      ).rejects.toThrow(BadRequestException);
    });
  });

  // ── Importação CSV (2d) ───────────────────────────────────────────────────

  describe('importParticipants', () => {
    beforeEach(() => {
      activationRepo.findOneBy.mockResolvedValue(makeActivation());
    });

    it('match por e-mail → confirmed; sem match → pending_match em unmatched; linhas inválidas reportadas por número', async () => {
      // ana@x.dev existe como membro (e-mail primário); "ghost" não.
      // A função agora faz getOne para primário e, se falhar, getOne para secundário.
      const getOne = jest
        .fn()
        .mockResolvedValueOnce({ id: uuid(1), email: 'ana@x.dev' }) // Ana primário
        .mockResolvedValueOnce(null) // Ghost primário
        .mockResolvedValueOnce(null); // Ghost secundário
      memberRepo.createQueryBuilder.mockImplementation(() => ({
        where: jest.fn().mockReturnThis(),
        andWhere: jest.fn().mockReturnThis(),
        getOne,
        getMany: jest.fn().mockResolvedValue([]),
      }));

      const csv = [
        'name,email,ticket_type,external_id',
        'Ana,ana@x.dev,VIP,e1',
        'Ghost,ghost@x.dev,,e2',
        ',sem-nome@x.dev,,e3',
      ].join('\n');

      const result = await service.importParticipants(EVENT_KEY, csv, user());

      expect(result.imported).toBe(2);
      expect(result.matched).toBe(1);
      expect(result.unmatched).toEqual([{ line: 3, email: 'ghost@x.dev' }]);
      expect(result.errors).toEqual([{ line: 4, reason: 'name vazio' }]);

      const saved = registrationRepo.save.mock.calls[0][0];
      expect(saved[0].status).toBe(RegistrationStatus.CONFIRMED);
      expect(saved[0].memberId).toBe(uuid(1));
      expect(saved[1].status).toBe(RegistrationStatus.PENDING_MATCH);
      expect(saved[1].memberId).toBeNull();
      // ticket types: "Importado — VIP" e "Importado" (default)
      expect(ticketTypeRepo.save).toHaveBeenCalledTimes(2);
      expect(auditService.log).toHaveBeenCalledWith(
        expect.objectContaining({ action: 'event.participants_imported' }),
      );
    });

    it('match por e-mail secundário verificado (secondaryEmails) → confirmed', async () => {
      // primário null → secundário encontra
      const getOne = jest
        .fn()
        .mockResolvedValueOnce(null)
        .mockResolvedValueOnce({
          id: uuid(8),
          email: 'primary@x.dev',
          secondaryEmails: ['secondary@x.dev'],
        });
      memberRepo.createQueryBuilder.mockImplementation(() => ({
        where: jest.fn().mockReturnThis(),
        andWhere: jest.fn().mockReturnThis(),
        getOne,
        getMany: jest.fn().mockResolvedValue([]),
      }));

      const csv = 'name,email\nUser,secondary@x.dev';
      const result = await service.importParticipants(EVENT_KEY, csv, user());

      expect(result.imported).toBe(1);
      expect(result.matched).toBe(1);
      expect(result.unmatched).toEqual([]);
      const saved = registrationRepo.save.mock.calls[0][0];
      expect(saved[0].status).toBe(RegistrationStatus.CONFIRMED);
      expect(saved[0].memberId).toBe(uuid(8));
    });

    it('re-upload não duplica (skippedDuplicates por external_id e por e-mail)', async () => {
      registrationRepo.findBy.mockResolvedValue([
        makeRegistration({
          externalActivationId: uuid(70),
          externalSource: 'sympla:elasnocodigo',
          externalId: 'e1',
          attendeeEmail: 'ana@x.dev',
        }),
        makeRegistration({
          id: uuid(41),
          externalActivationId: uuid(70),
          attendeeEmail: 'ghost@x.dev',
        }),
      ]);

      const csv = [
        'name,email,external_id',
        'Ana,ana@x.dev,e1', // dupe por external_id
        'Ghost,ghost@x.dev,e9', // dupe por e-mail
      ].join('\n');

      const result = await service.importParticipants(EVENT_KEY, csv, user());
      expect(result.imported).toBe(0);
      expect(result.skippedDuplicates).toBe(2);
      expect(registrationRepo.save).not.toHaveBeenCalled();
    });

    it('re-upload com coluna github cura inscrição pending_match (healing)', async () => {
      const stuck = makeRegistration({
        id: uuid(42),
        externalActivationId: uuid(70),
        attendeeEmail: 'enderson@codaqui.dev',
        status: RegistrationStatus.PENDING_MATCH,
        memberId: null,
      });
      registrationRepo.findBy.mockResolvedValue([stuck]);
      const getOne = jest
        .fn()
        .mockResolvedValueOnce(null)
        .mockResolvedValueOnce(null);
      const getMany = jest
        .fn()
        .mockResolvedValue([{ id: uuid(7), githubHandle: 'endersonmenezes' }]);
      memberRepo.createQueryBuilder.mockImplementation(() => ({
        where: jest.fn().mockReturnThis(),
        andWhere: jest.fn().mockReturnThis(),
        getOne,
        getMany,
      }));

      const csv =
        'name,email,github\nEnderson,enderson@codaqui.dev,endersonmenezes';
      const result = await service.importParticipants(EVENT_KEY, csv, user());
      expect(result.healed).toBe(1);
      expect(result.skippedDuplicates).toBe(0);
      expect(registrationRepo.save).toHaveBeenCalledWith(
        expect.objectContaining({
          id: uuid(42),
          memberId: uuid(7),
          status: RegistrationStatus.CONFIRMED,
        }),
      );
    });

    it('re-upload de duplicado confirmado NÃO cura nem altera (só pending_match)', async () => {
      registrationRepo.findBy.mockResolvedValue([
        makeRegistration({
          id: uuid(43),
          externalActivationId: uuid(70),
          attendeeEmail: 'ana@x.dev',
          status: RegistrationStatus.CONFIRMED,
          memberId: uuid(1),
        }),
      ]);

      const csv = 'name,email,github\nAna,ana@x.dev,bruna';
      const result = await service.importParticipants(EVENT_KEY, csv, user());
      expect(result.healed).toBe(0);
      expect(result.skippedDuplicates).toBe(1);
      expect(registrationRepo.save).not.toHaveBeenCalled();
    });

    it('match por githubHandle (identificador sem @)', async () => {
      memberRepo.createQueryBuilder.mockImplementation(() => ({
        where: jest.fn().mockReturnThis(),
        andWhere: jest.fn().mockReturnThis(),
        getOne: jest.fn().mockResolvedValue(null),
        getMany: jest
          .fn()
          .mockResolvedValue([{ id: uuid(5), githubHandle: 'bruna' }]),
      }));
      const csv = 'name,email\nBruna,bruna';
      const result = await service.importParticipants(EVENT_KEY, csv, user());
      expect(result.matched).toBe(1);
      const saved = registrationRepo.save.mock.calls[0][0];
      expect(saved[0].status).toBe(RegistrationStatus.CONFIRMED);
      expect(saved[0].memberId).toBe(uuid(5));
    });

    it('match via coluna github quando o e-mail não tem conta', async () => {
      const getOne = jest
        .fn()
        .mockResolvedValueOnce(null) // e-mail primário sem conta
        .mockResolvedValueOnce(null); // e-mail secundário sem conta
      const getMany = jest.fn().mockResolvedValue([
        { id: uuid(6), githubHandle: 'endersonmenezes' },
      ]);
      memberRepo.createQueryBuilder.mockImplementation(() => ({
        where: jest.fn().mockReturnThis(),
        andWhere: jest.fn().mockReturnThis(),
        getOne,
        getMany,
      }));
      const csv =
        'name,email,github\nEnderson,enderson@codaqui.dev,@endersonmenezes';
      const result = await service.importParticipants(EVENT_KEY, csv, user());
      expect(result.matched).toBe(1);
      const saved = registrationRepo.save.mock.calls[0][0];
      expect(saved[0].status).toBe(RegistrationStatus.CONFIRMED);
      expect(saved[0].memberId).toBe(uuid(6));
    });

    it('certificate=true concede sem check-in nem horas', async () => {
      activationRepo.findOneBy.mockResolvedValue(
        makeActivation({ features: ['certificates'] }),
      );
      mockMemberQb([
        {
          id: uuid(1),
          githubHandle: 'ana',
          name: 'Ana',
          email: 'ana@x.dev',
          isActive: true,
        },
      ]);
      const csv =
        'name,email,checkin,certificate\nAna,ana@x.dev,false,true';

      const result = await service.importParticipants(EVENT_KEY, csv, user());

      const created = registrationRepo.create.mock.calls[0][0];
      expect(created.checkedInAt).toBeNull();
      expect(created.certificateGrantedAt).toBeInstanceOf(Date);
      expect(created.certificateGrantedByMemberId).toBe(uuid(1));
      expect(result).toMatchObject({ checkedIn: 0, certificatesGranted: 1 });
      expect(hoursService.recordEventCheckin).not.toHaveBeenCalled();
    });

    it('checkin=true registra presença e horas exactly-once no reupload', async () => {
      activationRepo.findOneBy.mockResolvedValue(
        makeActivation({ features: ['checkin', 'certificates'] }),
      );
      mockMemberQb([
        {
          id: uuid(1),
          githubHandle: 'ana',
          name: 'Ana',
          email: 'ana@x.dev',
          isActive: true,
        },
      ]);
      eventOverridesService.findByKeys.mockResolvedValue([
        {
          sourceKey: 'sympla:elasnocodigo',
          eventId: '3321444',
          payload: JSON.stringify({ workloadMinutes: 120 }),
        },
      ]);
      const csv =
        'name,email,checkin,certificate\nAna,ana@x.dev,true,false';

      await service.importParticipants(EVENT_KEY, csv, user());
      const created = registrationRepo.create.mock.calls[0][0];
      registrationRepo.findBy.mockResolvedValue([created]);
      await service.importParticipants(EVENT_KEY, csv, user());

      expect(created.checkedInAt).toBeInstanceOf(Date);
      expect(created.certificateGrantedAt).toBeInstanceOf(Date);
      expect(hoursService.recordEventCheckin).toHaveBeenCalledTimes(1);
    });

    it('checkin=true sem membro mantém pending_match e não credita horas', async () => {
      activationRepo.findOneBy.mockResolvedValue(
        makeActivation({ features: ['checkin'] }),
      );
      mockMemberQb([]);
      const csv =
        'name,email,checkin,certificate\nAna,ana@x.dev,true,true';

      await service.importParticipants(EVENT_KEY, csv, user());

      const created = registrationRepo.create.mock.calls[0][0];
      expect(created.status).toBe(RegistrationStatus.PENDING_MATCH);
      expect(created.checkedInAt).toBeInstanceOf(Date);
      expect(hoursService.recordEventCheckin).not.toHaveBeenCalled();
    });

    it('sem features checkin e certificates na ativação → 403', async () => {
      activationRepo.findOneBy.mockResolvedValue(makeActivation({ features: [] }));
      await expect(
        service.importParticipants(EVENT_KEY, 'name,email\nA,a@x.dev', user()),
      ).rejects.toThrow(ForbiddenException);
    });

    it('CSV com header inválido → 400', async () => {
      await expect(
        service.importParticipants(EVENT_KEY, 'foo,bar\n1,2', user()),
      ).rejects.toThrow(BadRequestException);
    });
  });

  describe('deleteExternalParticipant', () => {
    it('exclui importado sem histórico, decrementa ingresso e libera reimportação', async () => {
      const registration = makeRegistration({
        externalActivationId: uuid(70),
        externalSource: 'sympla:elasnocodigo',
        externalId: 'e1',
        orderId: null,
        checkedInAt: null,
      });
      activationRepo.findOneBy.mockResolvedValue(makeActivation());
      registrationRepo.findOneBy.mockResolvedValue(registration);

      const result = await service.deleteExternalParticipant(
        EVENT_KEY,
        registration.id,
        user(),
      );

      expect(result).toEqual({ deleted: true });
      expect(registrationRepo.delete).toHaveBeenCalledWith({
        id: registration.id,
        externalActivationId: uuid(70),
        orderId: expect.anything(),
        checkedInAt: expect.anything(),
      });
      expect(ticketTypeRepo.query).toHaveBeenCalledWith(
        'UPDATE ticket_types SET "quantitySold" = GREATEST("quantitySold" - $1, 0) WHERE id = $2',
        [1, registration.ticketTypeId],
      );
      expect(auditService.log).toHaveBeenCalledWith(
        expect.objectContaining({ action: 'event.participant_deleted' }),
      );

      registrationRepo.findBy.mockResolvedValue([]);
      mockMemberQb([
        {
          id: uuid(1),
          githubHandle: 'ana',
          name: 'Ana',
          email: 'ana@x.dev',
          isActive: true,
        },
      ]);
      const imported = await service.importParticipants(
        EVENT_KEY,
        'name,email,external_id\nAna,ana@x.dev,e1',
        user(),
      );
      expect(imported.imported).toBe(1);
    });

    it.each([
      [{ checkedInAt: new Date(), orderId: null }],
      [{ checkedInAt: null, orderId: uuid(30) }],
    ])('preserva participante com presença ou pedido: %p', async (history) => {
      const registration = makeRegistration({
        externalActivationId: uuid(70),
        ...history,
      });
      activationRepo.findOneBy.mockResolvedValue(makeActivation());
      registrationRepo.findOneBy.mockResolvedValue(registration);

      await expect(
        service.deleteExternalParticipant(EVENT_KEY, registration.id, user()),
      ).rejects.toThrow(ConflictException);
      expect(registrationRepo.delete).not.toHaveBeenCalled();
      expect(ticketTypeRepo.query).not.toHaveBeenCalled();
    });
  });

  // ── Lista de participantes (2d) ───────────────────────────────────────────

  describe('listExternalParticipants', () => {
    it('retorna participantes com o nome do tipo de ingresso', async () => {
      activationRepo.findOneBy.mockResolvedValue(makeActivation());
      registrationRepo.createQueryBuilder.mockReturnValue({
        where: jest.fn().mockReturnThis(),
        andWhere: jest.fn().mockReturnThis(),
        orderBy: jest.fn().mockReturnThis(),
        getMany: jest
          .fn()
          .mockResolvedValue([
            makeRegistration({ ticketTypeId: uuid(21), attendeeName: 'Ana' }),
          ]),
      });
      ticketTypeRepo.findBy.mockResolvedValue([
        { id: uuid(21), name: 'Importado' },
      ]);

      const result = await service.listExternalParticipants(
        EVENT_KEY,
        {},
        user(),
      );
      expect(result[0].attendeeName).toBe('Ana');
      expect(result[0].ticketType).toEqual({ name: 'Importado' });
    });
  });

  // ── Rematch (2d) ──────────────────────────────────────────────────────────

  describe('rematchParticipants', () => {
    it('resolve pending_match após o participante se cadastrar', async () => {
      activationRepo.findOneBy.mockResolvedValue(makeActivation());
      const pending = makeRegistration({
        id: uuid(42),
        eventId: null,
        externalActivationId: uuid(70),
        memberId: null,
        attendeeEmail: 'ghost@x.dev',
        status: RegistrationStatus.PENDING_MATCH,
      });
      registrationRepo.findBy.mockResolvedValue([pending]);
      mockMemberQb([{ id: uuid(7), email: 'ghost@x.dev' }]);

      const result = await service.rematchParticipants(EVENT_KEY, user());
      expect(result).toEqual({ rematched: 1, stillUnmatched: 0 });
      expect(pending.memberId).toBe(uuid(7));
      expect(pending.status).toBe(RegistrationStatus.CONFIRMED);
      expect(registrationRepo.save).toHaveBeenCalledWith(pending);
    });
  });

  describe('rematchPendingRegistrationsForMember (hook de cadastro)', () => {
    it('vincula inscrições pelo e-mail/handle do novo membro', async () => {
      const pending = makeRegistration({
        eventId: null,
        externalActivationId: uuid(70),
        memberId: null,
        status: RegistrationStatus.PENDING_MATCH,
      });
      registrationRepo.createQueryBuilder.mockReturnValue({
        where: jest.fn().mockReturnThis(),
        andWhere: jest.fn().mockReturnThis(),
        getMany: jest.fn().mockResolvedValue([pending]),
      });

      const count = await service.rematchPendingRegistrationsForMember({
        id: uuid(8),
        email: 'novo@x.dev',
        githubHandle: 'novo',
      } as any);

      expect(count).toBe(1);
      expect(pending.memberId).toBe(uuid(8));
      expect(pending.status).toBe(RegistrationStatus.CONFIRMED);
    });
  });

  // ── Check-in externo (2d) ─────────────────────────────────────────────────

  describe('checkinExternal', () => {
    it('exige feature checkin na ativação → 403 sem ela', async () => {
      activationRepo.findOneBy.mockResolvedValue(
        makeActivation({ features: ['certificates'] }),
      );
      await expect(
        service.checkinExternal(EVENT_KEY, 'token', user()),
      ).rejects.toThrow(ForbiddenException);
    });

    it('ativador faz check-in de participante importado', async () => {
      activationRepo.findOneBy.mockResolvedValue(makeActivation());
      const registration = makeRegistration({
        eventId: null,
        externalActivationId: uuid(70),
        status: RegistrationStatus.CONFIRMED,
        memberId: null,
      });
      registrationRepo.findOneBy.mockResolvedValue(registration);

      // user() é o enabledByMemberId (uuid(1)) — staff por ter ativado
      const result = await service.checkinExternal(
        EVENT_KEY,
        registration.checkinToken,
        user(),
      );
      expect(result.status).toBe('checked_in');
      expect(registration.checkedInAt).toBeInstanceOf(Date);
    });

    it('quem não é ativador nem owner → 403', async () => {
      activationRepo.findOneBy.mockResolvedValue(makeActivation());
      eventOrganizerService.assertCanManage.mockRejectedValue(
        new ForbiddenException('Sem ownership sobre este evento ou fonte.'),
      );
      await expect(
        service.checkinExternal(EVENT_KEY, 'token', user({ sub: uuid(99) })),
      ).rejects.toThrow(ForbiddenException);
    });
  });

  // ── Listagem de ativações visíveis ───────────────────────────────────────

  describe('listActivations', () => {
    const adminUser = user({ sub: uuid(90), handle: 'boss', roles: ['admin'] });
    const mine = makeActivation({ id: uuid(70) });
    const owned = makeActivation({
      id: uuid(71),
      eventKey: 'meetup:devparana:123',
      enabledByMemberId: uuid(55),
    });
    const other = makeActivation({
      id: uuid(72),
      eventKey: 'sympla:elasnocodigo:9',
      enabledByMemberId: uuid(56),
    });

    it('admin vê todas (sem consultar ownership)', async () => {
      activationRepo.find.mockResolvedValue([mine, owned, other]);

      const result = await service.listActivations(adminUser);

      expect(result).toHaveLength(3);
      expect(eventOrganizerService.getOwnedScopes).not.toHaveBeenCalled();
      expect(result[0]).toMatchObject({
        id: mine.id,
        eventKey: mine.eventKey,
        features: mine.features,
        communityProjectKey: mine.communityProjectKey,
        enabledByMemberId: mine.enabledByMemberId,
      });
    });

    it('membro vê as que ativou + as cobertas por ownership', async () => {
      activationRepo.find.mockResolvedValue([mine, owned, other]);
      eventOrganizerService.getOwnedScopes.mockResolvedValue([
        'meetup:devparana:*',
      ]);

      const result = await service.listActivations(user());

      expect(result.map((a) => a.id)).toEqual([mine.id, owned.id]);
    });
  });

  // ── Force-sync do snapshot internal:codaqui ──────────────────────────────

  describe('syncInternalSnapshot', () => {
    const organizerUser = user({
      sub: uuid(1),
      handle: 'ana',
      roles: ['event_organizer'],
    });

    const mockPublicEvents = (events: unknown[]) => {
      eventRepo.find = jest.fn().mockResolvedValue(events);
      registrationRepo.createQueryBuilder.mockReturnValue({
        select: jest.fn().mockReturnThis(),
        addSelect: jest.fn().mockReturnThis(),
        where: jest.fn().mockReturnThis(),
        andWhere: jest.fn().mockReturnThis(),
        groupBy: jest.fn().mockReturnThis(),
        getRawMany: jest.fn().mockResolvedValue([]),
      });
    };

    it('monta os arquivos, preserva outras fontes no index raiz e abre 1 PR', async () => {
      mockPublicEvents([makeEvent()]);
      eventOverridesService.findBySourceKey.mockResolvedValue([
        { sourceKey: 'internal:codaqui', eventId: uuid(10) },
      ]);
      githubDb.listDir.mockResolvedValue([
        {
          name: 'index.json',
          path: 'static/events/internal/codaqui/index.json',
        },
        { name: 'old.json', path: 'static/events/internal/codaqui/old.json' },
        {
          name: `${uuid(10)}.override.json`,
          path: `static/events/internal/codaqui/${uuid(10)}.override.json`,
        },
      ]);
      githubDb.readFile.mockResolvedValue(
        JSON.stringify({
          generatedAt: '2026-07-01T00:00:00.000Z',
          sources: [
            { sourceKey: 'meetup:devparana', itemCount: 3 },
            { sourceKey: 'internal:codaqui', itemCount: 1 },
          ],
          events: [
            {
              sourceKey: 'meetup:devparana',
              id: 'm1',
              startAt: '2026-01-01T00:00:00.000Z',
            },
            {
              sourceKey: 'internal:codaqui',
              id: 'old',
              startAt: '2025-01-01T00:00:00.000Z',
            },
          ],
        }),
      );

      const result = await service.syncInternalSnapshot(organizerUser);

      expect(result).toEqual({
        prNumber: 88,
        prUrl: 'https://pr/88',
        events: 1,
      });
      expect(eventOrganizerService.requireUserToken).toHaveBeenCalledWith(
        organizerUser.sub,
      );

      // UM PR multi-arquivo
      expect(githubDb.createPRWithFiles).toHaveBeenCalledTimes(1);
      const call = githubDb.createPRWithFiles.mock.calls[0][0];
      expect(call.branch).toMatch(/^event-sync\/internal-\d+$/);
      expect(call.labels).toEqual(['event-override']);
      expect(call.userToken).toBe('gho_user-token');
      expect(call.actorHandle).toBe('ana');

      const byPath = new Map(
        (call.files as Array<{ path: string; content: string | null }>).map(
          (f) => [f.path, f.content],
        ),
      );
      // 1 arquivo por evento + index da fonte + delete do órfão + index raiz
      expect(
        byPath.has(`static/events/internal/codaqui/${uuid(10)}.json`),
      ).toBe(true);
      expect(byPath.has('static/events/internal/codaqui/index.json')).toBe(
        true,
      );
      expect(byPath.get('static/events/internal/codaqui/old.json')).toBeNull(); // delete
      expect(byPath.has('static/events/index.json')).toBe(true);

      // Arquivo do evento: shape { generatedAt, source, event }
      const eventFile = JSON.parse(
        byPath.get(`static/events/internal/codaqui/${uuid(10)}.json`) as string,
      );
      expect(eventFile.event.id).toBe(uuid(10));
      expect(eventFile.source.sourceId).toBe('codaqui');

      // Index da fonte: sourceSummary + summaries com hasOverride
      const sourceIndex = JSON.parse(
        byPath.get('static/events/internal/codaqui/index.json') as string,
      );
      expect(sourceIndex.source.sourceKey).toBe('internal:codaqui');
      expect(sourceIndex.source.itemCount).toBe(1);
      expect(sourceIndex.events[0].hasOverride).toBe(true); // override em event_overrides
      expect(sourceIndex.events[0].itemPath).toBe(
        `/events/internal/codaqui/${uuid(10)}.json`,
      );

      // Index raiz: preserva meetup, substitui internal, reordena ASC
      const root = JSON.parse(byPath.get('static/events/index.json') as string);
      expect(root.sources.map((s: any) => s.sourceKey).sort()).toEqual([
        'internal:codaqui',
        'meetup:devparana',
      ]);
      expect(root.events.some((e: any) => e.id === 'old')).toBe(false);
      expect(root.events.some((e: any) => e.id === 'm1')).toBe(true);
      expect(root.events.some((e: any) => e.id === uuid(10))).toBe(true);
      const starts = root.events.map((e: any) => new Date(e.startAt).getTime());
      expect([...starts]).toEqual([...starts].sort((a, b) => a - b));
    });

    it('skipped quando não há eventos publicados nem arquivos no repo', async () => {
      mockPublicEvents([]);
      githubDb.listDir.mockResolvedValue(null);

      const result = await service.syncInternalSnapshot(organizerUser);

      expect(result).toEqual({ skipped: true });
      expect(githubDb.createPRWithFiles).not.toHaveBeenCalled();
    });

    it('sem eventos publicados mas com arquivos existentes → limpa órfãos', async () => {
      mockPublicEvents([]);
      githubDb.listDir.mockResolvedValue([
        {
          name: 'index.json',
          path: 'static/events/internal/codaqui/index.json',
        },
        { name: 'old.json', path: 'static/events/internal/codaqui/old.json' },
      ]);
      githubDb.readFile.mockResolvedValue(null); // index raiz inexistente → regenera

      const result = await service.syncInternalSnapshot(organizerUser);

      expect(result).toMatchObject({ prNumber: 88, events: 0 });
      const call = githubDb.createPRWithFiles.mock.calls[0][0];
      const byPath = new Map(
        (call.files as Array<{ path: string; content: string | null }>).map(
          (f) => [f.path, f.content],
        ),
      );
      expect(byPath.get('static/events/internal/codaqui/old.json')).toBeNull();
      const sourceIndex = JSON.parse(
        byPath.get('static/events/internal/codaqui/index.json') as string,
      );
      expect(sourceIndex.source.itemCount).toBe(0);
    });
  });

  // ── Minhas inscrições / ingressos comprados para outros ────────────────────

  describe('myRegistrations', () => {
    it('retorna ingressos próprios e ingressos comprados para outra pessoa (payer)', async () => {
      registrationRepo.find.mockResolvedValue([
        makeRegistration({
          id: uuid(40),
          eventId: uuid(10),
          externalActivationId: null,
          memberId: uuid(1),
          payerMemberId: uuid(1),
          attendeeEmail: 'ana@x.dev',
          checkedInAt: null,
          certificateGrantedAt: new Date('2026-08-10T13:05:00.000Z'),
        }),
        makeRegistration({
          id: uuid(41),
          eventId: null,
          externalActivationId: uuid(70),
          memberId: uuid(5),
          payerMemberId: uuid(1),
          attendeeEmail: 'outra@x.dev',
        }),
      ]);
      eventRepo.findBy.mockResolvedValue([makeEvent()]);
      activationRepo.findBy.mockResolvedValue([
        makeActivation({ id: uuid(70) }),
      ]);
      ticketTypeRepo.findBy.mockResolvedValue([
        { id: uuid(20), name: 'Ingresso', kind: 'free', priceCents: 0 },
      ]);

      const result = await service.myRegistrations(user());

      expect(result).toHaveLength(2);
      expect(result[0].isPayerOnly).toBe(false);
      expect(result[0].certificateGrantedAt).toEqual(
        new Date('2026-08-10T13:05:00.000Z'),
      );
      expect(result[1].isPayerOnly).toBe(true);
      expect(result[1].attendeeEmail).toBe('outra@x.dev');
    });
  });
});
