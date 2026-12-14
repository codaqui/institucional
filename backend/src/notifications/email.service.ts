import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { Cron } from '@nestjs/schedule';
import { InjectRepository } from '@nestjs/typeorm';
import {
  Between,
  type FindOptionsWhere,
  ILike,
  In,
  LessThan,
  LessThanOrEqual,
  MoreThanOrEqual,
  type QueryRunner,
  Repository,
} from 'typeorm';
import { toCsv } from '../common/csv';
import { EmailSuppression } from '../campaigns/entities/email-suppression.entity';
import {
  ManagedEvent,
  ManagedEventStatus,
} from '../events/entities/managed-event.entity';
import { ExternalEventActivation } from '../events/entities/external-event-activation.entity';
import {
  EventRegistration,
  RegistrationStatus,
} from '../events/entities/event-registration.entity';
import { Member } from '../members/entities/member.entity';
import { TicketType } from '../events/entities/ticket-type.entity';
import { SmtpEmailProvider, type EmailAttachment, type EmailMessage } from './email.provider';
import { renderProjectEmail, type ProjectEmailInput } from './project-email';
import { EmailTemplateService } from './email-template.service';
import {
  EMAIL_TEMPLATE_CERTIFICATE_PENDING,
  EMAIL_TEMPLATE_POST_EVENT,
  EMAIL_TEMPLATE_REGISTRATION_CANCELLED,
  EMAIL_TEMPLATE_REGISTRATION_CONFIRMATION,
  EMAIL_TEMPLATE_REMINDER_D1,
  EMAIL_TEMPLATE_SUBSCRIPTION_PAYMENT_FAILED,
} from './default-templates';
import { EmailLog, EmailStatus } from './entities/email-log.entity';

export type { RenderedEmail } from './email-template.service';
export type { EmailAttachment } from './email.provider';

// Re-exportados de default-templates (fonte canônica) para compatibilidade com
// consumidores que importam os IDs de email.service. Os de C4P não são usados
// neste módulo, então vão em export-from puro (sem import local).
export {
  EMAIL_TEMPLATE_C4P_EVALUATOR_INVITE,
  EMAIL_TEMPLATE_C4P_SUBMISSION_CONFIRMATION,
  EMAIL_TEMPLATE_C4P_TALK_RESULT,
} from './default-templates';
export {
  EMAIL_TEMPLATE_CERTIFICATE_PENDING,
  EMAIL_TEMPLATE_POST_EVENT,
  EMAIL_TEMPLATE_REGISTRATION_CANCELLED,
  EMAIL_TEMPLATE_REGISTRATION_CONFIRMATION,
  EMAIL_TEMPLATE_REMINDER_D1,
};

export const EMAIL_LOG_RETENTION_DAYS = 365;

/** Supressões que bloqueiam também o e-mail transacional (ADR 018). */
const TRANSACTIONAL_SUPPRESSION_SOURCES = new Set<string>([
  'admin',
  'complaint',
  'bounce_manual',
]);
const SUPPRESSED_ERROR = 'SUPPRESSED';

export interface EmailTemplateContext {
  attendeeName: string;
  eventTitle: string;
  eventStartAt: Date;
  eventTimeZone: string;
  ticketTypeName?: string | null;
  checkinToken?: string | null;
  eventLocation?: string | null;
  isGuest?: boolean;
  meetLink?: string | null;
  cancelReason?: string | null;
  c4pCallName?: string | null;
  c4pTalkTitle?: string | null;
  c4pResultStatus?: string | null;
  c4pActionUrl?: string | null;
  /** URL pública de acompanhamento da sessão de mentoria. */
  sessionUrl?: string | null;
  /** URL "Adicionar ao Google Calendar" da sessão de mentoria. */
  calendarUrl?: string | null;
  /** Nome do mentorando (e-mails dirigidos ao mentor). */
  menteeName?: string | null;
  /** Assinatura com cobrança recusada, ex.: "assinatura mensal (Tesouro Codaqui)". */
  subscriptionName?: string | null;
  /** Valor já formatado em reais, ex.: "R$ 25,00". */
  paymentAmount?: string | null;
}

