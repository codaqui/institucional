import { ExecutionContext, INestApplication, ValidationPipe } from '@nestjs/common';
import { Test, TestingModuleBuilder } from '@nestjs/testing';
import { DataSource } from 'typeorm';
import type { App } from 'supertest/types';
import { AppModule } from '../src/app.module';
import { JwtAuthGuard } from '../src/auth/guards/jwt-auth.guard';
import { TurnstileGuard } from '../src/common/turnstile/turnstile.guard';
import type { JwtPayload } from '../src/auth/jwt.strategy';

type E2eApplicationOptions = {
  turnstile?: boolean;
  configureApp?: (app: INestApplication<App>) => void;
};

export async function createE2eApplication<T extends Record<string, JwtPayload>>(
  actors: T,
  options: E2eApplicationOptions = {},
) {
  let builder: TestingModuleBuilder = Test.createTestingModule({ imports: [AppModule] })
    .overrideGuard(JwtAuthGuard)
    .useValue({
      canActivate: (context: ExecutionContext) => {
        const req = context.switchToHttp().getRequest<{
          headers: Record<string, string | undefined>;
          user?: JwtPayload;
        }>();
        const actor = req.headers['x-test-actor'] as keyof T | undefined;
        req.user = actor ? actors[actor] : undefined;
        return true;
      },
    });
  if (options.turnstile) {
    builder = builder.overrideGuard(TurnstileGuard).useValue({ canActivate: () => true });
  }

  const moduleFixture = await builder.compile();
  const app = moduleFixture.createNestApplication();
  app.useGlobalPipes(new ValidationPipe({ transform: true, whitelist: true, forbidNonWhitelisted: true }));
  options.configureApp?.(app);
  await app.init();
  return { app, dataSource: moduleFixture.get(DataSource), moduleFixture };
}

/**
 * Semeia os membros dos atores E2E. `githubPrefix` compõe o githubId
 * (`e2e-<prefixo>-<ator>`) e `nameLabel` compõe o nome (`Ator <rótulo> <ator>`).
 */
export async function seedE2eMembers(
  dataSource: DataSource,
  actors: Record<string, JwtPayload>,
  githubPrefix: string,
  nameLabel: string,
) {
  await dataSource.getRepository('members').save(Object.entries(actors).map(([key, actor]) => ({
    id: actor.sub,
    githubId: `e2e-${githubPrefix}-${key}`,
    githubHandle: actor.handle,
    name: `Ator ${nameLabel} ${key}`,
    email: `${key}@e2e.invalid`,
    avatarUrl: '',
    roles: actor.roles,
  })));
}

export async function bootstrapE2eActors(
  actors: Record<string, JwtPayload>,
  prefix: string,
  removeFixtures: (dataSource: DataSource) => Promise<void>,
) {
  const context = await createE2eApplication(actors);
  await removeFixtures(context.dataSource);
  await seedE2eMembers(context.dataSource, actors, prefix.toLowerCase(), prefix);
  return context;
}

export async function closeE2eApplication(
  app: INestApplication<App> | undefined,
  dataSource: DataSource | undefined,
  removeFixtures: (dataSource: DataSource) => Promise<void>,
): Promise<void> {
  if (dataSource) await removeFixtures(dataSource);
  if (app) await app.close();
}

export async function removeBusinessE2eFixtures(dataSource: DataSource, actorIds: string[]): Promise<void> {
  await dataSource.query('DELETE FROM audit_logs WHERE "actorId" = ANY($1::uuid[])', [actorIds]);
  await dataSource.query('DELETE FROM company_wallet_transactions WHERE "walletId" IN (SELECT id FROM company_wallets WHERE "companyId" IN (SELECT id FROM companies WHERE "responsibleMemberId" = ANY($1::uuid[])))', [actorIds]);
  await dataSource.query('DELETE FROM company_wallets WHERE "companyId" IN (SELECT id FROM companies WHERE "responsibleMemberId" = ANY($1::uuid[]))', [actorIds]);
  await dataSource.query('DELETE FROM company_subscription_tracking WHERE "companyId" IN (SELECT id FROM companies WHERE "responsibleMemberId" = ANY($1::uuid[]))', [actorIds]);
  await dataSource.query('DELETE FROM company_members WHERE "companyId" IN (SELECT id FROM companies WHERE "responsibleMemberId" = ANY($1::uuid[]))', [actorIds]);
  await dataSource.query('DELETE FROM companies WHERE "responsibleMemberId" = ANY($1::uuid[])', [actorIds]);
  await dataSource.query('DELETE FROM members WHERE id = ANY($1::uuid[])', [actorIds]);
}

/** Limpeza das fixtures de designations/audit dos atores E2E. */
export async function removeDesignationE2eFixtures(
  dataSource: DataSource,
  actorIds: string[],
): Promise<void> {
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
