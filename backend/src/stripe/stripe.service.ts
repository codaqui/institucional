import {
  Injectable,
  Logger,
  BadRequestException,
  BadGatewayException,
  ConflictException,
  ForbiddenException,
  InternalServerErrorException,
  NotFoundException,
} from '@nestjs/common';
import { Cron } from '@nestjs/schedule';
import { InjectRepository } from '@nestjs/typeorm';
import { type EntityManager, Like, Repository } from 'typeorm';
import { randomUUID } from 'node:crypto';
import Stripe from 'stripe';
import { LedgerService } from '../ledger/ledger.service';
import { AccountType } from '../ledger/entities/account.entity';
import { Transaction } from '../ledger/entities/transaction.entity';
import { ClubService } from '../club/club.service';
import { CompaniesService } from '../companies/companies.service';
import { CompanyStatus } from '../companies/entities/company.entity';
import { EventOrder, OrderStatus } from '../events/entities/event-order.entity';
import {
  EventRegistration,
  RegistrationStatus,
} from '../events/entities/event-registration.entity';
import { TicketType } from '../events/entities/ticket-type.entity';
import { ManagedEvent } from '../events/entities/managed-event.entity';
import { ExternalEventActivation } from '../events/entities/external-event-activation.entity';
import { Member } from '../members/entities/member.entity';
import { EmailService } from '../notifications/email.service';
import { EMAIL_TEMPLATE_SUBSCRIPTION_PAYMENT_FAILED } from '../notifications/default-templates';
import {
  DONATION_AMOUNT_MESSAGE,
  MAX_DONATION_CENTS,
  MIN_DONATION_CENTS,
} from './dto/create-checkout-session.dto';

/** Status em que a Stripe ainda cobra a fatura e o membro precisa agir. */
const PAYMENT_PENDING_STATUSES = new Set<string>(['past_due', 'unpaid']);

export type CheckoutInterval = 'month' | 'year';
export type CheckoutUiMode = 'embedded_page' | 'hosted';

/**
 * Referência determinística de um estorno de ingresso no ledger, derivada do
 * refund Stripe real (`re_…`). Compartilhada pelos caminhos admin (objeto
 * retornado por `refunds.create`) e webhook (`charge.refunds.data`), assim
 * ambos convergem para o MESMO lançamento — o unique de `referenceId` (23505)
 * é a trava exactly-once final. Mantém o prefixo `event-ticket-refund:<orderId>:`
 * para compatibilidade com entradas históricas `<ts>` e com o cálculo de gap.
 */
export function eventTicketRefundReferenceId(
  orderId: string,
  refundId: string,
): string {
  return `event-ticket-refund:${orderId}:${refundId}`;
}

export interface CreateCheckoutDto {
  amountCents: number;
  communityId: string;
  memberId?: string;
  githubHandle?: string;
  email?: string;
  /** Origem (scheme://host) já validada pelo controller; usada para montar return_url/cancel_url. */
  originUrl?: string;
  /**
   * Caminho relativo (ex: `/comunidades/tisocial/apoiar`) onde o Stripe
   * redireciona o usuário. Default: `/participe/apoiar`. Importante para
   * deploys whitelabel — preserva o contexto da comunidade no retorno.
   */
  returnPath?: string;
  /** 'embedded_page' renderiza na página; 'hosted' redireciona para Stripe (legado) */
  uiMode?: CheckoutUiMode;
  /** Se definido, cria uma assinatura recorrente */
  recurring?: { interval: CheckoutInterval };
}

export interface CreateCompanyOneTimeCheckoutInput {
  companyId: string;
  memberId: string;
  email?: string;
  amountCents: number;
  communityId: string;
  originUrl?: string;
  uiMode?: CheckoutUiMode;
  returnPath?: string;
}

function resolveDonationTypeLabel({ companyId, isSubscription, interval }: {
  companyId?: string;
  isSubscription: boolean;
  interval?: CheckoutInterval;
}): string {
  if (companyId) {
    return isSubscription
      ? 'Assinatura mensal empresarial'
      : 'Doação empresarial única';
  }
  if (isSubscription) return `Assinatura ${interval === 'year' ? 'anual' : 'mensal'}`;
  return 'Doação';
}

function buildDonationDescription({ typeLabel, companyId, companyName, memberId, githubHandle, isSubscription, sessionId }: {
  typeLabel: string;
  companyId?: string;
  companyName?: string;
  memberId?: string;
  githubHandle?: string;
  isSubscription: boolean;
  sessionId: string;
}): string {
  if (companyId) {
    const nameLabel = companyName ?? companyId;
    const responsibleLabel = !isSubscription && memberId
      ? ` | Responsável: [${memberId}]`
      : '';
    return `${typeLabel} — Empresa: ${nameLabel} [${companyId}]${responsibleLabel} — Sessão ${sessionId}`;
  }

  const displayName = githubHandle ? `@${githubHandle}` : (memberId ?? 'anônimo');
  return memberId
    ? `${typeLabel} de ${displayName} [${memberId}] — Sessão ${sessionId}`
    : `${typeLabel} anônima — Sessão ${sessionId}`;
}

function buildDonationEntityLabel({ companyId, companyName, memberId }: {
  companyId?: string;
  companyName?: string;
  memberId?: string;
}): string {
  if (companyId) return ` | empresa: ${companyName ?? companyId}`;
  if (memberId) return ` | membro: ${memberId}`;
  return ' (anônimo)';
}

export interface MemberSummary {
  memberId: string;
  githubHandle: string;
  membershipType?: 'owner' | 'collaborator';
}

/** @deprecated Use MemberSummary */
export type ClubMemberSummary = MemberSummary;
/** @deprecated Use MemberSummary */
export type BusinessMemberSummary = MemberSummary;

@Injectable()
export class StripeService {
  private readonly stripe: Stripe;
  private readonly logger = new Logger(StripeService.name);

  constructor(
    private readonly ledgerService: LedgerService,
    @InjectRepository(Transaction)
    private readonly txRepo: Repository<Transaction>,
    private readonly clubService: ClubService,
    private readonly companiesService: CompaniesService,
    @InjectRepository(EventOrder)
    private readonly eventOrderRepo: Repository<EventOrder>,
    @InjectRepository(EventRegistration)
    private readonly eventRegistrationRepo: Repository<EventRegistration>,
    @InjectRepository(TicketType)
    private readonly ticketTypeRepo: Repository<TicketType>,
    @InjectRepository(ManagedEvent)
    private readonly managedEventRepo: Repository<ManagedEvent>,
    @InjectRepository(ExternalEventActivation)
    private readonly activationRepo: Repository<ExternalEventActivation>,
    @InjectRepository(Member)
    private readonly memberRepo: Repository<Member>,
    private readonly emailService: EmailService,
  ) {
    this.stripe = new Stripe(process.env.STRIPE_SECRET_KEY || 'sk_test_fake');
  }

  /**
   * Sanitiza returnPath: tem que ser caminho relativo começando em `/` e
   * não pode ser protocol-relative (`//host`) — evita open redirect.
   */
  private sanitizeReturnPath(returnPath: string | undefined): string {
    if (!returnPath) return '/participe/apoiar';
    if (!returnPath.startsWith('/')) return '/participe/apoiar';
    if (returnPath.startsWith('//')) return '/participe/apoiar';
    return returnPath;
  }

  /**
   * Monta return_url/success_url respeitando query params já presentes no path
   * (ex.: `/eventos/detalhe?source=internal&id=...&status=success`).
   */
  private buildReturnUrl(
    baseUrl: string,
    safePath: string,
    status: 'success' | 'cancelled',
    withSessionId: boolean,
  ): string {
    const separator = safePath.includes('?') ? '&' : '?';
    let url = `${baseUrl}${safePath}${separator}status=${status}`;
    if (withSessionId) {
      url += '&session_id={CHECKOUT_SESSION_ID}';
    }
    return url;
  }

  private buildLineItem(
    amountCents: number,
    productName: string,
    productDescription: string,
    isSubscription: boolean,
    recurring: CreateCheckoutDto['recurring'],
  ): Stripe.Checkout.SessionCreateParams.LineItem {
    return {
      quantity: 1,
      price_data: {
        currency: 'brl',
        product_data: { name: productName, description: productDescription },
        unit_amount: amountCents,
        ...(isSubscription &&
          recurring && {
            recurring: { interval: recurring.interval },
          }),
      },
    };
  }

  private buildCheckoutMetadata(
    dto: CreateCheckoutDto,
    isSubscription: boolean,
  ): Record<string, string> {
    const { amountCents, communityId, memberId, githubHandle, recurring } = dto;
    return {
      communityId,
      amountCents: String(amountCents),
      isSubscription: String(isSubscription),
      ...(recurring && { interval: recurring.interval }),
      ...(memberId && { memberId }),
      ...(githubHandle && { githubHandle }),
    };
  }

  /**
   * Cria sessão de checkout Stripe.
   *
   * Modos:
   *  - embedded (padrão): retorna { clientSecret } para EmbeddedCheckout
   *  - hosted: retorna { sessionId, url } para redirect
   *
   * Frequências:
   *  - sem recurring → mode: 'payment' (pagamento único)
   *  - com recurring → mode: 'subscription' (mensal/anual)
   *
   * Regras de acesso:
   *  - Até R$ 100 (único ou recorrente): aceito anônimo
   *  - Acima de R$ 100: requer memberId (controlado no controller)
   */
  async createCheckoutSession(dto: CreateCheckoutDto) {
    const {
      amountCents,
      communityId,
      memberId,
      githubHandle,
      uiMode = 'embedded_page',
      recurring,
      email,
      originUrl,
      returnPath,
    } = dto;

    if (amountCents <= 0)
      throw new BadRequestException('Amount must be positive');

    const baseUrl =
      originUrl || process.env.FRONTEND_URL || 'http://localhost:3000';
    const safePath = this.sanitizeReturnPath(returnPath);
    const returnUrl = this.buildReturnUrl(baseUrl, safePath, 'success', true);
    const cancelUrl = this.buildReturnUrl(
      baseUrl,
      safePath,
      'cancelled',
      false,
    );

    const isSubscription = !!recurring;
    const mode: Stripe.Checkout.SessionCreateParams['mode'] = isSubscription
      ? 'subscription'
      : 'payment';

    const displayName = githubHandle ? `@${githubHandle}` : 'Doador';
    const communityName =
      communityId === 'tesouro-geral' ? 'Codaqui' : `Comunidade ${communityId}`;
    const productName = `Apoio à ${communityName}`;
    const typeDescription = isSubscription ? 'Assinatura' : 'Doação';
    const productDescription = memberId
      ? `${typeDescription} de ${displayName} via Portal Codaqui`
      : 'Doação anônima via Portal Codaqui';

    const lineItem = this.buildLineItem(
      amountCents,
      productName,
      productDescription,
      isSubscription,
      recurring,
    );

    const metadata = this.buildCheckoutMetadata(dto, isSubscription);

    const sessionParams = {
      line_items: [lineItem],
      mode,
      metadata,
      payment_method_configuration: process.env.STRIPE_PMC_ID || undefined,
      ...(isSubscription && { subscription_data: { metadata } }),
      ...(email && { customer_email: email }),
      ...(uiMode === 'embedded_page'
        ? { ui_mode: 'embedded_page' as const, return_url: returnUrl }
        : { success_url: returnUrl, cancel_url: cancelUrl }),
    } as Stripe.Checkout.SessionCreateParams;

    const session = await this.stripe.checkout.sessions.create(sessionParams);

    if (uiMode === 'embedded_page') {
      return { clientSecret: session.client_secret };
    }
    return { sessionId: session.id, url: session.url };
  }