export interface RegistrationEmailEvent {
  title: string | null;
  startAt: Date | null;
  timezone?: string;
  location?: string | null;
  eventKey?: string;
}

export interface ListEmailLogsQuery {
  status?: string;
  template?: string;
  recipient?: string;
  from?: string;
  to?: string;
  campaignId?: string;
  page?: number;
  pageSize?: number;
  limit?: number;
  isAdmin?: boolean;
}

export interface EmailLogsPage {
  items: EmailLog[];
  data: EmailLog[];
  total: number;
  page: number;
  pageSize: number;
  limit: number;
  totalPages: number;
  summary: {
    sent: number;
    failed: number;
    skipped: number;
    byTemplate: Record<string, { sent: number; failed: number; skipped: number }>;
  };
}

const CONFIRMED_LIKE: RegistrationStatus[] = [
  RegistrationStatus.CONFIRMED,
  RegistrationStatus.PENDING_MATCH,
];

@Injectable()
export class EmailService {
  private static smtpChain: Promise<void> = Promise.resolve();
  private readonly logger = new Logger(EmailService.name);

  constructor(
    @InjectRepository(EmailLog)
    private readonly emailLogRepo: Repository<EmailLog>,
    @InjectRepository(ManagedEvent)
    private readonly eventRepo: Repository<ManagedEvent>,
    @InjectRepository(ExternalEventActivation)
    private readonly activationRepo: Repository<ExternalEventActivation>,
    @InjectRepository(EventRegistration)
    private readonly registrationRepo: Repository<EventRegistration>,
    @InjectRepository(TicketType)
    private readonly ticketTypeRepo: Repository<TicketType>,
    private readonly provider: SmtpEmailProvider,
    private readonly templateService: EmailTemplateService,
  ) {}

  private smtpDelay(): Promise<void> {
    const configured = Number.parseInt(process.env.EMAIL_SEND_INTERVAL_MS ?? '', 10);
    const fallback = process.env.NODE_ENV === 'production' ? 2000 : 0;
    const delay = Number.isFinite(configured) ? Math.max(0, configured) : fallback;
    if (delay === 0) return Promise.resolve();
    return new Promise((resolve) => setTimeout(resolve, delay));
  }

  private async sendWithPostgresLock(
    message: EmailMessage,
    reservedQueryRunner?: QueryRunner,
  ): Promise<void> {
    const queryRunner =
      reservedQueryRunner ??
      this.emailLogRepo.manager.connection.createQueryRunner();
    const lockParams = [0x436f6461, 1];
    let locked = false;
    try {
      if (!reservedQueryRunner) await queryRunner.connect();
      await queryRunner.query('SELECT pg_advisory_lock($1, $2)', lockParams);
      locked = true;
      try {
        await this.provider.send(message);
      } finally {
        await this.smtpDelay();
      }
    } finally {
      try {
        if (locked) {
          await queryRunner.query(
            'SELECT pg_advisory_unlock($1, $2)',
            lockParams,
          );
        }
      } finally {
        if (!reservedQueryRunner) await queryRunner.release();
      }
    }
  }

  private scheduleSmtpSend(
    message: EmailMessage,
    queryRunner?: QueryRunner,
  ): Promise<void> {
    const run = EmailService.smtpChain.then(() =>
      this.sendWithPostgresLock(message, queryRunner),
    );
    EmailService.smtpChain = run.catch(() => undefined);
    return run;
  }

  private async withTemplateOnceLock<T>(
    lockKey: string,
    work: (queryRunner: QueryRunner) => Promise<T>,
  ): Promise<T> {
    const queryRunner = this.emailLogRepo.manager.connection.createQueryRunner();
    await queryRunner.connect();
    try {
      await queryRunner.query('SELECT pg_advisory_lock(hashtext($1))', [lockKey]);
      return await work(queryRunner);
    } finally {
      try {
        await queryRunner.query('SELECT pg_advisory_unlock(hashtext($1))', [lockKey]);
      } finally {
        await queryRunner.release();
      }
    }
  }

