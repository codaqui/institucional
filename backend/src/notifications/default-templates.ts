import type { EmailTemplateContext } from './email.service';

// Os IDs dos templates vivem aqui (e não no email.service) para que este
// módulo não precise importar valores de runtime de email.service — isso
// quebraria o ciclo de requires email.service → email-template.service →
// default-templates → email.service e deixaria DEFAULT_TEMPLATES com chaves
// undefined quando email.service é carregado primeiro.
export const EMAIL_TEMPLATE_REGISTRATION_CONFIRMATION =
  'event-registration-confirmation';
export const EMAIL_TEMPLATE_REGISTRATION_CANCELLED =
  'event-registration-cancelled';
export const EMAIL_TEMPLATE_REMINDER_D1 = 'event-reminder-d1';
export const EMAIL_TEMPLATE_POST_EVENT = 'event-post-event';
export const EMAIL_TEMPLATE_CERTIFICATE_PENDING = 'certificate-pending-registration';
export const EMAIL_TEMPLATE_C4P_SUBMISSION_CONFIRMATION =
  'c4p-submission-confirmation';
export const EMAIL_TEMPLATE_C4P_EVALUATOR_INVITE = 'c4p-evaluator-invite';
export const EMAIL_TEMPLATE_C4P_TALK_RESULT = 'c4p-talk-result';
export const EMAIL_TEMPLATE_MENTORSHIP_REQUESTED_MENTOR =
  'mentorship-requested-mentor';
export const EMAIL_TEMPLATE_MENTORSHIP_CONFIRMED_MENTOR =
  'mentorship-confirmed-mentor';
export const EMAIL_TEMPLATE_MENTORSHIP_CONFIRMED_PENDING_LINK =
  'mentorship-confirmed-pending-link';
export const EMAIL_TEMPLATE_MENTORSHIP_CONFIRMED_PENDING_LINK_MENTOR =
  'mentorship-confirmed-pending-link-mentor';
export const EMAIL_TEMPLATE_MENTORSHIP_MEET_LINK_UPDATED =
  'mentorship-meet-link-updated';
export const EMAIL_TEMPLATE_MENTORSHIP_MEET_LINK_UPDATED_MENTOR =
  'mentorship-meet-link-updated-mentor';
export const EMAIL_TEMPLATE_MENTORSHIP_REMINDER_D1_PENDING_LINK =
  'mentorship-reminder-d1-pending-link';
export const EMAIL_TEMPLATE_MENTORSHIP_CANCELLED_MENTOR =
  'mentorship-cancelled-mentor';
export const EMAIL_TEMPLATE_SUBSCRIPTION_PAYMENT_FAILED =
  'subscription-payment-failed';

export interface DefaultTemplateDefinition {
  subject: string;
  bodyMarkdown: string;
  /** Variáveis interpoláveis documentadas para o editor. */
  variables: string[];
  /** Contexto de exemplo para preview e envio de teste. */
  sample: () => EmailTemplateContext;
}

const SAMPLE: Omit<EmailTemplateContext, 'eventStartAt'> & {
  eventStartAt: () => Date;
} = {
  attendeeName: 'Maria Silva',
  eventTitle: 'Meetup de Exemplo',
  eventTimeZone: 'America/Sao_Paulo',
  ticketTypeName: 'Gratuito',
  checkinToken: 'token-de-exemplo-123',
  eventLocation: 'Maringá, PR',
  eventStartAt: () =>
    new Date(Date.now() + 30 * 24 * 60 * 60 * 1000),
};

function sampleContext(): EmailTemplateContext {
  return {
    attendeeName: SAMPLE.attendeeName,
    eventTitle: SAMPLE.eventTitle,
    eventStartAt: SAMPLE.eventStartAt(),
    eventTimeZone: SAMPLE.eventTimeZone,
    ticketTypeName: SAMPLE.ticketTypeName,
    checkinToken: SAMPLE.checkinToken,
    eventLocation: SAMPLE.eventLocation,
    meetLink: 'https://meet.example.test/mentoria',
    cancelReason: 'Conflito de agenda',
    c4pCallName: 'C4P Exemplo 2026',
    c4pTalkTitle: 'Uma palestra de exemplo',
    c4pResultStatus: 'aprovada',
    c4pActionUrl: 'https://codaqui.dev/c4p/c4p-exemplo-2026/resultado',
    sessionUrl: 'https://codaqui.dev/mentoria/sessao/token-de-exemplo',
    calendarUrl:
      'https://calendar.google.com/calendar/render?action=TEMPLATE&text=Sess%C3%A3o',
    menteeName: SAMPLE.attendeeName,
    subscriptionName: 'assinatura mensal (Tesouro Codaqui)',
    paymentAmount: 'R$ 25,00',
  };
}

