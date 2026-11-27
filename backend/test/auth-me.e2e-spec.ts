import { INestApplication } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import cookieParser from 'cookie-parser';
import request from 'supertest';
import { App } from 'supertest/types';
import { DataSource } from 'typeorm';
import { createE2eApplication } from './e2e-app.helper';
import type { JwtPayload } from '../src/auth/jwt.strategy';

const testDatabase = process.env.DB_NAME ?? '';
if (!testDatabase.endsWith('_test')) {
  throw new Error('O E2E de /auth/me exige DB_NAME terminado em _test.');
}

const DIRECTORATE_ID = '99999999-9999-4999-8999-999999999903';

const actors = {
  admin: {
    sub: '11111111-1111-4111-8111-111111111112',
    handle: 'e2e-authme-admin',
    roles: ['admin'],
  },
  member: {
    sub: '22222222-2222-4222-8222-222222222223',
    handle: 'e2e-authme-member',
    roles: ['membro'],
  },
} satisfies Record<string, JwtPayload>;

type ActorName = keyof typeof actors;
const actorIds = Object.values(actors).map((actor) => actor.sub);
const as = (actor: ActorName) => ({ 'x-test-actor': actor });

describe('GET /auth/me — permissões frescas (PostgreSQL real)', () => {
  let app: INestApplication<App>;
  let dataSource: DataSource;
  let moduleFixture: Awaited<
    ReturnType<typeof createE2eApplication>
  >['moduleFixture'];
  let jwtService: JwtService;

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

  /** JWT com roles ANTIGAS — simula sessão aberta antes das mudanças. */
  const staleSessionCookie = () => {
    const token = jwtService.sign({
      sub: actors.member.sub,
      githubId: 'e2e-authme-member',
      handle: actors.member.handle,
      name: 'Ator AuthMe member',
      email: 'member@e2e.invalid',
      avatarUrl: '',
      roles: ['admin', 'diretor'],
    });
    return `codaqui_token=${token}`;
  };

  beforeAll(async () => {
    // cookieParser replica o bootstrap de produção (src/main.ts) — sem ele
    // req.cookies fica undefined e /auth/me não lê a sessão.
    ({ app, dataSource, moduleFixture } = await createE2eApplication(actors, {
      configureApp: (application) => {
        application.use(cookieParser());
      },
    }));
    jwtService = moduleFixture.get(JwtService);
    await removeFixtures();
    await dataSource.getRepository('members').save(
      Object.entries(actors).map(([key, actor]) => ({
        id: actor.sub,
        githubId: `e2e-authme-${key}`,
        githubHandle: actor.handle,
        name: `Ator AuthMe ${key}`,
        email: `${key}@e2e.invalid`,
        roles: actor.roles,
      })),
    );
  });

  afterAll(async () => {
    await removeFixtures();
    if (app) await app.close();
  });

  it('projeta roles atuais do banco, não as roles antigas do JWT', async () => {
    const response = await request(app.getHttpServer())
      .get('/auth/me')
      .set('Cookie', staleSessionCookie())
      .expect(200);

    expect(response.body).toMatchObject({
      sub: actors.member.sub,
      handle: actors.member.handle,
      roles: ['membro'],
    });
    expect(response.body.roles).not.toContain('admin');
    expect(response.body.roles).not.toContain('diretor');
    expect(Object.keys(response.body).sort()).toEqual(
      [
        'avatarUrl',
        'email',
        'githubId',
        'handle',
        'name',
        'roles',
        'sub',
      ].sort(),
    );
  });

  it('reflete grant e revogação de designation na mesma sessão', async () => {
    const grantResponse = await request(app.getHttpServer())
      .post('/designations')
      .set(as('admin'))
      .send({
        memberId: actors.member.sub,
        targetType: 'directorate',
        targetId: DIRECTORATE_ID,
        designation: 'director',
      })
      .expect(201);
    const designationId = grantResponse.body.id as string;

    const afterGrant = await request(app.getHttpServer())
      .get('/auth/me')
      .set('Cookie', staleSessionCookie())
      .expect(200);
    expect(afterGrant.body.roles).toEqual(
      expect.arrayContaining(['diretor', 'voluntario']),
    );

    await request(app.getHttpServer())
      .post(`/designations/${designationId}/revoke`)
      .set(as('admin'))
      .expect(201);

    const afterRevoke = await request(app.getHttpServer())
      .get('/auth/me')
      .set('Cookie', staleSessionCookie())
      .expect(200);
    expect(afterRevoke.body.roles).toEqual(['membro']);
  });

  it('rejeita imediatamente quando o membro é desativado', async () => {
    await request(app.getHttpServer())
      .patch(`/admin/members/${actors.member.sub}`)
      .set(as('admin'))
      .send({ isActive: false })
      .expect(200);

    // Mesma sessão (cookie JWT antigo): /auth/me passa a negar sem novo login.
    await request(app.getHttpServer())
      .get('/auth/me')
      .set('Cookie', staleSessionCookie())
      .expect(401);

    // Recupera o estado para não vazar fixture inativa para outros specs.
    await request(app.getHttpServer())
      .patch(`/admin/members/${actors.member.sub}`)
      .set(as('admin'))
      .send({ isActive: true })
      .expect(200);
  });
});
