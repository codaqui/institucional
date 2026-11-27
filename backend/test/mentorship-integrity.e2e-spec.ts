import { INestApplication } from '@nestjs/common';
import { TestingModule } from '@nestjs/testing';
import request from 'supertest';
import { App } from 'supertest/types';
import { DataSource } from 'typeorm';
import { bootstrapE2eActors, closeE2eApplication } from './e2e-app.helper';
import type { JwtPayload } from '../src/auth/jwt.strategy';
import { SmtpEmailProvider } from '../src/notifications/email.provider';

const testDatabase = process.env.DB_NAME ?? '';
if (!testDatabase.endsWith('_test')) {
  throw new Error(
    'O E2E de integridade de mentoria exige DB_NAME terminado em _test.',
  );
}

const actors = {
  candidate: {
    sub: 'cccccccc-cccc-4ccc-8ccc-cccccccccccc',
    handle: 'e2e-integrity-candidate',
    roles: ['membro'],
  },
  admin: {
    sub: 'dddddddd-dddd-4ddd-8ddd-dddddddddddd',
    handle: 'e2e-integrity-admin',
    roles: ['admin'],
  },
} satisfies Record<string, JwtPayload>;

type ActorName = keyof typeof actors;
const actorIds = Object.values(actors).map((actor) => actor.sub);
const as = (actor: ActorName) => ({ 'x-test-actor': actor });

const TRIGGER_NAME = 'e2e_reject_availability_insert_trigger';
const TRIGGER_FUNCTION = 'e2e_reject_availability_insert';

function nextMondayAt(hour: number): string {
  const date = new Date();
  date.setUTCDate(date.getUTCDate() + ((8 - date.getUTCDay()) % 7 || 7));
  return `${date.toISOString().slice(0, 10)}T${String(hour).padStart(2, '0')}:00`;
}

/** Mesma regra de nextMondayAt, com minutos — slots distintos por teste. */
function nextMondayAtTime(time: string): string {
  const date = new Date();
  date.setUTCDate(date.getUTCDate() + ((8 - date.getUTCDay()) % 7 || 7));
  return `${date.toISOString().slice(0, 10)}T${time}`;
}

