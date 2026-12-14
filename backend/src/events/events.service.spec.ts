import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  NotFoundException,
} from '@nestjs/common';
import { EventsService, EVENT_TICKET_TERMS_VERSION } from './events.service';
import { createEventsService } from '../../test/events-service.factory';
import {
  ManagedEvent,
  ManagedEventStatus,
  VenueType,
} from './entities/managed-event.entity';
import { EventOrder, OrderStatus } from './entities/event-order.entity';
import { TicketType } from './entities/ticket-type.entity';
import { EventRegistration } from './entities/event-registration.entity';
import { AuditAction } from '../audit/entities/audit-log.entity';
import { auditCategory } from '../audit/audit-category';
import { RegistrationStatus } from './entities/event-registration.entity';
import { EventStaffRole } from './entities/event-staff.entity';
import type { JwtPayload } from '../auth/jwt.strategy';

const uuid = (n: number) =>
  `${String(n).padStart(8, '0')}-0000-0000-0000-000000000000`;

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

const adminUser = user({ sub: uuid(90), handle: 'boss', roles: ['admin'] });

const makeEvent = (overrides: Record<string, unknown> = {}) => ({
  id: uuid(10),
  slug: 'evento-x',
  title: 'Evento X',
  summary: 'Resumo',
  description: null,
  imageUrl: null,
  location: 'Maringá',
  startAt: new Date(Date.now() + 7 * 24 * 3600_000),
  endAt: null,
  timezone: 'America/Sao_Paulo',
  communityProjectKey: 'devparana',
  status: ManagedEventStatus.PUBLISHED,
  capacity: null,
  workloadMinutes: null,
  adultOnly: false,
  venueType: null,
  createdByMemberId: uuid(90),
  createdAt: new Date(),
  ...overrides,
});

const makeTicket = (overrides: Record<string, unknown> = {}) => ({
  id: uuid(20),
  eventId: uuid(10),
  name: 'Gratuito',
  kind: 'free',
  priceCents: 0,
  quantityTotal: 1,
  quantitySold: 0,
  salesStartAt: null,
  salesEndAt: null,
  maxPerOrder: 1,
  isActive: true,
  ...overrides,
});

const makeMember = () => ({
  id: uuid(1),
  githubHandle: 'ana',
  name: 'Ana',
  email: 'ana@x.dev',
  isActive: true,
});