function mentorshipBody(...content: string[]): string {
  return ['Olá, {{attendeeName}}!', '', ...content, '', '— Equipe Codaqui'].join('\n');
}

export const DEFAULT_TEMPLATES: Record<string, DefaultTemplateDefinition> = {
  [EMAIL_TEMPLATE_REGISTRATION_CONFIRMATION]: {
    subject: 'Inscrição confirmada — {{eventTitle}}',
    variables: [
      'attendeeName',
      'eventTitle',
      'eventStartAt',
      'eventLocation',
      'ticketTypeName',
      'checkinToken',
      'checkinUrl',
    ],
    sample: sampleContext,
    bodyMarkdown: [
      'Olá, {{attendeeName}}!',
      '',
      'Sua inscrição em **{{eventTitle}}** está confirmada.',
      '',
      '- Data: {{eventStartAt}}',
      '- Local: {{eventLocation}}',
      '- Ingresso: {{ticketTypeName}}',
      '',
      'Seu código de check-in: `{{checkinToken}}`',
      '',
      'Apresente o [QR Code da sua inscrição]({{checkinUrl}}) na entrada do evento.',
      '',
      'Acompanhe suas inscrições e certificados em {{checkinUrl}}.',
      '',
      '— Equipe Codaqui',
    ].join('\n'),
  },
  [EMAIL_TEMPLATE_REGISTRATION_CANCELLED]: {
    subject: 'Inscrição cancelada — {{eventTitle}}',
    variables: [
      'attendeeName',
      'eventTitle',
      'eventStartAt',
      'eventTimeZone',
    ],
    sample: sampleContext,
    bodyMarkdown: [
      'Olá, {{attendeeName}}!',
      '',
      'A inscrição em **{{eventTitle}}** foi cancelada. Se houve pagamento, o estorno foi processado pela plataforma.',
      '',
      '- Data prevista: {{eventStartAt}}',
      '- Fuso horário: {{eventTimeZone}}',
      '',
      'Em caso de dúvidas, fale com a equipe Codaqui.',
      '',
      '— Equipe Codaqui',
    ].join('\n'),
  },
  [EMAIL_TEMPLATE_REMINDER_D1]: {
    subject: 'Lembrete: {{eventTitle}} é amanhã',
    variables: [
      'attendeeName',
      'eventTitle',
      'eventStartAt',
      'eventLocation',
      'checkinUrl',
    ],
    sample: sampleContext,
    bodyMarkdown: [
      'Olá, {{attendeeName}}!',
      '',
      'Lembrete: **{{eventTitle}}** acontece amanhã, {{eventStartAt}}.',
      '',
      '- Local: {{eventLocation}}',
      '',
      'Recupere o [QR Code da sua inscrição]({{checkinUrl}}) para apresentar na entrada.',
      '',
      'Nos vemos lá! Qualquer dúvida, fale com a equipe Codaqui.',
      '',
      '— Equipe Codaqui',
    ].join('\n'),
  },
  [EMAIL_TEMPLATE_CERTIFICATE_PENDING]: {
    subject: 'Certificado pendente de cadastro — {{eventTitle}}',
    variables: ['attendeeName', 'eventTitle', 'eventStartAt', 'eventLocation', 'checkinToken', 'checkinUrl'],
    sample: sampleContext,
    bodyMarkdown: [
      'Olá, {{attendeeName}}!',
      '',
      'Seu certificado de participação em **{{eventTitle}}** está pendente de cadastro.',
      '',
      'Para associar sua participação e acessar o certificado, [aceite o convite]({{checkinUrl}}).',
      '',
      'Entre ou crie sua conta Codaqui com GitHub. O e-mail deste convite precisa estar verificado na sua conta GitHub.',
      '',
      '— Equipe Codaqui',
    ].join('\n'),
  },
  [EMAIL_TEMPLATE_POST_EVENT]: {
    subject: 'Obrigado por participar de {{eventTitle}}',
    variables: ['attendeeName', 'eventTitle', 'checkinUrl'],
    sample: sampleContext,
    bodyMarkdown: [
      'Olá, {{attendeeName}}!',
      '',
      'Obrigado por participar de **{{eventTitle}}**!',
      '',
      'Seus certificados e inscrições ficam disponíveis em {{checkinUrl}}.',
      '',
      '— Equipe Codaqui',
    ].join('\n'),
  },
  'mentorship-requested': {
    subject: 'Sessão de mentoria solicitada',
    variables: ['attendeeName', 'eventStartAt', 'eventTimeZone', 'sessionUrl'],
    sample: sampleContext,
    bodyMarkdown: mentorshipBody(
      'Sua sessão de mentoria foi solicitada para {{eventStartAt}} ({{eventTimeZone}}).',
      '',
      'O mentor revisará o pedido e enviará o convite de confirmação. O link da videochamada pode ser enviado na confirmação ou em uma atualização posterior.',
      '',
      '[Acompanhe sua solicitação]({{sessionUrl}})',
    ),
  },
  [EMAIL_TEMPLATE_MENTORSHIP_REQUESTED_MENTOR]: {
    subject: 'Nova solicitação de mentoria — {{eventStartAt}}',
    variables: [
      'attendeeName',
      'menteeName',
      'eventStartAt',
      'eventTimeZone',
      'sessionUrl',
    ],
    sample: sampleContext,
    bodyMarkdown: mentorshipBody(
      '{{menteeName}} solicitou uma sessão de mentoria para {{eventStartAt}} ({{eventTimeZone}}).',
      '',
      'Revise a solicitação e aceite para enviar o convite agora; o link da videochamada pode ser informado na confirmação ou depois: [Ver solicitação]({{sessionUrl}})',
    ),
  },
  'mentorship-confirmed': {
    subject: 'Sessão de mentoria confirmada',
    variables: [
      'attendeeName',
      'eventStartAt',
      'eventTimeZone',
      'meetLink',
      'sessionUrl',
      'calendarUrl',
    ],
    sample: sampleContext,
    bodyMarkdown: mentorshipBody(
      'Sua sessão de mentoria está confirmada para {{eventStartAt}} ({{eventTimeZone}}).',
      '',
      'Acesse: {{meetLink}}',
      '',
      '[Acompanhe sua sessão]({{sessionUrl}})',
      '',
      '[Adicionar ao Google Calendar]({{calendarUrl}})',
    ),
  },
  [EMAIL_TEMPLATE_MENTORSHIP_CONFIRMED_MENTOR]: {
    subject: 'Sessão de mentoria confirmada — {{eventStartAt}}',
    variables: [
      'attendeeName',
      'menteeName',
      'eventStartAt',
      'eventTimeZone',
      'meetLink',
      'sessionUrl',
      'calendarUrl',
    ],
    sample: sampleContext,
    bodyMarkdown: mentorshipBody(
      'A sessão de mentoria com {{menteeName}} está confirmada para {{eventStartAt}} ({{eventTimeZone}}).',
      '',
      'Acesse: {{meetLink}}',
      '',
      '[Acompanhe a sessão]({{sessionUrl}})',
      '',
      '[Adicionar ao Google Calendar]({{calendarUrl}})',
    ),
  },
  [EMAIL_TEMPLATE_MENTORSHIP_CONFIRMED_PENDING_LINK]: {
    subject: 'Sessão de mentoria confirmada',
    variables: [
      'attendeeName',
      'eventStartAt',
      'eventTimeZone',
      'sessionUrl',
      'calendarUrl',
    ],
    sample: sampleContext,
    bodyMarkdown: mentorshipBody(
      'Sua sessão de mentoria está confirmada para {{eventStartAt}} ({{eventTimeZone}}).',
      '',
      'O link da videochamada ainda está pendente. Assim que o mentor informá-lo, você receberá um novo e-mail e poderá acessá-lo na página de acompanhamento.',
      '',
      '[Acompanhe sua sessão]({{sessionUrl}})',
      '',
      '[Adicionar ao Google Calendar]({{calendarUrl}})',
    ),
  },
  [EMAIL_TEMPLATE_MENTORSHIP_CONFIRMED_PENDING_LINK_MENTOR]: {
    subject: 'Sessão de mentoria confirmada — {{eventStartAt}}',
    variables: [
      'attendeeName',
      'menteeName',
      'eventStartAt',
      'eventTimeZone',
      'sessionUrl',
      'calendarUrl',
    ],
    sample: sampleContext,
    bodyMarkdown: mentorshipBody(
      'A sessão de mentoria com {{menteeName}} está confirmada para {{eventStartAt}} ({{eventTimeZone}}).',
      '',
      'O link da videochamada ainda está pendente. Quando estiver pronto, informe-o no seu painel de mentoria para notificar os participantes.',
      '',
      '[Acompanhe a sessão]({{sessionUrl}})',
      '',
      '[Adicionar ao Google Calendar]({{calendarUrl}})',
    ),
  },
  [EMAIL_TEMPLATE_MENTORSHIP_MEET_LINK_UPDATED]: {
    subject: 'Link da videochamada atualizado — Mentoria Codaqui',
    variables: [
      'attendeeName',
      'eventStartAt',
      'eventTimeZone',
      'meetLink',
      'sessionUrl',
      'calendarUrl',
    ],
    sample: sampleContext,
    bodyMarkdown: mentorshipBody(
      'O link da videochamada da sua mentoria de {{eventStartAt}} ({{eventTimeZone}}) foi atualizado.',
      '',
      'Acesse: {{meetLink}}',
      '',
      'Anexamos o convite `.ics` atualizado com o mesmo identificador do evento. Se você já importou o convite anterior no seu calendário, confira se o evento foi atualizado.',
      '',
      '[Acompanhe sua sessão]({{sessionUrl}})',
      '',
      '[Adicionar ao Google Calendar]({{calendarUrl}})',
    ),
  },
  [EMAIL_TEMPLATE_MENTORSHIP_MEET_LINK_UPDATED_MENTOR]: {
    subject: 'Link da videochamada atualizado — {{eventStartAt}}',
    variables: [
      'attendeeName',
      'menteeName',
      'eventStartAt',
      'eventTimeZone',
      'meetLink',
      'sessionUrl',
      'calendarUrl',
    ],
    sample: sampleContext,
    bodyMarkdown: mentorshipBody(
      'O link da videochamada da sessão com {{menteeName}} em {{eventStartAt}} ({{eventTimeZone}}) foi atualizado.',
      '',
      'Acesse: {{meetLink}}',
      '',
      'Anexamos o convite `.ics` atualizado com o mesmo identificador do evento. Se você já importou o convite anterior no seu calendário, confira se o evento foi atualizado.',
      '',
      '[Acompanhe a sessão]({{sessionUrl}})',
      '',
      '[Adicionar ao Google Calendar]({{calendarUrl}})',
    ),
  },
  'mentorship-reminder-d1': {
    subject: 'Lembrete: sua mentoria é amanhã',
    variables: [
      'attendeeName',
      'eventStartAt',
      'eventTimeZone',
      'meetLink',
      'sessionUrl',
      'calendarUrl',
    ],
    sample: sampleContext,
    bodyMarkdown: mentorshipBody(
      'Lembrete: sua mentoria acontece amanhã, {{eventStartAt}} ({{eventTimeZone}}).',
      '',
      'Acesse: {{meetLink}}',
      '',
      '[Acompanhe sua sessão]({{sessionUrl}})',
      '',
      '[Adicionar ao Google Calendar]({{calendarUrl}})',
    ),
  },
  [EMAIL_TEMPLATE_MENTORSHIP_REMINDER_D1_PENDING_LINK]: {
    subject: 'Lembrete: sua mentoria é amanhã',
    variables: [
      'attendeeName',
      'eventStartAt',
      'eventTimeZone',
      'sessionUrl',
      'calendarUrl',
    ],
    sample: sampleContext,
    bodyMarkdown: mentorshipBody(
      'Lembrete: sua mentoria acontece amanhã, {{eventStartAt}} ({{eventTimeZone}}).',
      '',
      'O link da videochamada ainda está pendente. Assim que o mentor informá-lo, você poderá acessá-lo na página de acompanhamento.',
      '',
      '[Acompanhe sua sessão]({{sessionUrl}})',
      '',
      '[Adicionar ao Google Calendar]({{calendarUrl}})',
    ),
  },
  'mentorship-cancelled': {
    subject: 'Sessão de mentoria cancelada',
    variables: ['attendeeName', 'eventStartAt', 'eventTimeZone', 'cancelReason'],
    sample: sampleContext,
    bodyMarkdown: mentorshipBody(
      'Sua sessão de mentoria prevista para {{eventStartAt}} ({{eventTimeZone}}) foi cancelada.',
      '',
      'Motivo: {{cancelReason}}',
      '',
      'Você pode escolher um novo horário na página do programa.',
    ),
  },
  [EMAIL_TEMPLATE_MENTORSHIP_CANCELLED_MENTOR]: {
    subject: 'Sessão de mentoria cancelada — {{eventStartAt}}',
    variables: [
      'attendeeName',
      'menteeName',
      'eventStartAt',
      'eventTimeZone',
      'cancelReason',
    ],
    sample: sampleContext,
    bodyMarkdown: mentorshipBody(
      'A sessão de mentoria com {{menteeName}} prevista para {{eventStartAt}} ({{eventTimeZone}}) foi cancelada.',
      '',
      'Motivo: {{cancelReason}}',
      '',
      'A agenda foi liberada; novas solicitações podem aparecer a qualquer momento.',
    ),
  },
  [EMAIL_TEMPLATE_C4P_SUBMISSION_CONFIRMATION]: {
    subject: 'Submissão recebida — {{c4pCallName}}',
    variables: ['attendeeName', 'c4pCallName', 'c4pTalkTitle'],
    sample: sampleContext,
    bodyMarkdown: [
      'Olá, {{attendeeName}}!',
      '',
      'Recebemos sua proposta **{{c4pTalkTitle}}** na chamada **{{c4pCallName}}**.',
      '',
      'A curadoria avaliará todas as propostas e o resultado será comunicado por e-mail.',
      '',
      '— Equipe Codaqui',
    ].join('\n'),
  },
  [EMAIL_TEMPLATE_C4P_EVALUATOR_INVITE]: {
    subject: 'Convite para avaliar — {{c4pCallName}}',
    variables: ['attendeeName', 'c4pCallName', 'c4pActionUrl'],
    sample: sampleContext,
    bodyMarkdown: [
      'Olá, {{attendeeName}}!',
      '',
      'Você foi convidado(a) para avaliar as propostas da chamada **{{c4pCallName}}**.',
      '',
      'Para aceitar o convite e começar a avaliar, acesse: {{c4pActionUrl}}',
      '',
      '— Equipe Codaqui',
    ].join('\n'),
  },
  [EMAIL_TEMPLATE_C4P_TALK_RESULT]: {
    subject: 'Resultado da chamada {{c4pCallName}}',
    variables: [
      'attendeeName',
      'c4pCallName',
      'c4pTalkTitle',
      'c4pResultStatus',
      'c4pActionUrl',
    ],
    sample: sampleContext,
    bodyMarkdown: [
      'Olá, {{attendeeName}}!',
      '',
      'A chamada **{{c4pCallName}}** foi finalizada.',
      '',
      'Sua proposta **{{c4pTalkTitle}}** foi {{c4pResultStatus}}.',
      '',
      '{{c4pActionUrl}}',
      '',
      'Obrigado por contribuir com a comunidade!',
      '',
      '— Equipe Codaqui',
    ].join('\n'),
  },
  [EMAIL_TEMPLATE_SUBSCRIPTION_PAYMENT_FAILED]: {
    subject: 'Pagamento pendente na sua assinatura Codaqui',
    variables: [
      'attendeeName',
      'subscriptionName',
      'paymentAmount',
      'subscriptionsUrl',
    ],
    sample: sampleContext,
    bodyMarkdown: [
      'Olá, {{attendeeName}}!',
      '',
      'A cobrança de {{paymentAmount}} da sua {{subscriptionName}} não foi aprovada.',
      '',
      'A assinatura continua ativa e a Stripe vai tentar cobrar de novo nos próximos dias. Para resolver agora, abra a Área do Membro e use o botão **Regularizar pagamento**.',
      '',
      'Se o pagamento ficar pendente por mais de 3 dias, os SortCoins ligados à assinatura ficam congelados até a cobrança ser paga.',
      '',
      '[Ver minhas assinaturas]({{subscriptionsUrl}})',
      '',
      '— Equipe Codaqui',
    ].join('\n'),
  },
};

export const TEMPLATE_IDS: string[] = Object.keys(DEFAULT_TEMPLATES);

export function isKnownTemplate(id: string): boolean {
  return Object.prototype.hasOwnProperty.call(DEFAULT_TEMPLATES, id);
}
