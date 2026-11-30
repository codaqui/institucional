import { Injectable, BadRequestException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository, DataSource, Brackets, EntityManager } from 'typeorm';
import { Account, AccountType } from './entities/account.entity';
import { Transaction } from './entities/transaction.entity';

export interface PaginatedResult<T> {
  data: T[];
  total: number;
  page: number;
  limit: number;
  totalPages: number;
}

export interface TransactionFilters {
  type?: string;
  days?: number;
  search?: string;
  eventId?: string;
  ticketTypeId?: string;
  externalActivationId?: string;
  from?: string;
  to?: string;
}

@Injectable()
export class LedgerService {
  /**
   * referenceIds de estorno/reversão — excluídos dos totais agregados do
   * Portal de Transparência (cada operação estornada já conta na ida).
   * `re_` cobre refunds de doação (referenceId = refund.id do Stripe).
   */
  private static readonly REVERSAL_REFERENCE_PREFIXES = [
    'transfer:',
    'reimbursement-reversal:',
    'reimbursement-deletion:',
    'vendor-payment-reversal:',
    'vendor-receipt-reversal:',
    'expense-reversal:',
    'stripe-refund:',
    'event-ticket-refund:',
    're_',
  ];

  private static reversalExclusionClause(): string {
    const conditions = LedgerService.REVERSAL_REFERENCE_PREFIXES.map(
      (prefix) => `tx.referenceId NOT LIKE '${prefix}%'`,
    ).join(' AND ');
    return `(tx.referenceId IS NULL OR (${conditions}))`;
  }

  constructor(
    @InjectRepository(Account)
    private readonly accountRepo: Repository<Account>,
    @InjectRepository(Transaction)
    private readonly txRepo: Repository<Transaction>,
    private readonly dataSource: DataSource,
  ) {}

  async createAccount(name: string, type: AccountType, projectKey?: string) {
    const account = this.accountRepo.create({ name, type, projectKey });
    return this.accountRepo.save(account);
  }

  async getOrCreateCommunityAccount(
    projectKey: string,
    defaultName: string,
    type: AccountType = AccountType.VIRTUAL_WALLET,
    manager?: EntityManager,
  ): Promise<Account> {
    const repo = manager ? manager.getRepository(Account) : this.accountRepo;
    const existing = await repo.findOneBy({ projectKey });
    if (existing) return existing;

    if (manager) {
      // Dentro de uma transação, uma violação de UNIQUE aborta a transação
      // (PostgreSQL 18) — o padrão "catch e releia" abaixo ficaria inválido.
      // O advisory lock serializa criadores da mesma chave e garante que o
      // re-read veja a conta commitada pela transação concorrente.
      await manager.query('SELECT pg_advisory_xact_lock(hashtext($1))', [
        `community-account:${projectKey}`,
      ]);
      const afterLock = await manager
        .getRepository(Account)
        .findOneBy({ projectKey });
      if (afterLock) return afterLock;
      const created = manager.getRepository(Account).create({
        name: defaultName,
        type,
        projectKey,
      });
      return manager.getRepository(Account).save(created);
    }

    try {
      const account = repo.create({ name: defaultName, type, projectKey });
      return await repo.save(account);
    } catch (err: unknown) {
      // Violação de UNIQUE constraint — outra instância criou a conta simultaneamente
      const account = await repo.findOneBy({ projectKey });
      if (account) return account;
      throw err;
    }
  }

  /**
   * Trava contas com `FOR UPDATE` numa única consulta ordenada (id ASC).
   *
   * Todo lançamento de ledger passa por esta trava, o que serializa escritas
   * por conta e permite que a checagem de saldo da transação chamadora leia
   * um saldo estável (livre de TOCTOU). O PostgreSQL adquire os locks na
   * ordem do ORDER BY, e a ordem fixa evita deadlock entre transações que
   * travam pares de contas em direções opostas.
   */
  async lockAccounts(
    manager: EntityManager,
    accountIds: string[],
  ): Promise<void> {
    const uniqueSorted = [...new Set(accountIds)].sort((a, b) =>
      a.localeCompare(b),
    );
    if (uniqueSorted.length === 0) return;
    await manager
      .createQueryBuilder(Account, 'account')
      .setLock('pessimistic_write')
      .where('account.id IN (:...ids)', { ids: uniqueSorted })
      .orderBy('account.id', 'ASC')
      .getMany();
  }

