import { Test, TestingModule } from '@nestjs/testing';
import { BadRequestException, UnauthorizedException } from '@nestjs/common';
import { StripeController } from './stripe.controller';
import { StripeService } from './stripe.service';
import { CommunitiesService } from '../communities/communities.service';
import { AuditService } from '../audit/audit.service';
import { AuditAction } from '../audit/entities/audit-log.entity';
import { MemberRole } from '../members/entities/member.entity';

const uuid = (n: number) =>
  `${String(n).padStart(8, '0')}-0000-0000-0000-000000000000`;

describe('StripeController', () => {
  let controller: StripeController;
  let service: Record<string, jest.Mock>;
  let communities: { findActiveForDonations: jest.Mock };
  let audit: { log: jest.Mock };

  beforeEach(async () => {
    service = {
      createCheckoutSession: jest.fn(),
      createCompanyOneTimeCheckoutSession: jest.fn(),
      handleWebhookEvent: jest.fn(),
      getMyDonations: jest.fn(),
      getClubMembers: jest.fn(),
      getBusinessMembers: jest.fn(),
      getMySubscriptions: jest.fn(),
      cancelSubscription: jest.fn(),
      getSubscriptionPaymentLink: jest.fn(),
      reconcileFee: jest.fn(),
    };
    audit = { log: jest.fn().mockResolvedValue(undefined) };
    communities = {
      findActiveForDonations: jest.fn().mockResolvedValue({
        slug: 'devparana',
        level: 'integrada',
        status: 'active',
      }),
    };

    const module: TestingModule = await Test.createTestingModule({
      controllers: [StripeController],
      providers: [
        { provide: StripeService, useValue: service },
        { provide: CommunitiesService, useValue: communities },
        { provide: AuditService, useValue: audit },
      ],
    }).compile();

    controller = module.get<StripeController>(StripeController);
  });

  const authedReq = {
    user: {
      sub: uuid(5),
      githubId: '55',
      handle: 'donor',
      name: 'Donor',
      email: 'd@d.com',
      avatarUrl: '',
      roles: [MemberRole.MEMBRO],
    },
  };

  describe('getMyDonations', () => {
    it('should return donations for authenticated user', async () => {
      service.getMyDonations.mockResolvedValue([]);
      const result = await controller.getMyDonations(authedReq);
      expect(result).toEqual([]);
      expect(service.getMyDonations).toHaveBeenCalledWith(uuid(5), 1, 20);
    });
  });

  describe('getClubMembers', () => {
    it('should return public club members', async () => {
      service.getClubMembers.mockResolvedValue({ items: [], total: 0 });

      const result = await controller.getClubMembers();

      expect(result).toEqual({ items: [], total: 0 });
      expect(service.getClubMembers).toHaveBeenCalled();
    });
  });

  describe('getBusinessMembers', () => {
    it('should return public business members', async () => {
      service.getBusinessMembers.mockResolvedValue({ items: [], total: 0 });

      const result = await controller.getBusinessMembers();

      expect(result).toEqual({ items: [], total: 0 });
      expect(service.getBusinessMembers).toHaveBeenCalled();
    });
  });

  describe('getMySubscriptions', () => {
    it('should return subscriptions', async () => {
      service.getMySubscriptions.mockResolvedValue([]);
      const result = await controller.getMySubscriptions(authedReq);
      expect(result).toEqual([]);
      expect(service.getMySubscriptions).toHaveBeenCalledWith(uuid(5), 1, 20);
    });
  });

  describe('cancelSubscription', () => {
    it('should cancel subscription', async () => {
      service.cancelSubscription.mockResolvedValue({
        cancelAtPeriodEnd: true,
        currentPeriodEnd: 123,
      });
      const result = await controller.cancelSubscription('sub_1', authedReq);
      expect(result.cancelAtPeriodEnd).toBe(true);
      expect(service.cancelSubscription).toHaveBeenCalledWith('sub_1', uuid(5));
    });
  });

  describe('getSubscriptionPaymentLink', () => {
    it('pede o link em nome do membro autenticado', async () => {
      service.getSubscriptionPaymentLink.mockResolvedValue({
        url: 'https://invoice.stripe.com/i/exemplo',
      });
      const result = await controller.getSubscriptionPaymentLink(
        'sub_1',
        authedReq,
      );
      expect(result).toEqual({ url: 'https://invoice.stripe.com/i/exemplo' });
      expect(service.getSubscriptionPaymentLink).toHaveBeenCalledWith(
        'sub_1',
        uuid(5),
      );
    });
  });

  describe('createCheckoutSession', () => {
    it.each([100, 100_001, 5_000_000])(
      'accepts boundary amount %p cents for an authenticated donor',
      async (amount) => {
        service.createCheckoutSession.mockResolvedValue({
          clientSecret: 'cs_boundary',
        });

        await expect(
          controller.createCheckoutSession(
            { ...authedReq, headers: {} },
            undefined,
            undefined,
            { amount, communityId: 'tesouro-geral' },
          ),
        ).resolves.toEqual({ clientSecret: 'cs_boundary' });
        expect(service.createCheckoutSession).toHaveBeenCalledWith(
          expect.objectContaining({ amountCents: amount }),
        );
      },
    );

    it('should throw UnauthorizedException for anonymous donation > R$100', async () => {
      await expect(
        controller.createCheckoutSession(
          { user: undefined, headers: {} },
          undefined,
          undefined,
          { amount: 10_001, communityId: 'test' },
        ),
      ).rejects.toThrow(UnauthorizedException);
    });

    it('should allow anonymous donation ≤ R$100', async () => {
      service.createCheckoutSession.mockResolvedValue({
        clientSecret: 'cs_test',
      });

      const result = await controller.createCheckoutSession(
        { user: undefined, headers: {} },
        undefined,
        undefined,
        { amount: 10_000, communityId: 'test' },
      );

      expect(result).toEqual({ clientSecret: 'cs_test' });
      expect(service.createCheckoutSession).toHaveBeenCalledWith(
        expect.objectContaining({
          memberId: undefined,
          githubHandle: undefined,
        }),
      );
    });

    it('rejects donation directed to a partner community', async () => {
      communities.findActiveForDonations.mockResolvedValue(null);

      await expect(
        controller.createCheckoutSession(
          { ...authedReq, headers: {} },
          undefined,
          undefined,
          { amount: 1000, communityId: 'parceira' },
        ),
      ).rejects.toThrow(BadRequestException);
      expect(service.createCheckoutSession).not.toHaveBeenCalled();
    });

    it('rejects donation directed to an unknown or inactive community', async () => {
      communities.findActiveForDonations.mockResolvedValue(null);

      await expect(
        controller.createCheckoutSession(
          { ...authedReq, headers: {} },
          undefined,
          undefined,
          { amount: 1000, communityId: 'desconhecida' },
        ),
      ).rejects.toThrow(BadRequestException);
      expect(service.createCheckoutSession).not.toHaveBeenCalled();
    });

    it('preserves the existing CamposTech checkout as integrated', async () => {
      communities.findActiveForDonations.mockResolvedValue({
        slug: 'campostechpg',
        level: 'integrada',
        status: 'active',
      });
      service.createCheckoutSession.mockResolvedValue({
        clientSecret: 'secret',
      });

      await expect(
        controller.createCheckoutSession(
          { ...authedReq, headers: {} },
          undefined,
          undefined,
          { amount: 1000, communityId: 'campostechpg' },
        ),
      ).resolves.toEqual({ clientSecret: 'secret' });
      expect(communities.findActiveForDonations).toHaveBeenCalledWith(
        'campostechpg',
      );
    });

    it('preserves general donations to the legacy treasury destination', async () => {
      service.createCheckoutSession.mockResolvedValue({
        clientSecret: 'general-secret',
      });

      await expect(
        controller.createCheckoutSession(
          { ...authedReq, headers: {} },
          undefined,
          undefined,
          { amount: 1000, communityId: 'tesouro-geral' },
        ),
      ).resolves.toEqual({ clientSecret: 'general-secret' });
      expect(communities.findActiveForDonations).not.toHaveBeenCalled();
    });

    it('should pass memberId for authenticated user', async () => {
      service.createCheckoutSession.mockResolvedValue({
        clientSecret: 'cs_test',
      });

      await controller.createCheckoutSession(
        { ...authedReq, headers: {} },
        undefined,
        undefined,
        {
          amount: 50_000,
          communityId: 'devparana',
        },
      );

      expect(service.createCheckoutSession).toHaveBeenCalledWith(
        expect.objectContaining({ memberId: uuid(5), githubHandle: 'donor' }),
      );
    });
  });

  describe('createCompanyOneTimeCheckoutSession', () => {
    it('requires companyId', async () => {
      await expect(
        controller.createCompanyOneTimeCheckoutSession(
          { ...authedReq, headers: {} },
          undefined,
          undefined,
          { companyId: '', amount: 1000, communityId: 'tesouro-geral' },
        ),
      ).rejects.toThrow(BadRequestException);
      expect(service.createCompanyOneTimeCheckoutSession).not.toHaveBeenCalled();
    });

    it('rejects an unknown or inactive community before calling Stripe', async () => {
      communities.findActiveForDonations.mockResolvedValue(null);

      await expect(
        controller.createCompanyOneTimeCheckoutSession(
          { ...authedReq, headers: {} },
          undefined,
          undefined,
          { companyId: uuid(3), amount: 1000, communityId: 'inativa' },
        ),
      ).rejects.toThrow(BadRequestException);
      expect(service.createCompanyOneTimeCheckoutSession).not.toHaveBeenCalled();
    });

    it('passes the authenticated responsible and return context to the service', async () => {
      service.createCompanyOneTimeCheckoutSession.mockResolvedValue({ clientSecret: 'secret' });

      await expect(
        controller.createCompanyOneTimeCheckoutSession(
          { ...authedReq, headers: { origin: 'https://codaqui.dev' } },
          undefined,
          undefined,
          {
            companyId: uuid(3),
            amount: 2500,
            communityId: 'devparana',
            uiMode: 'embedded_page',
            returnPath: '/participe/apoiar?modo=empresa&apoio=unica',
          },
        ),
      ).resolves.toEqual({ clientSecret: 'secret' });
      expect(service.createCompanyOneTimeCheckoutSession).toHaveBeenCalledWith({
        companyId: uuid(3),
        memberId: uuid(5),
        email: 'd@d.com',
        amountCents: 2500,
        communityId: 'devparana',
        originUrl: 'http://localhost:3000',
        uiMode: 'embedded_page',
        returnPath: '/participe/apoiar?modo=empresa&apoio=unica',
      });
    });
  });

  describe('reconcileFee', () => {
    const reconciliation = {
      status: 'created',
      paymentIntentId: 'pi_reconcile',
      chargeId: 'ch_reconcile',
      balanceTransactionId: 'txn_reconcile',
      feeReferenceId: 'stripe-fee:txn_reconcile',
      feeCents: 837,
      transactionId: uuid(99),
    };

    it('reconciles and audits a newly created fee', async () => {
      service.reconcileFee.mockResolvedValue(reconciliation);

      const result = await controller.reconcileFee(authedReq, {
        paymentIntentId: 'pi_reconcile',
      });

      expect(result).toEqual(reconciliation);
      expect(service.reconcileFee).toHaveBeenCalledWith('pi_reconcile');
      expect(audit.log).toHaveBeenCalledWith({
        action: AuditAction.STRIPE_FEE_RECONCILED,
        actorId: uuid(5),
        actorHandle: 'donor',
        targetId: uuid(99),
        targetType: 'transaction',
        details: {
          paymentIntentId: 'pi_reconcile',
          chargeId: 'ch_reconcile',
          balanceTransactionId: 'txn_reconcile',
          feeCents: 837,
        },
      });
    });

    it('does not audit an existing fee as a new reconciliation', async () => {
      service.reconcileFee.mockResolvedValue({
        ...reconciliation,
        status: 'already_exists',
      });

      await controller.reconcileFee(authedReq, {
        paymentIntentId: 'pi_reconcile',
      });

      expect(audit.log).not.toHaveBeenCalled();
    });
  });

  describe('handleWebhook', () => {
    it('should throw when signature header is missing', async () => {
      await expect(
        controller.handleWebhook(undefined as any, {
          rawBody: Buffer.from('body'),
        }),
      ).rejects.toThrow(BadRequestException);
    });

    it('should throw when rawBody is missing', async () => {
      await expect(
        controller.handleWebhook('sig', { rawBody: undefined }),
      ).rejects.toThrow(BadRequestException);
    });

    it('should process valid webhook', async () => {
      service.handleWebhookEvent.mockResolvedValue({ received: true });

      const result = await controller.handleWebhook('sig_valid', {
        rawBody: Buffer.from('body'),
      });

      expect(result).toEqual({ received: true });
    });
  });
});
