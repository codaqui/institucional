import { INestApplication } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { TestingModule } from '@nestjs/testing';
import request from 'supertest';
import { App } from 'supertest/types';
import { DataSource } from 'typeorm';
import {
  bootstrapE2eActors,
  closeE2eApplication,
} from './e2e-app.helper';
import type { JwtPayload } from '../src/auth/jwt.strategy';
import { MembersService } from '../src/members/members.service';
import { SmtpEmailProvider } from '../src/notifications/email.provider';

const testDatabase = process.env.DB_NAME ?? '';
if (!testDatabase.endsWith('_test')) {
  throw new Error('O E2E da conta de mentoria exige DB_NAME terminado em _test.');
}

const actors = {
  mentor: { sub: 'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee', handle: 'e2e-account-mentor', roles: ['mentor'] },
  member: { sub: 'ffffffff-ffff-4fff-8fff-ffffffffffff', handle: 'e2e-account-member', roles: ['membro'] },
  other: { sub: '99999999-9999-4999-8999-999999999991', handle: 'e2e-account-other', roles: ['membro'] },
  linked: { sub: '99999999-9999-4999-8999-999999999992', handle: 'e2e-account-linked', roles: ['membro'] },
  unverified: { sub: '99999999-9999-4999-8999-999999999993', handle: 'e2e-account-unverified', roles: ['membro'] },
} satisfies Record<string, JwtPayload>;

type ActorName = keyof typeof actors;
const actorIds = Object.values(actors).map((actor) => actor.sub);
const as = (actor: ActorName) => ({ 'x-test-actor': actor });

function nextMondayAt(time: string): string {
  const date = new Date();
  date.setUTCDate(date.getUTCDate() + ((8 - date.getUTCDay()) % 7 || 7));
  return `${date.toISOString().slice(0, 10)}T${time}`;
}