  /**
   * Registra uma transação de dupla partida no ledger.
   *
   * Quando `manager` é informado, o lançamento participa da transação do
   * chamador — um rollback nela reverte o lançamento. Sem `manager`, abre
   * (e comita) sua própria transação, preservando o comportamento legado.
   */
  async recordTransaction(
    sourceAccountId: string,
    destinationAccountId: string,
    amount: number,
    description: string,
    referenceId?: string,
    metadata?: Record<string, unknown>,
    manager?: EntityManager,
  ) {
    if (amount <= 0) {
      throw new BadRequestException('Amount must be strictly positive');
    }
    if (sourceAccountId === destinationAccountId) {
      throw new BadRequestException(
        'Source and destination cannot be the same',
      );
    }

    const run = async (em: EntityManager) => {
      await this.lockAccounts(em, [sourceAccountId, destinationAccountId]);

      const source = await em.findOneBy(Account, { id: sourceAccountId });
      const dest = await em.findOneBy(Account, {
        id: destinationAccountId,
      });

      if (!source || !dest) {
        throw new BadRequestException('Invalid account IDs provided');
      }

      const tx = em.create(Transaction, {
        sourceAccount: source,
        destinationAccount: dest,
        amount,
        description,
        referenceId,
        metadata: metadata ?? null,
      });

      return em.save(tx);
    };

    return manager
      ? await run(manager)
      : await this.dataSource.transaction(run);
  }

  async getAccountBalance(
    accountId: string,
    manager?: EntityManager,
  ): Promise<number> {
    const account = manager
      ? await manager.findOneBy(Account, { id: accountId })
      : await this.accountRepo.findOneBy({ id: accountId });
    if (!account) {
      throw new BadRequestException('Account not found');
    }

    const txRepo = manager ? manager.getRepository(Transaction) : this.txRepo;

    const { sum: credits } = await txRepo
      .createQueryBuilder('tx')
      .select('SUM(tx.amount)', 'sum')
      .where('tx.destinationAccountId = :id', { id: accountId })
      .getRawOne();

    const { sum: debits } = await txRepo
      .createQueryBuilder('tx')
      .select('SUM(tx.amount)', 'sum')
      .where('tx.sourceAccountId = :id', { id: accountId })
      .getRawOne();

    return (Number.parseFloat(credits) || 0) - (Number.parseFloat(debits) || 0);
  }

  private createTransactionsQuery(
    filters: TransactionFilters = {},
    accountId?: string,
  ) {
    if (filters.from && filters.to && filters.from > filters.to) {
      throw new BadRequestException('from must be earlier than or equal to to');
    }

    const qb = this.txRepo
      .createQueryBuilder('tx')
      .leftJoinAndSelect('tx.sourceAccount', 'src')
      .leftJoinAndSelect('tx.destinationAccount', 'dst');

    if (accountId) {
      qb.where(
        new Brackets((sub) =>
          sub
            .where('tx.sourceAccountId = :id')
            .orWhere('tx.destinationAccountId = :id'),
        ),
        { id: accountId },
      );
    }

    if (filters.type) {
      switch (filters.type) {
        case 'donation':
          qb.andWhere(
            "(tx.referenceId LIKE 'cs_%' OR tx.referenceId LIKE 'in_%' OR tx.description ILIKE 'doação%' OR tx.description ILIKE 'assinatura%')",
          );
          break;
        case 'reimbursement':
          qb.andWhere(
            "(tx.referenceId LIKE 'reimbursement:%' OR tx.description ILIKE 'reembolso%')",
          );
          break;
        case 'vendor-payment':
          qb.andWhere(
            "(tx.referenceId LIKE 'vendor-payment:%' OR tx.description ILIKE 'pagamento a fornecedor%')",
          );
          break;
        case 'transfer':
          qb.andWhere(
            "(tx.referenceId LIKE 'transfer:%' OR tx.description ILIKE 'transfer%')",
          );
          break;
        case 'event-ticket':
          qb.andWhere("tx.referenceId LIKE 'event-ticket:%'");
          break;
        case 'event-ticket-refund':
          qb.andWhere("tx.referenceId LIKE 'event-ticket-refund:%'");
          break;
      }
    }

    if (filters.days) {
      const since = new Date();
      since.setDate(since.getDate() - filters.days);
      qb.andWhere('tx.createdAt >= :since', { since });
    }
    if (filters.from) {
      qb.andWhere('tx.createdAt >= :from', {
        from: new Date(`${filters.from}T00:00:00.000Z`),
      });
    }
    if (filters.to) {
      qb.andWhere('tx.createdAt <= :to', {
        to: new Date(`${filters.to}T23:59:59.999Z`),
      });
    }

    if (filters.search) {
      qb.andWhere('tx.description ILIKE :search', {
        search: `%${filters.search}%`,
      });
    }

    if (filters.eventId) {
      qb.andWhere("tx.metadata->>'eventId' = :eventId", {
        eventId: filters.eventId,
      });
    }
    if (filters.ticketTypeId) {
      qb.andWhere("tx.metadata->>'ticketTypeId' = :ticketTypeId", {
        ticketTypeId: filters.ticketTypeId,
      });
    }
    if (filters.externalActivationId) {
      qb.andWhere(
        "tx.metadata->>'externalActivationId' = :externalActivationId",
        { externalActivationId: filters.externalActivationId },
      );
    }

    return qb;
  }

