import { randomUUID } from 'node:crypto';
import { DataSource, Repository } from 'typeorm';
import { Member, MemberRole } from '../members/entities/member.entity';
import { Account, AccountType } from '../ledger/entities/account.entity';
import { Transaction } from '../ledger/entities/transaction.entity';
import { LedgerService } from '../ledger/ledger.service';
import {
  ManagedEvent,
  ManagedEventStatus,
} from '../events/entities/managed-event.entity';
import { TicketKind, TicketType } from '../events/entities/ticket-type.entity';
import { EventOrder, OrderStatus } from '../events/entities/event-order.entity';
import {
  EventRegistration,
  RegistrationStatus,
} from '../events/entities/event-registration.entity';
import { ExternalEventActivation } from '../events/entities/external-event-activation.entity';
import { StripeService } from './stripe.service';
import { EventsService } from '../events/events.service';
import type { JwtPayload } from '../auth/jwt.strategy';

/**
 * Reprodução e verificação exactly-once dos estornos e webhooks Stripe
 * (R4 Task 5) contra PostgreSQL real.
 *
 * Cobre:
 *  - webhook-first + admin refund → convergem para UM lançamento (antes: dois)
 *  - dois refunds admin paralelos → UMA chamada efetiva no Stripe (idempotency
 *    key estável + lock) e UM lançamento; quota devolvida uma única vez
 *  - refund parcial admin + refund de dashboard (webhook) → dois lançamentos
 *    determinísticos; retry do webhook não duplica
 *  - falha transitória no webhook de doação → erro propagado (não ack 200) e
 *    retry sem duplicar lançamentos commitados
 *  - compatibilidade com entradas históricas `event-ticket-refund:<order>:<ts>`
 *
 * Nenhuma chamada Stripe real: a instância do SDK é substituída por um fake
 * que modela apenas a garantia de idempotência por chave.
 */
const describePostgres = process.env.TEST_POSTGRES_URL
  ? describe
  : describe.skip;

const future = (hours: number) => new Date(Date.now() + hours * 3_600_000);

/** Fake do SDK Stripe modelando apenas a idempotência por chave. */
const makeFakeStripe = () => {
  const createdByKey = new Map<string, { id: string }>();
  const calls: Array<{ params: Record<string, unknown>; key?: string }> = [];
  let seq = 0;
  // serialize creates como o layer de idempotência da Stripe
  let queue: Promise<unknown> = Promise.resolve();
  const baseImpl = async (
    params: Record<string, unknown>,
    opts?: { idempotencyKey?: string },
  ) => {
    // latência mínima para tornar determinística a janela de corrida entre
    // validação local e efeitos (como uma chamada real à Stripe)
    await new Promise((r) => setTimeout(r, 25));
    calls.push({ params, key: opts?.idempotencyKey });
    const key = opts?.idempotencyKey;
    if (key && createdByKey.has(key)) return createdByKey.get(key);
    const refund = { id: `re_fake_${++seq}`, ...params };
    if (key) createdByKey.set(key, refund);
    return refund;
  };
  const refunds = {
    create: jest.fn(
      (params: Record<string, unknown>, opts?: { idempotencyKey?: string }) => {
        const run = queue.then(() => baseImpl(params, opts));
        queue = run.then(
          () => undefined,
          () => undefined,
        );
        return run;
      },
    ),
  };
  const reset = () => {
    refunds.create.mockReset();
    refunds.create.mockImplementation(
      (params: Record<string, unknown>, opts?: { idempotencyKey?: string }) => {
        const run = queue.then(() => baseImpl(params, opts));
        queue = run.then(
          () => undefined,
          () => undefined,
        );
        return run;
      },
    );
    calls.length = 0;
    createdByKey.clear();
  };
  return {
    refunds,
    calls,
    createdByKey,
    reset,
    webhooks: { constructEvent: jest.fn() },
    paymentIntents: {
      retrieve: jest.fn().mockResolvedValue({ latest_charge: null }),
    },
    subscriptions: { retrieve: jest.fn() },
    balanceTransactions: { retrieve: jest.fn() },
    checkout: { sessions: { create: jest.fn() } },
  };
};