  // ---------------------------------------------------------------------------
  // Event tickets (Fase 2) — checkout dedicado + refund
  // ---------------------------------------------------------------------------

  /**
   * Checkout Session para venda de ingressos de eventos (próprios ou externos).
   * Metadata obrigatória: { entityType: 'event-ticket', eventId, orderId, communityId }.
   *
   * Modos:
   *  - 'hosted' (padrão): redireciona para a página do Stripe (retorna url).
   *  - 'embedded_page': renderiza dentro da página do evento (retorna clientSecret).
   */
  async createEventTicketCheckoutSession(params: {
    productName: string;
    productDescription?: string;
    unitAmountCents: number;
    quantity: number;
    email?: string;
    metadata: Record<string, string>;
    returnPath?: string;
    uiMode?: 'hosted' | 'embedded_page';
  }): Promise<
    | { sessionId: string; url: string | null; clientSecret?: undefined }
    | { sessionId: string; clientSecret: string | null; url?: undefined }
  > {
    const baseUrl = process.env.FRONTEND_URL || 'http://localhost:3000';
    const safePath = this.sanitizeReturnPath(params.returnPath ?? '/eventos');
    const uiMode = params.uiMode ?? 'hosted';

    const expiresAt = await this.resolveEventOrderExpiresAt(
      params.metadata.orderId,
    );

    const sessionParams: Stripe.Checkout.SessionCreateParams = {
      line_items: [
        {
          quantity: params.quantity,
          price_data: {
            currency: 'brl',
            product_data: {
              name: params.productName,
              ...(params.productDescription && {
                description: params.productDescription,
              }),
            },
            unit_amount: params.unitAmountCents,
          },
        },
      ],
      mode: 'payment',
      metadata: params.metadata,
      payment_method_configuration: process.env.STRIPE_PMC_ID || undefined,
      ...(expiresAt && { expires_at: expiresAt }),
      ...(params.email && { customer_email: params.email }),
      ...(uiMode === 'embedded_page'
        ? {
            ui_mode: 'embedded_page' as const,
            return_url: this.buildReturnUrl(baseUrl, safePath, 'success', true),
          }
        : {
            success_url: this.buildReturnUrl(
              baseUrl,
              safePath,
              'success',
              true,
            ),
            cancel_url: this.buildReturnUrl(
              baseUrl,
              safePath,
              'cancelled',
              false,
            ),
          }),
    };

    const session = await this.stripe.checkout.sessions.create(sessionParams);

    if (uiMode === 'embedded_page') {
      return { sessionId: session.id, clientSecret: session.client_secret };
    }
    return { sessionId: session.id, url: session.url };
  }

  /**
   * Alinha a expiração da sessão à da order (janela de reserva de quota):
   * sem isso a sessão valeria 24h e um pagamento após a expiração da order
   * viraria dinheiro sem ingresso (webhook ignora order expirada).
   *
   * A Stripe exige expires_at entre 30min e 24h após a criação da sessão.
   * Como a order expira em exatos 30min e a sessão é criada alguns instantes
   * depois, aplicamos o mínimo aceito quando a janela restante for menor —
   * divergência residual de segundos, mitigada pelo guard de status do webhook.
   */
  private async resolveEventOrderExpiresAt(
    orderId: string | undefined,
  ): Promise<number | undefined> {
    if (!orderId) return undefined;
    const order = await this.eventOrderRepo.findOneBy({ id: orderId });
    if (!order?.expiresAt) return undefined;
    const MIN_SESSION_EXPIRATION_SECONDS = 30 * 60;
    const minEpoch =
      Math.floor(Date.now() / 1000) + MIN_SESSION_EXPIRATION_SECONDS;
    return Math.max(Math.floor(order.expiresAt.getTime() / 1000), minEpoch);
  }

  /**
   * Estorno de order de evento. Sem `amountCents`, devolve toda a quantia
   * restante do charge (Stripe só permite até o valor não estornado).
   *
   * Retorna o refund criado — o caller usa `refund.id` como identidade do
   * lançamento no ledger. `idempotencyKey` estável (mesma requisição lógica →
   * mesma chave) faz retry/concorrência convergirem para UM refund na Stripe.
   */
  createEventTicketRefund(
    paymentIntentId: string,
    amountCents?: number,
    idempotencyKey?: string,
  ): Promise<Stripe.Refund> {
    return this.stripe.refunds.create(
      {
        payment_intent: paymentIntentId,
        ...(amountCents !== undefined && { amount: amountCents }),
      },
      idempotencyKey ? { idempotencyKey } : undefined,
    );
  }

  // ---------------------------------------------------------------------------
  // Webhook handlers
  // ---------------------------------------------------------------------------

  async handleWebhookEvent(signature: string, payload: Buffer) {
    const webhookSecret = process.env.STRIPE_WEBHOOK_SECRET;
    const isDev = process.env.NODE_ENV === 'development';
    let event: Stripe.Event;

    try {
      if (!webhookSecret) {
        throw new Error(
          'STRIPE_WEBHOOK_SECRET não definido. ' +
            (isDev
              ? 'Use o Stripe CLI: stripe listen --forward-to localhost:3001/stripe/webhook'
              : 'Configure o secret em produção.'),
        );
      }
      event = this.stripe.webhooks.constructEvent(
        payload,
        signature,
        webhookSecret,
      );
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : 'Erro desconhecido';
      this.logger.error(
        `Falha na verificação da assinatura do webhook: ${message}`,
      );
      throw new BadRequestException(`Webhook Error: ${message}`);
    }

    switch (event.type) {
      case 'checkout.session.completed':
      case 'checkout.session.async_payment_succeeded':
        await this.handleCheckoutCompleted(event.data.object);
        break;
      case 'checkout.session.async_payment_failed': {
        const session = event.data.object;
        this.logger.warn(
          `Pagamento assíncrono falhou: session ${session.id}${
            session.metadata?.orderId
              ? ` | order ${session.metadata.orderId}`
              : ''
          }`,
        );
        break;
      }
      case 'invoice.payment_succeeded':
        await this.handleInvoicePaymentSucceeded(event.data.object);
        break;
      case 'invoice.payment_failed':
        await this.handleInvoicePaymentFailed(event.data.object);
        break;
      case 'charge.refunded':
        await this.handleChargeRefunded(event.data.object);
        break;
      case 'charge.succeeded':
      case 'charge.updated':
        await this.handleChargeFinalized(event.data.object);
        break;
      case 'customer.subscription.deleted':
        await this.handleSubscriptionDeleted(event.data.object);
        break;
      case 'customer.subscription.updated':
        await this.handleSubscriptionUpdated(event.data.object);
        break;
      default:
        this.logger.debug(`Evento ignorado: ${event.type}`);
    }

    return { received: true };
  }

  /**
   * checkout.session.completed — dispara para payments e subscriptions (1ª cobrança).
   * Para subscriptions, o ledger é atualizado aqui (1ª cobrança) e depois em
   * invoice.payment_succeeded (cobranças seguintes).
   */
  private async handleCheckoutCompleted(session: Stripe.Checkout.Session) {
    // Métodos assíncronos (boleto/Pix) disparam completed ainda sem pagamento;
    // o registro acontece em checkout.session.async_payment_succeeded.
    if (session.payment_status === 'unpaid') {
      this.logger.log(
        `checkout.session.completed com payment_status=unpaid (session ${session.id}) — aguardando async_payment_succeeded`,
      );
      return;
    }

    // Branch Fase 2: venda de ingressos de eventos próprios
    if (session.metadata?.entityType === 'event-ticket') {
      await this.handleEventTicketCheckoutCompleted(session);
      return;
    }

    const isSubscription = session.metadata?.isSubscription === 'true';

    if (
      await this.processBusinessSubscriptionCheckout(session, isSubscription)
    ) {
      return;
    }

    // Evita duplicata: para assinaturas PF, ignoramos o Checkout Session e
    // registramos a doação apenas quando a Fatura (Invoice) for paga.
    if (isSubscription) {
      this.logger.debug(
        'checkout.session.completed: Ignorado para assinatura (transferido para invoice.payment_succeeded)',
      );
      return;
    }

    const amountReais = this.resolveCheckoutAmountReais(session.amount_total);
    if (amountReais === null) {
      this.logger.warn(
        `Webhook recebido com amount_total inválido: ${session.amount_total ?? 0}`,
      );
      return;
    }

    const companyName = await this.resolveCompanyName(
      session.metadata?.entityType,
      session.metadata?.companyId,
    );
    const checkoutMetadata = this.resolveCheckoutDonationMetadata(
      session,
      amountReais,
      isSubscription,
      companyName,
    );

    // Falha na escrita NÃO pode ser engolida: ack 200 impediria o retry da
    // Stripe e a doação ficaria fora do ledger. Propaga para o controller
    // responder erro e a Stripe reentregar (idempotente por referenceId).
    await this.recordDonationToLedger(checkoutMetadata);
    // Captura inline da taxa Stripe (resolve race com charge.succeeded)
    if (typeof session.payment_intent === 'string') {
      await this.captureFeeFromPaymentIntent(session.payment_intent);
    }
  }

