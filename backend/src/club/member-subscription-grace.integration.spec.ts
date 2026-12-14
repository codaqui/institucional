import { randomUUID } from 'node:crypto';
import { DataSource } from 'typeorm';
import { Migration061MemberSubscriptionTracking1796500000000 } from '../migrations/1796500000000-Migration061_MemberSubscriptionTracking';
import { ClubService } from './club.service';
import { MemberSubscriptionTracking } from './entities/member-subscription-tracking.entity';
import { Wallet } from './entities/wallet.entity';
import { WalletTransaction } from './entities/wallet-transaction.entity';

const describePostgres = process.env.TEST_POSTGRES_URL
  ? describe
  : describe.skip;
const DAY = 86_400_000;

describePostgres(
  'Carência de past_due das assinaturas pessoais (PostgreSQL)',
  () => {
    let dataSource: DataSource;
    let club: ClubService;
    const schema = `member_sub_${randomUUID().replaceAll('-', '')}`;

    beforeAll(async () => {
      dataSource = new DataSource({
        type: 'postgres',
        url: process.env.TEST_POSTGRES_URL,
        schema,
        entities: [Wallet, WalletTransaction, MemberSubscriptionTracking],
      });
      await dataSource.initialize();
      await dataSource.query('CREATE EXTENSION IF NOT EXISTS "uuid-ossp"');
      await dataSource.query(`CREATE SCHEMA "${schema}"`);
      // A tabela nova vem da migration, para o teste pegar divergência com a entidade.
      const runner = dataSource.createQueryRunner();
      await runner.query(`SET search_path TO "${schema}", public`);
      await new Migration061MemberSubscriptionTracking1796500000000().up(
        runner,
      );
      await runner.release();
      await dataSource.synchronize();

      club = new ClubService(
        dataSource.getRepository(Wallet),
        dataSource.getRepository(WalletTransaction),
        {} as any,
        dataSource,
        dataSource.getRepository(MemberSubscriptionTracking),
      );
    }, 30_000);

    afterAll(async () => {
      if (dataSource?.isInitialized) {
        await dataSource.query(`DROP SCHEMA IF EXISTS "${schema}" CASCADE`);
        await dataSource.destroy();
      }
    });

    const frozen = async (memberId: string) =>
      (await dataSource.getRepository(Wallet).findOneByOrFail({ memberId }))
        .frozenTypes;

    it('a migration bate com a entidade', async () => {
      const pending = await dataSource.driver.createSchemaBuilder().log();
      const sql = pending.upQueries.map((query) => query.query).join('\n');
      expect(sql).not.toContain('member_subscription_tracking');
    });

    it('past_due por 3 dias não congela; depois disso congela; a volta a active descongela', async () => {
      const memberId = randomUUID();
      const subId = `sub_${randomUUID().replaceAll('-', '')}`;
      await club.getOrCreateWallet(memberId);
      await club.trackSubscriptionStatus(memberId, subId, 'past_due');
      const tracking = dataSource.getRepository(MemberSubscriptionTracking);
      const start = (
        await tracking.findOneByOrFail({ stripeSubscriptionId: subId })
      ).statusChangedAt;

      // Reentrega do mesmo status não reinicia a carência.
      await club.trackSubscriptionStatus(memberId, subId, 'past_due');
      expect(
        (await tracking.findOneByOrFail({ stripeSubscriptionId: subId }))
          .statusChangedAt,
      ).toEqual(start);
      expect(await tracking.countBy({ stripeSubscriptionId: subId })).toBe(1);

      await club.freezePastDueSubscriptions(
        new Date(start.getTime() + 3 * DAY - 1000),
      );
      expect(await frozen(memberId)).toEqual([]);

      const afterGrace = new Date(start.getTime() + 3 * DAY + 1000);
      await club.freezePastDueSubscriptions(afterGrace);
      expect(await frozen(memberId)).toEqual(['sort_coin']);
      expect(
        (await tracking.findOneByOrFail({ stripeSubscriptionId: subId }))
          .frozenAt,
      ).toEqual(afterGrace);

      await club.trackSubscriptionStatus(memberId, subId, 'active');
      expect(await frozen(memberId)).toEqual([]);
      const recovered = await tracking.findOneByOrFail({
        stripeSubscriptionId: subId,
      });
      expect(recovered).toMatchObject({ status: 'active', frozenAt: null });

      // Ativa não volta a congelar no dia seguinte.
      await club.freezePastDueSubscriptions(
        new Date(afterGrace.getTime() + DAY),
      );
      expect(await frozen(memberId)).toEqual([]);
    });

    it('past_due para unpaid preserva a carência e congela após 3 dias', async () => {
      const memberId = randomUUID();
      const subId = `sub_${randomUUID().replaceAll('-', '')}`;
      await club.getOrCreateWallet(memberId);
      await club.trackSubscriptionStatus(memberId, subId, 'past_due');
      const tracking = dataSource.getRepository(MemberSubscriptionTracking);
      const start = (
        await tracking.findOneByOrFail({ stripeSubscriptionId: subId })
      ).statusChangedAt;

      await club.trackSubscriptionStatus(memberId, subId, 'unpaid');
      expect(
        (await tracking.findOneByOrFail({ stripeSubscriptionId: subId }))
          .statusChangedAt,
      ).toEqual(start);

      await club.freezePastDueSubscriptions(
        new Date(start.getTime() + 3 * DAY + 1000),
      );

      expect(await frozen(memberId)).toEqual(['sort_coin']);
    });

    it('recuperação concorrente com o cron termina active e descongelada', async () => {
      const memberId = randomUUID();
      const subId = `sub_${randomUUID().replaceAll('-', '')}`;
      await club.getOrCreateWallet(memberId);
      const tracking = dataSource.getRepository(MemberSubscriptionTracking);

      for (let attempt = 0; attempt < 10; attempt += 1) {
        await club.trackSubscriptionStatus(memberId, subId, 'past_due');
        const start = (
          await tracking.findOneByOrFail({ stripeSubscriptionId: subId })
        ).statusChangedAt;
        await Promise.all([
          club.freezePastDueSubscriptions(
            new Date(start.getTime() + 3 * DAY + 1000),
          ),
          club.trackSubscriptionStatus(memberId, subId, 'active'),
        ]);

        expect(await frozen(memberId)).toEqual([]);
        expect(
          (await tracking.findOneByOrFail({ stripeSubscriptionId: subId }))
            .status,
        ).toBe('active');
      }
    });

    it('assinatura cancelada não volta a congelar pela carência', async () => {
      const memberId = randomUUID();
      const subId = `sub_${randomUUID().replaceAll('-', '')}`;
      await club.getOrCreateWallet(memberId);
      await club.trackSubscriptionStatus(memberId, subId, 'past_due');
      await club.trackSubscriptionStatus(memberId, subId, 'canceled');

      await club.freezePastDueSubscriptions(new Date(Date.now() + 10 * DAY));

      expect(await frozen(memberId)).toEqual([]);
    });
  },
);
