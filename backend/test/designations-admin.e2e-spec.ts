import { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { App } from 'supertest/types';
import { DataSource } from 'typeorm';
import { createE2eApplication } from './e2e-app.helper';
import type { JwtPayload } from '../src/auth/jwt.strategy';

const testDatabase = process.env.DB_NAME ?? '';
if (!testDatabase.endsWith('_test')) {
  throw new Error('O E2E de designations exige DB_NAME terminado em _test.');
}

const DIRECTORATE_ID = '99999999-9999-4999-8999-999999999901';
const COMMUNITY_ID = '99999999-9999-4999-8999-999999999902';

const actors = {
  admin: {
    sub: '11111111-1111-4111-8111-111111111111',
    handle: 'e2e-designations-admin',
    roles: ['admin'],
  },
  holder: {
    sub: '22222222-2222-4222-8222-222222222222',
    handle: 'e2e-designations-holder',
    roles: ['membro'],
  },
  replacement: {
    sub: '33333333-3333-4333-8333-333333333333',
    handle: 'e2e-designations-replacement',
    roles: ['membro'],
  },
  outsider: {
    sub: '44444444-4444-4444-8444-444444444444',
    handle: 'e2e-designations-outsider',
    roles: ['membro'],
  },
} satisfies Record<string, JwtPayload>;

type ActorName = keyof typeof actors;
const actorIds = Object.values(actors).map((actor) => actor.sub);
const as = (actor: ActorName) => ({ 'x-test-actor': actor });

describe('Designations administrativas — PostgreSQL real', () => {
  let app: INestApplication<App>;
  let dataSource: DataSource;

  async function removeFixtures() {
    await dataSource.query(
      'DELETE FROM audit_logs WHERE "actorId" = ANY($1::uuid[]) OR "targetId" = ANY($1::uuid[])',
      [actorIds],
    );
    await dataSource.query(
      'DELETE FROM member_designations WHERE "memberId" = ANY($1::uuid[]) OR "appointedById" = ANY($1::uuid[])',
      [actorIds],
    );
    await dataSource.query('DELETE FROM members WHERE id = ANY($1::uuid[])', [
      actorIds,
    ]);
  }

  beforeAll(async () => {
    ({ app, dataSource } = await createE2eApplication(actors));
    await removeFixtures();
    await dataSource.getRepository('members').save(
      Object.entries(actors).map(([key, actor]) => ({
        id: actor.sub,
        githubId: `e2e-designations-${key}`,
        githubHandle: actor.handle,
        name: `Ator Designations ${key}`,
        email: `${key}@e2e.invalid`,
        roles: actor.roles,
      })),
    );
  });

  afterAll(async () => {
    await removeFixtures();
    if (app) await app.close();
  });

  it('niega listagem e revogação para ator sem permissão e para anônimo', async () => {
    await request(app.getHttpServer())
      .get('/designations')
      .set(as('outsider'))
      .expect(403);
    await request(app.getHttpServer())
      .post('/designations/99999999-9999-4999-8999-999999999999/revoke')
      .set(as('outsider'))
      .expect(403);
    await request(app.getHttpServer()).get('/designations').expect(401);
  });

  it('executa grant → listagem → revogação com role derivada removida, auditoria e idempotência', async () => {
    // ── Grant: director @ directorate deriva diretor + voluntario ──────────
    const grantResponse = await request(app.getHttpServer())
      .post('/designations')
      .set(as('admin'))
      .send({
        memberId: actors.holder.sub,
        targetType: 'directorate',
        targetId: DIRECTORATE_ID,
        designation: 'director',
      })
      .expect(201);
    const designationId = grantResponse.body.id as string;
    expect(grantResponse.body).toMatchObject({
      memberId: actors.holder.sub,
      targetType: 'directorate',
      targetId: DIRECTORATE_ID,
      designation: 'director',
      status: 'active',
    });

    const holderAfterGrant = await request(app.getHttpServer())
      .get(`/members/${actors.holder.sub}`)
      .expect(200);
    expect(holderAfterGrant.body.roles).toEqual(
      expect.arrayContaining(['diretor', 'voluntario']),
    );

    // ── Listagem administrativa: por membro, por alvo e filtros negativos ──
    const byMember = await request(app.getHttpServer())
      .get(`/designations?memberId=${actors.holder.sub}`)
      .set(as('admin'))
      .expect(200);
    expect(byMember.body).toMatchObject({
      total: 1,
      page: 1,
      totalPages: 1,
    });
    expect(byMember.body.data[0]).toMatchObject({
      id: designationId,
      memberId: actors.holder.sub,
      memberHandle: actors.holder.handle,
      memberName: 'Ator Designations holder',
      targetType: 'directorate',
      targetId: DIRECTORATE_ID,
      designation: 'director',
      status: 'active',
    });

    const byTarget = await request(app.getHttpServer())
      .get(
        `/designations?targetType=directorate&targetId=${DIRECTORATE_ID}&status=active`,
      )
      .set(as('admin'))
      .expect(200);
    expect(byTarget.body.total).toBe(1);
    expect(byTarget.body.data.map((row: { id: string }) => row.id)).toContain(
      designationId,
    );

    const negativeFilter = await request(app.getHttpServer())
      .get(`/designations?memberId=${actors.holder.sub}&designation=mentor`)
      .set(as('admin'))
      .expect(200);
    expect(negativeFilter.body.total).toBe(0);

    // ── Revogação: remove o vínculo e recalcula roles derivadas ────────────
    const revokeResponse = await request(app.getHttpServer())
      .post(`/designations/${designationId}/revoke`)
      .set(as('admin'))
      .expect(201);
    expect(revokeResponse.body).toMatchObject({
      id: designationId,
      status: 'removed',
    });

    const holderAfterRevoke = await request(app.getHttpServer())
      .get(`/members/${actors.holder.sub}`)
      .expect(200);
    expect(holderAfterRevoke.body.roles).not.toContain('diretor');
    expect(holderAfterRevoke.body.roles).not.toContain('voluntario');
    expect(holderAfterRevoke.body.roles).toContain('membro');

    const activeAfterRevoke = await request(app.getHttpServer())
      .get(`/designations?memberId=${actors.holder.sub}&status=active`)
      .set(as('admin'))
      .expect(200);
    expect(activeAfterRevoke.body.total).toBe(0);

    const removedListed = await request(app.getHttpServer())
      .get(`/designations?memberId=${actors.holder.sub}&status=removed`)
      .set(as('admin'))
      .expect(200);
    expect(removedListed.body.total).toBe(1);

    // ── Auditoria: grant + revoked + role derivada (grant e revogação) ─────
    const auditRows = await dataSource.query(
      'SELECT action, details FROM audit_logs WHERE "targetId" = $1 ORDER BY "createdAt" ASC',
      [actors.holder.sub],
    );
    const actions = auditRows.map((row: { action: string }) => row.action);
    expect(actions).toEqual(
      expect.arrayContaining([
        'designation.granted',
        'designation.revoked',
        'member.role_derived',
      ]),
    );
    const revokedEntries = auditRows.filter(
      (row: { action: string }) => row.action === 'designation.revoked',
    );
    expect(revokedEntries).toHaveLength(1);
    expect(revokedEntries[0].details).toMatchObject({
      designationId,
      status: 'removed',
    });

    // ── Idempotência: segunda revogação não duplica nem regrava ────────────
    const secondRevoke = await request(app.getHttpServer())
      .post(`/designations/${designationId}/revoke`)
      .set(as('admin'))
      .expect(201);
    expect(secondRevoke.body).toMatchObject({
      id: designationId,
      status: 'removed',
    });
    const auditAfterSecondRevoke = await dataSource.query(
      'SELECT COUNT(*)::int AS count FROM audit_logs WHERE "targetId" = $1 AND action = $2',
      [actors.holder.sub, 'designation.revoked'],
    );
    expect(auditAfterSecondRevoke[0].count).toBe(1);
  });

  it('conflita responsible ativo e permite substituir após revogação', async () => {
    const firstGrant = await request(app.getHttpServer())
      .post('/designations')
      .set(as('admin'))
      .send({
        memberId: actors.holder.sub,
        targetType: 'community',
        targetId: COMMUNITY_ID,
        designation: 'responsible',
      })
      .expect(201);
    const responsibleId = firstGrant.body.id as string;

    // Segundo titular ativo para o mesmo destino → 409 (a UI trata o conflito)
    await request(app.getHttpServer())
      .post('/designations')
      .set(as('admin'))
      .send({
        memberId: actors.replacement.sub,
        targetType: 'community',
        targetId: COMMUNITY_ID,
        designation: 'responsible',
      })
      .expect(409);

    await request(app.getHttpServer())
      .post(`/designations/${responsibleId}/revoke`)
      .set(as('admin'))
      .expect(201);

    const secondGrant = await request(app.getHttpServer())
      .post('/designations')
      .set(as('admin'))
      .send({
        memberId: actors.replacement.sub,
        targetType: 'community',
        targetId: COMMUNITY_ID,
        designation: 'responsible',
      })
      .expect(201);
    expect(secondGrant.body).toMatchObject({
      memberId: actors.replacement.sub,
      targetId: COMMUNITY_ID,
      designation: 'responsible',
      status: 'active',
    });

    // responsible @ community não deriva role global — roles permanecem.
    const replacementMember = await request(app.getHttpServer())
      .get(`/members/${actors.replacement.sub}`)
      .expect(200);
    expect(replacementMember.body.roles).toEqual(['membro']);
  });
});