describe('EventsService', () => {
  let service: EventsService;
  let eventRepo: Record<string, jest.Mock>;
  let ticketTypeRepo: Record<string, jest.Mock>;
  let orderRepo: Record<string, jest.Mock>;
  let registrationRepo: Record<string, jest.Mock>;
  let staffRepo: Record<string, jest.Mock>;
  let memberRepo: Record<string, jest.Mock>;
  let txRepo: Record<string, jest.Mock>;
  let stripeService: Record<string, jest.Mock>;
  let ledgerService: Record<string, jest.Mock>;
  let auditService: Record<string, jest.Mock>;
  let activationRepo: Record<string, jest.Mock>;
  let emailService: Record<string, jest.Mock>;
  let eventOrganizerService: Record<string, jest.Mock>;
  let githubDb: Record<string, jest.Mock>;
  let eventOverridesService: Record<string, jest.Mock>;
  let reimbursementsService: Record<string, jest.Mock>;
  let hoursService: Record<string, jest.Mock>;
  let emailLogRepo: Record<string, jest.Mock>;
  let dataSource: { transaction: jest.Mock };

  beforeEach(() => {
    eventRepo = {
      find: jest.fn(),
      findOneBy: jest.fn().mockResolvedValue(null),
      findBy: jest.fn().mockResolvedValue([]),
      create: jest.fn((d) => d),
      save: jest.fn((e) => Promise.resolve({ id: uuid(10), ...e })),
    };
    ticketTypeRepo = {
      find: jest.fn().mockResolvedValue([]),
      findOneBy: jest.fn(),
      findBy: jest.fn().mockResolvedValue([]),
      create: jest.fn((d) => d),
      save: jest.fn((t) => Promise.resolve(t)),
      query: jest.fn(),
    };
    orderRepo = {
      find: jest.fn().mockResolvedValue([]),
      findOneBy: jest.fn(),
      findBy: jest.fn().mockResolvedValue([]),
      countBy: jest.fn().mockResolvedValue(0),
      create: jest.fn((d) => ({ ...d })),
      save: jest.fn((o) => Promise.resolve({ id: uuid(30), ...o })),
      update: jest.fn().mockResolvedValue({ affected: 1 }),
    };
    registrationRepo = {
      find: jest.fn().mockResolvedValue([]),
      findOneBy: jest.fn(),
      findBy: jest.fn().mockResolvedValue([]),
      countBy: jest.fn().mockResolvedValue(0),
      create: jest.fn((d) => ({ ...d })),
      save: jest.fn((r) => Promise.resolve({ id: uuid(40), ...r })),
      update: jest.fn().mockResolvedValue({ affected: 1 }),
      createQueryBuilder: jest.fn(),
      // EntityManager transacional: delega para os mesmos mocks dos repos,
      // assim as asserções existentes (ex.: save/query chamados) continuam
      // valendo dentro de manager.transaction.
      manager: {
        transaction: jest.fn((cb: (em: unknown) => unknown) =>
          cb({
            query: (...args: unknown[]) => ticketTypeRepo.query(...args),
            create: (_target: unknown, d: unknown) =>
              registrationRepo.create(d),
            save: (...args: unknown[]) => registrationRepo.save(...args),
            getRepository: () => ({
              findOneBy: registrationRepo.findOneBy,
              update: registrationRepo.update,
            }),
          }),
        ),
      } as unknown as jest.Mock,
    };
    staffRepo = {
      find: jest.fn().mockResolvedValue([]),
      findBy: jest.fn().mockResolvedValue([]),
      findOneBy: jest.fn(),
      create: jest.fn((d) => d),
      save: jest.fn((s) => Promise.resolve({ id: uuid(50), ...s })),
      remove: jest.fn().mockResolvedValue(undefined),
    };
    memberRepo = {
      findOneBy: jest.fn().mockResolvedValue(makeMember()),
      findBy: jest.fn().mockResolvedValue([]),
    };
    txRepo = { find: jest.fn().mockResolvedValue([]), findOneBy: jest.fn() };
    stripeService = {
      createEventTicketCheckoutSession: jest
        .fn()
        .mockResolvedValue({ sessionId: 'cs_1', url: 'https://checkout/x' }),
      createEventTicketRefund: jest
        .fn()
        .mockResolvedValue({ id: 're_admin_1' }),
    };
    ledgerService = {
      getOrCreateCommunityAccount: jest
        .fn()
        .mockResolvedValue({ id: uuid(60) }),
      recordTransaction: jest.fn().mockResolvedValue({}),
      getAccountByProjectKey: jest.fn().mockResolvedValue(null),
    };
    auditService = { log: jest.fn().mockResolvedValue(undefined) };
    activationRepo = {
      find: jest.fn().mockResolvedValue([]),
      findOneBy: jest.fn(),
      create: jest.fn((d) => ({ ...d })),
      save: jest.fn((a) => Promise.resolve({ id: uuid(70), ...a })),
    };
    emailService = {
      sendRegistrationConfirmation: jest.fn().mockResolvedValue(undefined),
      sendRegistrationCancellation: jest.fn().mockResolvedValue(undefined),
      sendCertificatePendingRegistration: jest
        .fn()
        .mockResolvedValue({ status: 'sent', error: null }),
    };
    eventOrganizerService = {
      assertCanManage: jest.fn().mockResolvedValue(undefined),
      getOwnedScopes: jest.fn().mockResolvedValue([]),
    };
    githubDb = {
      readFile: jest.fn(),
      listDir: jest.fn(),
      createPRWithFiles: jest.fn(),
    };
    eventOverridesService = {
      findByKeys: jest.fn().mockResolvedValue([]),
      findBySourceKey: jest.fn().mockResolvedValue([]),
      upsert: jest.fn().mockResolvedValue({}),
    };
    reimbursementsService = {
      createFromEvent: jest.fn().mockResolvedValue({}),
      createEventReimbursement: jest
        .fn()
        .mockResolvedValue({ id: uuid(80), status: 'pending' }),
    };
    hoursService = {
      recordEventCheckin: jest.fn().mockResolvedValue(undefined),
    };

    emailLogRepo = { findOne: jest.fn().mockResolvedValue(null) };

    // EntityManager transacional: delega para os mesmos mocks dos
    // repositórios, assim as asserções existentes continuam valendo dentro de
    // dataSource.transaction.
    const makeTxRepo = (base: Record<string, jest.Mock>) => ({
      findOne: jest.fn((opts: { where: unknown }) => base.findOneBy(opts.where)),
      findOneBy: jest.fn((where: unknown) =>
        base.findOneBy ? base.findOneBy(where) : Promise.resolve(null),
      ),
      findBy: jest.fn((where: unknown) =>
        base.findBy ? base.findBy(where) : Promise.resolve([]),
      ),
      countBy: jest.fn((where: unknown) =>
        base.countBy ? base.countBy(where) : Promise.resolve(0),
      ),
      update: jest.fn((where: unknown, values: unknown) =>
        base.update
          ? base.update(where, values)
          : Promise.resolve({ affected: 0 }),
      ),
      query: jest.fn((...args: unknown[]) => base.query(...args)),
      save: jest.fn((e: unknown) => Promise.resolve(e)),
      create: jest.fn((d: unknown) => d),
    });
    const em = {
      getRepository: jest.fn((cls: unknown) => {
        if (cls === EventOrder) return makeTxRepo(orderRepo);
        if (cls === TicketType) return makeTxRepo(ticketTypeRepo);
        if (cls === EventRegistration) return makeTxRepo(registrationRepo);
        return makeTxRepo(txRepo);
      }),
      query: jest.fn((...args: unknown[]) => ticketTypeRepo.query(...args)),
    };
    dataSource = {
      transaction: jest.fn((cb: (m: unknown) => unknown) => cb(em)),
    };

    service = createEventsService({
      eventRepo,
      ticketTypeRepo,
      orderRepo,
      registrationRepo,
      staffRepo,
      memberRepo,
      activationRepo,
      emailLogRepo,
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
      dataSource,
    } as any);
  });

  const mockEmptyRegistrationQuery = () => registrationRepo.createQueryBuilder.mockReturnValue({
    select: jest.fn().mockReturnThis(),
    addSelect: jest.fn().mockReturnThis(),
    where: jest.fn().mockReturnThis(),
    andWhere: jest.fn().mockReturnThis(),
    groupBy: jest.fn().mockReturnThis(),
    getRawMany: jest.fn().mockResolvedValue([]),
  });

  describe('adult content classification', () => {
    it('serializes adult classification without changing event visibility', () => {
      const toEventItem = EventsService['toEventItem'] as unknown as (
        event: ManagedEvent,
        confirmedCount: number,
      ) => Record<string, unknown>;
      const item = toEventItem(
        Object.assign(new ManagedEvent(), {
          id: 'event-1',
          slug: 'evento-18',
          title: 'Evento',
          summary: 'Resumo',
          startAt: new Date('2026-11-01T21:00:00.000Z'),
          endAt: null,
          timezone: 'America/Sao_Paulo',
          adultOnly: true,
          venueType: VenueType.BAR,
        }),
        0,
      );

      expect(item).toMatchObject({
        slug: 'evento-18',
        adultOnly: true,
        venueType: 'bar',
      });
    });

    it('classifies adultOnly changes as governance audit', () => {
      expect(auditCategory(AuditAction.EVENT_ADULT_ONLY_CHANGED)).toBe(
        'governance',
      );
    });
  });

  // ── Endpoint público (snapshots) ─────────────────────────────────────────

  describe('getPublicManagedEvents', () => {
    it('queries only published events (draft nunca aparece)', async () => {
      eventRepo.find.mockResolvedValue([]);
      mockEmptyRegistrationQuery();

      const result = await service.getPublicManagedEvents();

      expect(eventRepo.find).toHaveBeenCalledWith(
        expect.objectContaining({
          where: { status: ManagedEventStatus.PUBLISHED },
        }),
      );
      expect(result.source).toMatchObject({
        source: 'internal',
        sourceId: 'codaqui',
        type: 'internal',
      });
      expect(result.events).toEqual([]);
    });

    it('maps published event to the EventItem shape', async () => {
      eventRepo.find.mockResolvedValue([makeEvent()]);
      registrationRepo.createQueryBuilder.mockReturnValue({
        select: jest.fn().mockReturnThis(),
        addSelect: jest.fn().mockReturnThis(),
        where: jest.fn().mockReturnThis(),
        andWhere: jest.fn().mockReturnThis(),
        groupBy: jest.fn().mockReturnThis(),
        getRawMany: jest
          .fn()
          .mockResolvedValue([{ eventId: uuid(10), count: '3' }]),
      });

      const { events } = await service.getPublicManagedEvents();

      expect(events).toHaveLength(1);
      expect(events[0]).toMatchObject({
        id: uuid(10),
        slug: 'evento-x',
        title: 'Evento X',
        platform: 'Site Codaqui',
        href: '/eventos/evento-x',
        status: 'scheduled',
        userCount: 3,
      });
    });

    it('inclui description quando presente e omite quando null', async () => {
      eventRepo.find.mockResolvedValue([
        makeEvent({ description: 'Texto longo\ncom quebras' }),
        makeEvent({ id: uuid(11) }),
      ]);
      mockEmptyRegistrationQuery();

      const { events } = await service.getPublicManagedEvents();

      expect(events[0].description).toBe('Texto longo\ncom quebras');
      expect(events[1]).not.toHaveProperty('description');
    });

    it('evento com 2 hosts → organizers com name/id/photoUrl (sem e-mail)', async () => {
      eventRepo.find.mockResolvedValue([makeEvent()]);
      mockEmptyRegistrationQuery();
      staffRepo.findBy.mockResolvedValue([
        { eventId: uuid(10), memberId: uuid(1), staffRole: EventStaffRole.HOST },
        { eventId: uuid(10), memberId: uuid(2), staffRole: EventStaffRole.HOST },
      ]);
      memberRepo.findBy.mockResolvedValue([
        {
          id: uuid(1),
          githubHandle: 'ana',
          name: 'Ana',
          email: 'ana@x.dev',
          avatarUrl: 'https://img/ana.png',
        },
        {
          id: uuid(2),
          githubHandle: 'bia',
          name: 'Bia',
          email: 'bia@x.dev',
          avatarUrl: '',
        },
      ]);

      const { events } = await service.getPublicManagedEvents();

      expect(events[0].organizers).toEqual([
        { name: 'Ana', id: 'ana', photoUrl: 'https://img/ana.png' },
        { name: 'Bia', id: 'bia' }, // photoUrl omitido quando vazio
      ]);
      for (const organizer of events[0].organizers as Array<
        Record<string, unknown>
      >) {
        expect(organizer).not.toHaveProperty('email');
      }
      // Uma query de staffs + uma de members (sem N+1)
      expect(staffRepo.findBy).toHaveBeenCalledTimes(1);
      expect(memberRepo.findBy).toHaveBeenCalledTimes(1);
    });

    it('evento sem host → campo organizers omitido', async () => {
      eventRepo.find.mockResolvedValue([makeEvent()]);
      mockEmptyRegistrationQuery();
      staffRepo.findBy.mockResolvedValue([]);

      const { events } = await service.getPublicManagedEvents();

      expect(events[0]).not.toHaveProperty('organizers');
      expect(memberRepo.findBy).not.toHaveBeenCalled();
    });
  });

  describe('getPublicManagedEvent', () => {
    it('404s for non-published events', async () => {
      eventRepo.findOneBy.mockResolvedValue(null);
      await expect(service.getPublicManagedEvent(uuid(10))).rejects.toThrow(
        NotFoundException,
      );
      expect(eventRepo.findOneBy).toHaveBeenCalledWith(
        expect.objectContaining({ status: ManagedEventStatus.PUBLISHED }),
      );
    });

    it('serializa description quando presente', async () => {
      eventRepo.findOneBy.mockResolvedValue(
        makeEvent({ description: 'Texto longo do evento' }),
      );

      const { event } = await service.getPublicManagedEvent(uuid(10));

      expect(event.description).toBe('Texto longo do evento');
    });

    it('inclui organizers (hosts) no evento single, sem e-mail', async () => {
      eventRepo.findOneBy.mockResolvedValue(makeEvent());
      staffRepo.findBy.mockResolvedValue([
        { eventId: uuid(10), memberId: uuid(1), staffRole: EventStaffRole.HOST },
      ]);
      memberRepo.findBy.mockResolvedValue([
        {
          id: uuid(1),
          githubHandle: 'ana',
          name: 'Ana',
          email: 'ana@x.dev',
          avatarUrl: 'https://img/ana.png',
        },
      ]);

      const { event } = await service.getPublicManagedEvent(uuid(10));

      expect(event.organizers).toEqual([
        { name: 'Ana', id: 'ana', photoUrl: 'https://img/ana.png' },
      ]);
      expect(
        (event.organizers as Array<Record<string, unknown>>)[0],
      ).not.toHaveProperty('email');
    });
  });

  // ── RSVP gratuito ─────────────────────────────────────────────────────────

  describe('register', () => {
    beforeEach(() => {
      eventRepo.findOneBy.mockResolvedValue(makeEvent());
      ticketTypeRepo.findOneBy.mockResolvedValue(makeTicket());
      registrationRepo.findOneBy.mockResolvedValue(null); // sem duplicata
      ticketTypeRepo.query.mockResolvedValue([{ id: uuid(20) }]); // reserva ok
    });

    it('creates a confirmed registration with checkinToken', async () => {
      const result = await service.register(
        uuid(10),
        { ticketTypeId: uuid(20) },
        user(),
      );

      expect(result.status).toBe(RegistrationStatus.CONFIRMED);
      expect(result.checkinToken).toBeTruthy();
      expect(result.attendeeEmail).toBe('ana@x.dev');
      expect(result.orderId).toBeNull();
    });

    it('409: um membro não se inscreve 2× no mesmo evento', async () => {
      registrationRepo.findOneBy.mockResolvedValue({ id: uuid(41) });

      await expect(
        service.register(uuid(10), { ticketTypeId: uuid(20) }, user()),
      ).rejects.toThrow(ConflictException);
      // Não reserva quota para duplicata
      expect(ticketTypeRepo.query).not.toHaveBeenCalled();
    });

    it('anti-oversell: 2 chamadas concorrentes disputando 1 vaga → exatamente 1 sucesso', async () => {
      // Simula o UPDATE atômico: a 2ª chamada não retorna linha (lote esgotado)
      ticketTypeRepo.query
        .mockResolvedValueOnce([{ id: uuid(20) }])
        .mockResolvedValueOnce([]);

      const results = await Promise.allSettled([
        service.register(uuid(10), { ticketTypeId: uuid(20) }, user()),
        service.register(
          uuid(10),
          { ticketTypeId: uuid(20) },
          user({ sub: uuid(2), handle: 'bia' }),
        ),
      ]);

      const fulfilled = results.filter((r) => r.status === 'fulfilled');
      const rejected = results.filter((r) => r.status === 'rejected');
      expect(fulfilled).toHaveLength(1);
      expect(rejected).toHaveLength(1);
      expect((rejected[0] as PromiseRejectedResult).reason).toBeInstanceOf(
        ConflictException,
      );
      expect((rejected[0] as PromiseRejectedResult).reason.message).toContain(
        'Lote esgotado',
      );
    });

    it('409 when event capacity is full', async () => {
      eventRepo.findOneBy.mockResolvedValue(makeEvent({ capacity: 1 }));
      registrationRepo.countBy.mockResolvedValue(1);

      await expect(
        service.register(uuid(10), { ticketTypeId: uuid(20) }, user()),
      ).rejects.toThrow(ConflictException);
    });

    it('400 for paid ticket type (use checkout) and unpublished event', async () => {
      ticketTypeRepo.findOneBy.mockResolvedValue(
        makeTicket({ kind: 'paid', priceCents: 5000 }),
      );
      await expect(
        service.register(uuid(10), { ticketTypeId: uuid(20) }, user()),
      ).rejects.toThrow(BadRequestException);

      eventRepo.findOneBy.mockResolvedValue(
        makeEvent({ status: ManagedEventStatus.DRAFT }),
      );
      ticketTypeRepo.findOneBy.mockResolvedValue(makeTicket());
      await expect(
        service.register(uuid(10), { ticketTypeId: uuid(20) }, user()),
      ).rejects.toThrow(BadRequestException);
    });

    it('400 quando o membro não tem e-mail no perfil — quota nunca é reservada', async () => {
      memberRepo.findOneBy.mockResolvedValue({ ...makeMember(), email: '  ' });

      await expect(
        service.register(uuid(10), { ticketTypeId: uuid(20) }, user()),
      ).rejects.toThrow(
        new BadRequestException(
          'Complete seu e-mail no perfil antes de se inscrever.',
        ),
      );
      expect(registrationRepo.manager.transaction).not.toHaveBeenCalled();
      expect(ticketTypeRepo.query).not.toHaveBeenCalled();
      expect(registrationRepo.save).not.toHaveBeenCalled();
    });

    it('400 quando o membro não tem nome no perfil — quota nunca é reservada', async () => {
      memberRepo.findOneBy.mockResolvedValue({ ...makeMember(), name: '' });

      await expect(
        service.register(uuid(10), { ticketTypeId: uuid(20) }, user()),
      ).rejects.toThrow(BadRequestException);
      expect(registrationRepo.manager.transaction).not.toHaveBeenCalled();
      expect(ticketTypeRepo.query).not.toHaveBeenCalled();
    });

    it('reserva quota e salva inscrição na mesma transação', async () => {
      await service.register(uuid(10), { ticketTypeId: uuid(20) }, user());

      expect(registrationRepo.manager.transaction).toHaveBeenCalledTimes(1);
      expect(ticketTypeRepo.query).toHaveBeenCalledWith(
        expect.stringContaining('UPDATE ticket_types'),
        [1, uuid(20)],
      );
      expect(registrationRepo.save).toHaveBeenCalledWith(
        expect.objectContaining({ status: RegistrationStatus.CONFIRMED }),
      );
    });

    it('falha no save dentro da transação → rollback (quota não vaza)', async () => {
      // Simula o EntityManager "staging" da transação: as escritas só valeriam
      // no commit; como o save falha, nada escapa para os repos reais.
      const stagingEm = {
        query: jest.fn().mockResolvedValue([{ id: uuid(20) }]),
        create: jest.fn((_target: unknown, d: unknown) => ({ ...(d as object) })),
        save: jest.fn().mockRejectedValue(new Error('db down')),
      };
      registrationRepo.manager.transaction.mockImplementationOnce(
        (cb: (em: unknown) => unknown) => cb(stagingEm),
      );

      await expect(
        service.register(uuid(10), { ticketTypeId: uuid(20) }, user()),
      ).rejects.toThrow('db down');
      // O UPDATE de quota rodou apenas dentro da transação que falhou.
      expect(stagingEm.query).toHaveBeenCalled();
      expect(ticketTypeRepo.query).not.toHaveBeenCalled();
      expect(registrationRepo.save).not.toHaveBeenCalled();
    });
  });

  describe('cancelRegistration', () => {
    const registration = () => ({
      id: uuid(40),
      eventId: uuid(10),
      ticketTypeId: uuid(20),
      memberId: uuid(1),
      status: RegistrationStatus.CONFIRMED,
    });

    it('owner cancels and quota is returned (GREATEST ≥ 0)', async () => {
      registrationRepo.findOneBy.mockResolvedValue(registration());

      await service.cancelRegistration(uuid(40), user());

      expect(registrationRepo.save).toHaveBeenCalledWith(
        expect.objectContaining({ status: RegistrationStatus.CANCELLED }),
      );
      expect(ticketTypeRepo.query).toHaveBeenCalledWith(
        expect.stringContaining('GREATEST'),
        [1, uuid(20)],
      );
    });

    it('notifica o cancelamento confirmado sem transformar falha de e-mail em rollback', async () => {
      const cancelled = registration();
      registrationRepo.findOneBy.mockResolvedValue(cancelled);
      eventRepo.findOneBy.mockResolvedValue(makeEvent());
      emailService.sendRegistrationCancellation.mockRejectedValue(
        new Error('smtp down'),
      );

      await expect(
        service.cancelRegistration(uuid(40), user()),
      ).resolves.toMatchObject({ status: RegistrationStatus.CANCELLED });
      await new Promise((resolve) => setImmediate(resolve));

      expect(emailService.sendRegistrationCancellation).toHaveBeenCalledWith(
        cancelled,
        expect.objectContaining({ id: uuid(10), title: 'Evento X' }),
      );
      expect(registrationRepo.save).toHaveBeenCalledWith(
        expect.objectContaining({ status: RegistrationStatus.CANCELLED }),
      );
    });

    it('notifica cancelamento de evento externo pela ativação', async () => {
      const cancelled = {
        ...registration(),
        eventId: null,
        externalActivationId: uuid(70),
      };
      const activation = {
        id: uuid(70),
        eventKey: 'meetup:devpr:1',
        title: 'Meetup externo',
        startAt: new Date('2026-08-10T13:00:00Z'),
      };
      registrationRepo.findOneBy.mockResolvedValue(cancelled);
      activationRepo.findOneBy.mockResolvedValue(activation);

      await service.cancelRegistration(uuid(40), user());
      await new Promise((resolve) => setImmediate(resolve));

      expect(emailService.sendRegistrationCancellation).toHaveBeenCalledWith(
        cancelled,
        activation,
      );
    });

    it('save de cancelamento e release de quota acontecem na mesma transação', async () => {
      registrationRepo.findOneBy.mockResolvedValue(registration());

      await service.cancelRegistration(uuid(40), user());

      expect(registrationRepo.manager.transaction).toHaveBeenCalledTimes(1);
      expect(registrationRepo.save).toHaveBeenCalledWith(
        expect.objectContaining({ status: RegistrationStatus.CANCELLED }),
      );
      expect(ticketTypeRepo.query).toHaveBeenCalledWith(
        expect.stringContaining('GREATEST'),
        [1, uuid(20)],
      );
    });

    it('403 for non-owner without staff/admin', async () => {
      registrationRepo.findOneBy.mockResolvedValue(registration());
      staffRepo.findBy.mockResolvedValue([]); // não é staff

      await expect(
        service.cancelRegistration(uuid(40), user({ sub: uuid(2) })),
      ).rejects.toThrow(ForbiddenException);
    });

    it('staff do evento pode cancelar inscrição de terceiro', async () => {
      registrationRepo.findOneBy.mockResolvedValue(registration());
      staffRepo.findBy.mockResolvedValue([
        {
          eventId: uuid(10),
          memberId: uuid(2),
          staffRole: EventStaffRole.HOST,
        },
      ]);

      await service.cancelRegistration(uuid(40), user({ sub: uuid(2) }));

      expect(registrationRepo.save).toHaveBeenCalled();
    });

    it('409 quando a inscrição está vinculada a pedido PAGO (usar fluxo de estorno)', async () => {
      registrationRepo.findOneBy.mockResolvedValue({
        ...registration(),
        orderId: uuid(30),
      });
      orderRepo.findOneBy.mockResolvedValue({
        id: uuid(30),
        status: OrderStatus.PAID,
      });

      await expect(
        service.cancelRegistration(uuid(40), user()),
      ).rejects.toThrow(ConflictException);
      expect(registrationRepo.save).not.toHaveBeenCalled();
    });

    it('cancela normalmente quando a order não está paga (ex.: expirada)', async () => {
      registrationRepo.findOneBy.mockResolvedValue({
        ...registration(),
        orderId: uuid(30),
      });
      orderRepo.findOneBy.mockResolvedValue({
        id: uuid(30),
        status: OrderStatus.EXPIRED,
      });

      await service.cancelRegistration(uuid(40), user());

      expect(registrationRepo.save).toHaveBeenCalledWith(
        expect.objectContaining({ status: RegistrationStatus.CANCELLED }),
      );
    });
  });

  // ── Reconciliação de quota ───────────────────────────────────────────────

  describe('reconcileQuota', () => {
    beforeEach(() => {
      eventRepo.findOneBy.mockResolvedValue(makeEvent());
    });

    it('corrige drift de quantitySold (before 2 → after 1) e registra audit', async () => {
      ticketTypeRepo.findBy.mockResolvedValue([makeTicket({ quantitySold: 2 })]);
      registrationRepo.countBy.mockResolvedValue(1); // 1 registration CONFIRMED
      orderRepo.findBy.mockResolvedValue([]); // sem orders pending

      const result = await service.reconcileQuota(uuid(10), adminUser);

      expect(result).toEqual({
        eventId: uuid(10),
        results: [
          {
            ticketTypeId: uuid(20),
            name: 'Gratuito',
            before: 2,
            after: 1,
            adjusted: true,
          },
        ],
      });
      expect(ticketTypeRepo.save).toHaveBeenCalledWith(
        expect.objectContaining({ id: uuid(20), quantitySold: 1 }),
      );
      expect(auditService.log).toHaveBeenCalledWith(
        expect.objectContaining({
          action: 'event.quota_reconciled',
          targetId: uuid(10),
        }),
      );
    });

    it('sem drift → adjusted=false, sem save e sem audit', async () => {
      ticketTypeRepo.findBy.mockResolvedValue([makeTicket({ quantitySold: 1 })]);
      registrationRepo.countBy.mockResolvedValue(1);
      orderRepo.findBy.mockResolvedValue([]);

      const result = await service.reconcileQuota(uuid(10), adminUser);

      expect(result.results[0]).toMatchObject({
        before: 1,
        after: 1,
        adjusted: false,
      });
      expect(ticketTypeRepo.save).not.toHaveBeenCalled();
      expect(auditService.log).not.toHaveBeenCalled();
    });

    it('soma orders PENDING na quota esperada', async () => {
      ticketTypeRepo.findBy.mockResolvedValue([makeTicket({ quantitySold: 3 })]);
      registrationRepo.countBy.mockResolvedValue(1);
      orderRepo.findBy.mockResolvedValue([
        { id: uuid(30), quantity: 2, status: OrderStatus.PENDING },
      ]);

      const result = await service.reconcileQuota(uuid(10), adminUser);

      expect(result.results[0]).toMatchObject({
        before: 3,
        after: 3,
        adjusted: false,
      });
      expect(ticketTypeRepo.save).not.toHaveBeenCalled();
    });

    it('403 para membro sem papel de gestão', async () => {
      await expect(service.reconcileQuota(uuid(10), user())).rejects.toThrow(
        ForbiddenException,
      );
    });
  });

  // ── Checkout pago ─────────────────────────────────────────────────────────

  describe('checkout', () => {
    const paidTicket = () =>
      makeTicket({
        id: uuid(21),
        kind: 'paid',
        priceCents: 5000,
        quantityTotal: 10,
      });

    beforeEach(() => {
      eventRepo.findOneBy.mockResolvedValue(makeEvent());
      ticketTypeRepo.findOneBy.mockResolvedValue(paidTicket());
      ticketTypeRepo.query.mockResolvedValue([{ id: uuid(21) }]);
    });

    it('400 quando acceptTerms não é true (conformidade CDC)', async () => {
      await expect(
        service.checkout(
          uuid(10),
          { ticketTypeId: uuid(21), quantity: 1, acceptTerms: false },
          user(),
        ),
      ).rejects.toThrow(BadRequestException);
      expect(ticketTypeRepo.query).not.toHaveBeenCalled();
      expect(
        stripeService.createEventTicketCheckoutSession,
      ).not.toHaveBeenCalled();
    });

    it('400 quando quantity excede maxPerOrder', async () => {
      await expect(
        service.checkout(
          uuid(10),
          { ticketTypeId: uuid(21), quantity: 5, acceptTerms: true },
          user(),
        ),
      ).rejects.toThrow(BadRequestException);
    });

    it('409 quando a reserva atômica não retorna linha (lote esgotado/janela)', async () => {
      ticketTypeRepo.query.mockResolvedValue([]);

      await expect(
        service.checkout(
          uuid(10),
          { ticketTypeId: uuid(21), quantity: 1, acceptTerms: true },
          user(),
        ),
      ).rejects.toThrow(ConflictException);
      expect(orderRepo.save).not.toHaveBeenCalled();
    });

    it('creates pending order with termsVersion and returns the Stripe url', async () => {
      const result = await service.checkout(
        uuid(10),
        { ticketTypeId: uuid(21), quantity: 1, acceptTerms: true },
        user(),
      );

      expect(result).toEqual({ url: 'https://checkout/x' });
      const created = orderRepo.create.mock.calls[0][0];
      expect(created).toMatchObject({
        status: OrderStatus.PENDING,
        totalCents: 5000,
        quantity: 1,
        termsVersion: EVENT_TICKET_TERMS_VERSION,
      });
      expect(created.expiresAt.getTime()).toBeGreaterThan(Date.now());

      const sessionArgs =
        stripeService.createEventTicketCheckoutSession.mock.calls[0][0];
      expect(sessionArgs.metadata).toMatchObject({
        entityType: 'event-ticket',
        eventId: uuid(10),
        orderId: uuid(30),
        communityId: 'devparana',
      });
      expect(JSON.parse(sessionArgs.metadata.attendees)).toHaveLength(1);
      expect(sessionArgs.unitAmountCents).toBe(5000);
      expect(sessionArgs.quantity).toBe(1);
    });

    it('rolls back quota and cancels order when Stripe fails', async () => {
      stripeService.createEventTicketCheckoutSession.mockRejectedValue(
        new Error('stripe down'),
      );

      await expect(
        service.checkout(
          uuid(10),
          { ticketTypeId: uuid(21), quantity: 1, acceptTerms: true },
          user(),
        ),
      ).rejects.toThrow('stripe down');

      // devolução com GREATEST
      expect(ticketTypeRepo.query).toHaveBeenCalledWith(
        expect.stringContaining('GREATEST'),
        [1, uuid(21)],
      );
    });
  });

  // ── Cron de expiração ─────────────────────────────────────────────────────

  describe('expirePendingOrders (cron)', () => {
    it('expires pending orders and returns quota', async () => {
      const expired = {
        id: uuid(30),
        ticketTypeId: uuid(21),
        quantity: 3,
        status: OrderStatus.PENDING,
      };
      orderRepo.findBy.mockResolvedValue([expired]);

      await service.expirePendingOrders();

      expect(orderRepo.save).toHaveBeenCalledWith(
        expect.objectContaining({ status: OrderStatus.EXPIRED }),
      );
      expect(ticketTypeRepo.query).toHaveBeenCalledWith(
        expect.stringContaining('GREATEST'),
        [3, uuid(21)],
      );
    });
  });

  // ── Refund ────────────────────────────────────────────────────────────────

  describe('refundOrder', () => {
    const paidOrder = () => ({
      id: uuid(30),
      eventId: uuid(10),
      ticketTypeId: uuid(21),
      quantity: 3,
      memberId: uuid(1),
      totalCents: 15000,
      status: OrderStatus.PAID,
      stripePaymentIntentId: 'pi_123',
    });

    beforeEach(() => {
      orderRepo.findOneBy.mockResolvedValue(paidOrder());
      ticketTypeRepo.findOneBy.mockResolvedValue(
        makeTicket({ id: uuid(21), kind: 'paid', priceCents: 5000 }),
      );
      eventRepo.findOneBy.mockResolvedValue(makeEvent());
      registrationRepo.findBy.mockResolvedValue([
        { id: uuid(41) },
        { id: uuid(42) },
        { id: uuid(43) },
      ]);
      registrationRepo.update.mockResolvedValue({ affected: 3 });
      registrationRepo.countBy.mockResolvedValue(0);
    });

    it('400 quando a order não está paga', async () => {
      orderRepo.findOneBy.mockResolvedValue({
        ...paidOrder(),
        status: OrderStatus.PENDING,
      });

      await expect(
        service.refundOrder(uuid(30), {}, adminUser),
      ).rejects.toThrow(BadRequestException);
    });

    it('refund total: Stripe com idempotency key, order → refunded, quota devolvida, reversal com referência do refund', async () => {
      const result = await service.refundOrder(uuid(30), {}, adminUser);

      expect(stripeService.createEventTicketRefund).toHaveBeenCalledWith(
        'pi_123',
        undefined,
        expect.stringMatching(/^event-refund:/),
      );
      expect(orderRepo.update).toHaveBeenCalledWith(
        { id: uuid(30), status: OrderStatus.PAID },
        { status: OrderStatus.REFUNDED },
      );
      expect(registrationRepo.update).toHaveBeenCalledWith(
        { id: expect.anything(), status: RegistrationStatus.CONFIRMED },
        { status: RegistrationStatus.REFUNDED },
      );
      expect(ticketTypeRepo.query).toHaveBeenCalledWith(
        expect.stringContaining('GREATEST'),
        [3, uuid(21)],
      );
      expect(ledgerService.recordTransaction).toHaveBeenCalledWith(
        uuid(60),
        uuid(60),
        150, // R$ 150,00
        expect.stringContaining('Estorno de ingressos'),
        `event-ticket-refund:${uuid(30)}:re_admin_1`,
        expect.objectContaining({
          eventId: uuid(10),
          ticketTypeId: uuid(21),
          orderId: uuid(30),
          communityProjectKey: 'devparana',
          externalActivationId: undefined,
        }),
        expect.anything(), // EntityManager compartilhado da transação
      );
      expect(result.full).toBe(true);
    });

    it('reutiliza a mesma idempotency key no retry após falha transitória do Stripe', async () => {
      stripeService.createEventTicketRefund
        .mockRejectedValueOnce(new Error('stripe timeout'))
        .mockResolvedValueOnce({ id: 're_admin_1' });

      await expect(
        service.refundOrder(uuid(30), {}, adminUser),
      ).rejects.toThrow('stripe timeout');
      const result = await service.refundOrder(uuid(30), {}, adminUser);

      expect(result.full).toBe(true);
      expect(stripeService.createEventTicketRefund).toHaveBeenCalledTimes(2);
      const [, , firstKey] = stripeService.createEventTicketRefund.mock.calls[0];
      const [, , secondKey] = stripeService.createEventTicketRefund.mock.calls[1];
      expect(firstKey).toMatch(/^event-refund:/);
      expect(secondKey).toBe(firstKey);
      // efeitos aplicados uma única vez (na tentativa bem-sucedida)
      expect(ledgerService.recordTransaction).toHaveBeenCalledTimes(1);
      expect(ticketTypeRepo.query).toHaveBeenCalledTimes(1);
    });

    it('propaga conflito de unique (23505) do ledger em vez de fingir sucesso', async () => {
      // Violação unique ABORTA a transação PostgreSQL: engolir o erro faria o
      // commit virar rollback dos efeitos locais com resposta de sucesso.
      // O endpoint deve falhar e o retry (mesma idempotency key) convergir.
      ledgerService.recordTransaction.mockRejectedValue(
        Object.assign(
          new Error('duplicate key value violates unique constraint'),
          { code: '23505' },
        ),
      );

      await expect(
        service.refundOrder(uuid(30), {}, adminUser),
      ).rejects.toThrow('duplicate key value violates unique constraint');
      // notificações NÃO podem "claimar" sucesso de uma transação abortada
      // (o rollback real dos efeitos locais é provado no teste de integração)
      expect(emailService.sendRegistrationCancellation).not.toHaveBeenCalled();
    });

    it('notifica cada estorno sem reverter os efeitos financeiros quando o e-mail falha', async () => {
      emailService.sendRegistrationCancellation.mockRejectedValue(
        new Error('smtp down'),
      );

      const result = await service.refundOrder(uuid(30), {}, adminUser);

      expect(result).toMatchObject({
        refundedRegistrations: 3,
        full: true,
        orderStatus: OrderStatus.REFUNDED,
      });
      expect(ledgerService.recordTransaction).toHaveBeenCalledTimes(1);
      expect(registrationRepo.update).toHaveBeenCalledWith(
        { id: expect.anything(), status: RegistrationStatus.CONFIRMED },
        { status: RegistrationStatus.REFUNDED },
      );
      expect(emailService.sendRegistrationCancellation).toHaveBeenCalledTimes(3);
    });

    it('refund parcial: amount = N × unitário, order permanece paid, quota das selecionadas devolvida', async () => {
      registrationRepo.update.mockResolvedValue({ affected: 2 });
      registrationRepo.countBy.mockResolvedValue(1);

      const result = await service.refundOrder(
        uuid(30),
        { registrationIds: [uuid(41), uuid(42)] },
        adminUser,
      );

      expect(stripeService.createEventTicketRefund).toHaveBeenCalledWith(
        'pi_123',
        10000, // 2 × R$ 50
        expect.stringMatching(/^event-refund:/),
      );
      // order NÃO vai para refunded (resta 1 confirmada)
      expect(orderRepo.update).not.toHaveBeenCalledWith(
        { id: uuid(30), status: OrderStatus.PAID },
        { status: OrderStatus.REFUNDED },
      );
      expect(ticketTypeRepo.query).toHaveBeenCalledWith(
        expect.stringContaining('GREATEST'),
        [2, uuid(21)],
      );
      expect(result).toMatchObject({
        refundedRegistrations: 2,
        amountCents: 10000,
        full: false,
        orderStatus: OrderStatus.PAID,
      });
    });

    it('400 para registrationIds que não pertencem à order', async () => {
      await expect(
        service.refundOrder(
          uuid(30),
          { registrationIds: [uuid(99)] },
          adminUser,
        ),
      ).rejects.toThrow(BadRequestException);
    });

    it('evento externo (eventId null): estorna resolvendo conta pela ativação', async () => {
      orderRepo.findOneBy.mockResolvedValue({
        ...paidOrder(),
        eventId: null,
        externalActivationId: uuid(70),
      });
      activationRepo.findOneBy.mockResolvedValue({
        id: uuid(70),
        communityProjectKey: 'elasnocodigo',
        title: 'Meetup Elas',
      });
      registrationRepo.findBy.mockResolvedValue([
        { id: uuid(41) },
        { id: uuid(42) },
        { id: uuid(43) },
      ]);

      const result = await service.refundOrder(uuid(30), {}, adminUser);

      expect(result.full).toBe(true);
      expect(stripeService.createEventTicketRefund).toHaveBeenCalledWith(
        'pi_123',
        undefined,
        expect.stringMatching(/^event-refund:/),
      );
      expect(ledgerService.recordTransaction).toHaveBeenCalledWith(
        uuid(60),
        uuid(60),
        150,
        expect.stringContaining('Meetup Elas'),
        `event-ticket-refund:${uuid(30)}:re_admin_1`,
        expect.objectContaining({
          eventId: undefined,
          communityProjectKey: 'elasnocodigo',
          externalActivationId: uuid(70),
        }),
        expect.anything(), // EntityManager compartilhado da transação
      );
      expect(emailService.sendRegistrationCancellation).toHaveBeenCalledTimes(3);
      expect(emailService.sendRegistrationCancellation).toHaveBeenCalledWith(
        expect.objectContaining({ id: uuid(41) }),
        expect.objectContaining({ id: uuid(70), title: 'Meetup Elas' }),
      );
    });

    it('400 quando a order não tem evento nem ativação vinculados', async () => {
      orderRepo.findOneBy.mockResolvedValue({
        ...paidOrder(),
        eventId: null,
        externalActivationId: null,
      });

      await expect(
        service.refundOrder(uuid(30), {}, adminUser),
      ).rejects.toThrow(BadRequestException);
    });

    it('refund parcial usa o valor pago na order, não o preço atual do lote', async () => {
      // Lote subiu para R$ 70 após a compra de 3 × R$ 50 (totalCents 15000)
      ticketTypeRepo.findOneBy.mockResolvedValue(
        makeTicket({ id: uuid(21), kind: 'paid', priceCents: 7000 }),
      );
      registrationRepo.update.mockResolvedValue({ affected: 2 });
      registrationRepo.countBy.mockResolvedValue(1);

      const result = await service.refundOrder(
        uuid(30),
        { registrationIds: [uuid(41), uuid(42)] },
        adminUser,
      );

      expect(stripeService.createEventTicketRefund).toHaveBeenCalledWith(
        'pi_123',
        10000, // 2 × R$ 50 (valor pago), NÃO 2 × R$ 70
        expect.stringMatching(/^event-refund:/),
      );
      expect(result.amountCents).toBe(10000);
    });
  });

  // ── Comprovante ───────────────────────────────────────────────────────────

  describe('getReceipt', () => {
    const paidOrder = () => ({
      id: uuid(30),
      eventId: uuid(10),
      ticketTypeId: uuid(21),
      quantity: 2,
      memberId: uuid(1),
      totalCents: 10000,
      status: OrderStatus.PAID,
      paidAt: new Date('2026-07-01T12:00:00Z'),
      termsVersion: EVENT_TICKET_TERMS_VERSION,
    });

    beforeEach(() => {
      orderRepo.findOneBy.mockResolvedValue(paidOrder());
      eventRepo.findOneBy.mockResolvedValue(makeEvent());
      ticketTypeRepo.findOneBy.mockResolvedValue(
        makeTicket({
          id: uuid(21),
          kind: 'paid',
          priceCents: 5000,
          name: 'Lote 1',
        }),
      );
    });

    it('403 para não-dono sem role finance/admin', async () => {
      await expect(
        service.getReceipt(uuid(30), user({ sub: uuid(2) })),
      ).rejects.toThrow(ForbiddenException);
    });

    it('dono recebe o comprovante no shape do contrato', async () => {
      const receipt = await service.getReceipt(uuid(30), user());

      expect(receipt).toMatchObject({
        orderId: uuid(30),
        eventTitle: 'Evento X',
        buyerName: 'Ana',
        buyerEmail: 'ana@x.dev',
        items: [{ ticketName: 'Lote 1', quantity: 2, unitPriceCents: 5000 }],
        totalCents: 10000,
        termsVersion: EVENT_TICKET_TERMS_VERSION,
      });
      expect(receipt.verificationCode).toMatch(/^EVT-/);
    });

    it('event_finance acessa comprovante de terceiro', async () => {
      const finance = user({
        sub: uuid(3),
        roles: ['membro', 'event_finance'],
      });
      const receipt = await service.getReceipt(uuid(30), finance);
      expect(receipt.orderId).toBe(uuid(30));
    });

    it('400 para order não paga', async () => {
      orderRepo.findOneBy.mockResolvedValue({
        ...paidOrder(),
        status: OrderStatus.PENDING,
      });
      await expect(service.getReceipt(uuid(30), user())).rejects.toThrow(
        BadRequestException,
      );
    });
  });

  // ── Gestão: publish / ticket types / staff ────────────────────────────────

  describe('publishEvent', () => {
    it('draft → published com audit', async () => {
      eventRepo.findOneBy.mockResolvedValue(
        makeEvent({ status: ManagedEventStatus.DRAFT }),
      );

      await service.publishEvent(uuid(10), adminUser);

      expect(eventRepo.save).toHaveBeenCalledWith(
        expect.objectContaining({ status: ManagedEventStatus.PUBLISHED }),
      );
      expect(auditService.log).toHaveBeenCalledWith(
        expect.objectContaining({ action: 'event.published' }),
      );
    });

    it('400 quando não está em draft', async () => {
      eventRepo.findOneBy.mockResolvedValue(makeEvent()); // published
      await expect(service.publishEvent(uuid(10), adminUser)).rejects.toThrow(
        BadRequestException,
      );
    });
  });

  describe('createTicketType', () => {
    beforeEach(() => {
      eventRepo.findOneBy.mockResolvedValue(makeEvent());
    });

    it('400: free com priceCents > 0 / paid com priceCents = 0', async () => {
      await expect(
        service.createTicketType(
          uuid(10),
          {
            name: 'X',
            kind: 'free' as any,
            priceCents: 100,
            quantityTotal: 10,
          },
          adminUser,
        ),
      ).rejects.toThrow(BadRequestException);

      await expect(
        service.createTicketType(
          uuid(10),
          {
            name: 'Y',
            kind: 'paid' as any,
            priceCents: 0,
            quantityTotal: 10,
          },
          adminUser,
        ),
      ).rejects.toThrow(BadRequestException);
    });

    it('400: ingresso pago em evento com capacity (RSVP gratuito)', async () => {
      eventRepo.findOneBy.mockResolvedValue(makeEvent({ capacity: 100 }));

      await expect(
        service.createTicketType(
          uuid(10),
          {
            name: 'Pago',
            kind: 'paid' as any,
            priceCents: 5000,
            quantityTotal: 10,
          },
          adminUser,
        ),
      ).rejects.toThrow(BadRequestException);
    });

    it('ingresso gratuito em evento com capacity → ok', async () => {
      eventRepo.findOneBy.mockResolvedValue(makeEvent({ capacity: 100 }));

      await expect(
        service.createTicketType(
          uuid(10),
          {
            name: 'Gratuito',
            kind: 'free' as any,
            priceCents: 0,
            quantityTotal: 10,
          },
          adminUser,
        ),
      ).resolves.toBeDefined();
    });
  });

  describe('updateEvent — capacity', () => {
    beforeEach(() => {
      eventRepo.findOneBy.mockResolvedValue(makeEvent());
    });

    it('400: definir capacity com lotes pagos existentes', async () => {
      ticketTypeRepo.findBy.mockResolvedValue([
        makeTicket({ kind: 'paid', priceCents: 5000 }),
      ]);

      await expect(
        service.updateEvent(uuid(10), { capacity: 100 }, adminUser),
      ).rejects.toThrow(BadRequestException);
    });

    it('capacity null com lotes pagos existentes → ok', async () => {
      ticketTypeRepo.findBy.mockResolvedValue([
        makeTicket({ kind: 'paid', priceCents: 5000 }),
      ]);

      await expect(
        service.updateEvent(uuid(10), { capacity: null }, adminUser),
      ).resolves.toBeDefined();
    });

    it('definir capacity sem lotes pagos → ok', async () => {
      ticketTypeRepo.findBy.mockResolvedValue([makeTicket()]);

      await expect(
        service.updateEvent(uuid(10), { capacity: 100 }, adminUser),
      ).resolves.toBeDefined();
    });
  });

  describe('updateEvent — workload compatibility', () => {
    it('rejects removing the last valid workload from a non-legacy event', async () => {
      eventRepo.findOneBy.mockResolvedValue(makeEvent({ workloadMinutes: 60 }));

      await expect(
        service.updateEvent(uuid(10), { workloadMinutes: null }, adminUser),
      ).rejects.toThrow(BadRequestException);
      expect(eventRepo.save).not.toHaveBeenCalled();
    });

    it('preserves updates for legacy events without workload', async () => {
      eventRepo.findOneBy.mockResolvedValue(makeEvent({ workloadMinutes: null }));

      await expect(
        service.updateEvent(uuid(10), { title: 'Evento legado' }, adminUser),
      ).resolves.toBeDefined();
    });
  });

  describe('createEvent — description', () => {
    const baseDto = {
      slug: 'evento-y',
      title: 'Evento Y',
      summary: 'Resumo',
      location: 'Maringá',
      startAt: '2026-10-01T19:00',
      workloadMinutes: 60,
      communityProjectKey: 'devparana',
    };

    beforeEach(() => {
      eventRepo.findOneBy.mockResolvedValue(null); // slug livre
    });

    it('persiste description informada', async () => {
      await service.createEvent(
        { ...baseDto, description: 'Texto longo\ncom quebras' },
        adminUser,
      );

      expect(eventRepo.create).toHaveBeenCalledWith(
        expect.objectContaining({
          description: 'Texto longo\ncom quebras',
        }),
      );
    });

    it('description ausente → null', async () => {
      await service.createEvent(baseDto, adminUser);

      expect(eventRepo.create).toHaveBeenCalledWith(
        expect.objectContaining({ description: null }),
      );
    });
  });

  describe('university institution events', () => {
    const baseDto = {
      slug: 'evento-ies',
      title: 'Evento IES',
      summary: 'Resumo',
      location: 'Maringá',
      startAt: '2026-10-01T19:00',
      workloadMinutes: 60,
      communityProjectKey: 'devparana',
    };
    const ambassador = user({ sub: uuid(1), roles: ['membro'] });
    const ownIes = {
      id: uuid(70),
      slug: 'ies-exemplo',
      name: 'IES Exemplo',
      type: 'instituicao_ensino',
      isActive: true,
    };

    beforeEach(() => {
      eventRepo.findOneBy.mockResolvedValue(null);
      (service as any).institutionRepo = {
        findOneBy: jest.fn().mockResolvedValue(ownIes),
        findBy: jest.fn().mockResolvedValue([ownIes]),
      };
      (service as any).designations = {
        hasDesignation: jest.fn().mockReturnValue(true),
      };
    });

    it('lets an ambassador create an event only at their own IES', async () => {
      await service.createEvent({ ...baseDto, institutionId: ownIes.id }, ambassador);
      expect(eventRepo.create).toHaveBeenCalledWith(
        expect.objectContaining({ institutionId: ownIes.id }),
      );

      (service as any).designations.hasDesignation.mockResolvedValue(false);
      await expect(
        service.createEvent({ ...baseDto, institutionId: uuid(71) }, ambassador),
      ).rejects.toThrow(ForbiddenException);
    });

    it('rejects a non-IES institution', async () => {
      (service as any).institutionRepo.findOneBy.mockResolvedValue({
        ...ownIes,
        type: 'ong',
      });
      await expect(
        service.createEvent({ ...baseDto, institutionId: ownIes.id }, adminUser),
      ).rejects.toThrow(BadRequestException);
    });

    it('lets the ambassador edit their own IES event', async () => {
      eventRepo.findOneBy.mockResolvedValue(makeEvent({ institutionId: ownIes.id }));
      await service.updateEvent(uuid(10), { title: 'Evento atualizado' }, ambassador);
      expect(eventRepo.save).toHaveBeenCalledWith(
        expect.objectContaining({ title: 'Evento atualizado' }),
      );
    });

    it('exposes only the IES summary in the public event', async () => {
      eventRepo.findOneBy.mockResolvedValue(
        makeEvent({ institutionId: ownIes.id, status: ManagedEventStatus.PUBLISHED }),
      );
      const result = await service.getPublicManagedEvent(uuid(10));
      expect(result.event.institution).toEqual({
        id: ownIes.id,
        slug: ownIes.slug,
        name: ownIes.name,
      });
      expect(result.event).not.toHaveProperty('registeredById');
    });
  });

  describe('adult classification persistence', () => {
    const baseDto = {
      slug: 'evento-adulto',
      title: 'Evento adulto',
      summary: 'Resumo',
      location: 'Maringá',
      startAt: '2026-10-01T19:00',
      workloadMinutes: 60,
      communityProjectKey: 'devparana',
    };

    it('create defaults adultOnly to false and venueType to null', async () => {
      eventRepo.findOneBy.mockResolvedValue(null);

      await service.createEvent(baseDto, adminUser);

      expect(eventRepo.create).toHaveBeenCalledWith(
        expect.objectContaining({ adultOnly: false, venueType: null }),
      );
    });

    it('create persists adultOnly and venueType', async () => {
      eventRepo.findOneBy.mockResolvedValue(null);

      await service.createEvent(
        { ...baseDto, adultOnly: true, venueType: VenueType.BAR },
        adminUser,
      );

      expect(eventRepo.create).toHaveBeenCalledWith(
        expect.objectContaining({
          adultOnly: true,
          venueType: VenueType.BAR,
        }),
      );
    });

    it('update after publication audits adultOnly before and after', async () => {
      eventRepo.findOneBy.mockResolvedValue(
        makeEvent({ status: ManagedEventStatus.PUBLISHED, adultOnly: false }),
      );

      await service.updateEvent(
        uuid(10),
        { adultOnly: true, venueType: VenueType.RESTAURANTE },
        adminUser,
      );

      expect(eventRepo.save).toHaveBeenCalledWith(
        expect.objectContaining({
          adultOnly: true,
          venueType: VenueType.RESTAURANTE,
        }),
      );
      expect(auditService.log).toHaveBeenCalledWith(
        expect.objectContaining({
          action: AuditAction.EVENT_ADULT_ONLY_CHANGED,
          actorId: adminUser.sub,
          targetId: uuid(10),
          targetType: 'event',
          details: expect.objectContaining({ before: false, after: true }),
        }),
      );
    });

    it('update before publication does not audit adultOnly', async () => {
      eventRepo.findOneBy.mockResolvedValue(
        makeEvent({ status: ManagedEventStatus.DRAFT, adultOnly: false }),
      );

      await service.updateEvent(uuid(10), { adultOnly: true }, adminUser);

      expect(auditService.log).not.toHaveBeenCalled();
    });
  });

  describe('updateEvent — description', () => {
    beforeEach(() => {
      eventRepo.findOneBy.mockResolvedValue(makeEvent());
    });

    it('altera description', async () => {
      await service.updateEvent(
        uuid(10),
        { description: 'Novo texto longo' },
        adminUser,
      );

      expect(eventRepo.save).toHaveBeenCalledWith(
        expect.objectContaining({ description: 'Novo texto longo' }),
      );
    });

    it('string vazia limpa o campo (→ null)', async () => {
      eventRepo.findOneBy.mockResolvedValue(
        makeEvent({ description: 'Texto antigo' }),
      );

      await service.updateEvent(uuid(10), { description: '' }, adminUser);

      expect(eventRepo.save).toHaveBeenCalledWith(
        expect.objectContaining({ description: null }),
      );
    });

    it('description omitida no DTO não altera o valor atual', async () => {
      eventRepo.findOneBy.mockResolvedValue(
        makeEvent({ description: 'Texto antigo' }),
      );

      await service.updateEvent(uuid(10), { title: 'Só título' }, adminUser);

      expect(eventRepo.save).toHaveBeenCalledWith(
        expect.objectContaining({ description: 'Texto antigo' }),
      );
    });
  });

  describe('staff', () => {
    beforeEach(() => {
      eventRepo.findOneBy.mockResolvedValue(makeEvent());
    });

    it('addStaff valida membro e evita duplicata (eventId, memberId, role)', async () => {
      staffRepo.findOneBy.mockResolvedValue(null);

      const result = await service.addStaff(
        uuid(10),
        { memberId: uuid(1), staffRole: EventStaffRole.HOST },
        adminUser,
      );

      expect(result).toMatchObject({
        memberId: uuid(1),
        staffRole: EventStaffRole.HOST,
      });

      staffRepo.findOneBy.mockResolvedValue({ id: uuid(50) });
      await expect(
        service.addStaff(
          uuid(10),
          { memberId: uuid(1), staffRole: EventStaffRole.HOST },
          adminUser,
        ),
      ).rejects.toThrow(ConflictException);
    });

    it('addStaff 404 quando membro não existe', async () => {
      memberRepo.findOneBy.mockResolvedValue(null);
      await expect(
        service.addStaff(
          uuid(10),
          { memberId: uuid(1), staffRole: EventStaffRole.CHECKER },
          adminUser,
        ),
      ).rejects.toThrow(NotFoundException);
    });
  });

  describe('permissões de gestão', () => {
    it('membro sem role global não lista eventos', async () => {
      await expect(service.listEvents(user())).rejects.toThrow(
        ForbiddenException,
      );
    });

    it('host do evento edita dados básicos; checker não', async () => {
      eventRepo.findOneBy.mockResolvedValue(makeEvent());
      staffRepo.findBy.mockResolvedValue([
        {
          eventId: uuid(10),
          memberId: uuid(1),
          staffRole: EventStaffRole.HOST,
        },
      ]);

      await service.updateEvent(uuid(10), { title: 'Novo título' }, user());
      expect(eventRepo.save).toHaveBeenCalled();

      staffRepo.findBy.mockResolvedValue([
        {
          eventId: uuid(10),
          memberId: uuid(1),
          staffRole: EventStaffRole.CHECKER,
        },
      ]);
      await expect(
        service.updateEvent(uuid(10), { title: 'X' }, user()),
      ).rejects.toThrow(ForbiddenException);
    });
  });

  describe('getCheckinScope', () => {
    const managedEvent = makeEvent({
      id: uuid(10),
      title: 'Evento Próprio',
      status: ManagedEventStatus.PUBLISHED,
    });
    const externalActivation = {
      id: uuid(70),
      eventKey: 'meetup:devparana:abc123',
      title: 'Evento Externo',
      features: ['checkin', 'certificates'],
      communityProjectKey: 'devparana',
      enabledByMemberId: uuid(5),
      startAt: null,
      createdAt: new Date(),
    };

    beforeEach(() => {
      eventRepo.find.mockResolvedValue([managedEvent]);
      eventRepo.findBy.mockResolvedValue([managedEvent]);
      activationRepo.find.mockResolvedValue([externalActivation]);
    });

    it('admin vê todos os eventos com canUseList=true', async () => {
      const result = await service.getCheckinScope(adminUser);

      expect(result.managed).toHaveLength(1);
      expect(result.managed[0]).toMatchObject({
        id: uuid(10),
        canUseList: true,
      });
      expect(result.external).toHaveLength(1);
      expect(result.external[0]).toMatchObject({
        eventKey: 'meetup:devparana:abc123',
        canUseList: true,
      });
    });

    it('admin vê ativação somente com certificates', async () => {
      activationRepo.find.mockResolvedValue([
        { ...externalActivation, features: ['certificates'] },
      ]);

      const result = await service.getCheckinScope(adminUser);

      expect(result.external).toHaveLength(1);
      expect(result.external[0]).toMatchObject({
        eventKey: externalActivation.eventKey,
        features: ['certificates'],
        canUseList: true,
      });
    });

    it('event_checker global vê todos os eventos com checkin, mas canUseList=false', async () => {
      const checker = user({ roles: ['membro', 'event_checker'] });
      const result = await service.getCheckinScope(checker);

      expect(result.managed).toHaveLength(1);
      expect(result.managed[0].canUseList).toBe(false);
      expect(result.external).toHaveLength(1);
      expect(result.external[0].canUseList).toBe(false);
    });

    it('event_checker global não recebe ativação somente com certificates', async () => {
      activationRepo.find.mockResolvedValue([
        { ...externalActivation, features: ['certificates'] },
      ]);
      const checker = user({ roles: ['membro', 'event_checker'] });

      const result = await service.getCheckinScope(checker);

      expect(result.external).toHaveLength(0);
    });

    it('staff host local vê apenas o próprio evento com canUseList=true', async () => {
      const host = user({ sub: uuid(2), handle: 'host' });
      staffRepo.findBy.mockResolvedValue([
        {
          eventId: uuid(10),
          memberId: uuid(2),
          staffRole: EventStaffRole.HOST,
        },
      ]);

      const result = await service.getCheckinScope(host);

      expect(result.managed).toHaveLength(1);
      expect(result.managed[0]).toMatchObject({
        id: uuid(10),
        canUseList: true,
      });
      expect(result.external).toHaveLength(0);
    });

    it('staff checker local vê apenas o próprio evento com canUseList=true', async () => {
      const checker = user({ sub: uuid(2), handle: 'checker' });
      staffRepo.findBy.mockResolvedValue([
        {
          eventId: uuid(10),
          memberId: uuid(2),
          staffRole: EventStaffRole.CHECKER,
        },
      ]);

      const result = await service.getCheckinScope(checker);

      expect(result.managed).toHaveLength(1);
      expect(result.managed[0]).toMatchObject({
        id: uuid(10),
        canUseList: true,
      });
      expect(result.external).toHaveLength(0);
    });

    it('owner externo vê a ativação com canUseList=true', async () => {
      const owner = user({ sub: uuid(5), handle: 'owner' });
      eventOrganizerService.getOwnedScopes.mockResolvedValue([
        'meetup:devparana:*',
      ]);

      const result = await service.getCheckinScope(owner);

      expect(result.managed).toHaveLength(0);
      expect(result.external).toHaveLength(1);
      expect(result.external[0]).toMatchObject({
        eventKey: 'meetup:devparana:abc123',
        canUseList: true,
      });
    });

    it('owner externo vê ativação somente com certificates', async () => {
      activationRepo.find.mockResolvedValue([
        { ...externalActivation, features: ['certificates'] },
      ]);
      const owner = user({ sub: uuid(5), handle: 'owner' });
      eventOrganizerService.getOwnedScopes.mockResolvedValue([
        'meetup:devparana:*',
      ]);

      const result = await service.getCheckinScope(owner);

      expect(result.external).toHaveLength(1);
      expect(result.external[0]).toMatchObject({
        eventKey: externalActivation.eventKey,
        features: ['certificates'],
        canUseList: true,
      });
    });

    it('membro comum sem permissão recebe escopos vazios', async () => {
      staffRepo.findBy.mockResolvedValue([]);
      const result = await service.getCheckinScope(user());

      expect(result.managed).toHaveLength(0);
      expect(result.external).toHaveLength(0);
    });
  });

  describe('check-in', () => {
    it('permite event_checker global em evento externo sem liberar a lista', async () => {
      const activation = {
        id: uuid(70),
        eventKey: 'meetup:devparana:abc123',
        features: ['checkin'],
        enabledByMemberId: uuid(5),
      };
      const registration = {
        id: uuid(40),
        externalActivationId: activation.id,
        checkinToken: 'token-1',
        attendeeName: 'Participante',
        attendeeEmail: 'participante@example.com',
        checkedInAt: null,
        status: RegistrationStatus.CONFIRMED,
      };
      const checker = user({ roles: ['membro', 'event_checker'] });
      activationRepo.findOneBy.mockResolvedValue(activation);
      registrationRepo.findOneBy.mockResolvedValue(registration);

      const result = await service.checkinExternal(
        activation.eventKey,
        'token-1',
        checker,
      );

      expect(result.status).toBe('checked_in');
      expect(eventOrganizerService.assertCanManage).not.toHaveBeenCalled();
      expect(registrationRepo.update).toHaveBeenCalledWith(
        {
          id: registration.id,
          checkedInAt: expect.anything(),
          status: RegistrationStatus.CONFIRMED,
        },
        expect.objectContaining({ checkedInByMemberId: checker.sub }),
      );
    });

    it.each([
      RegistrationStatus.REFUNDED,
      RegistrationStatus.CANCELLED,
      RegistrationStatus.PENDING_MATCH,
      RegistrationStatus.WAITLIST,
    ])('recusa inscrição com status %s', async (status) => {
      const activation = {
        id: uuid(70),
        eventKey: 'meetup:devparana:abc123',
        features: ['checkin'],
        enabledByMemberId: uuid(5),
      };
      activationRepo.findOneBy.mockResolvedValue(activation);
      registrationRepo.findOneBy.mockResolvedValue({
        id: uuid(40),
        externalActivationId: activation.id,
        checkinToken: 'token-1',
        attendeeName: 'Participante',
        attendeeEmail: 'participante@example.com',
        checkedInAt: null,
        status,
      });

      await expect(
        service.checkinExternal(
          activation.eventKey,
          'token-1',
          user({ roles: ['admin'] }),
        ),
      ).rejects.toThrow(BadRequestException);
      expect(registrationRepo.update).not.toHaveBeenCalled();
    });
  });

  describe('guest registrations', () => {
    it('rejects guest invites for events with any active paid ticket', async () => {
      eventRepo.findOneBy.mockResolvedValue(makeEvent());
      ticketTypeRepo.findOneBy.mockResolvedValue(makeTicket({ kind: 'paid', priceCents: 5000 }));

      await expect(service.createGuestInvite(uuid(10), adminUser))
        .rejects.toThrow('Evento com ingressos pagos não aceita convidados.');
    });

    it('creates a pending invite and claims it exactly once', async () => {
      const event = makeEvent({ workloadMinutes: 60 });
      eventRepo.findOneBy.mockResolvedValue(event);
      ticketTypeRepo.findOneBy.mockImplementation((where) =>
        where.priceCents && typeof where.priceCents === 'object' ? null : makeTicket(),
      );
      ticketTypeRepo.query.mockResolvedValue([{ id: uuid(20) }]);
      registrationRepo.countBy.mockResolvedValue(0);
      const registration = {
        id: uuid(40), eventId: event.id, ticketTypeId: uuid(20),
        checkinToken: 'guest-token', status: RegistrationStatus.PENDING_GUEST,
        isGuest: true, attendeeName: null, attendeeEmail: null,
      };
      registrationRepo.findOneBy.mockImplementation((where) =>
        where.status && registration.status !== RegistrationStatus.PENDING_GUEST
          ? null
          : registration,
      );
      registrationRepo.update.mockImplementation((_where, values) => {
        Object.assign(registration, values);
        return { affected: 1 };
      });

      await service.claimGuestRegistration({
        token: 'guest-token', name: 'Convidado', email: 'guest@example.test',
        consent: true, turnstileToken: 'turnstile-token',
      });

      expect(registration.status).toBe(RegistrationStatus.CONFIRMED);
      expect(registration.attendeeEmail).toBe('guest@example.test');
      expect(ticketTypeRepo.query).toHaveBeenCalledWith(
        expect.stringContaining('FOR UPDATE'),
        [event.id],
      );
      await expect(service.claimGuestRegistration({
        token: 'guest-token', name: 'Convidado', email: 'guest@example.test',
        consent: true, turnstileToken: 'turnstile-token',
      })).rejects.toThrow('Convite já utilizado ou indisponível.');
    });

    it('cancels a duplicate guest and returns quota atomically exactly once', async () => {
      const guest = {
        id: uuid(40), eventId: uuid(10), ticketTypeId: uuid(20),
        memberId: null, isGuest: true, status: RegistrationStatus.CONFIRMED,
        checkinToken: 'guest-token', checkedInAt: null,
      };
      registrationRepo.findOneBy.mockImplementation((where) => {
        if (where.id === guest.id) return guest;
        if (where.memberId === uuid(1) && where.eventId === guest.eventId) {
          return { id: uuid(41), status: RegistrationStatus.CONFIRMED };
        }
        return null;
      });
      registrationRepo.update.mockImplementation((where, values) => {
        if (where.status === RegistrationStatus.CONFIRMED && guest.status !== RegistrationStatus.CONFIRMED) {
          return { affected: 0 };
        }
        Object.assign(guest, values);
        return { affected: 1 };
      });

      await expect(service.linkGuestRegistration(guest as any, uuid(1)))
        .resolves.toBe('duplicate_cancelled');
      await expect(service.linkGuestRegistration(guest as any, uuid(1)))
        .resolves.toBe('skipped');

      expect(registrationRepo.update).toHaveBeenCalledTimes(1);
      expect(registrationRepo.update).toHaveBeenCalledWith(
        {
          id: guest.id,
          memberId: expect.anything(),
          status: RegistrationStatus.CONFIRMED,
        },
        { memberId: uuid(1), status: RegistrationStatus.CANCELLED },
      );
      expect(ticketTypeRepo.query).toHaveBeenCalledTimes(1);
      expect(ticketTypeRepo.query).toHaveBeenCalledWith(
        expect.stringContaining('GREATEST'),
        [1, uuid(20)],
      );
      expect(guest.checkinToken).toBe('guest-token');
      expect(guest.checkedInAt).toBeNull();
      expect(registrationRepo.manager.transaction).toHaveBeenCalledTimes(2);
      expect(registrationRepo.save).not.toHaveBeenCalled();
      expect(ledgerService.recordTransaction).not.toHaveBeenCalled();
      expect(hoursService.recordEventCheckin).not.toHaveBeenCalled();
    });

    it('rejects pending guest at check-in', async () => {
      registrationRepo.findOneBy.mockResolvedValue({
        id: uuid(40), eventId: uuid(10), checkinToken: 'guest-token',
        attendeeName: null, attendeeEmail: null,
        status: RegistrationStatus.PENDING_GUEST,
      });

      await expect(service.checkin(uuid(10), 'guest-token', adminUser))
        .rejects.toThrow('pending_guest');
    });
  });

    it('anonymizes unlinked managed and external guest data after the retention period', async () => {
      const guest = {
        id: uuid(40), memberId: null, attendeeName: 'Convidado',
        attendeeEmail: 'guest@example.test', isGuest: true,
      };
      const leftJoin = jest.fn().mockReturnThis();
      const andWhere = jest.fn().mockReturnThis();
      registrationRepo.createQueryBuilder.mockReturnValue({
        innerJoin: jest.fn().mockReturnThis(),
        leftJoin,
        where: jest.fn().mockReturnThis(),
        andWhere,
        getMany: jest.fn().mockResolvedValue([guest]),
      });

      await service.anonymizeExpiredGuests();

      expect(leftJoin).toHaveBeenCalledTimes(2);
      expect(andWhere).toHaveBeenCalledWith(
        '(event."startAt" < :cutoff OR activation."startAt" < :cutoff)',
        { cutoff: expect.any(Date) },
      );
      expect(guest.attendeeName).toBeNull();
      expect(guest.attendeeEmail).toBeNull();
      expect(registrationRepo.save).toHaveBeenCalledWith(guest);
    });

  describe('event hours', () => {
    const registrationFor = (memberId: string | null) => ({
      id: uuid(40),
      eventId: uuid(10),
      externalActivationId: null,
      memberId,
      attendeeName: 'Ana',
      attendeeEmail: 'ana@example.test',
      checkinToken: 'token-1',
      checkedInAt: null,
      status: RegistrationStatus.CONFIRMED,
    });

    it('credits event hours exactly once for a member check-in', async () => {
      const registration = registrationFor(uuid(1));
      registrationRepo.findOneBy.mockResolvedValue(registration);
      eventRepo.findOneBy.mockResolvedValue(makeEvent({ workloadMinutes: 90 }));

      await service.checkin(uuid(10), 'token-1', adminUser);
      registration.checkedInAt = new Date();
      await service.checkin(uuid(10), 'token-1', adminUser);

      expect(hoursService.recordEventCheckin).toHaveBeenCalledTimes(1);
      expect(hoursService.recordEventCheckin).toHaveBeenCalledWith(
        registration,
        90,
        expect.anything(),
        'Evento X',
      );
    });

    it('rejects a cancellation that wins the race without crediting hours', async () => {
      const confirmed = registrationFor(uuid(1));
      const cancelled = { ...confirmed, status: RegistrationStatus.CANCELLED };
      registrationRepo.findOneBy
        .mockResolvedValueOnce(confirmed)
        .mockResolvedValueOnce(cancelled);
      registrationRepo.update.mockResolvedValue({ affected: 0 });
      eventRepo.findOneBy.mockResolvedValue(makeEvent({ workloadMinutes: 60 }));

      await expect(service.checkin(uuid(10), 'token-1', adminUser))
        .rejects.toThrow('cancelled: check-in não permitido');
      expect(registrationRepo.update).toHaveBeenCalledWith(
        {
          id: confirmed.id,
          checkedInAt: expect.anything(),
          status: RegistrationStatus.CONFIRMED,
        },
        expect.objectContaining({ checkedInByMemberId: adminUser.sub }),
      );
      expect(hoursService.recordEventCheckin).not.toHaveBeenCalled();
      expect(auditService.log).not.toHaveBeenCalled();
    });

    it('does not credit guests or legacy events without workload', async () => {
      registrationRepo.findOneBy.mockResolvedValue(registrationFor(null));
      eventRepo.findOneBy.mockResolvedValue(makeEvent({ workloadMinutes: null }));

      await service.checkin(uuid(10), 'token-1', adminUser);

      expect(hoursService.recordEventCheckin).not.toHaveBeenCalled();
    });
  });

  describe('listMemberRegistrations', () => {
    it('does not expose event history or certificate codes when events are hidden', async () => {
      memberRepo.findOneBy.mockResolvedValue({
        ...makeMember(),
        profileVisibility: { events: false },
      });

      await expect(service.listMemberRegistrations(uuid(1))).resolves.toEqual([]);
      expect(registrationRepo.find).not.toHaveBeenCalled();
    });

    it('keeps visible event history without certificate codes when certificates are hidden', async () => {
      memberRepo.findOneBy.mockResolvedValue({
        ...makeMember(),
        profileVisibility: { events: true, certificates: false },
      });
      eventRepo.findBy.mockResolvedValue([]);
      activationRepo.findBy = jest.fn().mockResolvedValue([]);
      registrationRepo.find.mockResolvedValue([
        {
          id: uuid(40),
          memberId: uuid(1),
          payerMemberId: uuid(1),
          eventId: null,
          externalActivationId: null,
          checkedInAt: new Date('2026-01-01'),
          checkinToken: 'private-token',
          status: RegistrationStatus.CONFIRMED,
          createdAt: new Date('2026-01-01'),
        },
      ]);

      const result = await service.listMemberRegistrations(uuid(1));

      expect(result).toHaveLength(1);
      expect(result[0].verificationCode).toBeNull();
    });

    it('exposes the certificate code after a grant without check-in when public visibility allows it', async () => {
      memberRepo.findOneBy.mockResolvedValue({
        ...makeMember(),
        profileVisibility: { events: true, certificates: true },
      });
      eventRepo.findBy.mockResolvedValue([]);
      activationRepo.findBy = jest.fn().mockResolvedValue([]);
      registrationRepo.find.mockResolvedValue([
        {
          id: uuid(40),
          memberId: uuid(1),
          payerMemberId: uuid(1),
          eventId: null,
          externalActivationId: null,
          checkedInAt: null,
          certificateGrantedAt: new Date('2026-01-02T00:00:00.000Z'),
          checkinToken: 'private-token',
          attendeeName: 'Nome privado',
          attendeeEmail: 'private@example.com',
          status: RegistrationStatus.CONFIRMED,
          createdAt: new Date('2026-01-01'),
        },
      ]);

      const result = await service.listMemberRegistrations(uuid(1));

      expect(result[0]).toMatchObject({
        checkedIn: false,
        verificationCode: 'CRT-private-toke',
      });
      expect(result[0]).not.toHaveProperty('checkinToken');
      expect(result[0]).not.toHaveProperty('attendeeName');
      expect(result[0]).not.toHaveProperty('attendeeEmail');
    });
  });

  describe('certificate invite validation', () => {
    it('validates pending registrations and reports already invited or invalid states', async () => {
      const registration = {
        id: uuid(40),
        eventId: uuid(10),
        status: RegistrationStatus.PENDING_MATCH,
        certificateInvitedAt: null,
      };
      registrationRepo.findOneBy.mockResolvedValue(registration);
      await expect(service.validateCertificateInviteRegistration(uuid(40), adminUser)).resolves.toBe('ok');

      registration.certificateInvitedAt = new Date();
      await expect(service.validateCertificateInviteRegistration(uuid(40), adminUser)).resolves.toBe('already_invited');

      registration.status = RegistrationStatus.CONFIRMED;
      registration.certificateInvitedAt = null;
      await expect(service.validateCertificateInviteRegistration(uuid(40), adminUser)).resolves.toBe('invalid');
    });
  });

  describe('certificate registration pagination', () => {
    function mockRegistrationQuery(total = 55) {
      const qb = {
        where: jest.fn().mockReturnThis(),
        andWhere: jest.fn().mockReturnThis(),
        orderBy: jest.fn().mockReturnThis(),
        skip: jest.fn().mockReturnThis(),
        take: jest.fn().mockReturnThis(),
        getMany: jest.fn().mockResolvedValue([]),
        getManyAndCount: jest.fn().mockResolvedValue([[], total]),
      };
      registrationRepo.createQueryBuilder.mockReturnValue(qb);
      return qb;
    }

    it('keeps the legacy array and adds a pending envelope when page and limit are present', async () => {
      eventRepo.findOneBy.mockResolvedValue(makeEvent());
      const qb = mockRegistrationQuery();

      const legacy = await service.listRegistrations(uuid(10), { search: 'ana' }, adminUser);
      expect(Array.isArray(legacy)).toBe(true);
      expect(qb.getMany).toHaveBeenCalledTimes(1);

      const result = await service.listRegistrations(uuid(10), {
        page: 2,
        limit: 25,
        certificateFilter: 'registration_pending',
      }, adminUser);
      expect(result).toMatchObject({ total: 55, page: 2, totalPages: 3, limit: 25 });
      expect(qb.andWhere).toHaveBeenCalledWith('r.status IN (:...pendingStatuses)', {
        pendingStatuses: [RegistrationStatus.PENDING_MATCH, RegistrationStatus.PENDING_GUEST],
      });
      expect(qb.skip).toHaveBeenCalledWith(25);
      expect(qb.take).toHaveBeenCalledWith(25);
    });

    it('filters eligible external participants and returns certificate grants separately', async () => {
      activationRepo.findOneBy.mockResolvedValue({ id: uuid(50), eventKey: 'sympla:test:evt', features: ['certificates'] });
      const qb = mockRegistrationQuery(1);

      const eligible = await service.listExternalParticipants('sympla:test:evt', {
        page: 1,
        limit: 25,
        certificateFilter: 'eligible',
      }, adminUser);
      expect(eligible).toMatchObject({ total: 1, totalPages: 1 });
      expect(qb.andWhere).toHaveBeenCalledWith('r.status IN (:...grantableStatuses)', {
        grantableStatuses: [RegistrationStatus.CONFIRMED, RegistrationStatus.PENDING_MATCH, RegistrationStatus.PENDING_GUEST],
        });
      expect(qb.andWhere).toHaveBeenCalledWith('r."certificateGrantedAt" IS NULL');

      await service.listExternalParticipants('sympla:test:evt', {
        page: 1,
        limit: 25,
        certificateFilter: 'granted',
      }, adminUser);
      expect(qb.andWhere).toHaveBeenCalledWith('r."certificateGrantedAt" IS NOT NULL');
    });
  });

  // Matriz de ROLES.md — §4. registrations/orders/ledger/reimbursements e
  // certificados manuais/convites seguem a matriz; check-in fica intacto.
  describe('permissões por papel (ROLES.md §4)', () => {
    const organizerUser = user({
      sub: uuid(91),
      handle: 'orga',
      roles: ['event_organizer'],
    });
    const financeGlobalUser = user({
      sub: uuid(92),
      handle: 'fina',
      roles: ['event_finance'],
    });
    const checkerGlobalUser = user({
      sub: uuid(93),
      handle: 'chec',
      roles: ['event_checker'],
    });
    const plainUser = user({ sub: uuid(94), handle: 'memb' });

    const asStaff = (staffRole: EventStaffRole, actor: JwtPayload) => {
      staffRepo.findBy.mockResolvedValue([
        { eventId: uuid(10), memberId: actor.sub, staffRole },
      ]);
    };

    const mockListQuery = () => {
      const qb = {
        where: jest.fn().mockReturnThis(),
        andWhere: jest.fn().mockReturnThis(),
        orderBy: jest.fn().mockReturnThis(),
        getMany: jest.fn().mockResolvedValue([]),
      };
      registrationRepo.createQueryBuilder.mockReturnValue(qb);
      return qb;
    };

    const makeRegistration = (overrides: Record<string, unknown> = {}) => ({
      id: uuid(40),
      eventId: uuid(10),
      externalActivationId: null,
      memberId: uuid(2),
      status: RegistrationStatus.CONFIRMED,
      certificateGrantedAt: null,
      certificateInvitedAt: null,
      checkedInAt: null,
      ...overrides,
    });

    beforeEach(() => {
      eventRepo.findOneBy.mockResolvedValue(makeEvent());
    });

    describe('GET /events/:id/registrations — ver lista de inscritos', () => {
      it.each([
        ['admin', adminUser, undefined],
        ['event_organizer', organizerUser, undefined],
        ['staff host', plainUser, EventStaffRole.HOST],
        ['staff checker', plainUser, EventStaffRole.CHECKER],
      ] as const)('✅ %s', async (_label, actor, staffRole) => {
        if (staffRole) asStaff(staffRole, actor);
        mockListQuery();
        await expect(
          service.listRegistrations(uuid(10), {}, actor),
        ).resolves.toEqual([]);
      });

      it.each([
        ['event_finance global', financeGlobalUser],
        ['event_checker global', checkerGlobalUser],
        ['membro comum', plainUser],
      ] as const)('❌ %s', async (_label, actor) => {
        await expect(
          service.listRegistrations(uuid(10), {}, actor),
        ).rejects.toThrow(ForbiddenException);
      });

      it('❌ staff finance', async () => {
        asStaff(EventStaffRole.FINANCE, plainUser);
        await expect(
          service.listRegistrations(uuid(10), {}, plainUser),
        ).rejects.toThrow(ForbiddenException);
      });
    });

    describe('GET /events/:id/orders — ver pedidos de ingressos', () => {
      it.each([
        ['admin', adminUser, undefined],
        ['event_organizer', organizerUser, undefined],
        ['event_finance global', financeGlobalUser, undefined],
        ['staff host', plainUser, EventStaffRole.HOST],
        ['staff finance', plainUser, EventStaffRole.FINANCE],
      ] as const)('✅ %s', async (_label, actor, staffRole) => {
        if (staffRole) asStaff(staffRole, actor);
        await expect(service.listOrders(uuid(10), actor)).resolves.toEqual([]);
      });

      it.each([
        ['event_checker global', checkerGlobalUser],
        ['membro comum', plainUser],
      ] as const)('❌ %s', async (_label, actor) => {
        await expect(service.listOrders(uuid(10), actor)).rejects.toThrow(
          ForbiddenException,
        );
      });

      it('❌ staff checker', async () => {
        asStaff(EventStaffRole.CHECKER, plainUser);
        await expect(service.listOrders(uuid(10), plainUser)).rejects.toThrow(
          ForbiddenException,
        );
      });
    });

    describe('GET /events/:id/ledger — transparência completa do evento', () => {
      it.each([
        ['admin', adminUser, undefined],
        ['event_organizer', organizerUser, undefined],
        ['event_finance global', financeGlobalUser, undefined],
      ] as const)('✅ %s', async (_label, actor, staffRole) => {
        if (staffRole) asStaff(staffRole, actor);
        await expect(
          service.getEventLedger(uuid(10), {}, actor),
        ).resolves.toMatchObject({ data: [], total: 0 });
      });

      it.each([
        ['event_checker global', checkerGlobalUser],
        ['membro comum', plainUser],
      ] as const)('❌ %s', async (_label, actor) => {
        await expect(
          service.getEventLedger(uuid(10), {}, actor),
        ).rejects.toThrow(ForbiddenException);
      });

      it.each([
        ['staff host', EventStaffRole.HOST],
        ['staff checker', EventStaffRole.CHECKER],
        ['staff finance', EventStaffRole.FINANCE],
      ] as const)('❌ %s', async (_label, staffRole) => {
        asStaff(staffRole, plainUser);
        await expect(
          service.getEventLedger(uuid(10), {}, plainUser),
        ).rejects.toThrow(ForbiddenException);
      });
    });

    describe('POST /events/:id/reimbursements — lançar despesa do evento', () => {
      const dto = { amountCents: 15000, description: 'Coffee' } as never;

      it.each([
        ['admin', adminUser, undefined],
        ['event_organizer', organizerUser, undefined],
        ['staff host', plainUser, EventStaffRole.HOST],
      ] as const)('✅ %s', async (_label, actor, staffRole) => {
        if (staffRole) asStaff(staffRole, actor);
        await expect(
          service.createEventReimbursement(uuid(10), dto, actor),
        ).resolves.toEqual({ id: uuid(80), status: 'pending' });
      });

      it('repassa a chave PIX ao reembolso e responde só com id e status', async () => {
        // Chave fictícia.
        const pixKey = 'maria@exemplo.example';
        const withPixKey = { ...(dto as object), pixKey } as never;

        await expect(
          service.createEventReimbursement(uuid(10), withPixKey, adminUser),
        ).resolves.toEqual({ id: uuid(80), status: 'pending' });
        expect(
          reimbursementsService.createEventReimbursement,
        ).toHaveBeenCalledWith(
          adminUser.sub,
          expect.objectContaining({ pixKey }),
        );
      });

      it.each([
        ['event_finance global', financeGlobalUser],
        ['event_checker global', checkerGlobalUser],
        ['membro comum', plainUser],
      ] as const)('❌ %s', async (_label, actor) => {
        await expect(
          service.createEventReimbursement(uuid(10), dto, actor),
        ).rejects.toThrow(ForbiddenException);
        expect(
          reimbursementsService.createEventReimbursement,
        ).not.toHaveBeenCalled();
      });

      it.each([
        ['staff checker', EventStaffRole.CHECKER],
        ['staff finance', EventStaffRole.FINANCE],
      ] as const)('❌ %s', async (_label, staffRole) => {
        asStaff(staffRole, plainUser);
        await expect(
          service.createEventReimbursement(uuid(10), dto, plainUser),
        ).rejects.toThrow(ForbiddenException);
        expect(
          reimbursementsService.createEventReimbursement,
        ).not.toHaveBeenCalled();
      });
    });

    describe('certificados manuais e convites — organizer/admin/host', () => {
      beforeEach(() => {
        registrationRepo.findOneBy.mockResolvedValue(
          makeRegistration(),
        );
      });

      it.each([
        ['admin', adminUser, undefined],
        ['event_organizer', organizerUser, undefined],
        ['staff host', plainUser, EventStaffRole.HOST],
      ] as const)('✅ grantCertificate — %s', async (_label, actor, staffRole) => {
        if (staffRole) asStaff(staffRole, actor);
        await expect(
          service.grantCertificate(uuid(40), actor),
        ).resolves.toMatchObject({ id: uuid(40) });
      });

      it.each([
        ['event_checker global', checkerGlobalUser],
        ['event_finance global', financeGlobalUser],
        ['membro comum', plainUser],
      ] as const)('❌ grantCertificate — %s', async (_label, actor) => {
        await expect(
          service.grantCertificate(uuid(40), actor),
        ).rejects.toThrow(ForbiddenException);
        expect(registrationRepo.update).not.toHaveBeenCalled();
      });

      it('❌ grantCertificate — staff checker', async () => {
        asStaff(EventStaffRole.CHECKER, plainUser);
        await expect(
          service.grantCertificate(uuid(40), plainUser),
        ).rejects.toThrow(ForbiddenException);
        expect(registrationRepo.update).not.toHaveBeenCalled();
      });

      it.each([
        ['admin', adminUser, undefined],
        ['event_organizer', organizerUser, undefined],
        ['staff host', plainUser, EventStaffRole.HOST],
      ] as const)('✅ inviteCertificates — %s', async (_label, actor, staffRole) => {
        if (staffRole) asStaff(staffRole, actor);
        registrationRepo.findOneBy.mockResolvedValue(
          makeRegistration({ status: RegistrationStatus.PENDING_MATCH }),
        );
        const [result] = await service.inviteCertificates([uuid(40)], actor);
        expect(result).toMatchObject({ registrationId: uuid(40), status: 'sent' });
      });

      it.each([
        ['event_checker global', checkerGlobalUser],
        ['event_finance global', financeGlobalUser],
        ['membro comum', plainUser],
      ] as const)('❌ inviteCertificates — %s', async (_label, actor) => {
        registrationRepo.findOneBy.mockResolvedValue(
          makeRegistration({ status: RegistrationStatus.PENDING_MATCH }),
        );
        await expect(
          service.inviteCertificates([uuid(40)], actor),
        ).rejects.toThrow(ForbiddenException);
        expect(registrationRepo.save).not.toHaveBeenCalled();
      });

      it('❌ inviteCertificates — staff checker', async () => {
        asStaff(EventStaffRole.CHECKER, plainUser);
        registrationRepo.findOneBy.mockResolvedValue(
          makeRegistration({ status: RegistrationStatus.PENDING_MATCH }),
        );
        await expect(
          service.inviteCertificates([uuid(40)], plainUser),
        ).rejects.toThrow(ForbiddenException);
        expect(registrationRepo.save).not.toHaveBeenCalled();
      });
    });

    describe('GET /events/checkin-scope — canManageCertificates', () => {
      const managedEvent = makeEvent({
        id: uuid(10),
        title: 'Evento Próprio',
        status: ManagedEventStatus.PUBLISHED,
      });

      it('admin e organizer gerenciam certificados de qualquer evento', async () => {
        eventRepo.find.mockResolvedValue([managedEvent]);
        staffRepo.findBy.mockResolvedValue([]);

        const byAdmin = await service.getCheckinScope(adminUser);
        expect(byAdmin.managed[0]).toMatchObject({
          canUseList: true,
          canManageCertificates: true,
        });

        const byOrganizer = await service.getCheckinScope(organizerUser);
        expect(byOrganizer.managed[0].canManageCertificates).toBe(true);
      });

      it('staff host gerencia certificados; staff checker faz check-in sem gerenciar certificados', async () => {
        eventRepo.find.mockResolvedValue([managedEvent]);
        eventRepo.findBy.mockResolvedValue([managedEvent]);

        staffRepo.findBy.mockResolvedValue([
          { eventId: uuid(10), memberId: plainUser.sub, staffRole: EventStaffRole.HOST },
        ]);
        const byHost = await service.getCheckinScope(plainUser);
        expect(byHost.managed[0]).toMatchObject({
          canUseList: true,
          canManageCertificates: true,
        });

        staffRepo.findBy.mockResolvedValue([
          { eventId: uuid(10), memberId: plainUser.sub, staffRole: EventStaffRole.CHECKER },
        ]);
        const byChecker = await service.getCheckinScope(plainUser);
        expect(byChecker.managed[0]).toMatchObject({
          canUseList: true,
          canManageCertificates: false,
        });
      });

      it('event_checker global fica no scanner, sem lista e sem certificados', async () => {
        eventRepo.find.mockResolvedValue([managedEvent]);
        staffRepo.findBy.mockResolvedValue([]);

        const scope = await service.getCheckinScope(checkerGlobalUser);
        expect(scope.managed[0]).toMatchObject({
          canUseList: false,
          canManageCertificates: false,
        });
      });

      it('owner/ativador externo gerencia certificados da ativação', async () => {
        activationRepo.find.mockResolvedValue([
          {
            id: uuid(70),
            eventKey: 'meetup:devparana:abc123',
            title: 'Meetup',
            features: ['certificates'],
            enabledByMemberId: plainUser.sub,
          },
        ]);
        const scope = await service.getCheckinScope(plainUser);
        expect(scope.external[0]).toMatchObject({
          canUseList: true,
          canManageCertificates: true,
        });
      });
    });

    describe('GET /events/checkin-scope — canCheckin (scanner)', () => {
      const managedEvent = makeEvent({
        id: uuid(10),
        title: 'Evento Próprio',
        status: ManagedEventStatus.PUBLISHED,
      });

      beforeEach(() => {
        eventRepo.find.mockResolvedValue([managedEvent]);
        eventRepo.findBy.mockResolvedValue([managedEvent]);
        activationRepo.find.mockResolvedValue([]);
      });

      it.each([
        ['admin', adminUser, undefined],
        ['event_organizer', organizerUser, undefined],
        ['event_checker global', checkerGlobalUser, undefined],
        ['staff host', plainUser, EventStaffRole.HOST],
        ['staff checker', plainUser, EventStaffRole.CHECKER],
      ] as const)('✅ %s usa o scanner (canCheckin=true)', async (_label, actor, staffRole) => {
        if (staffRole) asStaff(staffRole, actor);
        else staffRepo.findBy.mockResolvedValue([]);

        const scope = await service.getCheckinScope(actor);
        expect(scope.managed[0].canCheckin).toBe(true);
      });

      it('❌ staff finance não recebe scanner (só relatório financeiro, fora do check-in)', async () => {
        asStaff(EventStaffRole.FINANCE, plainUser);

        const scope = await service.getCheckinScope(plainUser);
        expect(scope.managed[0]).toMatchObject({
          canCheckin: false,
          canUseList: false,
          canManageCertificates: false,
        });
      });

      it('❌ event_finance global não entra no escopo de check-in (sem scanner, sem lista)', async () => {
        staffRepo.findBy.mockResolvedValue([]);

        const scope = await service.getCheckinScope(financeGlobalUser);
        expect(scope.managed).toHaveLength(0);
        expect(scope.external).toHaveLength(0);
      });
    });

    describe('check-in permanece intacto (ROLES.md — scanner e lista manual)', () => {
      it('event_checker global faz check-in por scanner', async () => {
        registrationRepo.findOneBy.mockResolvedValue(
          makeRegistration({ checkinToken: 'tok-1' }),
        );
        hoursService.recordEventCheckin.mockResolvedValue(undefined);
        const result = await service.checkin(
          uuid(10),
          'tok-1',
          checkerGlobalUser,
        );
        expect(result.status).toBe('checked_in');
      });

      it('staff checker faz check-in pela lista manual', async () => {
        asStaff(EventStaffRole.CHECKER, plainUser);
        mockListQuery();
        await expect(
          service.listRegistrations(uuid(10), {}, plainUser),
        ).resolves.toEqual([]);
      });
    });
  });
});
