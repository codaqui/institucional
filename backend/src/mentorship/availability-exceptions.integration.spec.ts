import { randomUUID } from 'node:crypto';
import { ConflictException } from '@nestjs/common';
import { DataSource, EntityManager, Repository } from 'typeorm';
import {
  describePostgres,
  gatedRepo,
  makeGate,
  waitForRowLockWaiter,
  type Gate,
} from '../../test/atomic-race.helper';
import type { JwtPayload } from '../auth/jwt.strategy';
import { AvailabilityExceptionsService } from './availability-exceptions.service';
import { AvailabilityService } from './availability.service';
import { MentorAvailability } from './entities/mentor-availability.entity';
import { MentorAvailabilityException } from './entities/mentor-availability-exception.entity';
import { MentorProfile } from './entities/mentor-profile.entity';
import {
  MentorshipSession,
  MentorshipSessionStatus,
} from './entities/mentorship-session.entity';

type Entity =
  | typeof MentorAvailabilityException
  | typeof MentorshipSession;

/**
 * Corrida entre a reserva de um horário e a indisponibilidade que o cobre,
 * contra PostgreSQL real. Nas duas ordens o resultado tem de ser coerente:
 * ou a reserva é recusada, ou a sessão fica e o mentor é avisado dela.
 */
describePostgres('Availability exceptions x reservations (PostgreSQL)', () => {
  let dataSource: DataSource;
  const schema = `mentor_exceptions_test_${randomUUID().replaceAll('-', '')}`;
  const mentor = {
    sub: randomUUID(),
    githubId: '1',
    handle: 'maria',
    name: 'Maria Exemplo',
    email: 'maria@exemplo.example',
    avatarUrl: '',
    roles: ['mentor'],
  } as JwtPayload;
  const mentorId = randomUUID();

  /** Segunda-feira da semana que vem (a regra do mentor é de segunda). */
  const monday = (() => {
    const date = new Date();
    date.setUTCDate(date.getUTCDate() + ((8 - date.getUTCDay()) % 7 || 7) + 7);
    return date.toISOString().slice(0, 10);
  })();
  const reservation = {
    mentorId,
    scheduledAt: `${monday}T19:00`,
    durationMin: 60,
    menteeName: 'João Exemplo',
    menteeEmail: 'joao@exemplo.example',
    topicTags: ['DevOps'],
    guestConsentAt: new Date(),
  };

  /**
   * Repositório cuja transação segura o `save` de `entity` até o gate abrir:
   * a transação fica aberta, com os locks que já pegou, no ponto exato em
   * que a outra operação precisa passar.
   */
  const heldAtSave = <T extends object>(entity: Entity, gate: Gate) => {
    const real = dataSource.getRepository<T>(entity);
    const transaction = (work: (manager: EntityManager) => Promise<unknown>) =>
      dataSource.transaction((manager) =>
        work(
          new Proxy(manager, {
            get(target, prop, receiver) {
              if (prop !== 'getRepository') {
                return Reflect.get(target, prop, receiver) as unknown;
              }
              return (wanted: Entity) =>
                wanted === entity
                  ? gatedRepo(target.getRepository(wanted), { save: gate })
                  : target.getRepository(wanted);
            },
          }),
        ),
      );
    return {
      find: real.find.bind(real),
      manager: { transaction },
    } as unknown as Repository<T>;
  };

  const services = (held?: { entity: Entity; gate: Gate }) => {
    const repo = <T extends object>(entity: Entity) =>
      held?.entity === entity
        ? heldAtSave<T>(entity, held.gate)
        : dataSource.getRepository<T>(entity);
    const profiles = dataSource.getRepository(MentorProfile);
    const exceptionRepo = repo<MentorAvailabilityException>(
      MentorAvailabilityException,
    );
    return {
      availability: new AvailabilityService(
        dataSource.getRepository(MentorAvailability),
        repo<MentorshipSession>(MentorshipSession),
        profiles,
        { sendTemplate: jest.fn().mockResolvedValue({ status: 'sent' }) } as never,
        { findOneBy: jest.fn().mockResolvedValue(null) } as never,
        exceptionRepo,
      ),
      exceptions: new AvailabilityExceptionsService(exceptionRepo, profiles),
    };
  };

  const sessions = () => dataSource.getRepository(MentorshipSession).find();

  beforeAll(async () => {
    dataSource = new DataSource({
      type: 'postgres',
      url: process.env.TEST_POSTGRES_URL,
      schema,
      entities: [
        MentorProfile,
        MentorAvailability,
        MentorAvailabilityException,
        MentorshipSession,
      ],
    });
    await dataSource.initialize();
    await dataSource.query(`CREATE SCHEMA "${schema}"`);
    await dataSource.synchronize();
  }, 30_000);

  afterAll(async () => {
    if (dataSource?.isInitialized) {
      await dataSource.dropDatabase();
      await dataSource.destroy();
    }
  });

  beforeEach(async () => {
    await dataSource.query(
      `TRUNCATE "${schema}"."mentorship_sessions", "${schema}"."mentor_availability_exceptions", "${schema}"."mentor_availability", "${schema}"."mentor_profiles"`,
    );
    await dataSource.getRepository(MentorProfile).insert({
      id: mentorId,
      memberId: mentor.sub,
      areas: ['DevOps'],
      active: true,
      approvedById: randomUUID(),
    });
    await dataSource.getRepository(MentorAvailability).insert({
      mentorId,
      weekday: 1,
      startTime: '19:00',
      endTime: '20:00',
      timeZone: 'America/Sao_Paulo',
    });
  });

  it('offers the slot, hides it under an exception and offers it again once the exception is removed', async () => {
    const { availability, exceptions } = services();
    const offered = async () =>
      (await availability.listAvailability(mentorId)).map(
        (slot) => slot.scheduledAt,
      );
    await expect(offered()).resolves.toContain(reservation.scheduledAt);

    const saved = await exceptions.create(
      { startDate: monday, reason: 'Feriado municipal' },
      mentor,
    );

    await expect(offered()).resolves.not.toContain(reservation.scheduledAt);
    await expect(availability.reserveSlot(reservation)).rejects.toThrow(
      ConflictException,
    );
    await expect(sessions()).resolves.toHaveLength(0);
    // A regra semanal continua lá: a exceção só passa por cima dela.
    await expect(
      dataSource.getRepository(MentorAvailability).countBy({ mentorId }),
    ).resolves.toBe(1);

    await exceptions.remove(saved.id, mentor);
    await expect(offered()).resolves.toContain(reservation.scheduledAt);
  });

  it('rejects the reservation that waits behind an exception being saved', async () => {
    const gate = makeGate();
    const { availability, exceptions } = services({
      entity: MentorAvailabilityException,
      gate,
    });

    const creating = exceptions.create({ startDate: monday }, mentor);
    await expect(gate.waitForEntry()).resolves.toBe(true);
    const reserving = availability.reserveSlot(reservation);
    const outcome = reserving.then(
      () => 'reserved',
      (error: unknown) => error,
    );
    // A reserva fica parada no lock da regra, que a exceção segura.
    await waitForRowLockWaiter(dataSource, 'MentorAvailability');
    gate.release();

    await expect(creating).resolves.toMatchObject({ scheduledSessions: 0 });
    await expect(outcome).resolves.toBeInstanceOf(ConflictException);
    await expect(sessions()).resolves.toHaveLength(0);
  }, 30_000);

  it('keeps the session reserved first and reports it to the mentor who saves the exception', async () => {
    const gate = makeGate();
    const { availability, exceptions } = services({
      entity: MentorshipSession,
      gate,
    });

    const reserving = availability.reserveSlot(reservation);
    await expect(gate.waitForEntry()).resolves.toBe(true);
    const creating = exceptions.create({ startDate: monday }, mentor);
    // A exceção espera a reserva terminar antes de contar as sessões.
    await waitForRowLockWaiter(dataSource, 'MentorAvailability');
    gate.release();

    await expect(reserving).resolves.toMatchObject({
      status: MentorshipSessionStatus.REQUESTED,
    });
    await expect(creating).resolves.toMatchObject({ scheduledSessions: 1 });
    await expect(sessions()).resolves.toEqual([
      expect.objectContaining({ status: MentorshipSessionStatus.REQUESTED }),
    ]);
  }, 30_000);
});
