import { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { App } from 'supertest/types';
import { DataSource } from 'typeorm';
import { createE2eApplication } from './e2e-app.helper';
import type { JwtPayload } from '../src/auth/jwt.strategy';

const testDatabase = process.env.DB_NAME ?? '';
if (!testDatabase.endsWith('_test')) {
  throw new Error(
    'O E2E de permissões de eventos exige DB_NAME terminado em _test.',
  );
}

const actors = {
  admin: {
    sub: 'aaaaaaaa-0000-4aaa-8aaa-aaaaaaaaaaaa',
    handle: 'e2e-r4-admin',
    roles: ['admin'],
  },
  organizer: {
    sub: 'bbbbbbbb-0000-4bbb-8bbb-bbbbbbbbbbbb',
    handle: 'e2e-r4-organizer',
    roles: ['event_organizer'],
  },
  financeGlobal: {
    sub: 'cccccccc-0000-4ccc-8ccc-cccccccccccc',
    handle: 'e2e-r4-finance-global',
    roles: ['event_finance'],
  },
  checkerGlobal: {
    sub: 'dddddddd-0000-4ddd-8ddd-dddddddddddd',
    handle: 'e2e-r4-checker-global',
    roles: ['event_checker'],
  },
  hostStaff: {
    sub: 'eeeeeeee-0000-4eee-8eee-eeeeeeeeeeee',
    handle: 'e2e-r4-host',
    roles: ['membro'],
  },
  checkerStaff: {
    sub: 'ffffffff-0000-4fff-8fff-ffffffffffff',
    handle: 'e2e-r4-checker',
    roles: ['membro'],
  },
  financeStaff: {
    sub: '99999999-0000-4999-8999-999999999999',
    handle: 'e2e-r4-finance-staff',
    roles: ['membro'],
  },
  plain: {
    sub: '88888888-0000-4888-8888-888888888888',
    handle: 'e2e-r4-plain',
    roles: ['membro'],
  },
} satisfies Record<string, JwtPayload>;

type ActorName = keyof typeof actors;
const actorIds = Object.values(actors).map((actor) => actor.sub);
const as = (actor: ActorName) => ({ 'x-test-actor': actor });

const EVENT_SLUG = 'e2e-r4-permissoes';

describe('Permissões de eventos — matriz ROLES.md (PostgreSQL real)', () => {
  let app: INestApplication<App>;
  let dataSource: DataSource;
  let eventId: string;
  let ticketTypeId: string;
  let registrationId: string;
  let checkinToken: string;
  let pendingMatchRegistrationId: string;
  let accountId: string;

  async function removeFixtures() {
    await dataSource.query(
      'DELETE FROM audit_logs WHERE "actorId" = ANY($1::uuid[])',
      [actorIds],
    );
    await dataSource.query(
      'DELETE FROM hour_ledger WHERE "memberId"::text = ANY($1::text[])',
      [actorIds],
    );
    await dataSource.query(
      'DELETE FROM reimbursement_requests WHERE "eventId"::text = ANY(SELECT id::text FROM managed_events WHERE slug = $1)',
      [EVENT_SLUG],
    );
    await dataSource.query(
      'DELETE FROM certificate_invite_jobs WHERE "registrationId" IN (SELECT id FROM event_registrations WHERE "eventId" IN (SELECT id FROM managed_events WHERE slug = $1))',
      [EVENT_SLUG],
    );
    await dataSource.query(
      'DELETE FROM email_logs WHERE "registrationId"::text IN (SELECT id::text FROM event_registrations WHERE "eventId" IN (SELECT id FROM managed_events WHERE slug = $1))',
      [EVENT_SLUG],
    );
    await dataSource.query(
      'DELETE FROM event_registrations WHERE "eventId" = ANY(SELECT id FROM managed_events WHERE slug = $1)',
      [EVENT_SLUG],
    );
    await dataSource.query(
      'DELETE FROM event_orders WHERE "eventId" = ANY(SELECT id FROM managed_events WHERE slug = $1)',
      [EVENT_SLUG],
    );
    await dataSource.query(
      'DELETE FROM event_staff WHERE "eventId" = ANY(SELECT id FROM managed_events WHERE slug = $1)',
      [EVENT_SLUG],
    );
    await dataSource.query(
      'DELETE FROM ticket_types WHERE "eventId" = ANY(SELECT id FROM managed_events WHERE slug = $1)',
      [EVENT_SLUG],
    );
    await dataSource.query('DELETE FROM managed_events WHERE slug = $1', [
      EVENT_SLUG,
    ]);
    await dataSource.query('DELETE FROM accounts WHERE "projectKey" = $1', [
      'e2e-r4-community',
    ]);
    await dataSource.query('DELETE FROM members WHERE id = ANY($1::uuid[])', [
      actorIds,
    ]);
  }

  beforeAll(async () => {
    const bootstrap = await createE2eApplication(actors);
    app = bootstrap.app;
    dataSource = bootstrap.dataSource;
    await removeFixtures();

    await dataSource.getRepository('members').save(
      Object.entries(actors).map(([key, actor]) => ({
        id: actor.sub,
        githubId: `e2e-r4-${key}`,
        githubHandle: actor.handle,
        name: `Ator R4 ${key}`,
        email: `${key}@e2e.invalid`,
        avatarUrl: '',
        roles: actor.roles,
      })),
    );

    // Conta da comunidade para a despesa do evento.
    const account = await dataSource.getRepository('accounts').save({
      name: 'Comunidade E2E R4',
      projectKey: 'e2e-r4-community',
    });
    accountId = account.id as string;

    const created = await request(app.getHttpServer())
      .post('/events')
      .set(as('admin'))
      .send({
        slug: EVENT_SLUG,
        title: 'Evento E2E de permissões',
        summary: 'Cobertura da matriz ROLES.md',
        location: 'Maringá',
        startAt: new Date(Date.now() + 7 * 24 * 3_600_000).toISOString(),
        timezone: 'America/Sao_Paulo',
        communityProjectKey: 'e2e-r4-community',
        workloadMinutes: 60,
      })
      .expect(201);
    eventId = created.body.id as string;

    const ticket = await request(app.getHttpServer())
      .post(`/events/${eventId}/ticket-types`)
      .set(as('admin'))
      .send({
        name: 'Gratuito',
        kind: 'free',
        priceCents: 0,
        quantityTotal: 50,
      })
      .expect(201);
    ticketTypeId = ticket.body.id as string;

    await request(app.getHttpServer())
      .post(`/events/${eventId}/publish`)
      .set(as('admin'))
      .expect(201);

    await Promise.all(
      (
        [
          ['hostStaff', 'host'],
          ['checkerStaff', 'checker'],
          ['financeStaff', 'finance'],
        ] as const
      ).map(([actor, staffRole]) =>
        request(app.getHttpServer())
          .post(`/events/${eventId}/staff`)
          .set(as('admin'))
          .send({ memberId: actors[actor].sub, staffRole })
          .expect(201),
      ),
    );

    const registered = await request(app.getHttpServer())
      .post(`/events/${eventId}/register`)
      .set(as('plain'))
      .send({ ticketTypeId })
      .expect(201);
    registrationId = registered.body.id as string;
    checkinToken = registered.body.checkinToken as string;

    // Pedido pago para o endpoint de orders.
    await dataSource.getRepository('event_orders').save({
      eventId,
      ticketTypeId,
      memberId: actors.plain.sub,
      quantity: 1,
      totalCents: 0,
      status: 'paid',
      termsVersion: '2026-07-v1',
      expiresAt: new Date(Date.now() + 3_600_000),
      paidAt: new Date(),
    });

    // Inscrição pendente de match para o fluxo de convites de certificado.
    const pending = await dataSource.getRepository('event_registrations').save({
      eventId,
      ticketTypeId,
      status: 'pending_match',
      attendeeName: 'Pendente Match',
      attendeeEmail: 'pendente-match@e2e.invalid',
      checkinToken: 'e2e-r4-pending-match-token',
      isGuest: false,
    });
    pendingMatchRegistrationId = pending.id as string;
  }, 120_000);

  afterAll(async () => {
    await removeFixtures();
    if (app) await app.close();
  });

  describe('registrations / orders / ledger / reimbursements', () => {
    it.each([
      ['admin', 200, 200, 200, 201],
      ['organizer', 200, 200, 200, 201],
      ['financeGlobal', 403, 200, 200, 403],
      ['checkerGlobal', 403, 403, 403, 403],
      ['hostStaff', 200, 200, 403, 201],
      ['checkerStaff', 200, 403, 403, 403],
      ['financeStaff', 403, 200, 403, 403],
      ['plain', 403, 403, 403, 403],
    ] as const)(
      '%s → registrations %i, orders %i, ledger %i, reimbursements %i',
      async (
        actor,
        expectedRegistrations,
        expectedOrders,
        expectedLedger,
        expectedReimbursement,
      ) => {
        await request(app.getHttpServer())
          .get(`/events/${eventId}/registrations`)
          .set(as(actor))
          .expect(expectedRegistrations);

        await request(app.getHttpServer())
          .get(`/events/${eventId}/orders`)
          .set(as(actor))
          .expect(expectedOrders);

        await request(app.getHttpServer())
          .get(`/events/${eventId}/ledger`)
          .set(as(actor))
          .expect(expectedLedger);

        await request(app.getHttpServer())
          .post(`/events/${eventId}/reimbursements`)
          .set(as(actor))
          .send({
            accountId,
            amount: 10,
            description: 'Despesa E2E de permissões',
            receiptUrl: 'https://example.com/recibo.pdf',
            pixKey: 'e2e-permissoes@example.com',
          })
          .expect(expectedReimbursement);
      },
    );
  });

  describe('certificados manuais e convites — organizer/admin/host somente', () => {
    it.each([
      ['admin', 201],
      ['organizer', 201],
      ['hostStaff', 201],
      ['financeGlobal', 403],
      ['checkerGlobal', 403],
      ['checkerStaff', 403],
      ['financeStaff', 403],
      ['plain', 403],
    ] as const)('grantCertificate como %s → %i', async (actor, expected) => {
      await request(app.getHttpServer())
        .post(`/events/registrations/${registrationId}/certificate/grant`)
        .set(as(actor))
        .expect(expected);
    });

    it.each([
      ['admin', 202],
      ['organizer', 202],
      ['hostStaff', 202],
      ['checkerGlobal', 403],
      ['checkerStaff', 403],
      ['financeStaff', 403],
    ] as const)(
      'certificate-invites/batch como %s → %i',
      async (actor, expected) => {
        await request(app.getHttpServer())
          .post('/events/certificate-invites/batch')
          .set(as(actor))
          .send({ registrationIds: [pendingMatchRegistrationId] })
          .expect(expected);
      },
    );
  });

  describe('check-in e idempotência intactos', () => {
    it('event_checker global faz check-in por scanner e a releitura é idempotente', async () => {
      const first = await request(app.getHttpServer())
        .post(`/events/${eventId}/checkin`)
        .set(as('checkerGlobal'))
        .send({ token: checkinToken })
        .expect(201);
      expect(first.body.status).toBe('checked_in');

      const second = await request(app.getHttpServer())
        .post(`/events/${eventId}/checkin`)
        .set(as('checkerGlobal'))
        .send({ token: checkinToken })
        .expect(201);
      expect(second.body.status).toBe('already_checked_in');
    });

    it('staff checker mantém a lista manual e não gerencia certificados', async () => {
      const scope = await request(app.getHttpServer())
        .get('/events/checkin-scope')
        .set(as('checkerStaff'))
        .expect(200);
      const managed = (
        scope.body.managed as Array<Record<string, unknown>>
      ).find((e) => e.id === eventId);
      expect(managed).toMatchObject({
        canUseList: true,
        canManageCertificates: false,
      });
    });

    it('staff host gerencia certificados no escopo de check-in', async () => {
      const scope = await request(app.getHttpServer())
        .get('/events/checkin-scope')
        .set(as('hostStaff'))
        .expect(200);
      const managed = (
        scope.body.managed as Array<Record<string, unknown>>
      ).find((e) => e.id === eventId);
      expect(managed).toMatchObject({
        canUseList: true,
        canManageCertificates: true,
      });
    });
  });
});
