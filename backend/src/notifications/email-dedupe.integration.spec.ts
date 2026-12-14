import { randomUUID } from 'node:crypto';
import { DataSource } from 'typeorm';
import { EmailSuppression } from '../campaigns/entities/email-suppression.entity';
import { EmailService } from './email.service';
import { EmailTemplateService } from './email-template.service';
import { EMAIL_TEMPLATE_SUBSCRIPTION_PAYMENT_FAILED } from './default-templates';
import { EmailLog, EmailStatus } from './entities/email-log.entity';
import { EmailTemplate } from './entities/email-template.entity';

const describePostgres = process.env.TEST_POSTGRES_URL ? describe : describe.skip;

describePostgres('EmailService.sendTemplateOnce (PostgreSQL)', () => {
  let dataSource: DataSource;
  const schema = `email_dedupe_${randomUUID().replaceAll('-', '')}`;

  beforeAll(async () => {
    dataSource = new DataSource({
      type: 'postgres',
      url: process.env.TEST_POSTGRES_URL,
      schema,
      entities: [EmailLog, EmailTemplate, EmailSuppression],
      extra: { max: 1, connectionTimeoutMillis: 250 },
    });
    await dataSource.initialize();
    await dataSource.query(`CREATE SCHEMA "${schema}"`);
    await dataSource.synchronize();
  }, 30_000);

  afterAll(async () => {
    if (dataSource?.isInitialized) {
      await dataSource.query(`DROP SCHEMA IF EXISTS "${schema}" CASCADE`);
      await dataSource.destroy();
    }
  });

  it('duas tentativas simultâneas produzem um envio e um log sent', async () => {
    const provider = {
      isConfigured: jest.fn().mockReturnValue(true),
      send: jest.fn(async () => new Promise((resolve) => setTimeout(resolve, 25))),
    };
    const audit = { log: jest.fn().mockResolvedValue(undefined) };
    const service = new EmailService(
      dataSource.getRepository(EmailLog),
      {} as any,
      {} as any,
      {} as any,
      {} as any,
      provider as any,
      new EmailTemplateService(dataSource.getRepository(EmailTemplate), audit as any),
    );
    const context = {
      attendeeName: 'Maria Exemplo',
      eventTitle: 'Assinatura Codaqui',
      eventStartAt: new Date('2027-01-10T12:00:00Z'),
      eventTimeZone: 'America/Sao_Paulo',
      subscriptionName: 'assinatura mensal',
      paymentAmount: 'R$ 25,00',
    };

    const results = await Promise.all([
      service.sendTemplateOnce(
        EMAIL_TEMPLATE_SUBSCRIPTION_PAYMENT_FAILED,
        'maria@exemplo.example',
        context,
        'in_concorrente',
      ),
      service.sendTemplateOnce(
        EMAIL_TEMPLATE_SUBSCRIPTION_PAYMENT_FAILED,
        'maria@exemplo.example',
        context,
        'in_concorrente',
      ),
    ]);

    expect(results.filter(Boolean)).toHaveLength(1);
    expect(results.filter((result) => result === null)).toHaveLength(1);
    expect(provider.send).toHaveBeenCalledTimes(1);
    expect(await dataSource.getRepository(EmailLog).countBy({
      registrationId: 'in_concorrente',
      status: EmailStatus.SENT,
    })).toBe(1);
  });
});