describe('R4 — integridade de transições e disponibilidade com PostgreSQL real', () => {
  let app: INestApplication<App>;
  let dataSource: DataSource;
  let moduleFixture: TestingModule;

  async function removeFixtures(database: DataSource) {
    await database.query('DELETE FROM email_logs WHERE "to" LIKE $1', [
      '%@e2e.invalid',
    ]);
    await database.query(
      'DELETE FROM audit_logs WHERE "actorId" = ANY($1::uuid[])',
      [actorIds],
    );
    await database.query(
      'DELETE FROM hour_ledger WHERE "memberId" = ANY($1::uuid[])',
      [actorIds],
    );
    await database.query(
      'DELETE FROM mentorship_sessions WHERE "mentorId" IN (SELECT id FROM mentor_profiles WHERE "memberId" = ANY($1::uuid[]))',
      [actorIds],
    );
    await database.query(
      'DELETE FROM mentor_availability WHERE "mentorId" IN (SELECT id FROM mentor_profiles WHERE "memberId" = ANY($1::uuid[]))',
      [actorIds],
    );
    await database.query(
      'DELETE FROM mentor_profiles WHERE "memberId" = ANY($1::uuid[])',
      [actorIds],
    );
    await database.query(
      'DELETE FROM member_designations WHERE "memberId" = ANY($1::uuid[]) OR "appointedById" = ANY($1::uuid[])',
      [actorIds],
    );
    await database.query('DELETE FROM members WHERE id = ANY($1::uuid[])', [
      actorIds,
    ]);
  }

  async function dropAvailabilityTrigger() {
    await dataSource.query(
      `DROP TRIGGER IF EXISTS ${TRIGGER_NAME} ON mentor_availability`,
    );
    await dataSource.query(`DROP FUNCTION IF EXISTS ${TRIGGER_FUNCTION}()`);
  }

  beforeAll(async () => {
    ({ app, dataSource, moduleFixture } = await bootstrapE2eActors(
      actors,
      'Integridade',
      removeFixtures,
    ));
    const provider = moduleFixture.get(SmtpEmailProvider);
    jest.spyOn(provider, 'isConfigured').mockReturnValue(true);
    jest.spyOn(provider, 'send').mockResolvedValue(undefined);
  });

  afterAll(async () => {
    await dropAvailabilityTrigger();
    await closeE2eApplication(app, dataSource, removeFixtures);
    jest.restoreAllMocks();
  });

  it('rejeita confirmação de designation de outro target sem mutar nada', async () => {
    const application = await request(app.getHttpServer())
      .post('/mentorship/applications')
      .set(as('candidate'))
      .send({ areas: ['DevOps'], focus: 'Carreira' })
      .expect(201);

    const [foreign] = await dataSource.query(
      `INSERT INTO member_designations ("memberId", "targetType", designation, status, "appointedById")
       VALUES ($1, 'directorate', 'volunteer', 'pending', $1) RETURNING id`,
      [actors.candidate.sub],
    );

    await request(app.getHttpServer())
      .post(`/mentorship/applications/${foreign.id}/confirm`)
      .set(as('admin'))
      .expect(404);

    const [row] = await dataSource.query(
      'SELECT status FROM member_designations WHERE id = $1',
      [foreign.id],
    );
    expect(row.status).toBe('pending');
    const audits = await dataSource.query(
      'SELECT id FROM audit_logs WHERE "targetId" = $1 AND action = $2',
      [actors.candidate.sub, 'designation.confirmed'],
    );
    expect(audits).toHaveLength(0);

    await request(app.getHttpServer())
      .post(`/mentorship/applications/${application.body.id}/confirm`)
      .set(as('admin'))
      .expect(201)
      .expect((response) => {
        expect(response.body).toMatchObject({
          active: true,
          approvedById: actors.admin.sub,
        });
      });
  });

  it('cancela por rota explícita de token e preserva cancelamento autenticado por id', async () => {
    const [mentor] = await dataSource.query(
      'SELECT id FROM mentor_profiles WHERE "memberId" = $1',
      [actors.candidate.sub],
    );

    const reserveGuest = (hour: number) =>
      request(app.getHttpServer())
        .post('/mentorship/sessions')
        .send({
          mentorId: mentor.id,
          scheduledAt: nextMondayAt(hour),
          durationMin: 60,
          menteeName: 'Participante E2E',
          menteeEmail: 'guest@e2e.invalid',
          topicTags: ['DevOps'],
          guestConsentAt: new Date().toISOString(),
        })
        .expect(201);

    await request(app.getHttpServer())
      .put('/mentorship/availability/1')
      .set(as('candidate'))
      .send([
        { startTime: '19:00', endTime: '20:00', timeZone: 'America/Sao_Paulo' },
        { startTime: '20:00', endTime: '21:00', timeZone: 'America/Sao_Paulo' },
      ])
      .expect(200);

    const guest = await reserveGuest(19);
    await request(app.getHttpServer())
      .post(`/mentorship/sessions/by-token/${guest.body.token}/cancel`)
      .send({ reason: 'Conflito de agenda' })
      .expect(201)
      .expect((response) => {
        expect(response.body).toMatchObject({
          status: 'canceled',
          cancelReason: 'Conflito de agenda',
        });
      });
    const cancelLogs = await dataSource.query(
      'SELECT status FROM email_logs WHERE "registrationId" = $1 AND template = $2',
      [guest.body.id, 'mentorship-cancelled'],
    );
    expect(cancelLogs).toEqual([expect.objectContaining({ status: 'sent' })]);

    const owned = await reserveGuest(20);
    await request(app.getHttpServer())
      .post(`/mentorship/sessions/${owned.body.id}/cancel`)
      .set(as('candidate'))
      .send({ reason: 'Imprevisto do mentor' })
      .expect(201);

    await request(app.getHttpServer())
      .post('/mentorship/sessions/nao-e-uuid/cancel')
      .set(as('candidate'))
      .send({ reason: 'Formato inválido' })
      .expect(400);
  });

  it('cancelamento pós-commit notifica mentorado e mentor; retry não duplica e-mails', async () => {
    const [mentor] = await dataSource.query(
      'SELECT id FROM mentor_profiles WHERE "memberId" = $1',
      [actors.candidate.sub],
    );
    await request(app.getHttpServer())
      .put('/mentorship/availability/1')
      .set(as('candidate'))
      .send([
        { startTime: '22:00', endTime: '23:00', timeZone: 'America/Sao_Paulo' },
      ])
      .expect(200);
    const slot = await request(app.getHttpServer())
      .post('/mentorship/sessions')
      .send({
        mentorId: mentor.id,
        scheduledAt: nextMondayAtTime('22:00'),
        durationMin: 60,
        menteeName: 'Participante E2E',
        menteeEmail: 'guest@e2e.invalid',
        topicTags: ['DevOps'],
        guestConsentAt: new Date().toISOString(),
      })
      .expect(201);

    await request(app.getHttpServer())
      .post(`/mentorship/sessions/by-token/${slot.body.token}/cancel`)
      .send({ reason: 'Conflito de agenda' })
      .expect(201);

    const logs = await dataSource.query(
      'SELECT template, status, "to" FROM email_logs WHERE "registrationId" = $1 AND template IN (\'mentorship-cancelled\', \'mentorship-cancelled-mentor\') ORDER BY template',
      [slot.body.id],
    );
    expect(logs).toEqual([
      expect.objectContaining({
        template: 'mentorship-cancelled',
        status: 'sent',
        to: 'guest@e2e.invalid',
      }),
      expect.objectContaining({
        template: 'mentorship-cancelled-mentor',
        status: 'sent',
        to: 'candidate@e2e.invalid',
      }),
    ]);

    // retry após o commit: conflito de estado, sem novos e-mails
    await request(app.getHttpServer())
      .post(`/mentorship/sessions/by-token/${slot.body.token}/cancel`)
      .send({ reason: 'Conflito de agenda' })
      .expect(409);
    const logsAfterRetry = await dataSource.query(
      'SELECT id FROM email_logs WHERE "registrationId" = $1 AND template IN (\'mentorship-cancelled\', \'mentorship-cancelled-mentor\')',
      [slot.body.id],
    );
    expect(logsAfterRetry).toHaveLength(2);

    const [row] = await dataSource.query(
      'SELECT status FROM mentorship_sessions WHERE id = $1',
      [slot.body.id],
    );
    expect(row.status).toBe('canceled');
  });

  it('falha de notificação não desfaz o cancelamento nem bloqueia o outro destinatário', async () => {
    const [mentor] = await dataSource.query(
      'SELECT id FROM mentor_profiles WHERE "memberId" = $1',
      [actors.candidate.sub],
    );
    await request(app.getHttpServer())
      .put('/mentorship/availability/1')
      .set(as('candidate'))
      .send([
        { startTime: '22:30', endTime: '23:30', timeZone: 'America/Sao_Paulo' },
      ])
      .expect(200);
    const slot = await request(app.getHttpServer())
      .post('/mentorship/sessions')
      .send({
        mentorId: mentor.id,
        scheduledAt: nextMondayAtTime('22:30'),
        durationMin: 60,
        menteeName: 'Participante E2E',
        menteeEmail: 'guest@e2e.invalid',
        topicTags: ['DevOps'],
        guestConsentAt: new Date().toISOString(),
      })
      .expect(201);

    // Falha só no e-mail do cancelamento (reserva já notificou antes).
    const provider = moduleFixture.get(SmtpEmailProvider);
    jest.spyOn(provider, 'send').mockRejectedValueOnce(new Error('smtp down'));

    await request(app.getHttpServer())
      .post(`/mentorship/sessions/by-token/${slot.body.token}/cancel`)
      .send({ reason: 'Conflito de agenda' })
      .expect(201);

    const [row] = await dataSource.query(
      'SELECT status FROM mentorship_sessions WHERE id = $1',
      [slot.body.id],
    );
    expect(row.status).toBe('canceled');
    const logs = await dataSource.query(
      'SELECT template, status FROM email_logs WHERE "registrationId" = $1 AND template IN (\'mentorship-cancelled\', \'mentorship-cancelled-mentor\') ORDER BY template',
      [slot.body.id],
    );
    expect(logs).toEqual([
      expect.objectContaining({ template: 'mentorship-cancelled', status: 'failed' }),
      expect.objectContaining({ template: 'mentorship-cancelled-mentor', status: 'sent' }),
    ]);
  });

  it('concorrência em cancel produz um cancelamento e um único par de e-mails', async () => {
    const [mentor] = await dataSource.query(
      'SELECT id FROM mentor_profiles WHERE "memberId" = $1',
      [actors.candidate.sub],
    );
    await request(app.getHttpServer())
      .put('/mentorship/availability/1')
      .set(as('candidate'))
      .send([
        { startTime: '21:30', endTime: '22:30', timeZone: 'America/Sao_Paulo' },
      ])
      .expect(200);
    const slot = await request(app.getHttpServer())
      .post('/mentorship/sessions')
      .send({
        mentorId: mentor.id,
        scheduledAt: nextMondayAtTime('21:30'),
        durationMin: 60,
        menteeName: 'Participante E2E',
        menteeEmail: 'guest@e2e.invalid',
        topicTags: ['DevOps'],
        guestConsentAt: new Date().toISOString(),
      })
      .expect(201);

    const [first, second] = await Promise.all([
      request(app.getHttpServer())
        .post(`/mentorship/sessions/${slot.body.id}/cancel`)
        .set(as('candidate'))
        .send({ reason: 'Conflito de agenda' }),
      request(app.getHttpServer())
        .post(`/mentorship/sessions/${slot.body.id}/cancel`)
        .set(as('candidate'))
        .send({ reason: 'Conflito de agenda' }),
    ]);
    expect(
      [first.status, second.status].sort((left, right) => left - right),
    ).toEqual([201, 409]);

    const logs = await dataSource.query(
      'SELECT id FROM email_logs WHERE "registrationId" = $1 AND template IN (\'mentorship-cancelled\', \'mentorship-cancelled-mentor\')',
      [slot.body.id],
    );
    expect(logs).toHaveLength(2);
  });

  it('mantém as regras anteriores quando o save falha após o delete', async () => {
    const rulesA = [
      { startTime: '19:00', endTime: '20:00', timeZone: 'America/Sao_Paulo' },
    ];
    const rulesB = [
      { startTime: '21:00', endTime: '22:00', timeZone: 'America/Sao_Paulo' },
    ];
    await request(app.getHttpServer())
      .put('/mentorship/availability/3')
      .set(as('candidate'))
      .send(rulesA)
      .expect(200);

    await dataSource.query(`
      CREATE OR REPLACE FUNCTION ${TRIGGER_FUNCTION}() RETURNS trigger AS $$
      BEGIN
        RAISE EXCEPTION 'falha forçada pelo e2e na inserção de disponibilidade';
      END;
      $$ LANGUAGE plpgsql
    `);
    await dataSource.query(`
      CREATE TRIGGER ${TRIGGER_NAME}
      BEFORE INSERT ON mentor_availability
      FOR EACH ROW EXECUTE FUNCTION ${TRIGGER_FUNCTION}()
    `);

    try {
      await request(app.getHttpServer())
        .put('/mentorship/availability/3')
        .set(as('candidate'))
        .send(rulesB)
        .expect(500);
    } finally {
      await dropAvailabilityTrigger();
    }

    const preserved = await request(app.getHttpServer())
      .get('/mentorship/availability/mine')
      .set(as('candidate'))
      .expect(200);
    expect(
      preserved.body.filter((rule: { weekday: number }) => rule.weekday === 3),
    ).toEqual([
      {
        weekday: 3,
        startTime: '19:00',
        endTime: '20:00',
        timeZone: 'America/Sao_Paulo',
      },
    ]);

    await request(app.getHttpServer())
      .put('/mentorship/availability/3')
      .set(as('candidate'))
      .send(rulesB)
      .expect(200);
    const replaced = await request(app.getHttpServer())
      .get('/mentorship/availability/mine')
      .set(as('candidate'))
      .expect(200);
    expect(
      replaced.body.filter((rule: { weekday: number }) => rule.weekday === 3),
    ).toEqual([
      {
        weekday: 3,
        startTime: '21:00',
        endTime: '22:00',
        timeZone: 'America/Sao_Paulo',
      },
    ]);
  });

  it('serializa substituições concorrentes sem misturar regras do mentor', async () => {
    const payloadX = [
      { startTime: '09:00', endTime: '10:00', timeZone: 'America/Sao_Paulo' },
      { startTime: '10:00', endTime: '11:00', timeZone: 'America/Sao_Paulo' },
    ];
    const payloadY = [
      { startTime: '14:00', endTime: '15:00', timeZone: 'America/Sao_Paulo' },
      { startTime: '15:00', endTime: '16:00', timeZone: 'America/Sao_Paulo' },
    ];
    const expectedX = payloadX.map((rule) => ({ weekday: 4, ...rule }));
    const expectedY = payloadY.map((rule) => ({ weekday: 4, ...rule }));

    const [first, second] = await Promise.all([
      request(app.getHttpServer())
        .put('/mentorship/availability/4')
        .set(as('candidate'))
        .send(payloadX),
      request(app.getHttpServer())
        .put('/mentorship/availability/4')
        .set(as('candidate'))
        .send(payloadY),
    ]);
    expect([first.status, second.status]).toEqual([200, 200]);

    const mine = await request(app.getHttpServer())
      .get('/mentorship/availability/mine')
      .set(as('candidate'))
      .expect(200);
    const weekday4 = mine.body.filter(
      (rule: { weekday: number }) => rule.weekday === 4,
    );
    const sorted = [...weekday4].sort(
      (a: { startTime: string }, b: { startTime: string }) =>
        a.startTime.localeCompare(b.startTime),
    );
    expect([expectedX, expectedY]).toContainEqual(sorted);
  });

  it('concorrência em complete produz uma conclusão e uma única entrada de horas', async () => {
    const [mentor] = await dataSource.query(
      'SELECT id FROM mentor_profiles WHERE "memberId" = $1',
      [actors.candidate.sub],
    );
    await request(app.getHttpServer())
      .put('/mentorship/availability/1')
      .set(as('candidate'))
      .send([
        { startTime: '21:00', endTime: '22:00', timeZone: 'America/Sao_Paulo' },
      ])
      .expect(200);
    const slot = await request(app.getHttpServer())
      .post('/mentorship/sessions')
      .send({
        mentorId: mentor.id,
        scheduledAt: nextMondayAt(21),
        durationMin: 60,
        menteeName: 'Participante E2E',
        menteeEmail: 'guest@e2e.invalid',
        topicTags: ['DevOps'],
        guestConsentAt: new Date().toISOString(),
      })
      .expect(201);

    await request(app.getHttpServer())
      .post(`/mentorship/sessions/${slot.body.id}/confirm`)
      .set(as('candidate'))
      .send({ meetLink: 'https://meet.example.test/e2e-integrity' })
      .expect(201);
    await dataSource.query(
      'UPDATE mentorship_sessions SET "scheduledAt" = $1 WHERE id = $2',
      [new Date(Date.now() - 60_000), slot.body.id],
    );

    const [first, second] = await Promise.all([
      request(app.getHttpServer())
        .post(`/mentorship/sessions/${slot.body.id}/complete`)
        .set(as('candidate')),
      request(app.getHttpServer())
        .post(`/mentorship/sessions/${slot.body.id}/complete`)
        .set(as('candidate')),
    ]);
    expect(
      [first.status, second.status].sort((left, right) => left - right),
    ).toEqual([201, 409]);
    const winner = first.status === 201 ? first : second;
    expect(winner.body).toMatchObject({ status: 'completed' });

    await request(app.getHttpServer())
      .post(`/mentorship/sessions/${slot.body.id}/complete`)
      .set(as('candidate'))
      .expect(409);

    const [sessionRow] = await dataSource.query(
      'SELECT status, "completedAt" FROM mentorship_sessions WHERE id = $1',
      [slot.body.id],
    );
    expect(sessionRow).toMatchObject({ status: 'completed' });
    expect(sessionRow.completedAt).toBeTruthy();

    const hourRows = await dataSource.query(
      'SELECT * FROM hour_ledger WHERE "memberId" = $1 AND "sourceType" = $2 AND "sourceId" = $3',
      [actors.candidate.sub, 'mentorship_session', slot.body.id],
    );
    expect(hourRows).toHaveLength(1);
    expect(hourRows[0]).toMatchObject({ status: 'pending', hours: '1.00' });
  });
});