  private async handleInvoicePaymentSucceeded(invoice: Stripe.Invoice) {
    // A 1ª cobrança (subscription_create) e as subsequentes (subscription_cycle)
    // agora são processadas magicamente aqui.

    const subscriptionId = this.resolveInvoiceSubscriptionId(invoice);
    const subscription = subscriptionId
      ? await this.stripe.subscriptions.retrieve(subscriptionId)
      : null;

    if (!subscription) {
      this.logger.warn('invoice.payment_succeeded sem subscription');
      return;
    }
    const resolvedSubscriptionId = subscription.id;

    const communityId = subscription.metadata?.communityId ?? 'tesouro-geral';
    const memberId = subscription.metadata?.memberId;
    const companyId = subscription.metadata?.companyId;
    const entityType = subscription.metadata?.entityType;
    const amountCents = invoice.amount_paid;
    if (amountCents <= 0) return;

    const amountReais = amountCents / 100;
    const paymentIntentId = this.resolveInvoicePaymentIntentId(invoice);

    // Para empresas, busca o nome para exibição na descrição do ledger
    const companyName = await this.resolveCompanyName(entityType, companyId);

    // Falha na escrita propaga erro (sem ack 200) para a Stripe reentregar;
    // o retry é idempotente por referenceId. O crédito de SortCoins abaixo só
    // roda quando o ledger confirmou, e tem referência idempotente própria.
    await this.recordDonationToLedger({
      communityId,
      memberId,
      githubHandle: subscription.metadata?.githubHandle,
      companyId: entityType === 'business' ? companyId : undefined,
      companyName,
      amountReais,
      sessionId: invoice.id,
      paymentIntentId,
      isSubscription: true,
      interval: subscription.metadata?.interval as CheckoutInterval | undefined,
    });
    // Captura inline da taxa Stripe (resolve race com charge.succeeded)
    if (paymentIntentId.startsWith('pi_')) {
      await this.captureFeeFromPaymentIntent(paymentIntentId);
    }

    // A recuperação compartilha o lock da conciliação mesmo que o evento
    // customer.subscription.updated se perca.
    if (entityType === 'business' || memberId) {
      await this.syncSubscription(subscription.id);
    }

    // SortCoins só é creditado DEPOIS que o ledger confirmou (falha na escrita
    // propaga erro acima, para a Stripe reentregar tudo idempotentemente).
    // O crédito segue best-effort: falhar não deve perder a renovação já
    // registrada — e tem referência idempotente própria (`stripe-pi:<pi>`).
    try {
      await this.processInvoiceCoinCredit({
        entityType,
        subscription,
        subscriptionId,
        resolvedSubscriptionId,
        amountReais,
        paymentIntentId,
        companyId,
        memberId,
      });
    } catch (error: unknown) {
      const message =
        error instanceof Error ? error.message : 'Erro desconhecido';
      this.logger.error(`Falha ao creditar SortCoins da invoice: ${message}`);
    }
  }

  /**
   * customer.subscription.deleted — assinatura cancelada.
   * Para empresas: suspende a empresa e congela a carteira.
   * Para membros PF: congela os SortCoins na hora e grava `canceled`, para a
   * linha de acompanhamento não ficar em past_due.
   * Erro propaga: sem ACK 200, a Stripe reentrega, e os passos são idempotentes.
   */
  private async handleSubscriptionDeleted(
    subscription: Stripe.Subscription,
  ): Promise<void> {
    this.logger.log(`Assinatura cancelada: ${subscription.id}`);

    const entityType = subscription.metadata?.entityType;
    const memberId = subscription.metadata?.memberId;

    if (entityType === 'business') {
      await this.companiesService.suspendFromSubscriptionDeleted(
        subscription.id,
      );
    } else if (memberId) {
      await this.clubService.freezeCoin(memberId);
      await this.clubService.trackSubscriptionStatus(
        memberId,
        subscription.id,
        'canceled',
      );
    }
  }

  /**
   * customer.subscription.updated — grava o status para a carência de
   * `past_due > 3 dias` (empresa e PF) e descongela na volta a `active`.
   * Busca a assinatura de novo: a Stripe não garante a ordem dos eventos, e
   * uma reentrega atrasada não pode gravar um status velho.
   * Erro propaga para a Stripe reentregar.
   */
  private async handleSubscriptionUpdated(
    subscription: Stripe.Subscription,
  ): Promise<void> {
    await this.syncSubscription(subscription.id);
  }

  private async syncSubscription(
    subscriptionId: string,
  ): Promise<Stripe.Subscription> {
    const queryRunner = this.memberRepo.manager.connection.createQueryRunner();
    const lockKey = `stripe-subscription:${subscriptionId}`;
    let locked = false;
    await queryRunner.connect();
    try {
      await queryRunner.query('SELECT pg_advisory_lock(hashtext($1))', [lockKey]);
      locked = true;
      const subscription = await this.stripe.subscriptions.retrieve(
        subscriptionId,
        { expand: ['latest_invoice'] },
        { timeout: 5_000, maxNetworkRetries: 1 },
      );
      await queryRunner.startTransaction();
      try {
        await this.trackSubscription(subscription, queryRunner.manager);
        await queryRunner.commitTransaction();
      } catch (error) {
        await queryRunner.rollbackTransaction();
        throw error;
      }
      return subscription;
    } finally {
      try {
        if (locked) {
          await queryRunner.query('SELECT pg_advisory_unlock(hashtext($1))', [
            lockKey,
          ]);
        }
      } finally {
        await queryRunner.release();
      }
    }
  }

  /** Grava o status atual da assinatura na tabela de acompanhamento certa. */
  private async trackSubscription(
    subscription: Stripe.Subscription,
    manager: EntityManager,
  ): Promise<void> {
    const metadata = subscription.metadata ?? {};
    if (metadata.entityType === 'business') {
      if (metadata.companyId) {
        await this.companiesService.trackSubscriptionStatus(
          metadata.companyId,
          subscription.id,
          subscription.status,
          manager,
        );
      }
      return;
    }
    if (metadata.memberId) {
      await this.clubService.trackSubscriptionStatus(
        metadata.memberId,
        subscription.id,
        subscription.status,
        manager,
      );
    }
  }

  /**
   * invoice.payment_failed — a Stripe deixa a assinatura em `past_due` e
   * tenta de novo. Grava o status (começa a carência) e avisa o membro por
   * e-mail, uma vez por fatura.
   */
  private async handleInvoicePaymentFailed(
    invoice: Stripe.Invoice,
  ): Promise<void> {
    const subscriptionId = this.resolveInvoiceSubscriptionId(invoice);
    if (!subscriptionId) {
      this.logger.debug(`invoice.payment_failed sem assinatura: ${invoice.id}`);
      return;
    }
    const subscription = await this.syncSubscription(subscriptionId);
    // Só ids e contagem: o log não leva e-mail nem nome.
    this.logger.warn(
      `Pagamento recusado: invoice ${invoice.id} | subscription ${subscription.id} | status ${subscription.status} | tentativa ${invoice.attempt_count}`,
    );
    await this.notifyPaymentFailed(subscription, invoice);
  }

  /**
   * Manda o aviso de pagamento pendente ao membro dono da assinatura, uma vez
   * por fatura. Só para endereço verificado no GitHub: o `email` do perfil
   * pode ser o fallback `<handle>@github.com`.
   */
  private async notifyPaymentFailed(
    subscription: Stripe.Subscription,
    invoice: Stripe.Invoice,
  ): Promise<void> {
    if (!PAYMENT_PENDING_STATUSES.has(subscription.status)) return;
    const metadata = subscription.metadata ?? {};
    const member = metadata.memberId
      ? await this.memberRepo.findOne({
          where: { id: metadata.memberId },
          select: {
            id: true,
            name: true,
            githubHandle: true,
            email: true,
            secondaryEmails: true,
          },
        })
      : null;
    if (!member) {
      this.logger.warn(
        `Aviso de pagamento sem membro: subscription ${subscription.id}`,
      );
      return;
    }
    const verified = member.secondaryEmails ?? [];
    const primary = member.email?.trim().toLowerCase();
    const to =
      verified.find((email) => email.trim().toLowerCase() === primary) ??
      verified[0];
    if (!to) {
      this.logger.warn(
        `Aviso de pagamento não enviado: membro ${member.id} sem e-mail verificado (subscription ${subscription.id})`,
      );
      return;
    }

    const interval = subscription.items.data[0]?.price?.recurring?.interval;
    const companyName = await this.resolveCompanyName(
      metadata.entityType,
      metadata.companyId,
    );
    const subscriptionName = `assinatura ${interval === 'year' ? 'anual' : 'mensal'} ${
      companyName ? `da empresa ${companyName}` : '(Tesouro Codaqui)'
    }`;
    const paymentAmount = new Intl.NumberFormat('pt-BR', {
      style: 'currency',
      currency: (invoice.currency || 'brl').toUpperCase(),
    }).format(invoice.amount_due / 100);

    await this.emailService.sendTemplateOnce(
      EMAIL_TEMPLATE_SUBSCRIPTION_PAYMENT_FAILED,
      to,
      {
        attendeeName: member.name || member.githubHandle,
        eventTitle: 'Assinatura Codaqui',
        eventStartAt: new Date(invoice.created * 1000),
        eventTimeZone: 'America/Sao_Paulo',
        subscriptionName,
        paymentAmount,
      },
      invoice.id,
    );
  }

  /**
   * Conciliação diária: pega na Stripe as assinaturas em `past_due` ou
   * `unpaid` e grava o acompanhamento e o aviso que faltarem (webhook perdido,
   * endpoint sem o evento assinado). Os dois passos são idempotentes. Uma
   * assinatura com erro não impede as outras.
   */
  @Cron('0 12 * * *') // 12:00 UTC, 09:00 em São Paulo
  async reconcilePastDueSubscriptions(): Promise<void> {
    for (const status of ['past_due', 'unpaid'] as const) {
      let startingAfter: string | undefined;
      do {
        const page = await this.listPaymentPendingSubscriptions(status, startingAfter); // NOSONAR -- cada página depende do cursor da anterior.
        for (const subscription of page.data) {
          await this.reconcileSubscription(subscription); // NOSONAR -- uma assinatura por vez, para não estourar o limite de requisições da Stripe.
        }
        startingAfter = page.has_more ? page.data.at(-1)?.id : undefined;
      } while (startingAfter);
    }
  }

  /** Uma página das assinaturas com pagamento pendente, com a última fatura expandida. */
  private listPaymentPendingSubscriptions(
    status: 'past_due' | 'unpaid',
    startingAfter?: string,
  ) {
    return this.stripe.subscriptions.list({
      status,
      limit: 100,
      expand: ['data.latest_invoice'],
      ...(startingAfter ? { starting_after: startingAfter } : {}),
    });
  }

  /** Concilia uma assinatura. Erro vai para o log e não para o cron. */
  private async reconcileSubscription(
    subscription: Stripe.Subscription,
  ): Promise<void> {
    try {
      const current = await this.syncSubscription(subscription.id);
      const invoice = current.latest_invoice;
      if (invoice && typeof invoice !== 'string') {
        await this.notifyPaymentFailed(current, invoice);
      }
    } catch (error: unknown) {
      const message =
        error instanceof Error ? error.message : 'Erro desconhecido';
      this.logger.error(
        `Falha ao conciliar assinatura ${subscription.id}: ${message}`,
      );
    }
  }

