import { Test, TestingModule } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';
import { DataSource } from 'typeorm';
import { BadRequestException, ConflictException, NotFoundException } from '@nestjs/common';
import { ClubService } from './club.service';
import { Wallet } from './entities/wallet.entity';
import { WalletTransaction, WalletTxSource } from './entities/wallet-transaction.entity';
import { Member } from '../members/entities/member.entity';
import { MemberSubscriptionTracking } from './entities/member-subscription-tracking.entity';

const MEMBER_ID = 'aaaa0000-aaaa-aaaa-aaaa-000000000001';
const WALLET_ID = 'bbbb0000-bbbb-bbbb-bbbb-000000000001';

const makeWallet = (overrides: Partial<Wallet> = {}): Wallet =>
  ({
    id: WALLET_ID,
    memberId: MEMBER_ID,
    balances: { sort_coin: 100 },
    frozenTypes: [],
    createdAt: new Date(),
    updatedAt: new Date(),
    ...overrides,
  });

const makeTx = (overrides: Partial<WalletTransaction> = {}): WalletTransaction =>
  ({
    id: 'tx-0001',
    walletId: WALLET_ID,
    coinType: 'sort_coin',
    amount: 50,
    source: WalletTxSource.STRIPE_INVOICE,
    referenceId: 'stripe-pi:pi_test',
    description: null,
    createdAt: new Date(),
    wallet: null as any,
    ...overrides,
  });

/** Helper: cria mock de EntityManager com SELECT FOR UPDATE stub */
const makeMockEm = (walletData: Partial<Wallet> = {}) => {
  const wallet = makeWallet(walletData);
  const qb = {
    setLock: jest.fn().mockReturnThis(),
    where: jest.fn().mockReturnThis(),
    getOne: jest.fn().mockResolvedValue(wallet),
  };
  const walletRepo = {
    createQueryBuilder: jest.fn().mockReturnValue(qb),
    save: jest.fn((e) => Promise.resolve(e)),
  };
  const txRepo = {
    create: jest.fn((data) => ({ ...data, id: 'tx-generated' })),
    save: jest.fn((e) => Promise.resolve(e)),
    findOne: jest.fn().mockResolvedValue(null),
  };
  return { wallet, qb, walletRepo, txRepo };
};

