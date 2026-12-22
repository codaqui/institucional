import { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { App } from 'supertest/types';
import { DataSource } from 'typeorm';
import { createE2eApplication } from './e2e-app.helper';
import type { JwtPayload } from '../src/auth/jwt.strategy';
import { Migration063UniversityActivityLinks1796700000000 } from '../src/migrations/1796700000000-Migration063_UniversityActivityLinks';

const testDatabase = process.env.DB_NAME ?? '';
if (!testDatabase.endsWith('_test')) {
  throw new Error('O E2E do Universitário exige DB_NAME terminado em _test.');
}

const EVENT_SLUG = 'e2e-university-event';
const ACTIVITY_EVENT_ALIAS_SLUG = 'e2e-university-activity-alias';
const ACTIVITY_EVENT_NO_COMMUNITY_SLUG = 'e2e-university-activity-no-community';
const ACTIVITY_EVENT_LEGACY_CREATOR_SLUG = 'e2e-university-activity-legacy-creator';
const ACTIVITY_EVENT_DRAFT_SLUG = 'e2e-university-activity-draft';
const ACTIVITY_EVENT_CANCELED_SLUG = 'e2e-university-activity-canceled';
const ALL_EVENT_SLUGS = [
  EVENT_SLUG,
  ACTIVITY_EVENT_ALIAS_SLUG,
  ACTIVITY_EVENT_NO_COMMUNITY_SLUG,
  ACTIVITY_EVENT_LEGACY_CREATOR_SLUG,
  ACTIVITY_EVENT_DRAFT_SLUG,
  ACTIVITY_EVENT_CANCELED_SLUG,
];
const SYNTHETIC_COMMUNITY_SLUG = 'e2e-activity-community';
const CAMPOSTECH_SLUG = 'campostechpg';
const CITY_NAME = 'Cidade E2E Universitário';
const PATCH_CITY_NAME = 'Cidade E2E Universitário Patches';
const ACTIVITY_CITY_NAME = 'Cidade E2E Universitário Atividades';
const FORBIDDEN_PUBLIC_FIELDS = [
  'createdById',
  'registeredById',
  'contactEmail',
  'applicationNotes',
  'applications',
];

function expectNoPrivateFields(value: unknown, path = 'body') {
  if (Array.isArray(value)) {
    value.forEach((item, index) => expectNoPrivateFields(item, `${path}[${index}]`));
    return;
  }
  if (value === null || typeof value !== 'object') return;
  for (const field of FORBIDDEN_PUBLIC_FIELDS) {
    expect(Object.hasOwn(value, field) ? `${path}.${field}` : null).toBeNull();
  }
  for (const [key, nested] of Object.entries(value)) {
    expectNoPrivateFields(nested, `${path}.${key}`);
  }
}
const actors = {
  manager: { sub: '11111111-1111-4111-8111-111111111111', handle: 'e2e-university-manager', roles: ['membro'] },
  admin: { sub: '22222222-2222-4222-8222-222222222222', handle: 'e2e-university-admin', roles: ['admin'] },
  ambassador: { sub: '33333333-3333-4333-8333-333333333333', handle: 'e2e-university-ambassador', roles: ['membro'] },
  participant: { sub: '44444444-4444-4444-8444-444444444444', handle: 'e2e-university-participant', roles: ['membro'] },
} satisfies Record<string, JwtPayload>;

type ActorName = keyof typeof actors;
const actorIds = Object.values(actors).map((actor) => actor.sub);
const as = (actor: ActorName) => ({ 'x-test-actor': actor });

describe('Codaqui Universitário — PostgreSQL real', () => {
  let app: INestApplication<App>;
  let dataSource: DataSource;
  let createdCampostechCommunity = false;

  async function removeFixtures() {
    const communitySlugsToRemove = createdCampostechCommunity
      ? [SYNTHETIC_COMMUNITY_SLUG, CAMPOSTECH_SLUG]
      : [SYNTHETIC_COMMUNITY_SLUG];
    await dataSource.query('DELETE FROM email_logs WHERE "to" LIKE $1', ['%@e2e.invalid']);
    await dataSource.query('DELETE FROM audit_logs WHERE "actorId" = ANY($1::uuid[])', [actorIds]);
    await dataSource.query('DELETE FROM hour_ledger WHERE "memberId" = ANY($1::uuid[])', [actorIds]);
    const [{ exists: hasActivityLinks }] = await dataSource.query(
      `SELECT to_regclass('public.university_activity_links') IS NOT NULL AS exists`,
    );
    if (hasActivityLinks) {
      await dataSource.query(
        `DELETE FROM university_activity_links
         WHERE "institutionId" IN (SELECT id FROM entities WHERE "registeredById" = ANY($1::uuid[]))
            OR "createdById" = ANY($1::uuid[])
            OR "communityId" IN (SELECT id FROM communities WHERE slug = ANY($2::text[]))
            OR "eventId" IN (SELECT id::text FROM managed_events WHERE slug = ANY($3::text[]))`,
        [actorIds, communitySlugsToRemove, ALL_EVENT_SLUGS],
      );
    }
    await dataSource.query('DELETE FROM event_registrations WHERE "eventId" IN (SELECT id FROM managed_events WHERE slug = ANY($1::text[]))', [ALL_EVENT_SLUGS]);
    await dataSource.query('DELETE FROM event_orders WHERE "eventId" IN (SELECT id FROM managed_events WHERE slug = ANY($1::text[]))', [ALL_EVENT_SLUGS]);
    await dataSource.query('DELETE FROM event_staff WHERE "eventId" IN (SELECT id FROM managed_events WHERE slug = ANY($1::text[]))', [ALL_EVENT_SLUGS]);
    await dataSource.query('DELETE FROM ticket_types WHERE "eventId" IN (SELECT id FROM managed_events WHERE slug = ANY($1::text[]))', [ALL_EVENT_SLUGS]);
    await dataSource.query('DELETE FROM managed_events WHERE slug = ANY($1::text[])', [ALL_EVENT_SLUGS]);
    await dataSource.query('DELETE FROM communities WHERE slug = ANY($1::text[])', [communitySlugsToRemove]);
    createdCampostechCommunity = false;
    await dataSource.query('DELETE FROM member_designations WHERE "memberId" = ANY($1::uuid[]) OR "appointedById" = ANY($1::uuid[])', [actorIds]);
    await dataSource.query('DELETE FROM entities WHERE "registeredById" = ANY($1::uuid[])', [actorIds]);
    await dataSource.query('DELETE FROM cities WHERE name = ANY($1::text[]) AND uf = $2', [[CITY_NAME, PATCH_CITY_NAME, ACTIVITY_CITY_NAME], 'PR']);
    await dataSource.query('DELETE FROM members WHERE id = ANY($1::uuid[])', [actorIds]);
  }

  beforeAll(async () => {
    ({ app, dataSource } = await createE2eApplication(actors));
    await removeFixtures();

    await dataSource.getRepository('members').save(Object.entries(actors).map(([key, actor]) => ({
      id: actor.sub,
      githubId: `e2e-university-${key}`,
      githubHandle: actor.handle,
      name: `Ator Universitário ${key}`,
      email: `${key}@e2e.invalid`,
      roles: actor.roles,
    })));
    await dataSource.getRepository('member_designations').save({
      memberId: actors.manager.sub,
      targetType: 'program',
      targetId: null,
      targetKey: 'universitario',
      designation: 'manager',
      status: 'active',
      appointedById: actors.admin.sub,
      confirmedById: actors.admin.sub,
      confirmedAt: new Date('2026-11-09T12:00:00.000Z'),
    });
  });

  afterAll(async () => {
    await removeFixtures();
    if (app) await app.close();
  });

  it('executa gestor, IES, posse, evento, inscrição, check-in, certificado e horas exactly-once', async () => {
    const cityResponse = await request(app.getHttpServer())
      .post('/universities/cities')
      .set(as('manager'))
      .send({ name: CITY_NAME, uf: 'pr' })
      .expect(201);
    const cityId = cityResponse.body.id as string;

    const institutionResponse = await request(app.getHttpServer())
      .post('/universities/institutions')
      .set(as('manager'))
      .send({ name: 'IES E2E Universitário', slug: 'e2e-ies', cityId })
      .expect(201);
    const institutionId = institutionResponse.body.id as string;
    expect(institutionResponse.body).toMatchObject({ type: 'instituicao_ensino', cityId });

    const applicationResponse = await request(app.getHttpServer())
      .post(`/universities/institutions/${institutionId}/ambassador-applications`)
      .set(as('ambassador'))
      .send({ applicationNotes: 'Motivação sintética para representar a IES.' })
      .expect(201);
    const applicationId = applicationResponse.body.id as string;
    expect(applicationResponse.body).toMatchObject({ status: 'pending', targetType: 'ies', targetId: institutionId });

    await request(app.getHttpServer())
      .post(`/universities/ambassador-applications/${applicationId}/confirm`)
      .set(as('manager'))
      .send({})
      .expect(403);
    await request(app.getHttpServer())
      .post(`/universities/ambassador-applications/${applicationId}/confirm`)
      .set(as('admin'))
      .send({})
      .expect(201)
      .expect((response) => {
        expect(response.body).toMatchObject({ status: 'active', confirmedById: actors.admin.sub });
      });

    const eventResponse = await request(app.getHttpServer())
      .post('/events')
      .set(as('ambassador'))
      .send({
        slug: EVENT_SLUG,
        title: 'Evento E2E Universitário',
        summary: 'Jornada sintética completa do programa.',
        location: 'Auditório da IES E2E',
        startAt: '2027-01-20T18:00:00.000Z',
        endAt: '2027-01-20T20:00:00.000Z',
        communityProjectKey: 'codaqui',
        institutionId,
      })
      .expect((response) => {
        if (response.status !== 201) throw new Error(JSON.stringify(response.body));
      })
      .expect(201);
    const eventId = eventResponse.body.id as string;
    expect(eventResponse.body).toMatchObject({ institutionId, status: 'draft' });

    const ticketResponse = await request(app.getHttpServer())
      .post(`/events/${eventId}/ticket-types`)
      .set(as('admin'))
      .send({ name: 'Gratuito', kind: 'free', priceCents: 0, quantityTotal: 10 })
      .expect(201);
    const ticketTypeId = ticketResponse.body.id as string;
    await request(app.getHttpServer())
      .post(`/events/${eventId}/publish`)
      .set(as('admin'))
      .expect(201);

    await request(app.getHttpServer())
      .get('/universities/public')
      .expect(200)
      .expect((response) => {
        const institution = response.body.institutions.find((item: { id: string }) => item.id === institutionId);
        expect(institution.ambassador).toMatchObject({ githubHandle: actors.ambassador.handle });
        expect(institution).not.toHaveProperty('applicationNotes');
        expect(response.body.events).toEqual(expect.arrayContaining([
          expect.objectContaining({ id: eventId, institutionId }),
        ]));
      });

    const registrationResponse = await request(app.getHttpServer())
      .post(`/events/${eventId}/register`)
      .set(as('participant'))
      .send({ ticketTypeId })
      .expect(201);
    const registrationId = registrationResponse.body.id as string;
    const checkinToken = registrationResponse.body.checkinToken as string;

    await request(app.getHttpServer())
      .post(`/events/${eventId}/checkin`)
      .set(as('admin'))
      .send({ token: checkinToken })
      .expect(201)
      .expect((response) => {
        expect(response.body.status).toBe('checked_in');
      });
    await request(app.getHttpServer())
      .post(`/events/${eventId}/checkin`)
      .set(as('admin'))
      .send({ token: checkinToken })
      .expect(201)
      .expect((response) => {
        expect(response.body.status).toBe('already_checked_in');
      });

    const certificateResponse = await request(app.getHttpServer())
      .get(`/events/registrations/${registrationId}/certificate`)
      .set(as('participant'))
      .expect(200);
    expect(certificateResponse.body).toMatchObject({
      eventTitle: 'Evento E2E Universitário',
      workloadMinutes: 120,
      verificationCode: `CRT-${checkinToken.slice(0, 12)}`,
    });
    expect(certificateResponse.body.checkedInAt).not.toBeNull();

    const hourRows = await dataSource.query(
      'SELECT id, hours FROM hour_ledger WHERE "memberId" = $1 AND "sourceType" = $2',
      [actors.participant.sub, 'event_checkin'],
    );
    expect(hourRows).toHaveLength(1);
    expect(Number(hourRows[0].hours)).toBe(2);
  });

  it('protege o CRUD genérico e reabre IES inativa sem trocar sua cidade histórica', async () => {
    await request(app.getHttpServer())
      .post('/entities')
      .set(as('admin'))
      .send({ name: 'IES E2E pelo genérico', type: 'instituicao_ensino' })
      .expect(400)
      .expect((response) => {
        expect(response.body.message).toContain('/admin/universitario');
      });

    const genericResponse = await request(app.getHttpServer())
      .post('/entities')
      .set(as('admin'))
      .send({ name: 'Entidade E2E Patches', slug: 'e2e-generic-patches', type: 'ong' })
      .expect(201);
    const genericId = genericResponse.body.id as string;

    await request(app.getHttpServer())
      .patch(`/entities/${genericId}`)
      .set(as('admin'))
      .send({ type: 'instituicao_ensino' })
      .expect(400);

    const cityResponse = await request(app.getHttpServer())
      .post('/universities/cities')
      .set(as('manager'))
      .send({ name: PATCH_CITY_NAME, uf: 'PR' })
      .expect(201);
    const cityId = cityResponse.body.id as string;
    const institutionResponse = await request(app.getHttpServer())
      .post('/universities/institutions')
      .set(as('manager'))
      .send({
        name: 'IES E2E Patches',
        slug: 'e2e-ies-patches',
        cityId,
        contactEmail: 'patches@e2e.invalid',
      })
      .expect(201);
    const institutionId = institutionResponse.body.id as string;

    await request(app.getHttpServer())
      .patch(`/entities/${institutionId}`)
      .set(as('admin'))
      .send({ type: 'ong' })
      .expect(400);
    await request(app.getHttpServer())
      .patch(`/universities/institutions/${genericId}`)
      .set(as('manager'))
      .send({ name: 'Não deve atualizar' })
      .expect(404);

    await request(app.getHttpServer())
      .patch(`/universities/cities/${cityId}`)
      .set(as('manager'))
      .send({ isActive: false })
      .expect(200);
    await request(app.getHttpServer())
      .post('/universities/institutions')
      .set(as('manager'))
      .send({ name: 'IES E2E cidade inativa', cityId })
      .expect(404);
    await request(app.getHttpServer())
      .patch(`/universities/institutions/${institutionId}`)
      .set(as('manager'))
      .send({ cityId, isActive: false })
      .expect(200);

    await request(app.getHttpServer())
      .get('/universities/manage')
      .set(as('manager'))
      .expect(200)
      .expect((response) => {
        expect(response.body.cities).toEqual(expect.arrayContaining([
          expect.objectContaining({ id: cityId, isActive: false }),
        ]));
        expect(response.body.institutions).toEqual(expect.arrayContaining([
          expect.objectContaining({
            id: institutionId,
            cityId,
            contactEmail: 'patches@e2e.invalid',
            isActive: false,
          }),
        ]));
      });
    await request(app.getHttpServer())
      .get('/universities/public')
      .expect(200)
      .expect((response) => {
        expect(response.body.cities).not.toEqual(expect.arrayContaining([
          expect.objectContaining({ id: cityId }),
        ]));
        expect(response.body.institutions).not.toEqual(expect.arrayContaining([
          expect.objectContaining({ id: institutionId }),
        ]));
      });

    await request(app.getHttpServer())
      .patch(`/universities/institutions/${institutionId}`)
      .set(as('manager'))
      .send({ cityId, isActive: true })
      .expect(200)
      .expect((response) => {
        expect(response.body).toMatchObject({ id: institutionId, cityId, isActive: true });
      });
  });

  it('cobre Migration 063, opções, CRUD de activity-links, projeção pública e auditoria', async () => {
    const cityResponse = await request(app.getHttpServer())
      .post('/universities/cities')
      .set(as('manager'))
      .send({ name: ACTIVITY_CITY_NAME, uf: 'PR' })
      .expect(201);
    const cityId = cityResponse.body.id as string;

    const institutionResponse = await request(app.getHttpServer())
      .post('/universities/institutions')
      .set(as('manager'))
      .send({ name: 'IES E2E Atividades', slug: 'e2e-ies-activities', cityId })
      .expect(201);
    const institutionId = institutionResponse.body.id as string;

    const [existingCampostech] = await dataSource.query(
      'SELECT id FROM communities WHERE slug = $1',
      [CAMPOSTECH_SLUG],
    );
    let campostechId: string;
    if (existingCampostech) {
      campostechId = existingCampostech.id as string;
    } else {
      const [insertedCampostech] = await dataSource.query(
        `INSERT INTO communities (slug, name, description, emoji, "logoUrl", level, status, "sealStatus", "siteEnabled")
         VALUES ($1, 'Campos Tech PG E2E', 'Fixture E2E para alias campostech.', '💻', 'https://codaqui.dev/logo.png', 'parceira', 'active', 'none', false)
         RETURNING id`,
        [CAMPOSTECH_SLUG],
      );
      createdCampostechCommunity = true;
      campostechId = insertedCampostech.id as string;
    }

    const [syntheticCommunity] = await dataSource.query(
      `INSERT INTO communities (slug, name, description, emoji, "logoUrl", level, status, "sealStatus", "siteEnabled")
       VALUES ($1, 'Comunidade Atividades E2E', 'Comunidade sintética de teste.', '🚀', 'https://codaqui.dev/logo.png', 'parceira', 'active', 'none', false)
       RETURNING id`,
      [SYNTHETIC_COMMUNITY_SLUG],
    );
    const syntheticCommunityId = syntheticCommunity.id as string;

    const migration = new Migration063UniversityActivityLinks1796700000000();
    const queryRunner = dataSource.createQueryRunner();
    let aliasEventId = '';
    let noCommunityEventId = '';
    let legacyCreatorEventId = '';
    try {
      await migration.down(queryRunner);
      const [{ exists: droppedTable }] = await dataSource.query(
        `SELECT to_regclass('public.university_activity_links') IS NOT NULL AS exists`,
      );
      expect(droppedTable).toBe(false);

      const [aliasEvent] = await dataSource.query(
        `INSERT INTO managed_events (slug, title, summary, location, "startAt", "communityProjectKey", status, "institutionId", "createdByMemberId")
         VALUES ($1, 'Evento Alias E2E', 'Resumo alias.', 'Auditório Alias', '2027-02-01T18:00:00.000Z', 'campostech', 'published', $2, $3)
         RETURNING id`,
        [ACTIVITY_EVENT_ALIAS_SLUG, institutionId, actors.manager.sub],
      );
      aliasEventId = aliasEvent.id as string;

      const [noCommunityEvent] = await dataSource.query(
        `INSERT INTO managed_events (slug, title, summary, location, "startAt", "communityProjectKey", status, "institutionId", "createdByMemberId")
         VALUES ($1, 'Evento Sem Comunidade E2E', 'Resumo sem comunidade.', 'Sala 1', '2027-02-02T18:00:00.000Z', 'tesouro-geral', 'published', $2, $3)
         RETURNING id`,
        [ACTIVITY_EVENT_NO_COMMUNITY_SLUG, institutionId, actors.manager.sub],
      );
      noCommunityEventId = noCommunityEvent.id as string;

      const [legacyCreatorEvent] = await dataSource.query(
        `INSERT INTO managed_events (slug, title, summary, location, "startAt", "communityProjectKey", status, "institutionId", "createdByMemberId")
         VALUES ($1, 'Evento Legado E2E', 'Resumo legado.', 'Sala 2', '2027-02-03T18:00:00.000Z', 'campostech', 'completed', $2, 'legacy-non-uuid')
         RETURNING id`,
        [ACTIVITY_EVENT_LEGACY_CREATOR_SLUG, institutionId],
      );
      legacyCreatorEventId = legacyCreatorEvent.id as string;

      await migration.up(queryRunner);

      const backfilledRows = await dataSource.query(
        `SELECT "eventId", "communityId", "sourceKey", "relationType", "createdById"
         FROM university_activity_links
         WHERE "institutionId" = $1`,
        [institutionId],
      );
      expect(backfilledRows).toHaveLength(3);
      expect(backfilledRows).toEqual(expect.arrayContaining([
        {
          eventId: aliasEventId,
          communityId: campostechId,
          sourceKey: 'internal:codaqui',
          relationType: 'partner',
          createdById: actors.manager.sub,
        },
        {
          eventId: noCommunityEventId,
          communityId: null,
          sourceKey: 'internal:codaqui',
          relationType: 'partner',
          createdById: actors.manager.sub,
        },
        {
          eventId: legacyCreatorEventId,
          communityId: campostechId,
          sourceKey: 'internal:codaqui',
          relationType: 'partner',
          createdById: null,
        },
      ]));

      // Reaplicação após rollback preserva exatamente os mesmos registros
      await migration.down(queryRunner);
      await migration.up(queryRunner);
      const reappliedRows = await dataSource.query(
        `SELECT "eventId", "communityId", "sourceKey", "relationType", "createdById"
         FROM university_activity_links
         WHERE "institutionId" = $1`,
        [institutionId],
      );
      expect(reappliedRows).toHaveLength(3);

      // Constraint única + ON CONFLICT DO NOTHING evita duplicidade no backfill
      await dataSource.query(
        `INSERT INTO university_activity_links ("institutionId", "communityId", "sourceKey", "eventId", "relationType", "createdById")
         VALUES ($1, $2, 'internal:codaqui', $3, 'partner', $4)
         ON CONFLICT ("institutionId", "sourceKey", "eventId", "relationType") DO NOTHING`,
        [institutionId, campostechId, aliasEventId, actors.manager.sub],
      );
      const [{ total: aliasPartnerCount }] = await dataSource.query(
        `SELECT COUNT(*)::int AS total
         FROM university_activity_links
         WHERE "institutionId" = $1 AND "sourceKey" = 'internal:codaqui' AND "eventId" = $2 AND "relationType" = 'partner'`,
        [institutionId, aliasEventId],
      );
      expect(aliasPartnerCount).toBe(1);
    } finally {
      const [{ exists: hasTable }] = await dataSource.query(
        `SELECT to_regclass('public.university_activity_links') IS NOT NULL AS exists`,
      );
      if (!hasTable) {
        await migration.up(queryRunner);
      }
      await queryRunner.release();
    }

    const [draftEvent] = await dataSource.query(
      `INSERT INTO managed_events (slug, title, summary, location, "startAt", "communityProjectKey", status, "institutionId", "createdByMemberId")
       VALUES ($1, 'Evento Rascunho E2E', 'Resumo draft.', 'Sala Draft', '2027-02-04T18:00:00.000Z', 'codaqui', 'draft', $2, $3)
       RETURNING id`,
      [ACTIVITY_EVENT_DRAFT_SLUG, institutionId, actors.manager.sub],
    );
    const draftEventId = draftEvent.id as string;

    const [canceledEvent] = await dataSource.query(
      `INSERT INTO managed_events (slug, title, summary, location, "startAt", "communityProjectKey", status, "institutionId", "createdByMemberId")
       VALUES ($1, 'Evento Cancelado E2E', 'Resumo cancelado.', 'Sala Cancelada', '2027-02-05T18:00:00.000Z', 'codaqui', 'canceled', $2, $3)
       RETURNING id`,
      [ACTIVITY_EVENT_CANCELED_SLUG, institutionId, actors.manager.sub],
    );
    const canceledEventId = canceledEvent.id as string;

    // 2. GET /universities/activity-options
    await request(app.getHttpServer())
      .get('/universities/activity-options')
      .set(as('participant'))
      .expect(403);

    const optionsResponse = await request(app.getHttpServer())
      .get('/universities/activity-options')
      .set(as('manager'))
      .expect(200);
    expect(optionsResponse.body.communities).toEqual(expect.arrayContaining([
      expect.objectContaining({ id: syntheticCommunityId, slug: SYNTHETIC_COMMUNITY_SLUG }),
    ]));
    expect(optionsResponse.body.internalEvents).toEqual(expect.arrayContaining([
      expect.objectContaining({ id: aliasEventId }),
      expect.objectContaining({ id: draftEventId }),
    ]));
    expect(optionsResponse.body.internalEvents).not.toEqual(expect.arrayContaining([
      expect.objectContaining({ id: canceledEventId }),
    ]));

    // 3. POST /universities/activity-links
    await request(app.getHttpServer())
      .post('/universities/activity-links')
      .set(as('participant'))
      .send({
        institutionId,
        communityId: syntheticCommunityId,
        sourceKey: 'meetup:devparana',
        eventId: 'e2e-ext-1',
        relationType: 'partner',
      })
      .expect(403);

    const externalPartnerResponse = await request(app.getHttpServer())
      .post('/universities/activity-links')
      .set(as('manager'))
      .send({
        institutionId,
        communityId: syntheticCommunityId,
        sourceKey: 'meetup:devparana',
        eventId: 'e2e-ext-1',
        relationType: 'partner',
      })
      .expect(201);
    const externalPartnerLinkId = externalPartnerResponse.body.id as string;

    // Duplicidade -> 409
    await request(app.getHttpServer())
      .post('/universities/activity-links')
      .set(as('manager'))
      .send({
        institutionId,
        communityId: syntheticCommunityId,
        sourceKey: 'meetup:devparana',
        eventId: 'e2e-ext-1',
        relationType: 'partner',
      })
      .expect(409);

    // Segunda relação (host) no mesmo evento externo -> 201
    const externalHostResponse = await request(app.getHttpServer())
      .post('/universities/activity-links')
      .set(as('manager'))
      .send({
        institutionId,
        communityId: syntheticCommunityId,
        sourceKey: 'meetup:devparana',
        eventId: 'e2e-ext-1',
        relationType: 'host',
      })
      .expect(201);
    const externalHostLinkId = externalHostResponse.body.id as string;

    // Vínculo interno (segunda relação host no aliasEvent) -> 201
    const internalHostResponse = await request(app.getHttpServer())
      .post('/universities/activity-links')
      .set(as('manager'))
      .send({
        institutionId,
        communityId: syntheticCommunityId,
        sourceKey: 'internal:codaqui',
        eventId: aliasEventId,
        relationType: 'host',
      })
      .expect(201);
    const internalHostLinkId = internalHostResponse.body.id as string;

    // Duplicidade com UUID interno em maiúsculas -> 409
    await request(app.getHttpServer())
      .post('/universities/activity-links')
      .set(as('manager'))
      .send({
        institutionId,
        communityId: syntheticCommunityId,
        sourceKey: 'internal:codaqui',
        eventId: aliasEventId.toUpperCase(),
        relationType: 'host',
      })
      .expect(409);

    // GET /universities/activity-links?institutionId=... -> 200 para gestor, 403 para participante
    await request(app.getHttpServer())
      .get(`/universities/activity-links?institutionId=${institutionId}`)
      .set(as('participant'))
      .expect(403);

    const listResponse = await request(app.getHttpServer())
      .get(`/universities/activity-links?institutionId=${institutionId}`)
      .set(as('manager'))
      .expect(200);
    expect(listResponse.body.data).toEqual(expect.arrayContaining([
      expect.objectContaining({ id: externalPartnerLinkId, institutionId }),
      expect.objectContaining({ id: internalHostLinkId, institutionId, eventId: aliasEventId.toLowerCase() }),
    ]));

    // Vínculo em draft permitido no admin, mas omitido no público
    const draftLinkResponse = await request(app.getHttpServer())
      .post('/universities/activity-links')
      .set(as('manager'))
      .send({
        institutionId,
        communityId: syntheticCommunityId,
        sourceKey: 'internal:codaqui',
        eventId: draftEventId,
        relationType: 'partner',
      })
      .expect(201);
    const draftLinkId = draftLinkResponse.body.id as string;

    // Evento interno canceled -> 400
    await request(app.getHttpServer())
      .post('/universities/activity-links')
      .set(as('manager'))
      .send({
        institutionId,
        communityId: syntheticCommunityId,
        sourceKey: 'internal:codaqui',
        eventId: canceledEventId,
        relationType: 'partner',
      })
      .expect(400);

    // 4. GET /universities/public
    const publicResponse = await request(app.getHttpServer())
      .get('/universities/public')
      .expect(200);
    expectNoPrivateFields(publicResponse.body);

    const publicActivityLinks = publicResponse.body.activityLinks as Array<{
      id: string;
      institutionId: string;
      sourceKey: string;
      eventId: string;
      relationType: string;
      community: { slug: string; name: string } | null;
      event?: { id: string; status: string };
    }>;
    expect(publicActivityLinks).toEqual(expect.arrayContaining([
      expect.objectContaining({
        id: externalPartnerLinkId,
        institutionId,
        sourceKey: 'meetup:devparana',
        eventId: 'e2e-ext-1',
        relationType: 'partner',
        community: { slug: SYNTHETIC_COMMUNITY_SLUG, name: 'Comunidade Atividades E2E' },
      }),
      expect.objectContaining({
        id: externalHostLinkId,
        institutionId,
        sourceKey: 'meetup:devparana',
        eventId: 'e2e-ext-1',
        relationType: 'host',
      }),
      expect.objectContaining({
        id: internalHostLinkId,
        institutionId,
        sourceKey: 'internal:codaqui',
        eventId: aliasEventId,
        relationType: 'host',
        event: expect.objectContaining({ id: aliasEventId, status: 'published' }),
      }),
    ]));
    expect(publicActivityLinks.find((link) => link.id === draftLinkId)).toBeUndefined();
    expect(publicActivityLinks.filter((link) => link.eventId === canceledEventId)).toHaveLength(0);

    const publicEvents = publicResponse.body.events as Array<{
      id: string;
      institutionId: string;
      community: { slug: string; name: string } | null;
    }>;
    expect(publicEvents.filter((event) => event.id === aliasEventId)).toHaveLength(1);
    expect(publicEvents.find((event) => event.id === noCommunityEventId)?.community).toBeNull();
    expect(publicEvents.find((event) => event.id === legacyCreatorEventId)).toBeDefined();
    expect(publicEvents.find((event) => event.id === draftEventId)).toBeUndefined();
    expect(publicEvents.find((event) => event.id === canceledEventId)).toBeUndefined();

    // 5. DELETE /universities/activity-links/:id e auditoria
    await request(app.getHttpServer())
      .delete(`/universities/activity-links/${externalHostLinkId}`)
      .set(as('participant'))
      .expect(403);

    await request(app.getHttpServer())
      .delete(`/universities/activity-links/${externalHostLinkId}`)
      .set(as('manager'))
      .expect(204);

    const publicAfterDelete = await request(app.getHttpServer())
      .get('/universities/public')
      .expect(200);
    expect(
      (publicAfterDelete.body.activityLinks as Array<{ id: string }>)
        .find((link) => link.id === externalHostLinkId),
    ).toBeUndefined();

    const auditRows = await dataSource.query(
      `SELECT action, "actorId", "targetId"
       FROM audit_logs
       WHERE "targetId" = $1 AND "actorId" = $2
       ORDER BY "createdAt" ASC`,
      [externalHostLinkId, actors.manager.sub],
    );
    expect(auditRows).toEqual(expect.arrayContaining([
      {
        action: 'university.activity_link_created',
        actorId: actors.manager.sub,
        targetId: externalHostLinkId,
      },
      {
        action: 'university.activity_link_removed',
        actorId: actors.manager.sub,
        targetId: externalHostLinkId,
      },
    ]));
  });
});

jest.setTimeout(60_000);