  /**
   * Link da fatura hospedada da Stripe para o membro pagar a cobrança
   * pendente. Só para o dono da assinatura; outro membro recebe o mesmo 404
   * de uma assinatura que não existe.
   */
  async getSubscriptionPaymentLink(
    subscriptionId: string,
    memberId: string,
  ): Promise<{ url: string }> {
    const notFound = new NotFoundException('Assinatura não encontrada.');
    if (!/^sub_[A-Za-z0-9]+$/.test(subscriptionId)) throw notFound;

    let subscription: Stripe.Subscription;
    try {
      subscription = await this.stripe.subscriptions.retrieve(subscriptionId, {
        expand: ['latest_invoice'],
      });
    } catch (error: unknown) {
      if ((error as { code?: string })?.code === 'resource_missing')
        throw notFound;
      throw error;
    }
    if (subscription.metadata?.memberId !== memberId) throw notFound;
    if (!PAYMENT_PENDING_STATUSES.has(subscription.status)) {
      throw new ConflictException(
        'Esta assinatura não tem pagamento pendente.',
      );
    }

    const invoice = subscription.latest_invoice;
    const url =
      invoice && typeof invoice !== 'string' && invoice.status === 'open'
        ? invoice.hosted_invoice_url
        : null;
    if (!url?.startsWith('https://')) {
      throw new ConflictException(
        'A fatura pendente não está disponível para pagamento online. Tente de novo mais tarde.',
      );
    }
    return { url };
  }

  /**
   * Cria sessão de checkout Stripe para assinatura mensal de empresa (CLUB Business).
   * Requer que o membro seja o responsável pela empresa.
   */
  async createCompanyCheckoutSession(
    companyId: string,
    memberId: string,
    originUrl?: string,
    subscriptionAmountCents?: number,
  ) {
    const company = await this.companiesService.findById(companyId);
    if (company?.responsibleMemberId !== memberId) {
      throw new ForbiddenException(
        'Sem permissão para criar checkout desta empresa',
      );
    }

    const MIN_AMOUNT_CENTS = 20_000; // R$ 200,00
    const configuredAmount = company.subscriptionAmountCents;
    let amountCents = MIN_AMOUNT_CENTS;
    if (
      subscriptionAmountCents &&
      subscriptionAmountCents >= MIN_AMOUNT_CENTS
    ) {
      amountCents = subscriptionAmountCents;
    } else if (configuredAmount && configuredAmount >= MIN_AMOUNT_CENTS) {
      amountCents = configuredAmount;
    }

    if (company.subscriptionAmountCents !== amountCents) {
      await this.companiesService.setSubscriptionAmount(companyId, amountCents);
    }

    const baseUrl =
      originUrl || process.env.FRONTEND_URL || 'http://localhost:3000';
    const returnUrl = `${baseUrl}/participe/apoiar?status=success&session_id={CHECKOUT_SESSION_ID}`;

    const sessionParams: Stripe.Checkout.SessionCreateParams = {
      mode: 'subscription',
      line_items: [
        {
          quantity: 1,
          price_data: {
            currency: 'brl',
            product_data: {
              name: `CLUB Business — ${company.name}`,
              description: `Assinatura mensal Codaqui Business para ${company.name}`,
            },
            unit_amount: amountCents,
            recurring: { interval: 'month' },
          },
        },
      ],
      metadata: {
        entityType: 'business',
        companyId,
        memberId,
        isSubscription: 'true',
      },
      subscription_data: {
        metadata: {
          entityType: 'business',
          companyId,
          memberId,
          isSubscription: 'true',
        },
      },
      ...(company.stripeCustomerId
        ? { customer: company.stripeCustomerId }
        : {}),
      ui_mode: 'embedded_page' as const,
      return_url: returnUrl,
    };

    const session = await this.stripe.checkout.sessions.create(sessionParams);
    return { clientSecret: session.client_secret };
  }

  async createCompanyOneTimeCheckoutSession({
    companyId,
    memberId,
    email,
    amountCents,
    communityId,
    originUrl,
    uiMode = 'embedded_page',
    returnPath,
  }: CreateCompanyOneTimeCheckoutInput) {
    const company = await this.companiesService.findById(companyId);
    if (company?.responsibleMemberId !== memberId) {
      throw new ForbiddenException(
        'Sem permissão para criar checkout desta empresa',
      );
    }
    if (![CompanyStatus.PENDING, CompanyStatus.ACTIVE].includes(company.status)) {
      throw new BadRequestException(
        'Regularize a situação da empresa antes de fazer uma doação única.',
      );
    }
    if (amountCents < MIN_DONATION_CENTS || amountCents > MAX_DONATION_CENTS) {
      throw new BadRequestException(DONATION_AMOUNT_MESSAGE);
    }

    const baseUrl = originUrl || process.env.FRONTEND_URL || 'http://localhost:3000';
    const oneTimeReturnPath = '/participe/apoiar?modo=empresa&apoio=unica';
    const sanitizedReturnPath = this.sanitizeReturnPath(returnPath);
    const safePath = returnPath && sanitizedReturnPath !== '/participe/apoiar'
      ? sanitizedReturnPath
      : oneTimeReturnPath;
    const returnUrl = this.buildReturnUrl(baseUrl, safePath, 'success', true);
    const cancelUrl = this.buildReturnUrl(baseUrl, safePath, 'cancelled', false);
    const metadata = {
      entityType: 'business',
      companyId,
      memberId,
      communityId,
      amountCents: String(amountCents),
      isSubscription: 'false',
    };
    const communityName = communityId === 'tesouro-geral'
      ? 'Codaqui'
      : `Comunidade ${communityId}`;
    const customerParams: Stripe.Checkout.SessionCreateParams = {};
    if (company.stripeCustomerId) customerParams.customer = company.stripeCustomerId;
    else if (email) customerParams.customer_email = email;
    const sessionParams: Stripe.Checkout.SessionCreateParams = {
      mode: 'payment',
      line_items: [
        {
          quantity: 1,
          price_data: {
            currency: 'brl',
            product_data: {
              name: `Doação única — ${company.name}`,
              description: `Doação empresarial única para ${communityName}`,
            },
            unit_amount: amountCents,
          },
        },
      ],
      metadata,
      payment_method_configuration: process.env.STRIPE_PMC_ID || undefined,
      ...customerParams,
      ...(uiMode === 'embedded_page'
        ? { ui_mode: 'embedded_page' as const, return_url: returnUrl }
        : { success_url: returnUrl, cancel_url: cancelUrl }),
    };

    const session = await this.stripe.checkout.sessions.create(sessionParams);
    if (uiMode === 'embedded_page') {
      return { clientSecret: session.client_secret };
    }
    return { sessionId: session.id, url: session.url };
  }

  /**
   * Registra reembolso no ledger como transação reversa (conta da
   * comunidade → crédito da conta externa Stripe), preservando histórico e
   * partidas dobradas. Não modifica nem deleta a doação original.
   *
   * Idempotência: usa o `refund.id` (re_xxx) como referenceId. Reembolsos
   * múltiplos no mesmo charge geram transações distintas (cada refund tem id único).
   */
  private async handleChargeRefunded(charge: Stripe.Charge) {
    const refunds = charge.refunds?.data ?? [];
    if (refunds.length === 0) {
      this.logger.warn(
        `charge.refunded sem refunds[]: ${charge.id} — ignorando`,
      );
      return;
    }

    // Localiza tx original pelo payment_intent (referenceId padrão das doações)
    const paymentIntentId =
      typeof charge.payment_intent === 'string'
        ? charge.payment_intent
        : charge.payment_intent?.id;

    if (!paymentIntentId) {
      this.logger.warn(
        `charge.refunded sem payment_intent: ${charge.id} — não é possível localizar doação original`,
      );
      return;
    }

    // Branch Fase 2: estorno de order de evento (reconcilia o refund parcial
    // do endpoint admin e trata refunds feitos direto no dashboard Stripe)
    const eventOrder = await this.eventOrderRepo.findOneBy({
      stripePaymentIntentId: paymentIntentId,
    });
    if (eventOrder) {
      await this.handleEventTicketRefunded(charge, eventOrder);
      return;
    }

    const originalTx = await this.txRepo.findOne({
      where: { referenceId: paymentIntentId },
      relations: ['sourceAccount', 'destinationAccount'],
    });

    if (!originalTx) {
      this.logger.warn(
        `charge.refunded: doação original não encontrada para ${paymentIntentId} — ignorando`,
      );
      return;
    }

    // Reversões na ordem dos refunds da charge, uma escrita de cada vez —
    // falha real aborta a sequência e propaga para a Stripe reentregar.
    const recordRefundReversals = async (index: number): Promise<void> => {
      if (index >= refunds.length) return;
      await this.recordDonationRefundReversal(
        originalTx,
        refunds[index],
        paymentIntentId,
      );
      return recordRefundReversals(index + 1);
    };
    await recordRefundReversals(0);
  }

  /**
   * Registra a reversa de UM refund de doação no ledger. Idempotente por
   * `refund.id`: refunds já lançados são pulados; violação de unique (23505)
   * indica caminho concorrente já convergido; demais falhas propagam para a
   * Stripe reentregar o webhook.
   */
  private async recordDonationRefundReversal(
    originalTx: Transaction,
    refund: Stripe.Refund,
    paymentIntentId: string,
  ): Promise<void> {
    // Idempotência: ignora se este refund já foi registrado
    const existing = await this.txRepo.findOneBy({ referenceId: refund.id });
    if (existing) {
      this.logger.debug(
        `Webhook idempotente: refund ${refund.id} já registrado, ignorando.`,
      );
      return;
    }

    const amountReais = (refund.amount ?? 0) / 100;
    if (amountReais <= 0) {
      this.logger.warn(`Refund ${refund.id} com valor inválido — ignorando`);
      return;
    }

    // Reversa: source = destino original (comunidade), destino = origem original (stripe_income)
    const description = `Estorno de doação — Refund ${refund.id} (referente a ${paymentIntentId})`;

    try {
      await this.ledgerService.recordTransaction(
        originalTx.destinationAccount.id,
        originalTx.sourceAccount.id,
        amountReais,
        description,
        refund.id,
      );
      this.logger.log(
        `↩️  Estorno R$ ${amountReais.toFixed(2)} ← ${originalTx.destinationAccount.name} | refund: ${refund.id}`,
      );
    } catch (error: unknown) {
      const message =
        error instanceof Error ? error.message : 'Erro desconhecido';
      if (this.isUniqueViolation(error)) {
        // Outro caminho (ex.: entrega concorrente do webhook) já registrou
        // este refund — segue para os demais.
        this.logger.debug(
          `Webhook idempotente: refund ${refund.id} registrado concorrentemente, ignorando.`,
        );
        return;
      }
      // Falha real: propagar para a Stripe reentregar (retry idempotente por
      // refund.id). Ack 200 aqui perderia o estorno permanentemente.
      this.logger.error(`Falha ao registrar estorno ${refund.id}: ${message}`);
      throw error;
    }
  }