describe('ClubService', () => {
  let service: ClubService;
  let walletRepo: Record<string, jest.Mock>;
  let txRepo: Record<string, jest.Mock>;
  let memberRepo: Record<string, jest.Mock>;
  let dataSource: { transaction: jest.Mock; query: jest.Mock };
  let trackingRepo: {
    find: jest.Mock;
    findOne: jest.Mock;
    create: jest.Mock;
    save: jest.Mock<
      Promise<MemberSubscriptionTracking>,
      [MemberSubscriptionTracking]
    >;
  };

  beforeEach(async () => {
    walletRepo = {
      findOne: jest.fn(),
      create: jest.fn((d) => ({ ...d })),
      save: jest.fn((e) => Promise.resolve({ ...e, id: e.id ?? WALLET_ID })),
    };

    txRepo = {
      find: jest.fn(),
      findOne: jest.fn(),
      create: jest.fn((d) => ({ ...d })),
      save: jest.fn((e) => Promise.resolve(e)),
    };

    memberRepo = {
      createQueryBuilder: jest.fn(),
    };

    dataSource = {
      transaction: jest.fn(async (work) =>
        work({
          getRepository: (entity: unknown) =>
            entity === Wallet ? walletRepo : trackingRepo,
        }),
      ),
      query: jest.fn(),
    };

    trackingRepo = {
      find: jest.fn().mockResolvedValue([]),
      findOne: jest.fn().mockResolvedValue(null),
      create: jest.fn((d: object) => ({ ...d })),
      save: jest.fn((e: MemberSubscriptionTracking) => Promise.resolve(e)),
    };

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        ClubService,
        { provide: getRepositoryToken(Wallet), useValue: walletRepo },
        { provide: getRepositoryToken(WalletTransaction), useValue: txRepo },
        { provide: getRepositoryToken(Member), useValue: memberRepo },
        { provide: DataSource, useValue: dataSource },
        {
          provide: getRepositoryToken(MemberSubscriptionTracking),
          useValue: trackingRepo,
        },
      ],
    }).compile();

    service = module.get<ClubService>(ClubService);
  });

  // ─── getOrCreateWallet ────────────────────────────────────────────────────

  describe('getOrCreateWallet', () => {
    it('returns existing wallet', async () => {
      const wallet = makeWallet();
      walletRepo.findOne.mockResolvedValue(wallet);

      const result = await service.getOrCreateWallet(MEMBER_ID);
      expect(result).toBe(wallet);
      expect(walletRepo.create).not.toHaveBeenCalled();
    });

    it('creates wallet when not found', async () => {
      walletRepo.findOne.mockResolvedValue(null);

      await service.getOrCreateWallet(MEMBER_ID);

      expect(walletRepo.create).toHaveBeenCalledWith({
        memberId: MEMBER_ID,
        balances: {},
        frozenTypes: [],
      });
      expect(walletRepo.save).toHaveBeenCalled();
    });
  });

  // ─── getWallet ────────────────────────────────────────────────────────────

  describe('getWallet', () => {
    it('returns wallet when found', async () => {
      const wallet = makeWallet();
      walletRepo.findOne.mockResolvedValue(wallet);
      await expect(service.getWallet(MEMBER_ID)).resolves.toBe(wallet);
    });

    it('throws NotFoundException when not found', async () => {
      walletRepo.findOne.mockResolvedValue(null);
      await expect(service.getWallet(MEMBER_ID)).rejects.toThrow(NotFoundException);
    });
  });

  describe('getPublicWalletByHandle', () => {
    it('returns wallet and latest transactions for public handle', async () => {
      const memberQb = {
        where: jest.fn().mockReturnThis(),
        andWhere: jest.fn().mockReturnThis(),
        select: jest.fn().mockReturnThis(),
        getOne: jest.fn().mockResolvedValue({
          id: MEMBER_ID,
          githubHandle: 'octocat',
          name: 'Octo',
          profileVisibility: {},
        }),
      };
      memberRepo.createQueryBuilder.mockReturnValue(memberQb);
      walletRepo.findOne.mockResolvedValue(makeWallet());
      txRepo.find.mockResolvedValue([makeTx()]);

      const result = await service.getPublicWalletByHandle('octocat', 5);

      expect(result.member.githubHandle).toBe('octocat');
      expect(result.wallet?.id).toBe(WALLET_ID);
      expect(result.transactions).toHaveLength(1);
      expect(txRepo.find).toHaveBeenCalledWith(
        expect.objectContaining({ take: 5 }),
      );
    });

    it('hides wallet and transactions after an explicit SortCoins opt-out', async () => {
      const memberQb = {
        where: jest.fn().mockReturnThis(),
        andWhere: jest.fn().mockReturnThis(),
        select: jest.fn().mockReturnThis(),
        getOne: jest.fn().mockResolvedValue({
          id: MEMBER_ID,
          githubHandle: 'octocat',
          name: 'Octo',
          profileVisibility: { sortcoins: false },
        }),
      };
      memberRepo.createQueryBuilder.mockReturnValue(memberQb);

      const result = await service.getPublicWalletByHandle('octocat');

      expect(result.wallet).toBeNull();
      expect(result.transactions).toEqual([]);
      expect(walletRepo.findOne).not.toHaveBeenCalled();
      expect(txRepo.find).not.toHaveBeenCalled();
    });

    it('throws on invalid handle', async () => {
      await expect(
        service.getPublicWalletByHandle('../x'),
      ).rejects.toThrow(BadRequestException);
    });
  });

  // ─── getTransactions ──────────────────────────────────────────────────────

  describe('getTransactions', () => {
    it('returns paginated transactions', async () => {
      const wallet = makeWallet();
      const txs = [makeTx()];
      walletRepo.findOne.mockResolvedValue(wallet);
      txRepo.find.mockResolvedValue(txs);

      const result = await service.getTransactions(MEMBER_ID, 1, 10);
      expect(result).toEqual(txs);
      expect(txRepo.find).toHaveBeenCalledWith(
        expect.objectContaining({ skip: 0, take: 10 }),
      );
    });
  });

  // ─── creditFromInvoice ────────────────────────────────────────────────────

  describe('creditFromInvoice', () => {
    it('credits 1 coin per real', async () => {
      walletRepo.findOne.mockResolvedValue(makeWallet());
      const { walletRepo: emWalletRepo, txRepo: emTxRepo } = makeMockEm();
      dataSource.transaction.mockImplementation(async (cb: any) =>
        cb({ getRepository: (e: any) => (e === Wallet ? emWalletRepo : emTxRepo) }),
      );

      await service.creditFromInvoice(MEMBER_ID, 5, 'stripe-pi:pi_abc');

      expect(emTxRepo.create).toHaveBeenCalledWith(
        expect.objectContaining({
          amount: 5,
          source: WalletTxSource.STRIPE_INVOICE,
          referenceId: 'stripe-pi:pi_abc',
        }),
      );
    });

    it('floors fractional coins', async () => {
      walletRepo.findOne.mockResolvedValue(makeWallet());
      const { walletRepo: emWalletRepo, txRepo: emTxRepo } = makeMockEm();
      dataSource.transaction.mockImplementation(async (cb: any) =>
        cb({ getRepository: (e: any) => (e === Wallet ? emWalletRepo : emTxRepo) }),
      );

      // R$1.99 = 1.99 → floor → 1 coin
      await service.creditFromInvoice(MEMBER_ID, 1.99, 'stripe-pi:pi_floor');
      expect(emTxRepo.create).toHaveBeenCalledWith(
        expect.objectContaining({ amount: 1 }),
      );
    });
  });

  // ─── debitForRaffle ───────────────────────────────────────────────────────

  describe('debitForRaffle', () => {
    it('deducts coins and creates transaction', async () => {
      const { walletRepo: emWalletRepo, txRepo: emTxRepo } = makeMockEm({
        balances: { sort_coin: 100 },
      });
      dataSource.transaction.mockImplementation(async (cb: any) =>
        cb({ getRepository: (e: any) => (e === Wallet ? emWalletRepo : emTxRepo) }),
      );

      await service.debitForRaffle(WALLET_ID, 30, 'raffle-uuid');

      expect(emWalletRepo.save).toHaveBeenCalledWith(
        expect.objectContaining({ balances: { sort_coin: 70 } }),
      );
      expect(emTxRepo.create).toHaveBeenCalledWith(
        expect.objectContaining({
          amount: -30,
          source: WalletTxSource.RAFFLE_ENTRY,
        }),
      );
    });

    it('throws BadRequestException when balance insufficient', async () => {
      const { walletRepo: emWalletRepo, txRepo: emTxRepo } = makeMockEm({
        balances: { sort_coin: 5 },
      });
      dataSource.transaction.mockImplementation(async (cb: any) =>
        cb({ getRepository: (e: any) => (e === Wallet ? emWalletRepo : emTxRepo) }),
      );

      await expect(
        service.debitForRaffle(WALLET_ID, 30, 'raffle-uuid'),
      ).rejects.toThrow(BadRequestException);
    });

    it('throws BadRequestException when coin is frozen', async () => {
      const { walletRepo: emWalletRepo, txRepo: emTxRepo } = makeMockEm({
        balances: { sort_coin: 100 },
        frozenTypes: ['sort_coin'],
      });
      dataSource.transaction.mockImplementation(async (cb: any) =>
        cb({ getRepository: (e: any) => (e === Wallet ? emWalletRepo : emTxRepo) }),
      );

      await expect(
        service.debitForRaffle(WALLET_ID, 10, 'raffle-uuid'),
      ).rejects.toThrow(BadRequestException);
    });

    it('throws NotFoundException when wallet does not exist', async () => {
      const emWalletRepo = {
        createQueryBuilder: jest.fn().mockReturnValue({
          setLock: jest.fn().mockReturnThis(),
          where: jest.fn().mockReturnThis(),
          getOne: jest.fn().mockResolvedValue(null),
        }),
        save: jest.fn(),
      };
      const emTxRepo = {
        create: jest.fn(),
        save: jest.fn(),
      };
      dataSource.transaction.mockImplementation(async (cb: any) =>
        cb({ getRepository: (e: any) => (e === Wallet ? emWalletRepo : emTxRepo) }),
      );

      await expect(
        service.debitForRaffle(WALLET_ID, 10, 'raffle-uuid'),
      ).rejects.toThrow(NotFoundException);
    });

  });

  // ─── refundFromRaffle ─────────────────────────────────────────────────────

  describe('refundFromRaffle', () => {
    it('adds coins back to balance', async () => {
      const { walletRepo: emWalletRepo, txRepo: emTxRepo } = makeMockEm({
        balances: { sort_coin: 70 },
      });
      dataSource.transaction.mockImplementation(async (cb: any) =>
        cb({ getRepository: (e: any) => (e === Wallet ? emWalletRepo : emTxRepo) }),
      );

      await service.refundFromRaffle(WALLET_ID, 30, 'raffle-uuid');

      expect(emWalletRepo.save).toHaveBeenCalledWith(
        expect.objectContaining({ balances: { sort_coin: 100 } }),
      );
      expect(emTxRepo.create).toHaveBeenCalledWith(
        expect.objectContaining({
          amount: 30,
          source: WalletTxSource.RAFFLE_REFUND,
        }),
      );
    });

    it('throws NotFoundException when wallet does not exist', async () => {
      const emWalletRepo = {
        createQueryBuilder: jest.fn().mockReturnValue({
          setLock: jest.fn().mockReturnThis(),
          where: jest.fn().mockReturnThis(),
          getOne: jest.fn().mockResolvedValue(null),
        }),
        save: jest.fn(),
      };
      const emTxRepo = {
        create: jest.fn(),
        save: jest.fn(),
      };
      dataSource.transaction.mockImplementation(async (cb: any) =>
        cb({ getRepository: (e: any) => (e === Wallet ? emWalletRepo : emTxRepo) }),
      );

      await expect(
        service.refundFromRaffle(WALLET_ID, 10, 'raffle-uuid'),
      ).rejects.toThrow(NotFoundException);
    });
  });

  // ─── manualAdjust ─────────────────────────────────────────────────────────

  describe('manualAdjust', () => {
    it('throws on zero amount', async () => {
      await expect(service.manualAdjust(MEMBER_ID, 0)).rejects.toThrow(
        BadRequestException,
      );
    });

    it('creates wallet and applies balance', async () => {
      walletRepo.findOne.mockResolvedValue(null);
      walletRepo.create.mockReturnValue({ memberId: MEMBER_ID, balances: {}, frozenTypes: [] });
      walletRepo.save.mockResolvedValue(makeWallet({ balances: {} }));

      const { walletRepo: emWalletRepo, txRepo: emTxRepo } = makeMockEm({ balances: {} });
      dataSource.transaction.mockImplementation(async (cb: any) =>
        cb({ getRepository: (e: any) => (e === Wallet ? emWalletRepo : emTxRepo) }),
      );

      await service.manualAdjust(MEMBER_ID, 50, 'sort_coin', 'Prêmio evento');

      expect(emTxRepo.create).toHaveBeenCalledWith(
        expect.objectContaining({
          amount: 50,
          source: WalletTxSource.MANUAL_ADMIN,
          referenceId: null,
          description: 'Prêmio evento',
        }),
      );
    });

    it('returns existing tx on duplicate key with null referenceId', async () => {
      walletRepo.findOne.mockResolvedValue(makeWallet());
      const { walletRepo: emWalletRepo, txRepo: emTxRepo } = makeMockEm({
        balances: { sort_coin: 0 },
      });
      emTxRepo.save.mockRejectedValueOnce({ code: '23505' });
      emTxRepo.findOne.mockResolvedValueOnce({ id: 'existing-manual-tx' });
      dataSource.transaction.mockImplementation(async (cb: any) =>
        cb({ getRepository: (e: any) => (e === Wallet ? emWalletRepo : emTxRepo) }),
      );

      const result = await service.manualAdjust(MEMBER_ID, 10, 'sort_coin', 'Ajuste duplicado');
      expect(result).toEqual({ id: 'existing-manual-tx' });
    });
  });

  describe('creditDistribution', () => {
    it('credits distribution with COMPANY_DISTRIBUTION source', async () => {
      walletRepo.findOne.mockResolvedValue(makeWallet());
      const { walletRepo: emWalletRepo, txRepo: emTxRepo } = makeMockEm();
      dataSource.transaction.mockImplementation(async (cb: any) =>
        cb({ getRepository: (e: any) => (e === Wallet ? emWalletRepo : emTxRepo) }),
      );

      await service.creditDistribution(
        MEMBER_ID,
        25,
        'company-dist:1',
        'Distribuição da empresa',
      );

      expect(emTxRepo.create).toHaveBeenCalledWith(
        expect.objectContaining({
          amount: 25,
          source: WalletTxSource.COMPANY_DISTRIBUTION,
          referenceId: 'company-dist:1',
          description: 'Distribuição da empresa',
        }),
      );
    });

    it('returns existing tx on duplicate key (idempotent path)', async () => {
      walletRepo.findOne.mockResolvedValue(makeWallet());
      const { walletRepo: emWalletRepo, txRepo: emTxRepo } = makeMockEm();
      emTxRepo.save.mockRejectedValueOnce({ code: '23505' });
      emTxRepo.findOne.mockResolvedValueOnce({ id: 'existing-tx' });
      dataSource.transaction.mockImplementation(async (cb: any) =>
        cb({ getRepository: (e: any) => (e === Wallet ? emWalletRepo : emTxRepo) }),
      );

      const result = await service.creditDistribution(
        MEMBER_ID,
        10,
        'company-dist:dup',
        'Distribuição duplicada',
      );
      expect(result).toEqual({ id: 'existing-tx' });
    });

    it('throws ConflictException when duplicate key has no existing tx', async () => {
      walletRepo.findOne.mockResolvedValue(makeWallet());
      const { walletRepo: emWalletRepo, txRepo: emTxRepo } = makeMockEm();
      emTxRepo.save.mockRejectedValueOnce({ code: '23505' });
      emTxRepo.findOne.mockResolvedValueOnce(null);
      dataSource.transaction.mockImplementation(async (cb: any) =>
        cb({ getRepository: (e: any) => (e === Wallet ? emWalletRepo : emTxRepo) }),
      );

      await expect(
        service.creditDistribution(
          MEMBER_ID,
          10,
          'company-dist:dup2',
          'Distribuição duplicada',
        ),
      ).rejects.toThrow(ConflictException);
    });
  });

  // ─── freezeCoin / unfreezeCoin ────────────────────────────────────────────

  describe('freezeCoin', () => {
    it('adds coinType to frozenTypes', async () => {
      const wallet = makeWallet({ frozenTypes: [] });
      walletRepo.findOne.mockResolvedValue(wallet);

      await service.freezeCoin(MEMBER_ID);

      expect(walletRepo.save).toHaveBeenCalledWith(
        expect.objectContaining({ frozenTypes: ['sort_coin'] }),
      );
    });

    it('does not duplicate if already frozen', async () => {
      const wallet = makeWallet({ frozenTypes: ['sort_coin'] });
      walletRepo.findOne.mockResolvedValue(wallet);

      await service.freezeCoin(MEMBER_ID);

      expect(walletRepo.save).not.toHaveBeenCalled();
    });
  });

  describe('unfreezeCoin', () => {
    it('removes coinType from frozenTypes', async () => {
      const wallet = makeWallet({ frozenTypes: ['sort_coin'] });
      walletRepo.findOne.mockResolvedValue(wallet);

      await service.unfreezeCoin(MEMBER_ID);

      expect(walletRepo.save).toHaveBeenCalledWith(
        expect.objectContaining({ frozenTypes: [] }),
      );
    });
  });

  // ─── carência de past_due das assinaturas pessoais ─────────────────────────

  describe('trackSubscriptionStatus', () => {
    const SUB_ID = 'sub_exemplo1';
    const tracked = (overrides: Partial<MemberSubscriptionTracking> = {}) =>
      ({
        id: 'trk-1',
        memberId: MEMBER_ID,
        stripeSubscriptionId: SUB_ID,
        status: 'past_due',
        statusChangedAt: new Date('2026-12-01T00:00:00Z'),
        frozenAt: null,
        ...overrides,
      }) as MemberSubscriptionTracking;

    it('cria o registro na primeira vez em que vê a assinatura', async () => {
      await service.trackSubscriptionStatus(MEMBER_ID, SUB_ID, 'past_due');

      const saved = trackingRepo.save.mock.calls[0][0];
      expect(saved).toMatchObject({
        memberId: MEMBER_ID,
        stripeSubscriptionId: SUB_ID,
        status: 'past_due',
        frozenAt: null,
      });
      expect(saved.statusChangedAt).toBeInstanceOf(Date);
    });

    it('não reinicia a carência quando o mesmo status chega de novo', async () => {
      const existing = tracked();
      trackingRepo.findOne.mockResolvedValue(existing);

      await service.trackSubscriptionStatus(MEMBER_ID, SUB_ID, 'past_due');

      expect(trackingRepo.save).toHaveBeenCalledWith(
        expect.objectContaining({
          statusChangedAt: new Date('2026-12-01T00:00:00Z'),
        }),
      );
    });

    it('marca a data da mudança quando o status muda', async () => {
      trackingRepo.findOne.mockResolvedValue(tracked({ status: 'active' }));

      await service.trackSubscriptionStatus(MEMBER_ID, SUB_ID, 'past_due');

      const saved = trackingRepo.save.mock.calls[0][0];
      expect(saved.status).toBe('past_due');
      expect(saved.statusChangedAt.getTime()).toBeGreaterThan(
        new Date('2026-12-01T00:00:00Z').getTime(),
      );
    });

    it('não reinicia a carência ao mudar de past_due para unpaid', async () => {
      trackingRepo.findOne.mockResolvedValue(tracked());

      await service.trackSubscriptionStatus(MEMBER_ID, SUB_ID, 'unpaid');

      expect(trackingRepo.save).toHaveBeenCalledWith(
        expect.objectContaining({
          status: 'unpaid',
          statusChangedAt: new Date('2026-12-01T00:00:00Z'),
        }),
      );
    });

    it('volta a active: descongela e limpa frozenAt', async () => {
      trackingRepo.findOne.mockResolvedValue(tracked({ frozenAt: new Date() }));
      walletRepo.findOne.mockResolvedValue(
        makeWallet({ frozenTypes: ['sort_coin'] }),
      );

      await service.trackSubscriptionStatus(MEMBER_ID, SUB_ID, 'active');

      expect(walletRepo.save).toHaveBeenCalledWith(
        expect.objectContaining({ frozenTypes: [] }),
      );
      expect(trackingRepo.save).toHaveBeenCalledWith(
        expect.objectContaining({ status: 'active', frozenAt: null }),
      );
    });

    it('status diferente de active não mexe na carteira', async () => {
      await service.trackSubscriptionStatus(MEMBER_ID, SUB_ID, 'past_due');

      expect(walletRepo.findOne).not.toHaveBeenCalled();
    });
  });

  describe('freezePastDueSubscriptions', () => {
    const NOW = new Date('2026-12-10T03:10:00Z');

    it('busca past_due e unpaid com mais de 3 dias', async () => {
      await service.freezePastDueSubscriptions(NOW);

      const [{ where }] = trackingRepo.find.mock.lastCall as [
        { where: Array<{ status: string; statusChangedAt: { value: Date } }> },
      ];
      expect(where).toHaveLength(2);
      expect(where.map((condition) => condition.status)).toEqual([
        'past_due',
        'unpaid',
      ]);
      for (const condition of where) {
        expect(condition.statusChangedAt.value).toEqual(
          new Date('2026-12-07T03:10:00Z'),
        );
      }
    });

    it('não congela uma assinatura recuperada antes de obter o lock', async () => {
      const stale = {
        id: 'trk-1',
        memberId: MEMBER_ID,
        stripeSubscriptionId: 'sub_a',
        status: 'past_due',
        statusChangedAt: new Date('2026-12-01T03:10:00Z'),
        frozenAt: null,
      };
      trackingRepo.find.mockResolvedValue([stale]);
      trackingRepo.findOne.mockResolvedValue({ ...stale, status: 'active' });
      dataSource.transaction.mockImplementation(async (work) =>
        work({
          getRepository: (entity: unknown) =>
            entity === Wallet ? walletRepo : trackingRepo,
        }),
      );

      await service.freezePastDueSubscriptions(NOW);

      expect(trackingRepo.findOne).toHaveBeenCalledWith(
        expect.objectContaining({
          where: { id: 'trk-1' },
          lock: { mode: 'pessimistic_write' },
        }),
      );
      expect(walletRepo.findOne).not.toHaveBeenCalled();
      expect(trackingRepo.save).not.toHaveBeenCalled();
    });

    it('congela a carteira e grava frozenAt na primeira vez', async () => {
      const row = {
        id: 'trk-a',
        memberId: MEMBER_ID,
        stripeSubscriptionId: 'sub_a',
        status: 'past_due',
        statusChangedAt: new Date('2026-12-01T03:10:00Z'),
        frozenAt: null,
      };
      trackingRepo.find.mockResolvedValue([row]);
      trackingRepo.findOne.mockResolvedValue(row);
      walletRepo.findOne.mockResolvedValue(makeWallet({ frozenTypes: [] }));

      await service.freezePastDueSubscriptions(NOW);

      expect(walletRepo.save).toHaveBeenCalledWith(
        expect.objectContaining({ frozenTypes: ['sort_coin'] }),
      );
      expect(trackingRepo.save).toHaveBeenCalledWith(
        expect.objectContaining({ frozenAt: NOW }),
      );
    });

    it('congela de novo quem já tinha frozenAt, sem regravar a data', async () => {
      const earlier = new Date('2026-12-08T03:10:00Z');
      const row = {
        id: 'trk-a',
        memberId: MEMBER_ID,
        stripeSubscriptionId: 'sub_a',
        status: 'past_due',
        statusChangedAt: new Date('2026-12-01T03:10:00Z'),
        frozenAt: earlier,
      };
      trackingRepo.find.mockResolvedValue([row]);
      trackingRepo.findOne.mockResolvedValue(row);
      walletRepo.findOne.mockResolvedValue(makeWallet({ frozenTypes: [] }));

      await service.freezePastDueSubscriptions(NOW);

      expect(walletRepo.save).toHaveBeenCalledWith(
        expect.objectContaining({ frozenTypes: ['sort_coin'] }),
      );
      expect(trackingRepo.save).not.toHaveBeenCalled();
    });

    it('uma falha não impede as demais linhas', async () => {
      const rows = [
        {
          id: 'trk-a',
          memberId: 'membro-quebrado',
          stripeSubscriptionId: 'sub_a',
          status: 'past_due',
          statusChangedAt: new Date('2026-12-01T03:10:00Z'),
          frozenAt: null,
        },
        {
          id: 'trk-b',
          memberId: MEMBER_ID,
          stripeSubscriptionId: 'sub_b',
          status: 'past_due',
          statusChangedAt: new Date('2026-12-01T03:10:00Z'),
          frozenAt: null,
        },
      ];
      trackingRepo.find.mockResolvedValue(rows);
      trackingRepo.findOne.mockImplementation(async ({ where }: any) =>
        rows.find((row) => row.id === where.id),
      );
      walletRepo.findOne
        .mockRejectedValueOnce(new Error('falha de banco'))
        .mockResolvedValueOnce(makeWallet({ frozenTypes: [] }));

      await service.freezePastDueSubscriptions(NOW);

      expect(trackingRepo.save).toHaveBeenCalledTimes(1);
      expect(trackingRepo.save).toHaveBeenCalledWith(
        expect.objectContaining({
          stripeSubscriptionId: 'sub_b',
          frozenAt: NOW,
        }),
      );
    });
  });

  describe('getAdminAllTransactions', () => {
    it('returns union of member and company transactions for type=all', async () => {
      dataSource.query
        .mockResolvedValueOnce([{ total: '2' }])
        .mockResolvedValueOnce([{ id: 'tx1' }, { id: 'tx2' }]);

      const result = await service.getAdminAllTransactions('all', 1, 50);
      expect(result).toEqual({ total: 2, data: [{ id: 'tx1' }, { id: 'tx2' }] });
      expect(String(dataSource.query.mock.calls[0][0])).toContain('UNION ALL');
    });

    it('returns only member transactions for type=member', async () => {
      dataSource.query
        .mockResolvedValueOnce([{ total: '1' }])
        .mockResolvedValueOnce([{ id: 'member-tx' }]);

      const result = await service.getAdminAllTransactions('member', 2, 10);
      expect(result).toEqual({ total: 1, data: [{ id: 'member-tx' }] });
      expect(String(dataSource.query.mock.calls[0][0])).toContain(
        'FROM club_wallet_transactions',
      );
    });

    it('returns only company transactions for type=company', async () => {
      dataSource.query
        .mockResolvedValueOnce([{ total: '1' }])
        .mockResolvedValueOnce([{ id: 'company-tx' }]);

      const result = await service.getAdminAllTransactions('company', 1, 20);
      expect(result).toEqual({ total: 1, data: [{ id: 'company-tx' }] });
      expect(String(dataSource.query.mock.calls[0][0])).toContain(
        'FROM company_wallet_transactions',
      );
    });

    it('uses defaults and returns total 0 when count row is missing', async () => {
      dataSource.query
        .mockResolvedValueOnce([])
        .mockResolvedValueOnce([{ id: 'tx-default' }]);

      const result = await service.getAdminAllTransactions();

      expect(result).toEqual({ total: 0, data: [{ id: 'tx-default' }] });
      expect(dataSource.query).toHaveBeenNthCalledWith(
        2,
        expect.any(String),
        [50, 0],
      );
    });
  });
});