type FakeStripe = ReturnType<typeof makeFakeStripe>;

const chargeRefundedEvent = (charge: Record<string, unknown>) => ({
  type: 'charge.refunded',
  data: { object: charge },
});

const checkoutCompletedEvent = (session: Record<string, unknown>) => ({
  type: 'checkout.session.completed',
  data: { object: session },
});

/**
 * Evidência de que uma sessão está bloqueada aguardando lock de linha: conta
 * sessões em wait_event_type='Lock' cuja query referencia a entidade. Exige
 * pg_read_all_stats (o superuser do container de teste tem).
 */
const waitForRowLockWaiter = async (
  dataSource: DataSource,
  entityTable: string,
  ms = 5000,
): Promise<number> => {
  const deadline = Date.now() + ms;
  while (Date.now() < deadline) {
    const rows = await dataSource.query<Array<{ count: number }>>(
      `SELECT count(*)::int AS count
         FROM pg_stat_activity
        WHERE datname = current_database()
          AND wait_event_type = 'Lock'
          AND query ILIKE $1`,
      [`%"${entityTable}"%`],
    );
    const count = rows[0]?.count ?? 0;
    if (count > 0) return count;
    await new Promise((r) => setTimeout(r, 50));
  }
  throw new Error(
    `nenhuma sessão aguardando lock de "${entityTable}" em ${ms}ms`,
  );
};