  private isUniqueViolation(error: unknown): boolean {
    return (
      typeof error === 'object' &&
      error !== null &&
      'code' in error &&
      (error as { code?: string }).code === '23505'
    );
  }

  // ---------------------------------------------------------------------------
  // Event tickets (Fase 2) — webhook handlers
  // ---------------------------------------------------------------------------

  /**
   * Busca membro pelo e-mail considerando tanto o e-mail primário quanto os
   * e-mails verificados (secondaryEmails). Necessário porque TypeORM não
   * consegue comparar string diretamente com uma coluna array do Postgres.
   */
  private async findMemberByEmail(email: string): Promise<Member | null> {
    const value = email.toLowerCase().trim();
    if (!value) return null;
    const rows = await this.memberRepo
      .createQueryBuilder('m')
      .where(
        '(lower(m.email) = :value OR EXISTS (SELECT 1 FROM unnest(m."secondaryEmails") e WHERE lower(e) = :value))',
        { value },
      )
      .andWhere('m."isActive" = true')
      .getMany();
    return rows[0] ?? null;
  }

  /**
   * checkout.session.completed com entityType=event-ticket:
   * order → paid, gera N registrations (1 por ingresso, checkinToken próprio)
   * e registra a receita no ledger (`event-ticket:<orderId>`).
   *
   * Idempotente: order já paid → ignora; ledger dedup pelo referenceId.
   * Se algum efeito falhar após o claim do status, a order volta para
   * PENDING — o retry do Stripe reprocessa e completa os efeitos.
   */
  private async handleEventTicketCheckoutCompleted(
    session: Stripe.Checkout.Session,
  ) {
    const order = await this.prepareEventOrderForPayment(session);
    if (!order) return;

    try {
      const attendees = this.parseAttendeesFromSession(session, order);
      const payerId = order.payerMemberId ?? order.memberId;
      const registrations = await this.saveEventTicketRegistrations(
        order,
        attendees,
        payerId,
      );
      await this.sendRegistrationConfirmations(order, registrations);

      // Ledger: conta externa Stripe → conta da comunidade dona do evento
      const { communityId } = session.metadata ?? {};
      await this.recordEventTicketTransaction(order, communityId);
    } catch (error: unknown) {
      const message =
        error instanceof Error ? error.message : 'Erro desconhecido';
      this.logger.error(
        `event-ticket: falha nos efeitos pós-pagamento da order ${order.id} — revertendo para pending: ${message}`,
      );
      await this.eventOrderRepo.update(
        { id: order.id, status: OrderStatus.PAID },
        {
          status: OrderStatus.PENDING,
          stripePaymentIntentId: null,
          paidAt: null,
        },
      );
      throw error;
    }
  }

  private async prepareEventOrderForPayment(
    session: Stripe.Checkout.Session,
  ): Promise<EventOrder | null> {
    const orderId = session.metadata?.orderId;
    if (!orderId) {
      this.logger.warn(
        `event-ticket: checkout.session.completed sem orderId (session ${session.id}) — ignorando`,
      );
      return null;
    }

    const order = await this.eventOrderRepo.findOneBy({ id: orderId });
    if (!order) {
      this.logger.warn(
        `event-ticket: order ${orderId} não encontrada — ignorando`,
      );
      return null;
    }
    if (order.status === OrderStatus.PAID) {
      this.logger.debug(
        `Webhook idempotente: order ${orderId} já está paga, ignorando.`,
      );
      return null;
    }
    if (order.status !== OrderStatus.PENDING) {
      this.logger.warn(
        `event-ticket: order ${orderId} com status ${order.status} (esperado pending) — ignorando`,
      );
      return null;
    }

    // Claim atômico (WHERE status='pending'): entregas concorrentes do webhook
    // não executam os efeitos em duplicidade — só quem transicionar prossegue.
    const paymentIntentId = this.resolveSessionPaymentIntentId(session);
    const paidAt = new Date();
    const claimed = await this.eventOrderRepo.update(
      { id: order.id, status: OrderStatus.PENDING },
      {
        status: OrderStatus.PAID,
        stripePaymentIntentId: paymentIntentId,
        paidAt,
      },
    );
    if (!claimed.affected) {
      this.logger.debug(
        `event-ticket: order ${orderId} já reclamada por outra entrega — ignorando`,
      );
      return null;
    }

    order.status = OrderStatus.PAID;
    order.stripePaymentIntentId = paymentIntentId;
    order.paidAt = paidAt;
    return order;
  }

  private async saveEventTicketRegistrations(
    order: EventOrder,
    attendees: Array<{ name: string; email: string }>,
    payerId: string | null,
  ): Promise<EventRegistration[]> {
    // Dedup para o retry pós-falha: se a order já tem registrations, reutiliza
    const existing = await this.eventRegistrationRepo.findBy({
      orderId: order.id,
    });
    if (existing.length > 0) return existing;

    const registrations: EventRegistration[] = [];
    for (const attendee of attendees) {
      // Tenta vincular o ingresso a uma conta existente pelo e-mail do participante
      const participant = attendee.email
        ? await this.findMemberByEmail(attendee.email)
        : null;
      registrations.push(
        this.eventRegistrationRepo.create({
          eventId: order.eventId,
          externalActivationId: order.externalActivationId ?? null,
          ticketTypeId: order.ticketTypeId,
          orderId: order.id,
          memberId: participant?.id ?? null,
          payerMemberId: payerId,
          attendeeName: attendee.name,
          attendeeEmail: attendee.email,
          checkinToken: randomUUID(),
          status: RegistrationStatus.CONFIRMED,
        }),
      );
    }
    return this.eventRegistrationRepo.save(registrations);
  }

  private async sendRegistrationConfirmations(
    order: EventOrder,
    registrations: EventRegistration[],
  ): Promise<void> {
    const eventForEmail = order.eventId
      ? await this.managedEventRepo.findOneBy({ id: order.eventId })
      : null;
    if (!eventForEmail) return;

    for (const registration of registrations) {
      try {
        await this.emailService.sendRegistrationConfirmation(
          registration,
          eventForEmail,
        );
      } catch (error: unknown) {
        this.logger.warn(
          `Falha ao enviar confirmação da inscrição ${registration.id}: ${
            error instanceof Error ? error.message : String(error)
          }`,
        );
      }
    }
  }

  /**
   * Recupera a lista de participantes do checkout. Prioridade:
   * 1. Metadata da sessão Stripe (enviado pelo executePaidCheckout);
   * 2. Coluna `attendees` da order (fallback se o webhook perder o metadata);
   * 3. Dados do comprador (fallback final).
   */
  private parseAttendeesFromSession(
    session: Stripe.Checkout.Session,
    order: EventOrder,
  ): Array<{ name: string; email: string }> {
    const raw =
      session.metadata?.attendees ?? (order.attendees ? order.attendees : null);
    if (raw) {
      try {
        const parsed =
          typeof raw === 'string' ? (JSON.parse(raw) as unknown) : raw;
        if (Array.isArray(parsed) && parsed.length > 0) {
          return parsed.map((a) => ({
            name: (a.name ?? 'Participante').trim(),
            email: (a.email ?? '').trim().toLowerCase(),
          }));
        }
      } catch {
        // fallthrough
      }
    }
    return [
      {
        name:
          session.customer_details?.name ??
          session.customer_email ??
          'Participante',
        email: (
          session.customer_details?.email ??
          session.customer_email ??
          ''
        ).toLowerCase(),
      },
    ];
  }

  /**
   * Registra (ou re-registra, idempotente) a transação no ledger para uma order
   * de ingresso paga. Usado pelo webhook e pelo endpoint de reconciliação admin.
   */
  async recordEventTicketTransaction(
    order: EventOrder,
    communityId?: string,
  ): Promise<void> {
    const referenceId = `event-ticket:${order.id}`;
    const existing = await this.txRepo.findOneBy({ referenceId });
    if (existing) {
      this.logger.debug(
        `Webhook idempotente: transação ${referenceId} já registrada, ignorando.`,
      );
      return;
    }

    const [event, ticketType, payer, activation] = await Promise.all([
      order.eventId
        ? this.managedEventRepo.findOneBy({ id: order.eventId })
        : Promise.resolve(null),
      this.ticketTypeRepo.findOneBy({ id: order.ticketTypeId }),
      order.payerMemberId
        ? this.memberRepo.findOneBy({ id: order.payerMemberId })
        : Promise.resolve(null),
      order.externalActivationId
        ? this.activationRepo.findOneBy({ id: order.externalActivationId })
        : Promise.resolve(null),
    ]);
    const projectKey =
      communityId ??
      event?.communityProjectKey ??
      activation?.communityProjectKey ??
      'tesouro-geral';
    const stripeIncomeAccount =
      await this.ledgerService.getOrCreateCommunityAccount(
        'stripe_income',
        'Stripe Income (External)',
        AccountType.EXTERNAL,
      );
    const destAccount = await this.ledgerService.getOrCreateCommunityAccount(
      projectKey,
      `Comunidade: ${projectKey}`,
    );

    const eventTitle =
      event?.title ?? activation?.title ?? order.eventId ?? 'Evento externo';
    const eventKey = activation?.eventKey ?? null;
    const ticketName = ticketType?.name ?? 'Ingresso';
    const payerLabel = payer
      ? `${payer.name ?? payer.githubHandle} (@${payer.githubHandle ?? order.payerMemberId ?? 'comprador'})`
      : (order.payerMemberId ?? 'comprador');
    const description = `Ingresso: ${ticketName} — ${eventTitle} (comprador: ${payerLabel})`;

    await this.ledgerService.recordTransaction(
      stripeIncomeAccount.id,
      destAccount.id,
      order.totalCents / 100,
      description,
      referenceId,
      {
        eventId: order.eventId ?? undefined,
        eventTitle,
        eventKey: eventKey ?? undefined,
        ticketTypeId: order.ticketTypeId,
        ticketName,
        orderId: order.id,
        payerMemberId: order.payerMemberId ?? undefined,
        payerHandle: payer?.githubHandle ?? undefined,
        communityProjectKey: projectKey,
        externalActivationId: order.externalActivationId ?? undefined,
      },
    );
    this.logger.log(
      `🎟️  Ingressos R$ ${(order.totalCents / 100).toFixed(2)} → ${destAccount.name} | order: ${order.id}`,
    );
  }