  async getAccountTransactions(
    accountId: string,
    page = 1,
    limit = 10,
    filters: TransactionFilters = {},
  ): Promise<PaginatedResult<Transaction>> {
    const [data, total] = await this.createTransactionsQuery(filters, accountId)
      .orderBy('tx.createdAt', 'DESC')
      .skip((page - 1) * limit)
      .take(limit)
      .getManyAndCount();

    return {
      data,
      total,
      page,
      limit,
      totalPages: Math.ceil(total / limit),
    };
  }

  async getAccountTransactionsForExport(
    accountId: string,
    filters: TransactionFilters = {},
  ): Promise<Transaction[]> {
    return await this.createTransactionsQuery(filters, accountId)
      .orderBy('tx.createdAt', 'DESC')
      .getMany();
  }

  async getTransactionsForExport(
    filters: TransactionFilters = {},
  ): Promise<Transaction[]> {
    return await this.createTransactionsQuery(filters)
      .orderBy('tx.createdAt', 'DESC')
      .getMany();
  }

  async getAccountById(id: string): Promise<Account | null> {
    return await this.accountRepo.findOneBy({ id });
  }

  async getAccountByProjectKey(projectKey: string): Promise<Account | null> {
    return this.accountRepo.findOneBy({
      projectKey,
      type: AccountType.VIRTUAL_WALLET,
    });
  }

  async getAccounts(): Promise<Account[]> {
    return this.accountRepo.find();
  }

  async getCommunityBalances(): Promise<
    Array<{ id: string; projectKey: string; name: string; balance: number }>
  > {
    const accounts = await this.accountRepo
      .createQueryBuilder('acc')
      .where('acc.projectKey IS NOT NULL')
      .andWhere('acc.type = :type', { type: AccountType.VIRTUAL_WALLET })
      .getMany();

    const result = await Promise.all(
      accounts.map(async (acc) => {
        const balance = await this.getAccountBalance(acc.id);
        return {
          id: acc.id,
          projectKey: acc.projectKey,
          name: acc.name,
          balance,
        };
      }),
    );

    return result;
  }

  async getTransactionById(txId: string): Promise<Transaction | null> {
    return this.txRepo.findOne({
      where: { id: txId },
      relations: ['sourceAccount', 'destinationAccount'],
    });
  }

