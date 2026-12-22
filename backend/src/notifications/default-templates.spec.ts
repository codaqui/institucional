import {
  DEFAULT_TEMPLATES,
  isKnownTemplate,
  TEMPLATE_IDS,
} from './default-templates';

describe('default-templates', () => {
  it('cataloga os templates de eventos, certificados, mentoria, C4P e assinatura', () => {
    expect(TEMPLATE_IDS).toEqual([
      'event-registration-confirmation',
      'event-registration-cancelled',
      'event-reminder-d1',
      'certificate-pending-registration',
      'event-post-event',
      'mentorship-requested',
      'mentorship-requested-mentor',
      'mentorship-confirmed',
      'mentorship-confirmed-mentor',
      'mentorship-confirmed-pending-link',
      'mentorship-confirmed-pending-link-mentor',
      'mentorship-meet-link-updated',
      'mentorship-meet-link-updated-mentor',
      'mentorship-reminder-d1',
      'mentorship-reminder-d1-pending-link',
      'mentorship-cancelled',
      'mentorship-cancelled-mentor',
      'c4p-submission-confirmation',
      'c4p-evaluator-invite',
      'c4p-talk-result',
      'subscription-payment-failed',
    ]);
    expect(isKnownTemplate('event-registration-cancelled')).toBe(true);
    expect(isKnownTemplate('template-inexistente')).toBe(false);
  });

  it('documenta os templates próprios do mentor com links e dados do mentorando', () => {
    expect(DEFAULT_TEMPLATES['mentorship-requested-mentor'].variables).toEqual(
      expect.arrayContaining([
        'attendeeName',
        'menteeName',
        'eventStartAt',
        'eventTimeZone',
        'sessionUrl',
      ]),
    );
    expect(DEFAULT_TEMPLATES['mentorship-confirmed-mentor'].variables).toEqual(
      expect.arrayContaining([
        'attendeeName',
        'menteeName',
        'eventStartAt',
        'eventTimeZone',
        'meetLink',
        'sessionUrl',
        'calendarUrl',
      ]),
    );
    for (const id of ['mentorship-requested-mentor', 'mentorship-confirmed-mentor']) {
      const sample = DEFAULT_TEMPLATES[id].sample();
      expect(sample.attendeeName).toBeTruthy();
      expect(sample.menteeName).toBeTruthy();
      expect(sample.sessionUrl).toBeTruthy();
    }
  });

  it('documenta os templates de confirmação e lembrete sem link sem texto Acesse vazio', () => {
    for (const id of [
      'mentorship-confirmed-pending-link',
      'mentorship-confirmed-pending-link-mentor',
      'mentorship-reminder-d1-pending-link',
    ]) {
      const def = DEFAULT_TEMPLATES[id];
      expect(def.variables).not.toContain('meetLink');
      expect(def.bodyMarkdown).not.toContain('Acesse:');
      expect(def.bodyMarkdown).not.toContain('{{meetLink}}');
      expect(def.variables).toEqual(
        expect.arrayContaining(['sessionUrl', 'calendarUrl']),
      );
    }
    for (const id of ['mentorship-requested', 'mentorship-requested-mentor']) {
      expect(DEFAULT_TEMPLATES[id].bodyMarkdown).not.toContain('com o link');
    }
  });

  it('documenta os templates de atualização do link da videochamada', () => {
    for (const id of [
      'mentorship-meet-link-updated',
      'mentorship-meet-link-updated-mentor',
    ]) {
      const def = DEFAULT_TEMPLATES[id];
      expect(def.variables).toEqual(
        expect.arrayContaining(['meetLink', 'sessionUrl', 'calendarUrl']),
      );
      expect(def.bodyMarkdown).toContain('Acesse: {{meetLink}}');
    }
    expect(DEFAULT_TEMPLATES['mentorship-meet-link-updated-mentor'].variables).toContain('menteeName');
  });

  it('documenta o template de cancelamento dirigido ao mentor', () => {
    expect(DEFAULT_TEMPLATES['mentorship-cancelled-mentor'].variables).toEqual(
      expect.arrayContaining([
        'attendeeName',
        'menteeName',
        'eventStartAt',
        'eventTimeZone',
        'cancelReason',
      ]),
    );
    const sample = DEFAULT_TEMPLATES['mentorship-cancelled-mentor'].sample();
    expect(sample.attendeeName).toBeTruthy();
    expect(sample.menteeName).toBeTruthy();
    expect(sample.cancelReason).toBeTruthy();
  });

  it('documenta as variáveis dos templates de C4P', () => {
    expect(DEFAULT_TEMPLATES['c4p-submission-confirmation'].variables).toEqual(
      expect.arrayContaining(['attendeeName', 'c4pCallName', 'c4pTalkTitle']),
    );
    expect(DEFAULT_TEMPLATES['c4p-evaluator-invite'].variables).toEqual(
      expect.arrayContaining(['attendeeName', 'c4pCallName', 'c4pActionUrl']),
    );
    expect(DEFAULT_TEMPLATES['c4p-talk-result'].variables).toEqual(
      expect.arrayContaining([
        'attendeeName',
        'c4pCallName',
        'c4pTalkTitle',
        'c4pResultStatus',
        'c4pActionUrl',
      ]),
    );
    for (const id of [
      'c4p-submission-confirmation',
      'c4p-evaluator-invite',
      'c4p-talk-result',
    ]) {
      const sample = DEFAULT_TEMPLATES[id].sample();
      expect(sample.c4pCallName).toBeTruthy();
    }
  });

  it('documenta o contexto real do e-mail de cancelamento', () => {
    expect(
      DEFAULT_TEMPLATES['event-registration-cancelled'].variables,
    ).toEqual(
      expect.arrayContaining([
        'attendeeName',
        'eventTitle',
        'eventStartAt',
        'eventTimeZone',
      ]),
    );
  });

  it('cada template tem subject, corpo e variáveis resolvidas pelo contexto de exemplo', () => {
    for (const id of TEMPLATE_IDS) {
      const def = DEFAULT_TEMPLATES[id];
      expect(def.subject.length).toBeGreaterThan(0);
      expect(def.bodyMarkdown.length).toBeGreaterThan(0);
      const sample = def.sample();
      // checkinUrl e subscriptionsUrl são derivadas em tempo de render,
      // não são propriedades do EmailTemplateContext.
      const sampleKeys = new Set([
        ...Object.keys(sample),
        'checkinUrl',
        'subscriptionsUrl',
      ]);
      for (const variable of def.variables) {
        if (!sampleKeys.has(variable)) {
          throw new Error(`${id}: variável "${variable}" ausente no sample`);
        }
      }
      // nenhuma variável solta no markdown
      const leftovers =
        (def.bodyMarkdown + def.subject).match(/\{\{\s*[a-zA-Z0-9_]+\s*\}\}/g) ??
        [];
      for (const token of leftovers) {
        const key = token.replace(/\{\{\s*|\s*\}\}/g, '');
        if (!def.variables.includes(key)) {
          throw new Error(`${id}: {{${key}}} usada mas não declarada`);
        }
      }
    }
  });
});