  /**
   * charge.refunded para order de evento:
   * - Refund total (amount_refunded >= totalCents): order → refunded,
   *   registrations confirmadas → refunded, quota devolvida.
   * - Ledger: reconcilia por REFUND (`event-ticket-refund:<orderId>:<refundId>`,
   *   derivado do objeto Stripe real). Refunds já lançados — pelo endpoint
   *   admin, por uma entrega anterior ou por entrada legada — são pulados; o
   *   gap (amount_refunded − já lançado) limita o que falta registrar,
   *   preservando reembolsos parciais. Um residual sem refund correspondente
   *   no payload usa identidade determinística por charge (idempotente entre
   *   retries). Falhas de escrita propagam erro (sem ack 200) para retry.
   */
  private async handleEventTicketRefunded(
    charge: Stripe.Charge,
    order: EventOrder,
  ) {
    const refundedCents = charge.amount_refunded ?? 0;

    await this.transitionEventOrderToRefunded(order, refundedCents);

    // Reconciliação do ledger por identidade determinística de refund
    const refunds = charge.refunds?.data ?? [];
    const reversalPrefix = `event-ticket-refund:${order.id}:`;
    const reversals = await this.txRepo.find({
      where: { referenceId: Like(`${reversalPrefix}%`) },
    });
    const recordedByRef = new Map(
      reversals.map((tx) => [tx.referenceId ?? '', tx]),
    );
    const recordedCents = Math.round(
      reversals.reduce((sum, tx) => sum + Number(tx.amount), 0) * 100,
    );
    let gapCents = refundedCents - recordedCents;
    if (gapCents <= 0) return;

    const event = order.eventId
      ? await this.managedEventRepo.findOneBy({ id: order.eventId })
      : null;
    // Orders de evento EXTERNO (eventId null): a comunidade vem do metadata
    // da charge (communityId da ativação), quando presente
    const projectKey =
      event?.communityProjectKey ??
      (charge.metadata?.communityId as string | undefined) ??
      'tesouro-geral';
    const stripeIncomeAccount =
      await this.ledgerService.getOrCreateCommunityAccount(
        'stripe_income',
        'Stripe Income (External)',
        AccountType.EXTERNAL,
      );
    const communityAccount =
      await this.ledgerService.getOrCreateCommunityAccount(
        projectKey,
        `Comunidade: ${projectKey}`,
      );
    const baseMetadata = {
      eventId: order.eventId ?? undefined,
      ticketTypeId: order.ticketTypeId,
      orderId: order.id,
      communityProjectKey: projectKey,
      externalActivationId: order.externalActivationId ?? undefined,
      chargeId: charge.id,
    };

    const recordReversal = async (
      referenceId: string,
      amountCents: number,
      description: string,
    ): Promise<void> => {
      try {
        await this.ledgerService.recordTransaction(
          communityAccount.id,
          stripeIncomeAccount.id,
          amountCents / 100,
          description,
          referenceId,
          baseMetadata,
        );
      } catch (error: unknown) {
        if (this.isUniqueViolation(error)) {
          // caminho concorrente registrou a mesma referência — convergido
          return;
        }
        const message =
          error instanceof Error ? error.message : 'Erro desconhecido';
        this.logger.error(
          `Falha ao registrar estorno de ingressos (order ${order.id}, ref ${referenceId}): ${message}`,
        );
        throw error;
      }
    };

    // Reversões na ordem dos refunds da charge, uma escrita de cada vez: o
    // gap restante limita cada lançamento e cada escrita precisa concluir
    // antes da próxima para a reconciliação permanecer determinística.
    const recordRefundReversals = async (
      index: number,
      gap: number,
    ): Promise<number> => {
      if (index >= refunds.length || gap <= 0) return gap;
      const refund = refunds[index];
      const referenceId = eventTicketRefundReferenceId(order.id, refund.id);
      if (recordedByRef.has(referenceId)) {
        return recordRefundReversals(index + 1, gap);
      }

      const amountCents = Math.min(refund.amount ?? 0, gap);
      if (amountCents <= 0) {
        return recordRefundReversals(index + 1, gap);
      }

      await recordReversal(
        referenceId,
        amountCents,
        `Estorno de ingressos — ${event?.title ?? order.eventId} (refund ${refund.id})`,
      );
      return recordRefundReversals(index + 1, gap - amountCents);
    };
    gapCents = await recordRefundReversals(0, gapCents);

    if (gapCents > 0) {
      // Residual sem objeto de refund no payload (ex.: lista truncada): usa
      // identidade por charge — determinística entre retries do MESMO evento,
      // nunca um timestamp. O gap limita o valor (sem sobre-lançamento).
      await recordReversal(
        `${reversalPrefix}charge:${charge.id}`,
        gapCents,
        `Estorno de ingressos — ${event?.title ?? order.eventId} (charge ${charge.id})`,
      );
    }
  }

  /**
   * Refund total (amount_refunded >= totalCents): order → refunded,
   * registrations confirmadas → refunded, quota devolvida.
   *
   * Transição condicional (WHERE status='paid'): nunca sobrescreve uma
   * transição feita por outro caminho concorrente — registrations e quota só
   * são tocadas quando ESTA execução efetivou a transição.
   */
  private async transitionEventOrderToRefunded(
    order: EventOrder,
    refundedCents: number,
  ): Promise<void> {
    if (
      refundedCents < order.totalCents ||
      order.status === OrderStatus.REFUNDED
    ) {
      return;
    }
    const transitioned = await this.eventOrderRepo.update(
      { id: order.id, status: OrderStatus.PAID },
      { status: OrderStatus.REFUNDED },
    );
    order.status = OrderStatus.REFUNDED;

    if (!transitioned.affected) return;
    const confirmed = await this.eventRegistrationRepo.findBy({
      orderId: order.id,
      status: RegistrationStatus.CONFIRMED,
    });
    if (confirmed.length > 0) {
      await this.eventRegistrationRepo.update(
        { orderId: order.id, status: RegistrationStatus.CONFIRMED },
        { status: RegistrationStatus.REFUNDED },
      );
      await this.releaseEventTicketQuota(order.ticketTypeId, confirmed.length);
    }
    this.logger.log(
      `↩️  Order ${order.id} estornada integralmente — ${confirmed.length} registration(s) cancelada(s)`,
    );
  }

  /** Devolução de quota — nunca deixa quantitySold negativo */
  private async releaseEventTicketQuota(
    ticketTypeId: string,
    quantity: number,
  ): Promise<void> {
    await this.ticketTypeRepo.query(
      `UPDATE ticket_types
          SET "quantitySold" = GREATEST("quantitySold" - $1, 0)
        WHERE id = $2`,
      [quantity, ticketTypeId],
    );
  }

  /**
   * charge.succeeded / charge.updated — fallback para registrar a taxa Stripe
   * caso a captura inline (em handleCheckoutCompleted / handleInvoicePaymentSucceeded)
   * tenha falhado (ex: BT ainda não pronto naquele instante).
   *
   * Idempotência: `stripe-fee:<txn_id>` garante que múltiplas execuções não dupliquem.
   */
  private async handleChargeFinalized(charge: Stripe.Charge) {
    const btId =
      typeof charge.balance_transaction === 'string'
        ? charge.balance_transaction
        : charge.balance_transaction?.id;

    if (!btId) {
      this.logger.debug(
        `charge ${charge.id} sem balance_transaction (ainda pendente) — ignorando`,
      );
      return;
    }

    // Idempotency check ANTES do retrieve (economiza API call em duplicatas)
    const feeReferenceId = `stripe-fee:${btId}`;
    const existingFee = await this.txRepo.findOneBy({
      referenceId: feeReferenceId,
    });
    if (existingFee) {
      this.logger.debug(
        `Webhook idempotente: taxa ${feeReferenceId} já registrada, ignorando.`,
      );
      return;
    }

    const paymentIntentId =
      typeof charge.payment_intent === 'string'
        ? charge.payment_intent
        : charge.payment_intent?.id;

    if (!paymentIntentId) {
      this.logger.warn(
        `charge ${charge.id} sem payment_intent — não é possível localizar doação`,
      );
      return;
    }

    let bt: Stripe.BalanceTransaction;
    try {
      bt = await this.stripe.balanceTransactions.retrieve(btId);
    } catch (error: unknown) {
      const message =
        error instanceof Error ? error.message : 'Erro desconhecido';
      this.logger.error(
        `Falha ao recuperar BalanceTransaction ${btId}: ${message}`,
      );
      return;
    }

    await this.recordStripeFee(charge.id, paymentIntentId, bt);
  }

  /**
   * Captura inline a taxa Stripe a partir de um payment_intent ID.
   * Faz retrieve do PI com expand do latest_charge e seu balance_transaction.
   * Best-effort: se BT ainda não estiver pronto, loga e ignora — o
   * handler `charge.succeeded`/`charge.updated` cuidará como fallback.
   */
  private async captureFeeFromPaymentIntent(paymentIntentId: string) {
    let latestCharge: Stripe.Charge | string | null;
    try {
      const pi = await this.stripe.paymentIntents.retrieve(paymentIntentId, {
        expand: ['latest_charge.balance_transaction'],
      });
      latestCharge = pi.latest_charge as Stripe.Charge | string | null;
    } catch (error: unknown) {
      const message =
        error instanceof Error ? error.message : 'Erro desconhecido';
      this.logger.warn(
        `captureFee: falha ao recuperar PI ${paymentIntentId}: ${message}`,
      );
      return;
    }
    if (!latestCharge || typeof latestCharge === 'string') {
      this.logger.debug(
        `captureFee: PI ${paymentIntentId} sem latest_charge expandido — fallback aguardando charge.succeeded`,
      );
      return;
    }

    const bt = latestCharge.balance_transaction as
      | Stripe.BalanceTransaction
      | string
      | null;
    if (!bt || typeof bt === 'string') {
      this.logger.debug(
        `captureFee: charge ${latestCharge.id} sem balance_transaction expandido — fallback aguardando charge.succeeded`,
      );
      return;
    }

    await this.recordStripeFee(latestCharge.id, paymentIntentId, bt);
  }