  async getTransparencyStats(): Promise<{
    totalReceived: number;
    totalExpenses: number;
    totalTransactions: number;
    totalEventTickets: number;
    totalEventTicketRevenue: number;
    uniqueDonors: number;
    recentDonors: Array<{
      handle: string;
      communityName: string;
      date: string;
      amount: number;
    }>;
    communityStats: Array<{
      projectKey: string;
      name: string;
      totalIn: number;
      totalOut: number;
      txCount: number;
      eventTicketIn: number;
      eventTicketCount: number;
    }>;
  }> {
    const wallets = await this.accountRepo
      .createQueryBuilder('acc')
      .where('acc.projectKey IS NOT NULL')
      .andWhere('acc.type = :type', { type: AccountType.VIRTUAL_WALLET })
      .getMany();

    const walletIds = wallets.map((w) => w.id);

    if (walletIds.length === 0) {
      return {
        totalReceived: 0,
        totalExpenses: 0,
        totalTransactions: 0,
        totalEventTickets: 0,
        totalEventTicketRevenue: 0,
        uniqueDonors: 0,
        recentDonors: [],
        communityStats: [],
      };
    }

    // Total received (credits to wallets, excluding internal transfers and reversals)
    const { sum: totalReceived } = await this.txRepo
      .createQueryBuilder('tx')
      .select('COALESCE(SUM(tx.amount), 0)', 'sum')
      .where('tx.destinationAccountId IN (:...ids)', { ids: walletIds })
      .andWhere(LedgerService.reversalExclusionClause())
      .getRawOne();

    // Total expenses (debits from wallets, excluding internal transfers and reversals)
    const { sum: totalExpenses } = await this.txRepo
      .createQueryBuilder('tx')
      .select('COALESCE(SUM(tx.amount), 0)', 'sum')
      .where('tx.sourceAccountId IN (:...ids)', { ids: walletIds })
      .andWhere(LedgerService.reversalExclusionClause())
      .getRawOne();

    // Total transactions involving wallets
    const { count: totalTransactions } = await this.txRepo
      .createQueryBuilder('tx')
      .select('COUNT(tx.id)', 'count')
      .where(
        'tx.destinationAccountId IN (:...ids) OR tx.sourceAccountId IN (:...ids)',
        { ids: walletIds },
      )
      .getRawOne();

    // Event tickets (revenue + count of ticket transactions)
    const { sum: totalEventTicketRevenue, count: totalEventTickets } =
      await this.txRepo
        .createQueryBuilder('tx')
        .select('COALESCE(SUM(tx.amount), 0)', 'sum')
        .addSelect('COUNT(tx.id)', 'count')
        .where('tx.destinationAccountId IN (:...ids)', { ids: walletIds })
        .andWhere("tx.referenceId LIKE 'event-ticket:%'")
        .andWhere("tx.referenceId NOT LIKE 'event-ticket-refund:%'")
        .getRawOne();

    // Unique donors — extract handles from descriptions like "Doação de @handle" or "Assinatura mensal de @handle"
    const donorRows: Array<{ handle: string }> = await this.txRepo
      .createQueryBuilder('tx')
      .select(
        String.raw`DISTINCT SUBSTRING(tx.description FROM '(?:Doação|Assinatura (?:mensal|anual)) de (@[\w.-]+)')`,
        'handle',
      )
      .where('tx.destinationAccountId IN (:...ids)', { ids: walletIds })
      .andWhere(
        "(tx.description LIKE 'Doação de @%' OR tx.description LIKE 'Assinatura%de @%')",
      )
      .getRawMany();
    const uniqueDonors = donorRows.filter((r) => r.handle).length;

    // Recent donors (last 10)
    const recentDonorRows: Array<{
      handle: string;
      communityName: string;
      date: string;
      amount: number;
    }> = await this.txRepo
      .createQueryBuilder('tx')
      .leftJoin('tx.destinationAccount', 'dst')
      .select([
        String.raw`SUBSTRING(tx.description FROM '(?:Doação|Assinatura (?:mensal|anual)) de (@[\w.-]+)') AS handle`,
        'dst.name AS "communityName"',
        'tx.createdAt AS date',
        'tx.amount AS amount',
      ])
      .where('tx.destinationAccountId IN (:...ids)', { ids: walletIds })
      .andWhere(
        "(tx.description LIKE 'Doação de @%' OR tx.description LIKE 'Assinatura%de @%')",
      )
      .orderBy('tx.createdAt', 'DESC')
      .limit(10)
      .getRawMany();
    const recentDonors = recentDonorRows.filter((r) => r.handle);

    // Per-community stats (grouped queries instead of N+1)
    const inboundRows: Array<{
      accountId: string;
      totalIn: string;
      inboundCount: string;
    }> = await this.txRepo
      .createQueryBuilder('tx')
      .select('tx.destinationAccountId', 'accountId')
      .addSelect('COALESCE(SUM(tx.amount), 0)', 'totalIn')
      .addSelect('COUNT(tx.id)', 'inboundCount')
      .where('tx.destinationAccountId IN (:...ids)', { ids: walletIds })
      .groupBy('tx.destinationAccountId')
      .getRawMany();

    const outboundRows: Array<{
      accountId: string;
      totalOut: string;
      outboundCount: string;
    }> = await this.txRepo
      .createQueryBuilder('tx')
      .select('tx.sourceAccountId', 'accountId')
      .addSelect('COALESCE(SUM(tx.amount), 0)', 'totalOut')
      .addSelect('COUNT(tx.id)', 'outboundCount')
      .where('tx.sourceAccountId IN (:...ids)', { ids: walletIds })
      .groupBy('tx.sourceAccountId')
      .getRawMany();

    const inboundByAccount = new Map(
      inboundRows.map((r) => [
        r.accountId,
        {
          totalIn: Number.parseFloat(r.totalIn) || 0,
          count: Number.parseInt(r.inboundCount, 10) || 0,
        },
      ]),
    );
    const outboundByAccount = new Map(
      outboundRows.map((r) => [
        r.accountId,
        {
          totalOut: Number.parseFloat(r.totalOut) || 0,
          count: Number.parseInt(r.outboundCount, 10) || 0,
        },
      ]),
    );

    // Event tickets per community wallet
    const eventTicketRows: Array<{
      accountId: string;
      eventTicketIn: string;
      eventTicketCount: string;
    }> = await this.txRepo
      .createQueryBuilder('tx')
      .select('tx.destinationAccountId', 'accountId')
      .addSelect('COALESCE(SUM(tx.amount), 0)', 'eventTicketIn')
      .addSelect('COUNT(tx.id)', 'eventTicketCount')
      .where('tx.destinationAccountId IN (:...ids)', { ids: walletIds })
      .andWhere("tx.referenceId LIKE 'event-ticket:%'")
      .andWhere("tx.referenceId NOT LIKE 'event-ticket-refund:%'")
      .groupBy('tx.destinationAccountId')
      .getRawMany();
    const eventTicketByAccount = new Map(
      eventTicketRows.map((r) => [
        r.accountId,
        {
          eventTicketIn: Number.parseFloat(r.eventTicketIn) || 0,
          eventTicketCount: Number.parseInt(r.eventTicketCount, 10) || 0,
        },
      ]),
    );

    // Count self-transfers to avoid double-counting
    const selfTransferRows: Array<{ accountId: string; selfCount: string }> =
      await this.txRepo
        .createQueryBuilder('tx')
        .select('tx.sourceAccountId', 'accountId')
        .addSelect('COUNT(tx.id)', 'selfCount')
        .where('tx.sourceAccountId IN (:...ids)', { ids: walletIds })
        .andWhere('tx.sourceAccountId = tx.destinationAccountId')
        .groupBy('tx.sourceAccountId')
        .getRawMany();
    const selfByAccount = new Map(
      selfTransferRows.map((r) => [
        r.accountId,
        Number.parseInt(r.selfCount, 10) || 0,
      ]),
    );

    const communityStats = wallets.map((w) => {
      const id = String(w.id);
      const inbound = inboundByAccount.get(id);
      const outbound = outboundByAccount.get(id);
      const selfCount = selfByAccount.get(id) || 0;
      const eventTicket = eventTicketByAccount.get(id);
      return {
        projectKey: w.projectKey,
        name: w.name,
        totalIn: inbound?.totalIn || 0,
        totalOut: outbound?.totalOut || 0,
        txCount: (inbound?.count || 0) + (outbound?.count || 0) - selfCount,
        eventTicketIn: eventTicket?.eventTicketIn || 0,
        eventTicketCount: eventTicket?.eventTicketCount || 0,
      };
    });

    return {
      totalReceived: Number.parseFloat(totalReceived) || 0,
      totalExpenses: Number.parseFloat(totalExpenses) || 0,
      totalTransactions: Number.parseInt(totalTransactions, 10) || 0,
      totalEventTickets: Number.parseInt(totalEventTickets, 10) || 0,
      totalEventTicketRevenue: Number.parseFloat(totalEventTicketRevenue) || 0,
      uniqueDonors,
      recentDonors,
      communityStats,
    };
  }
}