  sanitizeOperationalError(rawError: unknown): string {
    let raw = '';
    if (rawError instanceof Error) {
      raw = rawError.message;
    } else if (typeof rawError === 'string' || typeof rawError === 'number') {
      raw = String(rawError);
    }
    const firstLine = raw.split(/\r?\n/)[0] ?? 'Erro operacional de envio';
    const redacted = firstLine
      .replace(/token=[^&\s"']+/gi, 'token=[REDACTED]')
      .replace(/(password|pass|secret|key)\s*[=:]\s*\S+/gi, '$1=[REDACTED]')
      .replace(/(Bearer|Basic)\s+\S+/gi, '$1 [REDACTED]')
      .replace(/\b(plain|enc):[^\s"']+/gi, '[REDACTED]')
      .trim();
    return (redacted || 'Erro operacional de envio').slice(0, 240);
  }

  async sendCampaignEmail(input: {
    to: string;
    subject: string;
    text: string;
    html: string;
    template: string;
    campaignId: string;
    campaignRecipientId?: string | null;
  }): Promise<EmailLog> {
    const configured = this.provider.isConfigured();
    const log = this.emailLogRepo.create({
      to: input.to,
      template: input.template,
      eventId: null,
      registrationId: null,
      campaignId: input.campaignId,
      campaignRecipientId: input.campaignRecipientId ?? null,
      status: configured ? EmailStatus.SENT : EmailStatus.SKIPPED,
      error: configured ? null : 'SMTP_NOT_CONFIGURED',
    });
    if (!configured) return this.emailLogRepo.save(log);
    try {
      await this.scheduleSmtpSend({
        to: input.to,
        subject: input.subject,
        text: input.text,
        html: input.html,
      });
    } catch (error) {
      log.status = EmailStatus.FAILED;
      log.error = this.sanitizeOperationalError(error);
      this.logger.warn(
        `Falha ao enviar campanha ${input.campaignId} para ${input.to}: ${log.error}`,
      );
    }
    return this.emailLogRepo.save(log);
  }

  private contextFor(
    registration: EventRegistration,
    event: RegistrationEmailEvent,
    ticketTypeName: string | null = null,
  ): EmailTemplateContext {
    return {
      attendeeName: registration.attendeeName!,
      eventTitle: event.title ?? event.eventKey ?? 'Evento',
      eventStartAt: event.startAt ?? registration.createdAt,
      eventTimeZone: event.timezone ?? 'America/Sao_Paulo',
      ticketTypeName,
      checkinToken: registration.checkinToken,
      eventLocation: event.location,
      isGuest: registration.isGuest,
    };
  }

  /** Nomes de ticket type por id (para o contexto dos templates). */
  private async loadTicketTypeNames(
    registrations: EventRegistration[],
  ): Promise<Map<string, string>> {
    const ids = [...new Set(registrations.map((r) => r.ticketTypeId))];
    if (ids.length === 0) return new Map();
    const ticketTypes = await this.ticketTypeRepo.findBy({ id: In(ids) });
    return new Map(ticketTypes.map((t) => [t.id, t.name]));
  }

  /**
   * Renderiza, envia e registra o log. NUNCA lança por falha de SMTP —
   * indisponibilidade de configuração vira skipped; falha real vira failed.
   */
  async sendTemplate(
    template: string,
    to: string,
    ctx: EmailTemplateContext,
    refs: { eventId?: string | null; registrationId?: string | null } = {},
    attachments?: EmailAttachment[],
  ): Promise<EmailLog> {
    const rendered = await this.templateService.render(template, ctx);
    return this.sendRenderedTemplate(template, to, rendered, refs, attachments);
  }

  private async sendRenderedTemplate(
    template: string,
    to: string,
    rendered: { subject: string; text: string; html: string },
    refs: { eventId?: string | null; registrationId?: string | null } = {},
    attachments?: EmailAttachment[],
    emailLogRepo: Repository<EmailLog> = this.emailLogRepo,
    queryRunner?: QueryRunner,
  ): Promise<EmailLog> {
    const configured = this.provider.isConfigured();
    const log = emailLogRepo.create({
      to,
      template,
      eventId: refs.eventId ?? null,
      registrationId: refs.registrationId ?? null,
      status: configured ? EmailStatus.SENT : EmailStatus.SKIPPED,
      error: configured ? null : 'SMTP_NOT_CONFIGURED',
    });
    if (!configured) return emailLogRepo.save(log);
    try {
      await this.scheduleSmtpSend(
        {
          to,
          subject: rendered.subject,
          text: rendered.text,
          html: rendered.html,
          attachments,
        },
        queryRunner,
      );
    } catch (error) {
      log.status = EmailStatus.FAILED;
      log.error = error instanceof Error ? error.message : String(error);
      this.logger.warn(`Falha ao enviar ${template} para ${to}: ${log.error}`);
    }
    return emailLogRepo.save(log);
  }

  /**
   * Envia no máximo uma vez por `referenceId` e template e devolve null quando
   * não há nada a fazer. Serve para webhooks reentregues e para a conciliação
   * diária, que podem pedir o mesmo e-mail mais de uma vez. Falha de SMTP ou
   * SMTP ausente não contam como enviado, então a próxima tentativa envia.
   * Destinatário com supressão transacional ganha um log SKIPPED, uma vez só.
   */
  async sendTemplateOnce(
    template: string,
    to: string,
    ctx: EmailTemplateContext,
    referenceId: string,
  ): Promise<EmailLog | null> {
    const rendered = await this.templateService.render(template, ctx);
    const lockKey = `email-once:${template}:${referenceId}:${to.trim().toLowerCase()}`;
    return this.withTemplateOnceLock(lockKey, async (queryRunner) => {
      const emailLogRepo = queryRunner.manager.getRepository(EmailLog);
      const alreadyHandled = await emailLogRepo.exists({
        where: [
          { template, registrationId: referenceId, status: EmailStatus.SENT },
          { template, registrationId: referenceId, error: SUPPRESSED_ERROR },
        ],
      });
      if (alreadyHandled) return null;

      const suppression = await queryRunner.manager
        .getRepository(EmailSuppression)
        .findOneBy({ emailNormalized: to.trim().toLowerCase() });
      if (
        suppression &&
        TRANSACTIONAL_SUPPRESSION_SOURCES.has(suppression.source)
      ) {
        return emailLogRepo.save(
          emailLogRepo.create({
            to,
            template,
            eventId: null,
            registrationId: referenceId,
            status: EmailStatus.SKIPPED,
            error: SUPPRESSED_ERROR,
          }),
        );
      }
      return this.sendRenderedTemplate(
        template,
        to,
        rendered,
        { registrationId: referenceId },
        undefined,
        emailLogRepo,
        queryRunner,
      );
    });
  }

  async sendProjectEmail(input: ProjectEmailInput): Promise<EmailLog> {
    const rendered = renderProjectEmail(input);
    const configured = this.provider.isConfigured();
    const log = this.emailLogRepo.create({
      to: input.to,
      template: input.template,
      eventId: null,
      registrationId: null,
      status: configured ? EmailStatus.SENT : EmailStatus.SKIPPED,
      error: configured ? null : 'SMTP_NOT_CONFIGURED',
    });
    if (!configured) return this.emailLogRepo.save(log);
    try {
      await this.scheduleSmtpSend({
        to: input.to,
        subject: rendered.subject,
        text: rendered.text,
        html: rendered.html,
      });
    } catch (error) {
      log.status = EmailStatus.FAILED;
      log.error = error instanceof Error ? error.message : String(error);
      this.logger.warn(`Falha ao enviar ${input.template} para ${input.to}: ${log.error}`);
    }
    return this.emailLogRepo.save(log);
  }

  /** E-mail transacional disparado na inscrição (gratuita ou paga). */
  async sendRegistrationConfirmation(
    registration: EventRegistration,
    event: ManagedEvent,
  ): Promise<void> {
    const names = await this.loadTicketTypeNames([registration]);
    await this.sendTemplate(
      EMAIL_TEMPLATE_REGISTRATION_CONFIRMATION,
      registration.attendeeEmail!,
      this.contextFor(
        registration,
        event,
        names.get(registration.ticketTypeId) ?? null,
      ),
      { eventId: event.id, registrationId: registration.id },
    );
  }

  async sendCertificatePendingRegistration(
    registration: EventRegistration,
    event: RegistrationEmailEvent,
  ): Promise<EmailLog> {
    return this.sendTemplate(
      EMAIL_TEMPLATE_CERTIFICATE_PENDING,
      registration.attendeeEmail!,
      this.contextFor(registration, event),
      { eventId: registration.eventId, registrationId: registration.id },
    );
  }

  async sendRegistrationCancellation(
    registration: EventRegistration,
    event: RegistrationEmailEvent,
  ): Promise<void> {
    await this.sendTemplate(
      EMAIL_TEMPLATE_REGISTRATION_CANCELLED,
      registration.attendeeEmail!,
      this.contextFor(registration, event),
      { eventId: registration.eventId, registrationId: registration.id },
    );
  }

  /**
   * D-1: varredura diária — eventos published começando entre +12h e +36h
   * (cada evento cai exatamente uma vez na janela). Ignora opt-in
   * (e-mail transacional). Dedupe por email_logs (template + registrationId).
   */
  @Cron('0 9 * * *')
  async sendDayBeforeReminders(): Promise<void> {
    const now = Date.now();
    await this.sendScheduledBatch(EMAIL_TEMPLATE_REMINDER_D1, {
      from: new Date(now + 12 * 3_600_000),
      to: new Date(now + 36 * 3_600_000),
      windowColumn: 'event.startAt',
      onlyOptedInMembers: false,
    });
  }

  /**
   * Pós-evento: varredura diária — eventos cujo COALESCE(endAt, startAt)
   * passou entre 36h e 12h atrás. Só registrations com memberId cujo membro
   * tem eventCommsOptIn = true.
   */
  @Cron('15 9 * * *')
  async sendPostEventFollowups(): Promise<void> {
    const now = Date.now();
    await this.sendScheduledBatch(EMAIL_TEMPLATE_POST_EVENT, {
      from: new Date(now - 36 * 3_600_000),
      to: new Date(now - 12 * 3_600_000),
      windowColumn: 'COALESCE(event.endAt, event.startAt)',
      onlyOptedInMembers: true,
    });
  }

  private async sendScheduledBatch(
    template: string,
    options: {
      from: Date;
      to: Date;
      windowColumn: string;
      onlyOptedInMembers: boolean;
    },
  ): Promise<void> {
    let qb = this.registrationRepo
      .createQueryBuilder('registration')
      .innerJoin(ManagedEvent, 'event', 'event.id = registration.eventId')
      .where('registration.status IN (:...statuses)', {
        statuses: CONFIRMED_LIKE,
      })
      .andWhere('event.status = :eventStatus', {
        eventStatus: ManagedEventStatus.PUBLISHED,
      })
      .andWhere('registration.attendeeEmail IS NOT NULL')
      .andWhere(`${options.windowColumn} BETWEEN :from AND :to`, {
        from: options.from,
        to: options.to,
      });
    if (options.onlyOptedInMembers) {
      qb = qb
        .innerJoin(Member, 'member', 'member.id = registration.memberId')
        .andWhere('member.eventCommsOptIn = true');
    }
    const registrations = await qb.getMany();
    if (registrations.length === 0) return;

    const eventIds = [
      ...new Set(
        registrations
          .map((r) => r.eventId)
          .filter((id): id is string => id !== null),
      ),
    ];
    const events = await this.eventRepo.findBy({ id: In(eventIds) });
    const eventById = new Map(events.map((e) => [e.id, e]));

    // Apenas tentativas reais deduplicam; skipped pode ser entregue depois.
    const existing = await this.emailLogRepo.find({
      where: {
        template,
        registrationId: In(registrations.map((r) => r.id)),
        status: In([EmailStatus.SENT, EmailStatus.FAILED]),
      },
      select: ['registrationId', 'status'],
    });
    const alreadyAttempted = new Set(
      existing
        .filter(
          (log) =>
            log.status === EmailStatus.SENT || log.status === EmailStatus.FAILED,
        )
        .map((log) => log.registrationId),
    );
    const ticketNames = await this.loadTicketTypeNames(registrations);

    let sent = 0;
    for (const registration of registrations) {
      if (alreadyAttempted.has(registration.id)) continue;
      const event = registration.eventId
        ? eventById.get(registration.eventId)
        : undefined;
      if (!event) continue;
      await this.sendTemplate(
        template,
        registration.attendeeEmail!,
        this.contextFor(
          registration,
          event,
          ticketNames.get(registration.ticketTypeId) ?? null,
        ),
        { eventId: event.id, registrationId: registration.id },
      );
      sent += 1;
    }
    if (sent > 0) {
      this.logger.log(`${template}: ${sent} e-mail(s) disparado(s)`);
    }
  }

  private buildDateRangeFilter(
    from?: string,
    to?: string,
  ): FindOptionsWhere<EmailLog>['createdAt'] {
    const fromDate = from ? new Date(from) : null;
    const toDate = to ? new Date(to) : null;
    if (fromDate && Number.isNaN(fromDate.getTime())) {
      throw new BadRequestException('Parâmetro from inválido.');
    }
    if (toDate && Number.isNaN(toDate.getTime())) {
      throw new BadRequestException('Parâmetro to inválido.');
    }
    if (fromDate && toDate) return Between(fromDate, toDate);
    if (fromDate) return MoreThanOrEqual(fromDate);
    if (toDate) return LessThanOrEqual(toDate);
    return undefined;
  }

  private buildLogsWhere(
    query: ListEmailLogsQuery,
    isAdmin: boolean,
  ): FindOptionsWhere<EmailLog> {
    const where: FindOptionsWhere<EmailLog> = {};
    if (
      query.status === EmailStatus.SENT ||
      query.status === EmailStatus.FAILED ||
      query.status === EmailStatus.SKIPPED
    ) {
      where.status = query.status;
    } else if (query.status) {
      throw new BadRequestException(
        `Status inválido: ${query.status}. Use sent|failed|skipped.`,
      );
    }
    if (query.template) where.template = query.template;
    if (query.campaignId) where.campaignId = query.campaignId;

    if (query.recipient?.trim()) {
      if (!isAdmin) {
        throw new ForbiddenException(
          'Filtro por destinatário é restrito a administradores.',
        );
      }
      where.to = ILike(`%${query.recipient.trim()}%`);
    }

    const createdAtFilter = this.buildDateRangeFilter(query.from, query.to);
    if (createdAtFilter) {
      where.createdAt = createdAtFilter;
    }
    return where;
  }

  async listLogs(query: ListEmailLogsQuery): Promise<EmailLogsPage> {
    const page = Math.max(1, query.page ?? 1);
    const pageSize = Math.min(
      5000,
      Math.max(1, query.pageSize ?? query.limit ?? 20),
    );
    const isAdmin = query.isAdmin ?? true;
    const where = this.buildLogsWhere(query, isAdmin);

    const [rawItems, total] = await this.emailLogRepo.findAndCount({
      where,
      order: { createdAt: 'DESC' },
      skip: (page - 1) * pageSize,
      take: pageSize,
    });

    const items = isAdmin
      ? rawItems
      : rawItems.map((item) => ({ ...item, to: '[redacted]' }));

    // Summary respeita o filtro de template (ignora o de status, para dar visão geral).
    const summaryQb = this.emailLogRepo
      .createQueryBuilder('log')
      .select('log.template', 'template')
      .addSelect('log.status', 'status')
      .addSelect('COUNT(*)', 'count')
      .groupBy('log.template')
      .addGroupBy('log.status');
    if (where.template) {
      summaryQb.where('log.template = :template', {
        template: where.template,
      });
    }
    const rows: { template: string; status: EmailStatus; count: string }[] =
      await summaryQb.getRawMany();
    const summary = {
      sent: 0,
      failed: 0,
      skipped: 0,
      byTemplate: {} as Record<
        string,
        { sent: number; failed: number; skipped: number }
      >,
    };
    for (const row of rows) {
      const count = Number(row.count);
      summary[row.status] += count;
      const templateSummary = (summary.byTemplate[row.template] ??= {
        sent: 0,
        failed: 0,
        skipped: 0,
      });
      templateSummary[row.status] += count;
    }

    const totalPages = Math.max(1, Math.ceil(total / pageSize));
    return {
      items,
      data: items,
      total,
      page,
      pageSize,
      limit: pageSize,
      totalPages,
      summary,
    };
  }

  async exportLogsCsv(query: ListEmailLogsQuery): Promise<string> {
    const isAdmin = query.isAdmin ?? true;
    const pageResult = await this.listLogs({
      ...query,
      page: 1,
      pageSize: 5000,
      isAdmin,
    });
    const headers = isAdmin
      ? ['id', 'createdAt', 'to', 'template', 'campaignId', 'status', 'error']
      : ['id', 'createdAt', 'template', 'campaignId', 'status', 'error'];
    const rows = pageResult.items.map((log) => ({
      id: log.id,
      createdAt: log.createdAt,
      to: log.to,
      template: log.template,
      campaignId: log.campaignId ?? '',
      status: log.status,
      error: log.error ?? '',
    }));
    return toCsv(headers, rows);
  }

  getStatus(): { configured: boolean } {
    return { configured: this.provider.isConfigured() };
  }

  @Cron('45 2 * * *')
  async cleanupOldLogs(): Promise<number> {
    const cutoff = new Date(
      Date.now() - EMAIL_LOG_RETENTION_DAYS * 24 * 3_600_000,
    );
    const result = await this.emailLogRepo.delete({
      createdAt: LessThan(cutoff),
    });
    const deleted = result.affected ?? 0;
    if (deleted > 0) {
      this.logger.log(
        `Email cleanup: ${deleted} registros removidos (> ${EMAIL_LOG_RETENTION_DAYS} dias)`,
      );
    }
    return deleted;
  }

  /**
   * Reenvia um e-mail já registrado: atualiza o MESMO log (status, error,
   * createdAt). Só suportado para logs com registrationId e template conhecido.
   */
  async resend(logId: string): Promise<EmailLog> {
    if (!this.provider.isConfigured()) {
      throw new ConflictException(
        'Reenvio indisponível: SMTP não está configurado. Configure o módulo de e-mail antes de tentar novamente.',
      );
    }
    const log = await this.emailLogRepo.findOneBy({ id: logId });
    if (!log) throw new NotFoundException('Log de e-mail não encontrado.');
    // O aviso de pagamento guarda o id da fatura da Stripe em registrationId,
    // que não é uma inscrição.
    if (
      !log.registrationId ||
      log.template === EMAIL_TEMPLATE_SUBSCRIPTION_PAYMENT_FAILED
    ) {
      throw new BadRequestException(
        'Reenvio só é suportado para e-mails vinculados a uma inscrição.',
      );
    }
    const registration = await this.registrationRepo.findOneBy({
      id: log.registrationId,
    });
    if (!registration) {
      throw new BadRequestException(
        'Inscrição vinculada ao log não encontrada.',
      );
    }
    let event: RegistrationEmailEvent | null = null;
    if (registration.eventId) {
      event = await this.eventRepo.findOneBy({ id: registration.eventId });
    } else if (registration.externalActivationId) {
      event = await this.activationRepo.findOneBy({
        id: registration.externalActivationId,
      });
    }
    if (!event) {
      throw new BadRequestException('Evento vinculado ao log não encontrado.');
    }
    const names = await this.loadTicketTypeNames([registration]);
    const rendered = await this.templateService.render(
      log.template,
      this.contextFor(
        registration,
        event,
        names.get(registration.ticketTypeId) ?? null,
      ),
    );
    try {
      await this.scheduleSmtpSend({
        to: log.to,
        subject: rendered.subject,
        text: rendered.text,
        html: rendered.html,
      });
      log.status = EmailStatus.SENT;
      log.error = null;
    } catch (error) {
      log.status = EmailStatus.FAILED;
      log.error = error instanceof Error ? error.message : String(error);
    }
    log.createdAt = new Date();
    return this.emailLogRepo.save(log);
  }
}