  /**
   * Core idempotente do registro da taxa no ledger.
   * Idempotência: `stripe-fee:<txn_id>`.
   */
  private async recordStripeFee(
    chargeId: string,
    paymentIntentId: string,
    bt: Stripe.BalanceTransaction,
  ): Promise<{
    status: 'created' | 'already_exists' | 'not_recorded';
    transaction?: Transaction;
  }> {
    const feeReferenceId = `stripe-fee:${bt.id}`;
    const existingFee = await this.txRepo.findOneBy({
      referenceId: feeReferenceId,
    });
    if (existingFee) {
      this.logger.debug(
        `Webhook idempotente: taxa ${feeReferenceId} já registrada, ignorando.`,
      );
      return { status: 'already_exists', transaction: existingFee };
    }

    const originalTx = await this.txRepo.findOne({
      where: { referenceId: paymentIntentId },
      relations: ['sourceAccount', 'destinationAccount'],
    });

    if (!originalTx) {
      this.logger.warn(
        `recordStripeFee: doação original não encontrada para ${paymentIntentId} (charge ${chargeId}) — ignorando taxa`,
      );
      return { status: 'not_recorded' };
    }

    const feeCents = bt.fee ?? 0;
    if (feeCents <= 0) {
      this.logger.debug(
        `recordStripeFee: charge ${chargeId} sem taxa (fee=${feeCents}) — ignorando`,
      );
      return { status: 'not_recorded' };
    }

    const feeReais = feeCents / 100;

    const stripeFeesAccount =
      await this.ledgerService.getOrCreateCommunityAccount(
        'stripe_fees',
        'Stripe Fees (External)',
        AccountType.EXTERNAL,
      );

    const description = `Taxa Stripe — Charge ${chargeId} (referente a ${paymentIntentId})`;

    try {
      const transaction = await this.ledgerService.recordTransaction(
        originalTx.destinationAccount.id,
        stripeFeesAccount.id,
        feeReais,
        description,
        feeReferenceId,
      );
      this.logger.log(
        `💸 Taxa Stripe R$ ${feeReais.toFixed(2)} ← ${originalTx.destinationAccount.name} | bt: ${bt.id} | pi: ${paymentIntentId}`,
      );
      return { status: 'created', transaction };
    } catch (error: unknown) {
      try {
        const concurrentFee = await this.txRepo.findOneBy({
          referenceId: feeReferenceId,
        });
        if (concurrentFee) {
          return { status: 'already_exists', transaction: concurrentFee };
        }
      } catch (lookupError: unknown) {
        const lookupMessage =
          lookupError instanceof Error
            ? lookupError.message
            : 'Erro desconhecido';
        this.logger.error(
          `Falha ao reler taxa Stripe ${feeReferenceId}: ${lookupMessage}`,
        );
      }
      const message =
        error instanceof Error ? error.message : 'Erro desconhecido';
      this.logger.error(
        `Falha ao registrar taxa Stripe ${feeReferenceId}: ${message}`,
      );
      return { status: 'not_recorded' };
    }
  }

  async reconcileFee(paymentIntentId: string): Promise<{
    status: 'created' | 'already_exists' | 'no_fee';
    paymentIntentId: string;
    chargeId: string;
    balanceTransactionId: string;
    feeReferenceId: string;
    feeCents: number;
    transactionId?: string;
  }> {
    if (!/^pi_[A-Za-z0-9]+$/.test(paymentIntentId)) {
      throw new BadRequestException(
        'paymentIntentId deve ter o formato pi_...',
      );
    }

    let paymentIntent: Stripe.PaymentIntent;
    try {
      paymentIntent = await this.stripe.paymentIntents.retrieve(
        paymentIntentId,
        {
          expand: ['latest_charge.balance_transaction'],
        },
      );
    } catch (error: unknown) {
      const message =
        error instanceof Error ? error.message : 'Erro desconhecido';
      this.logger.warn(
        `reconcileFee: falha ao recuperar PI ${paymentIntentId}: ${message}`,
      );
      throw new BadGatewayException(
        'Não foi possível consultar o PaymentIntent no Stripe. Tente novamente.',
      );
    }

    const latestCharge = paymentIntent.latest_charge;
    if (!latestCharge || typeof latestCharge === 'string') {
      throw new ConflictException(
        'A cobrança ainda não está disponível para reconciliação.',
      );
    }
    const bt = latestCharge.balance_transaction;
    if (!bt || typeof bt === 'string') {
      throw new ConflictException(
        'A balance transaction ainda não está disponível. Tente novamente.',
      );
    }

    const result = await this.recordStripeFee(
      latestCharge.id,
      paymentIntentId,
      bt,
    );
    const response = {
      paymentIntentId,
      chargeId: latestCharge.id,
      balanceTransactionId: bt.id,
      feeReferenceId: `stripe-fee:${bt.id}`,
      feeCents: bt.fee ?? 0,
    };
    if (result.status !== 'not_recorded') {
      return {
        ...response,
        status: result.status,
        transactionId: result.transaction?.id,
      };
    }
    if ((bt.fee ?? 0) <= 0) {
      return { ...response, status: 'no_fee' };
    }

    const originalTx = await this.txRepo.findOneBy({
      referenceId: paymentIntentId,
    });
    if (!originalTx) {
      throw new NotFoundException(
        'A doação original não está registrada no ledger; nenhuma taxa foi criada.',
      );
    }
    throw new InternalServerErrorException(
      'Não foi possível gravar a taxa no ledger. Nenhum lançamento foi confirmado.',
    );
  }

  // ---------------------------------------------------------------------------
  // Ledger helper
  // ---------------------------------------------------------------------------

  private async recordDonationToLedger(params: {
    communityId: string;
    memberId?: string;
    githubHandle?: string;
    companyId?: string;
    companyName?: string;
    amountReais: number;
    sessionId: string;
    paymentIntentId: string;
    isSubscription: boolean;
    interval?: CheckoutInterval;
  }) {
    const {
      communityId,
      memberId,
      githubHandle,
      companyId,
      companyName,
      amountReais,
      sessionId,
      paymentIntentId,
      isSubscription,
      interval,
    } = params;

    const stripeIncomeAccount =
      await this.ledgerService.getOrCreateCommunityAccount(
        'stripe_income',
        'Stripe Income (External)',
        AccountType.EXTERNAL,
      );

    const destAccount = await this.ledgerService.getOrCreateCommunityAccount(
      communityId,
      `Comunidade: ${communityId}`,
    );

    // Idempotência: ignora se paymentIntentId já foi registrado no ledger
    const existing = await this.txRepo.findOneBy({
      referenceId: paymentIntentId,
    });
    if (existing) {
      this.logger.warn(
        `Webhook idempotente: transação ${paymentIntentId} já registrada, ignorando.`,
      );
      return;
    }

    const typeLabel = resolveDonationTypeLabel({ companyId, isSubscription, interval });
    const description = buildDonationDescription({
      typeLabel,
      companyId,
      companyName,
      memberId,
      githubHandle,
      isSubscription,
      sessionId,
    });

    await this.ledgerService.recordTransaction(
      stripeIncomeAccount.id,
      destAccount.id,
      amountReais,
      description,
      paymentIntentId, // pi_xxx — ID visível no Stripe Dashboard
    );

    const entityLabel = buildDonationEntityLabel({ companyId, companyName, memberId });
    this.logger.log(
      `✅ ${typeLabel} R$ ${amountReais.toFixed(2)} → ${communityId} | pi: ${paymentIntentId}${entityLabel}`,
    );
  }

  private resolveSessionPaymentIntentId(
    session: Stripe.Checkout.Session,
  ): string {
    if (typeof session.payment_intent === 'string') {
      return session.payment_intent;
    }
    if (typeof session.subscription === 'string') {
      return `sub_${session.subscription.slice(4)}_first`;
    }
    return session.id;
  }

  private resolveCheckoutAmountReais(
    amountTotal: number | null,
  ): number | null {
    if (!amountTotal || amountTotal <= 0) return null;
    return amountTotal / 100;
  }

  private resolveCheckoutDonationMetadata(
    session: Stripe.Checkout.Session,
    amountReais: number,
    isSubscription: boolean,
    companyName?: string,
  ): {
    communityId: string;
    memberId?: string;
    githubHandle?: string;
    companyId?: string;
    companyName?: string;
    amountReais: number;
    sessionId: string;
    paymentIntentId: string;
    isSubscription: boolean;
    interval?: CheckoutInterval;
  } {
    return {
      communityId: session.metadata?.communityId ?? 'tesouro-geral',
      memberId: session.metadata?.memberId,
      githubHandle: session.metadata?.githubHandle,
      companyId: session.metadata?.companyId,
      companyName,
      amountReais,
      sessionId: session.id,
      paymentIntentId: this.resolveSessionPaymentIntentId(session),
      isSubscription,
      interval: session.metadata?.interval as CheckoutInterval | undefined,
    };
  }

  private resolveInvoiceSubscriptionId(invoice: Stripe.Invoice): string | null {
    // API dahlia: subscription vive em parent.subscription_details; versões
    // antigas da API expunham invoice.subscription top-level.
    const subscription =
      invoice.parent?.subscription_details?.subscription ??
      (
        invoice as unknown as {
          subscription?: string | Stripe.Subscription | null;
        }
      ).subscription;
    if (typeof subscription === 'string') return subscription;
    return subscription?.id ?? null;
  }

  private resolveInvoicePaymentIntentId(invoice: Stripe.Invoice): string {
    // API dahlia: PI vive em invoice.payments (InvoicePayment); versões
    // antigas da API expunham invoice.payment_intent top-level.
    const legacy = (
      invoice as unknown as {
        payment_intent?: string | Stripe.PaymentIntent | null;
      }
    ).payment_intent;
    if (typeof legacy === 'string') return legacy;
    if (legacy?.id) return legacy.id;

    for (const invoicePayment of invoice.payments?.data ?? []) {
      const pi = invoicePayment.payment?.payment_intent;
      if (typeof pi === 'string') return pi;
      if (pi?.id) return pi.id;
    }

    this.logger.warn(
      `invoice ${invoice.id} sem payment_intent resolvível — usando invoice.id como referenceId`,
    );
    return invoice.id;
  }

  private async resolveCompanyName(
    entityType: string | undefined,
    companyId: string | undefined,
  ): Promise<string | undefined> {
    if (entityType !== 'business' || !companyId) return undefined;
    try {
      const company = await this.companiesService.findById(companyId);
      return company?.name;
    } catch {
      return undefined;
    }
  }

  private async processBusinessSubscriptionCheckout(
    session: Stripe.Checkout.Session,
    isSubscription: boolean,
  ): Promise<boolean> {
    if (!(isSubscription && session.metadata?.entityType === 'business')) {
      return false;
    }

    const companyId = session.metadata?.companyId;
    const customerId =
      typeof session.customer === 'string' ? session.customer : null;
    const subscriptionId =
      typeof session.subscription === 'string' ? session.subscription : null;
    if (companyId && customerId) {
      await this.companiesService.setStripeCustomer(companyId, customerId);
    }
    if (companyId && subscriptionId) {
      await this.companiesService.setStripeSubscription(
        companyId,
        subscriptionId,
      );
    }
    this.logger.debug(
      `checkout.session.completed (business subscription): customer=${customerId} sub=${subscriptionId} salvos para company=${companyId}`,
    );
    return true;
  }