describePostgres('Stripe refunds exactly-once (PostgreSQL)', () => {
  let dataSource: DataSource;
  let dbName: string;
  let ledgerService: LedgerService;
  let stripeService: StripeService;
  let eventsService: EventsService;
  let fakeStripe: FakeStripe;
  let accounts: Repository<Account>;
  let txs: Repository<Transaction>;
  let members: Repository<Member>;
  let events: Repository<ManagedEvent>;
  let tickets: Repository<TicketType>;
  let orders: Repository<EventOrder>;
  let registrations: Repository<EventRegistration>;
  let cancellationEmails: jest.Mock;

  const adminUser = (): JwtPayload =>
    ({
      sub: randomUUID(),
      handle: 'boss',
      roles: [MemberRole.ADMIN],
    }) as JwtPayload;

  const deliverWebhook = async (event: { type: string; data: unknown }) => {
    fakeStripe.webhooks.constructEvent.mockReturnValue(event);
    return stripeService.handleWebhookEvent('sig_test', Buffer.from('body'));
  };

  const reversalRefs = async (orderId: string) => {
    const rows = await txs.find({
      where: {},
      order: { createdAt: 'ASC' },
    });
    return rows.filter(
      (tx) =>
        typeof tx.referenceId === 'string' &&
        tx.referenceId.startsWith(`event-ticket-refund:${orderId}:`),
    );
  };

  const seedPaidOrder = async (quantity = 3, unitCents = 5000) => {
    const admin = await members.save(
      members.create({
        githubId: randomUUID(),
        githubHandle: `admin-${randomUUID().slice(0, 8)}`,
        name: 'Admin',
        email: `a-${randomUUID().slice(0, 8)}@example.test`,
        roles: [MemberRole.ADMIN],
      }),
    );
    const event = await events.save(
      events.create({
        slug: `evt-${randomUUID().slice(0, 8)}`,
        title: 'Evento Teste',
        summary: '',
        location: 'Maringá',
        startAt: future(72),
        communityProjectKey: 'devparana',
        status: ManagedEventStatus.PUBLISHED,
        createdByMemberId: admin.id,
      }),
    );
    const ticket = await tickets.save(
      tickets.create({
        eventId: event.id,
        name: 'Lote 1',
        kind: TicketKind.PAID,
        priceCents: unitCents,
        quantityTotal: 100,
        quantitySold: quantity,
        maxPerOrder: 10,
        isActive: true,
      }),
    );
    const order = await orders.save(
      orders.create({
        eventId: event.id,
        ticketTypeId: ticket.id,
        quantity,
        memberId: admin.id,
        totalCents: quantity * unitCents,
        status: OrderStatus.PAID,
        stripePaymentIntentId: `pi_${randomUUID().replaceAll('-', '')}`,
        expiresAt: future(1),
        termsVersion: '2026-07-v1',
        paidAt: new Date(),
      }),
    );
    const regs: EventRegistration[] = [];
    for (let i = 0; i < quantity; i++) {
      regs.push(
        await registrations.save(
          registrations.create({
            eventId: event.id,
            ticketTypeId: ticket.id,
            orderId: order.id,
            attendeeName: `P${i}`,
            attendeeEmail: `p${i}@example.test`,
            checkinToken: randomUUID(),
            status: RegistrationStatus.CONFIRMED,
          }),
        ),
      );
    }
    return { admin, event, ticket, order, regs };
  };

  beforeAll(async () => {
    // Banco dedicado (schema public) para que os raw queries de quota
    // (`UPDATE ticket_types ...`), idênticos aos de produção, funcionem.
    const baseUrl = process.env.TEST_POSTGRES_URL as string;
    dbName = `stripe_rf_${randomUUID().replaceAll('-', '')}`;
    const adminSource = new DataSource({ type: 'postgres', url: baseUrl });
    await adminSource.initialize();
    await adminSource.query(`CREATE DATABASE ${dbName}`);
    await adminSource.destroy();

    const dbUrl = baseUrl.replace(/\/[^/]+$/, `/${dbName}`);
    dataSource = new DataSource({
      type: 'postgres',
      url: dbUrl,
      entities: [
        Member,
        Account,
        Transaction,
        ManagedEvent,
        TicketType,
        EventOrder,
        EventRegistration,
        ExternalEventActivation,
      ],
    });
    await dataSource.initialize();
    await dataSource.synchronize();

    accounts = dataSource.getRepository(Account);
    txs = dataSource.getRepository(Transaction);
    members = dataSource.getRepository(Member);
    events = dataSource.getRepository(ManagedEvent);
    tickets = dataSource.getRepository(TicketType);
    orders = dataSource.getRepository(EventOrder);
    registrations = dataSource.getRepository(EventRegistration);

    ledgerService = new LedgerService(accounts, txs, dataSource);
    fakeStripe = makeFakeStripe();
    cancellationEmails = jest.fn().mockResolvedValue(undefined);
    stripeService = new StripeService(
      ledgerService,
      txs,
      {} as never,
      { findById: jest.fn().mockResolvedValue(null) } as never,
      orders,
      registrations,
      tickets,
      events,
      dataSource.getRepository(ExternalEventActivation),
      members,
      {
        sendRegistrationConfirmation: jest.fn().mockResolvedValue(undefined),
      } as never,
    );
    (stripeService as unknown as { stripe: unknown }).stripe = fakeStripe;

    eventsService = new EventsService(
      events,
      tickets,
      orders,
      registrations,
      {} as never, // staffRepo não usado no fluxo de estorno
      members,
      dataSource.getRepository(ExternalEventActivation),
      {} as never, // emailLogRepo não usado no fluxo de estorno
      txs,
      stripeService,
      ledgerService,
      { log: jest.fn().mockResolvedValue(undefined) } as never,
      {
        sendRegistrationConfirmation: jest.fn().mockResolvedValue(undefined),
        sendRegistrationCancellation: cancellationEmails,
      } as never,
      {} as never,
      { readFile: jest.fn(), listDir: jest.fn() } as never,
      { findByKeys: jest.fn().mockResolvedValue([]) } as never,
      { createFromEvent: jest.fn().mockResolvedValue({}) } as never,
      { recordEventCheckin: jest.fn().mockResolvedValue(undefined) } as never,
      dataSource as never, // vira @InjectDataSource() após a refatoração
    );

    process.env.STRIPE_WEBHOOK_SECRET = 'whsec_test';
  }, 60_000);

  afterEach(() => {
    jest.restoreAllMocks();
    fakeStripe.reset();
  });

  afterAll(async () => {
    delete process.env.STRIPE_WEBHOOK_SECRET;
    if (dataSource?.isInitialized) {
      await dataSource.destroy();
      const adminSource = new DataSource({
        type: 'postgres',
        url: process.env.TEST_POSTGRES_URL as string,
      });
      await adminSource.initialize();
      await adminSource.query(`DROP DATABASE IF EXISTS ${dbName} WITH (FORCE)`);
      await adminSource.destroy();
    }
  });

  it('webhook-first + admin refund convergem para UM lançamento no ledger', async () => {
    const { order } = await seedPaidOrder(3);
    const charge = {
      id: 'ch_race_1',
      payment_intent: order.stripePaymentIntentId,
      amount_refunded: 15000,
      refunds: { data: [{ id: 're_race_1', amount: 15000 }] },
    };
    // A Stripe entrega o webhook de forma assíncrona (request separado):
    // disparamos a entrega enquanto o admin ainda está suspenso na chamada
    // Stripe dentro de refundOrder — reproduz a ordem webhook-first real.
    let webhookSettled!: Promise<unknown>;
    fakeStripe.refunds.create.mockImplementationOnce(async () => {
      await new Promise((r) => setTimeout(r, 25)); // latência da API Stripe
      setTimeout(() => {
        webhookSettled = deliverWebhook(chargeRefundedEvent(charge));
      }, 0);
      return { id: 're_race_1', payment_intent: order.stripePaymentIntentId };
    });

    const result = await eventsService.refundOrder(order.id, {}, adminUser());
    await expect(webhookSettled).resolves.toEqual({ received: true });

    expect(result.full).toBe(true);
    const reversals = await reversalRefs(order.id);
    expect(reversals).toHaveLength(1);
    expect(reversals[0].referenceId).toBe(
      `event-ticket-refund:${order.id}:re_race_1`,
    );
    expect(Number(reversals[0].amount)).toBe(150);
  });

  it('conflito 23505 entre pré-check e INSERT: primeiro attempt rejeita com rollback; retry com a mesma idempotency key converge', async () => {
    const { order, ticket } = await seedPaidOrder(3);
    const referenceId = `event-ticket-refund:${order.id}:re_conflict_1`;
    cancellationEmails.mockClear(); // escopa as asserções deste teste

    // Contas precisam existir commitadas fora do tx do admin: evita INSERT de
    // conta concorrendo com o tx abortado e permite ao spy gravar pelo outro
    // caminho (mesmas contas do lançamento do admin).
    const stripeIncome = await ledgerService.getOrCreateCommunityAccount(
      'stripe_income',
      'Stripe Income (External)',
      AccountType.EXTERNAL,
    );
    const community = await ledgerService.getOrCreateCommunityAccount(
      'devparana',
      'Comunidade: devparana',
    );

    // refund id determinista; a idempotency key estável fica registrada no
    // fake (como o layer de idempotência da Stripe devolveria o mesmo re_…)
    fakeStripe.refunds.create.mockImplementationOnce(
      async (
        params: Record<string, unknown>,
        opts?: { idempotencyKey?: string },
      ) => {
        const refund = { id: 're_conflict_1', ...params };
        fakeStripe.calls.push({ params, key: opts?.idempotencyKey });
        fakeStripe.createdByKey.set(opts?.idempotencyKey as string, refund);
        return refund;
      },
    );

    // Força a corrida: entre o pré-check e o INSERT do admin, o "webhook"
    // grava a MESMA referência por outra conexão (tx própria, commitada).
    const original = ledgerService.recordTransaction.bind(ledgerService);
    const recordSpy = jest.spyOn(ledgerService, 'recordTransaction');
    recordSpy.mockImplementation(original);
    recordSpy.mockImplementationOnce((async (
      ...args: Parameters<typeof original>
    ) => {
      await original(
        community.id,
        stripeIncome.id,
        150,
        'Estorno de ingressos — webhook venceu a corrida',
        referenceId,
        { orderId: order.id, communityProjectKey: 'devparana' },
      );
      return original(...args);
    }) as never);

    // 1ª tentativa: a violação unique ABORTA o tx PostgreSQL — o endpoint
    // deve REJEITAR, não retornar sucesso com efeitos locais rollbackados
    await expect(
      eventsService.refundOrder(order.id, {}, adminUser()),
    ).rejects.toThrow(/duplicate key/);

    // rollback comprovado: estado local intacto e nenhuma notificação de
    // cancelamento "claimando" sucesso da transação abortada
    const orderAfterFail = await orders.findOneByOrFail({ id: order.id });
    expect(orderAfterFail.status).toBe(OrderStatus.PAID);
    expect(
      await registrations.countBy({
        orderId: order.id,
        status: RegistrationStatus.CONFIRMED,
      }),
    ).toBe(3);
    const ticketAfterFail = await tickets.findOneByOrFail({ id: ticket.id });
    expect(ticketAfterFail.quantitySold).toBe(3);
    expect(cancellationEmails).not.toHaveBeenCalled();
    const reversalsAfterFail = await reversalRefs(order.id);
    expect(reversalsAfterFail).toHaveLength(1); // só o lançamento do "webhook"
    expect(reversalsAfterFail[0].referenceId).toBe(referenceId);

    // retry com a MESMA requisição lógica → mesma idempotency key → mesmo
    // refund → pré-check vê a referência commitada → efeitos exatamente uma vez
    const result = await eventsService.refundOrder(order.id, {}, adminUser());
    expect(result).toMatchObject({
      full: true,
      orderStatus: OrderStatus.REFUNDED,
    });

    // exatamente um refund Stripe (a 2ª chamada devolveu o mesmo re_…)
    expect(fakeStripe.calls).toHaveLength(2);
    expect(fakeStripe.calls[0].key).toBeTruthy();
    expect(fakeStripe.calls[1].key).toBe(fakeStripe.calls[0].key);
    expect(fakeStripe.createdByKey.size).toBe(1);

    const reversals = await reversalRefs(order.id);
    expect(reversals).toHaveLength(1);
    expect(reversals[0].referenceId).toBe(referenceId);
    expect(Number(reversals[0].amount)).toBe(150);

    const finalOrder = await orders.findOneByOrFail({ id: order.id });
    expect(finalOrder.status).toBe(OrderStatus.REFUNDED);
    expect(
      await registrations.countBy({
        orderId: order.id,
        status: RegistrationStatus.REFUNDED,
      }),
    ).toBe(3);
    const finalTicket = await tickets.findOneByOrFail({ id: ticket.id });
    expect(finalTicket.quantitySold).toBe(0);
    expect(cancellationEmails).toHaveBeenCalledTimes(3);
  });

  it('admin-first + webhook não duplica o lançamento', async () => {
    const { order } = await seedPaidOrder(2);
    fakeStripe.refunds.create.mockResolvedValueOnce({
      id: 're_admin_first',
      payment_intent: order.stripePaymentIntentId,
    });

    await eventsService.refundOrder(order.id, {}, adminUser());
    await deliverWebhook(
      chargeRefundedEvent({
        id: 'ch_admin_first',
        payment_intent: order.stripePaymentIntentId,
        amount_refunded: 10000,
        refunds: { data: [{ id: 're_admin_first', amount: 10000 }] },
      }),
    );

    const reversals = await reversalRefs(order.id);
    expect(reversals).toHaveLength(1);
    expect(reversals[0].referenceId).toBe(
      `event-ticket-refund:${order.id}:re_admin_first`,
    );
  });

  it('dois refunds admin paralelos → um refund Stripe, um lançamento, quota devolvida uma vez', async () => {
    const { order, ticket } = await seedPaidOrder(3);

    let settled = 0;
    const track = <T>(p: Promise<T>) =>
      p.then((r) => {
        settled += 1;
        return r;
      });
    const firstPromise = track(
      eventsService.refundOrder(order.id, {}, adminUser()),
    );
    const secondPromise = track(
      eventsService.refundOrder(order.id, {}, adminUser()),
    );

    // Evidência de serialização: uma das duas sessões fica bloqueada
    // esperando o lock de linha de "event_orders" (FOR UPDATE da claim).
    await waitForRowLockWaiter(dataSource, 'event_orders');
    expect(settled).toBe(0);

    const [first, second] = await Promise.allSettled([
      firstPromise,
      secondPromise,
    ]);

    const outcomes = [first, second].map((o) => o.status).sort();
    expect(outcomes).toEqual(['fulfilled', 'rejected']);
    const rejected = [first, second].find((o) => o.status === 'rejected');
    expect(String((rejected as PromiseRejectedResult).reason)).toContain(
      'Somente pedidos pagos podem ser estornados',
    );

    // uma única chamada efetiva no Stripe (idempotency key estável + lock)
    expect(fakeStripe.calls).toHaveLength(1);
    expect(fakeStripe.createdByKey.size).toBe(1);

    const reversals = await reversalRefs(order.id);
    expect(reversals).toHaveLength(1);

    const finalOrder = await orders.findOneByOrFail({ id: order.id });
    expect(finalOrder.status).toBe(OrderStatus.REFUNDED);

    const finalTicket = await tickets.findOneByOrFail({ id: ticket.id });
    expect(finalTicket.quantitySold).toBe(0); // 3 - 3, exatamente uma vez

    const refundedRegs = await registrations.countBy({
      orderId: order.id,
      status: RegistrationStatus.REFUNDED,
    });
    expect(refundedRegs).toBe(3);
  });

  it('refund parcial admin + refund de dashboard preenchem o gap sem duplicar em retry', async () => {
    const { order, regs, ticket } = await seedPaidOrder(3);
    fakeStripe.refunds.create.mockResolvedValueOnce({
      id: 're_partial',
      payment_intent: order.stripePaymentIntentId,
    });

    const partial = await eventsService.refundOrder(
      order.id,
      { registrationIds: [regs[0].id, regs[1].id] },
      adminUser(),
    );
    expect(partial).toMatchObject({ full: false, amountCents: 10000 });

    // segunda entrega: mesmo webhook (retry do Stripe) — nada muda
    const dashboardCharge = {
      id: 'ch_partial_1',
      payment_intent: order.stripePaymentIntentId,
      amount_refunded: 15000,
      refunds: {
        data: [
          { id: 're_partial', amount: 10000 },
          { id: 're_dashboard', amount: 5000 },
        ],
      },
    };
    await deliverWebhook(chargeRefundedEvent(dashboardCharge));
    await deliverWebhook(chargeRefundedEvent(dashboardCharge));

    const reversals = await reversalRefs(order.id);
    expect(reversals.map((r) => r.referenceId).sort()).toEqual([
      `event-ticket-refund:${order.id}:re_dashboard`,
      `event-ticket-refund:${order.id}:re_partial`,
    ]);
    const total = reversals.reduce((sum, r) => sum + Number(r.amount), 0);
    expect(total).toBeCloseTo(150, 10);

    const finalOrder = await orders.findOneByOrFail({ id: order.id });
    expect(finalOrder.status).toBe(OrderStatus.REFUNDED);
    const finalTicket = await tickets.findOneByOrFail({ id: ticket.id });
    expect(finalTicket.quantitySold).toBe(0);
  });

  it('falha transitória no webhook de doação propaga erro (sem ack 200) e retry não duplica', async () => {
    const session = {
      id: 'cs_don_1',
      payment_status: 'paid',
      metadata: { communityId: 'tesouro-geral', isSubscription: 'false' },
      amount_total: 7500,
      payment_intent: 'pi_don_transient',
    };

    const original = ledgerService.recordTransaction.bind(ledgerService);
    const recordSpy = jest.spyOn(ledgerService, 'recordTransaction');
    recordSpy.mockImplementation(original);
    recordSpy.mockImplementationOnce(() =>
      Promise.reject(new Error('falha transitória')),
    );

    await expect(
      deliverWebhook(checkoutCompletedEvent(session)),
    ).rejects.toThrow('falha transitória');

    const result = await deliverWebhook(checkoutCompletedEvent(session));
    expect(result).toEqual({ received: true });

    const donations = await txs.findBy({ referenceId: 'pi_don_transient' });
    expect(donations).toHaveLength(1);
    expect(Number(donations[0].amount)).toBe(75);
  });

  it('falha transitória no charge.refunded de doação propaga erro e converge no retry', async () => {
    // doação original registrada
    const stripeIncome = await ledgerService.getOrCreateCommunityAccount(
      'stripe_income',
      'Stripe Income (External)',
      AccountType.EXTERNAL,
    );
    const community = await ledgerService.getOrCreateCommunityAccount(
      'tesouro-geral',
      'Comunidade: tesouro-geral',
    );
    await ledgerService.recordTransaction(
      stripeIncome.id,
      community.id,
      50,
      'Doação de @doador',
      'pi_don_refund_race',
    );

    const charge = {
      id: 'ch_don_refund',
      payment_intent: 'pi_don_refund_race',
      amount_refunded: 5000,
      refunds: { data: [{ id: 're_don_1', amount: 5000 }] },
    };

    const original = ledgerService.recordTransaction.bind(ledgerService);
    const recordSpy = jest.spyOn(ledgerService, 'recordTransaction');
    recordSpy.mockImplementation(original);
    recordSpy.mockImplementationOnce(() =>
      Promise.reject(new Error('db indisponível')),
    );

    await expect(deliverWebhook(chargeRefundedEvent(charge))).rejects.toThrow(
      'db indisponível',
    );
    await deliverWebhook(chargeRefundedEvent(charge)); // retry do Stripe
    await deliverWebhook(chargeRefundedEvent(charge)); // segunda entrega

    const reversals = await txs.findBy({ referenceId: 're_don_1' });
    expect(reversals).toHaveLength(1);
    expect(Number(reversals[0].amount)).toBe(50);
  });

  it('entradas históricas com timestamp (legado) continuam contando para o gap', async () => {
    const { order } = await seedPaidOrder(2);
    const stripeIncome = await ledgerService.getOrCreateCommunityAccount(
      'stripe_income',
      'Stripe Income (External)',
      AccountType.EXTERNAL,
    );
    const community = await ledgerService.getOrCreateCommunityAccount(
      'devparana',
      'Comunidade: devparana',
    );
    // lançamento legado no formato antigo <orderId>:<timestamp>
    await ledgerService.recordTransaction(
      community.id,
      stripeIncome.id,
      50,
      'Estorno de ingressos — legado',
      `event-ticket-refund:${order.id}:1730000000000`,
      { orderId: order.id },
    );

    await deliverWebhook(
      chargeRefundedEvent({
        id: 'ch_legacy',
        payment_intent: order.stripePaymentIntentId,
        amount_refunded: 10000,
        refunds: { data: [{ id: 're_legacy_new', amount: 5000 }] },
      }),
    );

    const reversals = await reversalRefs(order.id);
    expect(reversals).toHaveLength(2);
    const total = reversals.reduce((sum, r) => sum + Number(r.amount), 0);
    expect(total).toBeCloseTo(100, 10);
    expect(
      reversals.some(
        (r) =>
          r.referenceId === `event-ticket-refund:${order.id}:re_legacy_new`,
      ),
    ).toBe(true);
  });
});