describe('Mentoria com conta e convidado — PostgreSQL real', () => {
  let app: INestApplication<App>;
  let dataSource: DataSource;
  let moduleFixture: TestingModule;
  let membersService: MembersService;
  let memberAuthorization: string;

  async function removeFixtures(database: DataSource) {
    await database.query('DELETE FROM email_logs WHERE "to" LIKE $1', ['%@e2e.invalid']);
    await database.query('DELETE FROM audit_logs WHERE "actorId" = ANY($1::uuid[])', [actorIds]);
    await database.query('DELETE FROM hour_ledger WHERE "memberId" = ANY($1::uuid[])', [actorIds]);
    await database.query('DELETE FROM mentorship_sessions WHERE "mentorId" IN (SELECT id FROM mentor_profiles WHERE "memberId" = ANY($1::uuid[]))', [actorIds]);
    await database.query('DELETE FROM mentor_availability WHERE "mentorId" IN (SELECT id FROM mentor_profiles WHERE "memberId" = ANY($1::uuid[]))', [actorIds]);
    await database.query('DELETE FROM mentor_profiles WHERE "memberId" = ANY($1::uuid[])', [actorIds]);
    await database.query('DELETE FROM member_designations WHERE "memberId" = ANY($1::uuid[]) OR "appointedById" = ANY($1::uuid[])', [actorIds]);
    await database.query('DELETE FROM members WHERE id = ANY($1::uuid[])', [actorIds]);
  }

  beforeAll(async () => {
    ({ app, dataSource, moduleFixture } = await bootstrapE2eActors(
      actors,
      'Account',
      removeFixtures,
    ));
    const provider = moduleFixture.get(SmtpEmailProvider);
    jest.spyOn(provider, 'isConfigured').mockReturnValue(true);
    jest.spyOn(provider, 'send').mockResolvedValue(undefined);
    membersService = moduleFixture.get(MembersService);
    const jwt = moduleFixture.get(JwtService);
    memberAuthorization = `Bearer ${jwt.sign({
      sub: actors.member.sub,
      githubId: 'e2e-account-member',
      handle: actors.member.handle,
      name: 'Ator Account member',
      email: 'member@e2e.invalid',
      avatarUrl: '',
      roles: actors.member.roles,
    })}`;
  });

  afterAll(async () => {
    await closeE2eApplication(app, dataSource, removeFixtures);
    jest.restoreAllMocks();
  });

  it('integra reserva, propriedade, vínculo verificado, cancelamento e avaliação', async () => {
    const [profile] = await dataSource.query(
      'INSERT INTO mentor_profiles ("memberId", areas, active, "approvedById") VALUES ($1, ARRAY[$2]::text[], true, $1) RETURNING id',
      [actors.mentor.sub, 'DevOps'],
    );
    await dataSource.query(
      `INSERT INTO member_designations ("memberId", "targetType", "targetKey", designation, status, "appointedById")
       VALUES ($1, 'program', 'mentoria', 'mentor', 'active', $1)`,
      [actors.mentor.sub],
    );
    await request(app.getHttpServer())
      .put('/mentorship/availability/1')
      .set(as('mentor'))
      .send([
        { startTime: '19:00', endTime: '20:00', timeZone: 'America/Sao_Paulo' },
        { startTime: '20:00', endTime: '21:00', timeZone: 'America/Sao_Paulo' },
        { startTime: '21:00', endTime: '22:00', timeZone: 'America/Sao_Paulo' },
      ])
      .expect(200);

    await request(app.getHttpServer())
      .get('/mentorship/capabilities')
      .set(as('mentor'))
      .expect(200, { canMentor: true });
    await request(app.getHttpServer())
      .get('/mentorship/capabilities')
      .set(as('member'))
      .expect(200, { canMentor: false });

    const base = {
      mentorId: profile.id as string,
      durationMin: 60,
      topicTags: ['DevOps'],
    };
    const memberReservation = await request(app.getHttpServer())
      .post('/mentorship/sessions')
      .set('Authorization', memberAuthorization)
      .send({
        ...base,
        scheduledAt: nextMondayAt('19:00'),
        menteeName: 'Membro E2E',
        menteeEmail: 'member@e2e.invalid',
      })
      .expect(201);
    const linkedGuest = await request(app.getHttpServer())
      .post('/mentorship/sessions')
      .send({
        ...base,
        scheduledAt: nextMondayAt('20:00'),
        menteeName: 'Convidado Vinculado',
        menteeEmail: 'linked-guest@e2e.invalid',
        guestConsentAt: new Date().toISOString(),
        turnstileToken: 'e2e-turnstile',
      })
      .expect(201);
    const unverifiedGuest = await request(app.getHttpServer())
      .post('/mentorship/sessions')
      .send({
        ...base,
        scheduledAt: nextMondayAt('21:00'),
        menteeName: 'Convidado Sem Vínculo',
        menteeEmail: 'display-only@e2e.invalid',
        guestConsentAt: new Date().toISOString(),
        turnstileToken: 'e2e-turnstile',
      })
      .expect(201);

    const upcoming = await request(app.getHttpServer())
      .get('/mentorship/sessions/mine?period=upcoming&page=1&limit=10')
      .set(as('member'))
      .expect(200);
    expect(upcoming.body).toMatchObject({ total: 1, page: 1, totalPages: 1, limit: 10 });
    expect(upcoming.body.data).toEqual([
      expect.objectContaining({
        id: memberReservation.body.id,
        mentor: { name: 'Ator Account mentor', handle: 'e2e-account-mentor', avatarUrl: '' },
        status: 'requested',
      }),
    ]);
    expect(JSON.stringify(upcoming.body)).not.toContain('member@e2e.invalid');
    expect(JSON.stringify(upcoming.body)).not.toContain(memberReservation.body.token);

    await request(app.getHttpServer())
      .get(`/mentorship/sessions/mine/${memberReservation.body.id}`)
      .set(as('member'))
      .expect(200)
      .expect((response) => {
        expect(response.body).toMatchObject({ id: memberReservation.body.id, status: 'requested' });
        expect(response.body).not.toHaveProperty('token');
        expect(response.body).not.toHaveProperty('menteeEmail');
        expect(response.body).not.toHaveProperty('menteeMemberId');
      });
    await request(app.getHttpServer())
      .get(`/mentorship/sessions/mine/${memberReservation.body.id}`)
      .set(as('other'))
      .expect(404);
    await request(app.getHttpServer())
      .post(`/mentorship/sessions/mine/${memberReservation.body.id}/cancel`)
      .set(as('other'))
      .send({ reason: 'Tentativa indevida' })
      .expect(404);
    const untouched = await dataSource.query(
      'SELECT status FROM mentorship_sessions WHERE id = $1',
      [memberReservation.body.id],
    );
    expect(untouched[0].status).toBe('requested');

    await request(app.getHttpServer())
      .post(`/mentorship/sessions/mine/${memberReservation.body.id}/cancel`)
      .set(as('member'))
      .send({ reason: 'Conflito de agenda' })
      .expect(201)
      .expect((response) => {
        expect(response.body).toMatchObject({ status: 'canceled', cancelReason: 'Conflito de agenda' });
        expect(response.body).not.toHaveProperty('token');
      });
    const history = await request(app.getHttpServer())
      .get('/mentorship/sessions/mine?period=history&page=1&limit=10')
      .set(as('member'))
      .expect(200);
    expect(history.body.data).toEqual([
      expect.objectContaining({ id: memberReservation.body.id, status: 'canceled' }),
    ]);

    await membersService.upsertByGithub({
      githubId: 'e2e-account-linked',
      githubHandle: actors.linked.handle,
      name: 'Ator Account linked',
      email: 'linked-display@e2e.invalid',
      avatarUrl: '',
      secondaryEmails: ['linked-guest@e2e.invalid'],
    });
    const linkedUpcoming = await request(app.getHttpServer())
      .get('/mentorship/sessions/mine?period=upcoming&page=1&limit=10')
      .set(as('linked'))
      .expect(200);
    expect(linkedUpcoming.body.data).toEqual([
      expect.objectContaining({ id: linkedGuest.body.id, status: 'requested' }),
    ]);

    await request(app.getHttpServer())
      .post(`/mentorship/sessions/${linkedGuest.body.id}/confirm`)
      .set(as('mentor'))
      .send({ meetLink: 'https://meet.example.test/account-e2e' })
      .expect(201);
    await dataSource.query(
      'UPDATE mentorship_sessions SET "scheduledAt" = $1 WHERE id = $2',
      [new Date(Date.now() - 60_000), linkedGuest.body.id],
    );
    await request(app.getHttpServer())
      .post(`/mentorship/sessions/${linkedGuest.body.id}/complete`)
      .set(as('mentor'))
      .expect(201);
    await request(app.getHttpServer())
      .post(`/mentorship/sessions/mine/${linkedGuest.body.id}/rating`)
      .set(as('linked'))
      .send({ rating: 5, feedback: 'Sessão sintética excelente.' })
      .expect(201)
      .expect((response) => {
        expect(response.body).toMatchObject({ rating: 5, feedback: 'Sessão sintética excelente.' });
        expect(response.body).not.toHaveProperty('token');
        expect(response.body).not.toHaveProperty('menteeEmail');
      });

    await membersService.upsertByGithub({
      githubId: 'e2e-account-unverified',
      githubHandle: actors.unverified.handle,
      name: 'Ator Account unverified',
      email: 'display-only@e2e.invalid',
      avatarUrl: '',
      secondaryEmails: ['another-verified@e2e.invalid'],
    });
    const unverifiedList = await request(app.getHttpServer())
      .get('/mentorship/sessions/mine?period=upcoming&page=1&limit=10')
      .set(as('unverified'))
      .expect(200);
    expect(unverifiedList.body.data).toEqual([]);
    await request(app.getHttpServer())
      .get(`/mentorship/sessions/mine/${unverifiedGuest.body.id}`)
      .set(as('unverified'))
      .expect(404);

    const publicSnapshot = await request(app.getHttpServer())
      .get('/mentorship/public')
      .expect(200);
    expect(publicSnapshot.body).not.toHaveProperty('sessions');
    const serializedSnapshot = JSON.stringify(publicSnapshot.body);
    expect(serializedSnapshot).not.toContain('member@e2e.invalid');
    expect(serializedSnapshot).not.toContain('linked-guest@e2e.invalid');
    expect(serializedSnapshot).not.toContain('display-only@e2e.invalid');
    expect(serializedSnapshot).not.toContain(memberReservation.body.token);
    expect(serializedSnapshot).not.toContain(linkedGuest.body.token);
  });
});

jest.setTimeout(60_000);