  private async processInvoiceCoinCredit(args: {
    entityType: string | undefined;
    subscription: Stripe.Subscription;
    subscriptionId: string | null;
    resolvedSubscriptionId: string;
    amountReais: number;
    paymentIntentId: string;
    companyId: string | undefined;
    memberId: string | undefined;
  }): Promise<void> {
    if (args.entityType === 'business') {
      const customerId = this.resolveSubscriptionCustomerId(args.subscription);
      if (!customerId) {
        this.logger.warn(
          `invoice.payment_succeeded sem customer para assinatura empresarial ${args.subscriptionId}`,
        );
        return;
      }
      await this.companiesService.activateFromInvoice(
        args.resolvedSubscriptionId,
        customerId,
        args.amountReais,
        `stripe-pi:${args.paymentIntentId}`,
        args.companyId,
      );
      return;
    }

    if (args.memberId) {
      await this.clubService.creditFromInvoice(
        args.memberId,
        args.amountReais,
        `stripe-pi:${args.paymentIntentId}`,
      );
    }
  }

  private resolveSubscriptionCustomerId(
    subscription: Stripe.Subscription,
  ): string | null {
    if (typeof subscription.customer === 'string') return subscription.customer;
    return subscription.customer?.id ?? null;
  }

  // ---------------------------------------------------------------------------
  // Queries
  // ---------------------------------------------------------------------------

  /**
   * Lista doações do membro logado (pagamentos únicos + assinaturas).
   * Busca por memberId na description (sempre presente quando logado).
   */
  async getMyDonations(
    memberId: string,
    page = 1,
    limit = 20,
  ): Promise<{
    items: {
      id: string;
      amount: number;
      description: string;
      community: string;
      referenceId: string;
      createdAt: Date;
    }[];
    total: number;
    page: number;
    limit: number;
  }> {
    const safePage = Number.isFinite(page) && page > 0 ? Math.floor(page) : 1;
    const requestedLimit =
      Number.isFinite(limit) && limit > 0 ? Math.floor(limit) : 20;
    const safeLimit = Math.min(requestedLimit, 100);
    const skip = (safePage - 1) * safeLimit;

    const rows = await this.txRepo
      .createQueryBuilder('tx')
      .leftJoinAndSelect('tx.sourceAccount', 'src')
      .leftJoinAndSelect('tx.destinationAccount', 'dst')
      .where('tx.description LIKE :pattern', { pattern: `%[${memberId}]%` })
      .orderBy('tx.createdAt', 'DESC')
      .skip(skip)
      .take(safeLimit)
      .getMany();

    const total = await this.txRepo
      .createQueryBuilder('tx')
      .where('tx.description LIKE :pattern', { pattern: `%[${memberId}]%` })
      .getCount();

    return {
      items: rows.map((tx) => ({
        id: tx.id,
        amount: Number.parseFloat(String(tx.amount)),
        description: tx.description,
        community: tx.destinationAccount?.name ?? 'Comunidade',
        referenceId: tx.referenceId ?? '',
        createdAt: tx.createdAt,
      })),
      total,
      page: safePage,
      limit: safeLimit,
    };
  }

  /**
   * Lista assinaturas ativas do membro.
   * Busca no Stripe por subscriptions onde metadata.memberId === memberId.
   *
   * Retorna apenas assinaturas com status active ou past_due (cobráveis).
   * Usando search API do Stripe (disponível no API versão 2022-11-15+).
   */
  async getMySubscriptions(
    memberId: string,
    page = 1,
    limit = 20,
  ): Promise<{
    items: {
      id: string;
      status: string;
      interval: string;
      amount: number;
      currency: string;
      communityId: string;
      entityType: 'member' | 'business';
      companyId: string | null;
      currentPeriodEnd: number;
      cancelAtPeriodEnd: boolean;
    }[];
    total: number;
    page: number;
    limit: number;
  }> {
    // Sanitize UUID to prevent Stripe Search API injection
    const safeMemberId = memberId.replaceAll(/[^a-f0-9-]/gi, '');
    if (
      !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(
        safeMemberId,
      )
    ) {
      throw new BadRequestException('ID de membro inválido.');
    }

    // Stripe Search API — busca por metadata
    const result = await this.stripe.subscriptions.search({
      query: `metadata['memberId']:'${safeMemberId}' AND status:'active'`,
      limit: 20,
    });

    // Inclui também os estados que exigem regularização do pagamento.
    const pastDue = await this.stripe.subscriptions.search({
      query: `metadata['memberId']:'${safeMemberId}' AND status:'past_due'`,
      limit: 20,
    });
    const unpaid = await this.stripe.subscriptions.search({
      query: `metadata['memberId']:'${safeMemberId}' AND status:'unpaid'`,
      limit: 20,
    });

    const all = [...result.data, ...pastDue.data, ...unpaid.data];
    const deduped = Array.from(
      new Map(all.map((sub) => [sub.id, sub])).values(),
    );
    const safePage = Number.isFinite(page) && page > 0 ? Math.floor(page) : 1;
    const requestedLimit =
      Number.isFinite(limit) && limit > 0 ? Math.floor(limit) : 20;
    const safeLimit = Math.min(requestedLimit, 100);
    const start = (safePage - 1) * safeLimit;
    const paged = deduped.slice(start, start + safeLimit);

    return {
      items: paged.map((sub) => {
        const item = sub.items.data[0];
        return {
          id: sub.id,
          status: sub.status,
          interval: item?.price?.recurring?.interval ?? 'month',
          amount: item?.price?.unit_amount ?? 0,
          currency: item?.price?.currency ?? 'brl',
          communityId: sub.metadata?.communityId ?? 'tesouro-geral',
          entityType:
            sub.metadata?.entityType === 'business' || !!sub.metadata?.companyId
              ? 'business'
              : 'member',
          companyId: sub.metadata?.companyId ?? null,
          currentPeriodEnd: item?.current_period_end ?? 0,
          cancelAtPeriodEnd: sub.cancel_at_period_end,
        };
      }),
      total: deduped.length,
      page: safePage,
      limit: safeLimit,
    };
  }

  /**
   * Busca todas as subscriptions ativas ou com pagamento pendente no Stripe.
   */
  private async fetchActiveSubscriptions(): Promise<Stripe.Subscription[]> {
    const [active, pastDue] = await Promise.all([
      this.stripe.subscriptions.list({ status: 'active', limit: 100 }),
      this.stripe.subscriptions.list({ status: 'past_due', limit: 100 }),
    ]);
    return [...active.data, ...pastDue.data];
  }

  /**
   * Deduplica subscriptions por chave e converte para MemberSummary.
   */
  private mapToMemberSummaries(
    subscriptions: Stripe.Subscription[],
    dedupKey: (sub: Stripe.Subscription) => string,
  ): MemberSummary[] {
    const deduped = Array.from(
      new Map(subscriptions.map((sub) => [dedupKey(sub), sub])).values(),
    );
    return deduped
      .map((sub) => {
        const memberId = sub.metadata?.memberId ?? '';
        // CLUB Business antigas não persistiam githubHandle no metadata.
        // Mantemos o membro no resultado para não zerar contagens públicas.
        const githubHandle = sub.metadata?.githubHandle ?? '';
        if (!memberId) return null;
        return { memberId, githubHandle };
      })
      .filter((row): row is MemberSummary => row !== null);
  }

  /**
   * Lista membros com apoio recorrente CLUB ativo (mensal, pessoa física).
   */
  async getClubMembers(): Promise<{ items: MemberSummary[]; total: number }> {
    const subscriptions = await this.fetchActiveSubscriptions();
    const filtered = subscriptions.filter((sub) => {
      const metadata = sub.metadata ?? {};
      const interval = sub.items.data[0]?.price?.recurring?.interval;
      const isBusiness =
        metadata.entityType === 'business' || Boolean(metadata.companyId);
      return !!metadata.memberId && !isBusiness && interval === 'month';
    });
    const items = this.mapToMemberSummaries(
      filtered,
      (sub) => sub.metadata?.memberId ?? sub.id,
    );
    return { items, total: items.length };
  }

  /**
   * Lista membros com assinatura CLUB Business ativa.
   */
  async getBusinessMembers(): Promise<{
    items: MemberSummary[];
    total: number;
  }> {
    const subscriptions = await this.fetchActiveSubscriptions();
    const filtered = subscriptions.filter((sub) => {
      const metadata = sub.metadata ?? {};
      const interval = sub.items.data[0]?.price?.recurring?.interval;
      return (
        metadata.entityType === 'business' &&
        !!metadata.memberId &&
        !!metadata.companyId &&
        interval === 'month'
      );
    });
    const ownerItems = this.mapToMemberSummaries(
      filtered,
      (sub) => sub.metadata?.companyId ?? sub.id,
    );
    const ownerByMemberId = new Map(
      ownerItems
        .filter((item) => !!item.memberId)
        .map((item) => [item.memberId, item]),
    );
    const companyIds = [
      ...new Set(
        filtered.map((sub) => sub.metadata?.companyId ?? '').filter(Boolean),
      ),
    ];
    const scopedMembers =
      await this.companiesService.listBusinessMembersForCompanyIds(companyIds);

    const byMemberId = new Map<string, MemberSummary>();
    for (const owner of ownerByMemberId.values()) {
      byMemberId.set(owner.memberId, {
        memberId: owner.memberId,
        githubHandle: owner.githubHandle,
        membershipType: 'owner',
      });
    }
    for (const member of scopedMembers) {
      const previous = byMemberId.get(member.memberId);
      if (previous?.membershipType === 'owner') continue;
      byMemberId.set(member.memberId, {
        memberId: member.memberId,
        githubHandle: previous?.githubHandle ?? '',
        membershipType: member.role,
      });
    }

    const items = [...byMemberId.values()];
    return { items, total: items.length };
  }

  /**
   * Cancela assinatura ao final do período atual (não imediatamente).
   * Segue o padrão recomendado pela Stripe: cancel_at_period_end: true.
   * O membro não perde o período que já pagou.
   *
   * Verifica que o memberId da assinatura corresponde ao solicitante
   * para evitar que um membro cancele a assinatura de outro.
   */
  async cancelSubscription(
    subscriptionId: string,
    memberId: string,
  ): Promise<{ cancelAtPeriodEnd: boolean; currentPeriodEnd: number }> {
    const sub = await this.stripe.subscriptions.retrieve(subscriptionId);

    if (sub.metadata?.memberId !== memberId) {
      throw new BadRequestException('Assinatura não pertence a este membro.');
    }

    if (sub.status === 'canceled') {
      throw new BadRequestException('Esta assinatura já foi cancelada.');
    }

    const updated = await this.stripe.subscriptions.update(subscriptionId, {
      cancel_at_period_end: true, // Stripe best practice: não cancela imediatamente
    });

    const updatedItem = updated.items.data[0];
    const currentPeriodEnd = updatedItem?.current_period_end ?? 0;
    this.logger.log(
      `Assinatura ${subscriptionId} marcada para cancelar em ${new Date(currentPeriodEnd * 1000).toLocaleDateString('pt-BR')} (membro: ${memberId})`,
    );

    return {
      cancelAtPeriodEnd: updated.cancel_at_period_end,
      currentPeriodEnd,
    };
  }
}
