<!-- AGENT-INDEX
purpose: ADR da Fase 5 — candidatura, disponibilidade, agendamento concorrente, sessões, horas e insights de mentoria.
audience: AI agents, mantenedores, mentores e operadores de release.
status: Fases anteriores publicadas; jornada de solicitação com conta/convidado e acompanhamento do participante implementada para #711, sem release atribuída.
sections:
  - Contexto e decisão
  - Modelo e autorização
  - Disponibilidade e concorrência
  - Sessões, notificações e horas
  - APIs, frontend e snapshot
  - Integridade de transições e disponibilidade (R4)
  - Privacidade e retenção
  - Conta, convidado e continuidade
  - Verificação e rollout
related-docs:
  - 006-directorates-designations.md — autorização por designation
  - 013-hour-ledger.md — fontes e aprovação de horas
  - 016-certificate-invite-queue.md — serialização SMTP reutilizada
  - ../superpowers/specs/2026-11-09-mentorship-phase5-design.md — design aprovado
  - ../superpowers/plans/2026-11-09-mentorship-phase5.md — plano TDD e evidências
agent-protocol:
  - Não criar papéis paralelos, autenticação por senha, reagendamento direto, Cal.com/Calendly ou fila SMTP nova.
  - Snapshot nunca contém PII de mentorandos, IDs de membros/aprovadores, notas, tokens ou sessões individuais.
  - Reserva dupla e crédito duplicado de horas devem permanecer cobertos por testes reais.
-->

# ADR 009 — Mentoria no sistema

- **Data da decisão:** 2026-11-09
- **Status:** Fase 5 publicada em `v0.19.0-backend`; Mentoria Operations em `v0.22.0-backend`; ciclo de vida e vínculo de participantes publicados em `v1.1.0-backend`/migration 050
- **Escopo:** Backend 0.19.0 e 0.22.0, migrations 044 e 046, disponibilidade, sessões, notificações, horas, histórico, gestão de mentores, páginas e snapshot

## Contexto e decisão

A página `#QueroMentoria` tinha cinco perfis hardcoded e delegava o agendamento ao Google Calendar. Não havia prevenção de reserva dupla, estado da sessão, acompanhamento por convidado, avaliação, horas ou métricas operacionais.

A Fase 5 traz o ciclo completo para a plataforma, reutilizando designations, `hour_ledger`, `EmailService`, templates, autenticação existente, app shell e snapshots. Não adiciona serviço externo de agenda nem infraestrutura de fila.

## Modelo e autorização

A migration 044 cria:

- `mentor_profiles`: foco, áreas, ativação, aprovação e membro único;
- `mentor_availability`: regras semanais com weekday, início/fim e fuso IANA;
- `mentorship_sessions`: participante, instante, duração, fuso, estado, link, avaliação, cancelamento, consentimento e token.

`mentor @ program('mentoria')` é a autorização. A candidatura cria a designation pendente e um perfil inativo; admin confirma a designation e ativa o perfil. O perfil não é uma fonte paralela de papéis. Admin pode operar sessões, mas o crédito de horas sempre pertence ao mentor da sessão.

### Histórico e administração de mentores (0.22.0)

A migration 046 importa 173 sessões válidas e deduplicadas do histórico autorizado, sem criar horas, consentimentos ou links retroativos. Seis perfis são preservados: Enderson é associado somente por e-mail GitHub verificado; os cinco demais começam como placeholders inativos com endereços reservados `@anon.invalid`. Mentorandos também só são vinculados por `secondaryEmails`. O rollback remove sessões marcadas `legacy-import:` e somente placeholders ainda inativos e sem dependências.

`GET /mentorship/admin/mentors` pagina perfis sem expor e-mails. `PATCH /mentorship/admin/mentors/:id` edita áreas/foco, ativa/desativa e reatribui o perfil a um membro ativo. Perfil e designations são alterados em transação; após o commit, as roles derivadas são sincronizadas, o cache é invalidado e a auditoria registra antes/depois. Reatribuir preserva o UUID do perfil e, portanto, todas as sessões.

A fila de candidaturas considera somente designations pendentes de membros ativos, para não apresentar placeholders históricos como candidatos. Cada item projeta nome, handle, avatar, áreas e foco, sem e-mail; o UUID permanece apenas como identificador técnico, não como apresentação principal.

## Disponibilidade e concorrência

A disponibilidade usa horário civil recorrente e fuso IANA. Slots futuros são derivados por 28 dias, sem sessões `requested/confirmed` sobrepostas. O cálculo de weekday usa `Intl.DateTimeFormat` no fuso da regra, cobrindo virada de dia entre fusos.

A reserva executa uma transação PostgreSQL:

1. Localiza e bloqueia a regra com `pessimistic_write`;
2. Converte o horário civil pelo fuso da regra;
3. Verifica sobreposição com `existing.start < requested.end AND existing.end > requested.start`;
4. Persiste `requested` e o token UUID;
5. Só depois do commit notifica mentor e mentorando.

A unique `(mentorId,scheduledAt)` é a segunda defesa e vira 409. Conflito não cria sessão nem dispara e-mail. Remarcação é cancelar e reservar novamente.

### Indisponibilidades por data (#690)

A tabela `mentor_availability_exceptions` (migration 060) guarda bloqueios por data: um dia ou um intervalo, o dia inteiro ou uma janela `HH:mm` repetida em cada dia, no fuso IANA da própria exceção, com motivo opcional. A exceção passa por cima das regras semanais sem apagá-las: `listAvailability` deixa de oferecer os slots que ela toca e `reserveSlot` os recusa com 409. O dia inteiro vai da meia-noite local do primeiro dia à meia-noite seguinte ao último, então os dias de 23 h e de 25 h do horário de verão entram inteiros. A conversão de janelas parciais valida o offset no instante resultante, inclusive imediatamente após a transição. Na volta do horário de verão, limites locais ambíguos produzem uma janela para cada ocorrência, pareadas pelo mesmo offset; os horários fora dessas janelas continuam livres.

Gravar uma exceção bloqueia a linha do perfil e depois as regras do mentor, na mesma ordem da substituição de disponibilidade. A reserva bloqueia a regra do horário e só então lê as exceções. Com isso as duas operações ficam em fila: se a reserva termina antes, a exceção a conta em `scheduledSessions`; se espera, é recusada. Sessão já marcada nunca é cancelada pela exceção: o painel avisa o mentor de quantas existem no período, e cancelar continua sendo decisão dele.

O motivo só sai em `GET /mentorship/availability/exceptions/mine` e na exportação de Meus dados. A rota pública de horários e o snapshot não recebem exceção nem motivo.

## Sessões, notificações e horas

Os estados são `requested`, `confirmed`, `completed`, `canceled` e `no_show`.

- Confirmação exige mentor/admin e aceita `meetLink` HTTPS opcional (`POST /mentorship/sessions/:id/confirm`), com validação por `new URL`, protocolo `https:`, sem credenciais, sem espaços internos e até 2000 caracteres. Aceitar sem link persiste `confirmed` com `meetLink=null` e já dispara convite de calendário/ICS sem `LOCATION:`.
- `PATCH /mentorship/sessions/:id/meet-link` (JWT de mentor ativo dono ou admin) permite salvar ou atualizar o link apenas em sessões `confirmed`. A mesma URL normalizada é idempotente e não reenvia e-mails; quando há mudança, envia e-mail de atualização e um novo ICS com o mesmo `UID:${sessionId}@codaqui.dev` (sem prometer atualização automática de um evento já importado no Google Calendar).
- Conclusão e no-show exigem sessão confirmada e horário já ocorrido.
- Cancelamento exige motivo de 3–500 caracteres: mentor/admin cancelam por ID autenticado (`POST /mentorship/sessions/:id/cancel`, guard JWT) e mentorado/convidado por token na rota explícita (`POST /mentorship/sessions/by-token/:token/cancel`, pública — o token é a credencial de posse). A transição roda em transação com lock pessimista: após o commit, mentorado e mentor são notificados em tentativas independentes (falha de um não bloqueia o outro nem desfaz o cancelamento) e retry/concorrência encontra o status `canceled` (409) sem duplicar e-mails.
- Avaliação 1–5 e feedback opcional só são aceitos após `completed`.

Os templates `mentorship-requested`/`mentorship-requested-mentor`, `mentorship-confirmed`/`mentorship-confirmed-mentor`, `mentorship-confirmed-pending-link`/`mentorship-confirmed-pending-link-mentor`, `mentorship-meet-link-updated`/`mentorship-meet-link-updated-mentor`, `mentorship-reminder-d1`/`mentorship-reminder-d1-pending-link` e `mentorship-cancelled`/`mentorship-cancelled-mentor` usam o registry existente. O cron de lembrete seleciona sessões confirmadas na janela D-1 (incluindo sessões ainda sem link, com copy pendente e mantendo somente o destinatário atual). Persistência ocorre antes da notificação; falha de render/SMTP não desfaz a transição. O envio reutiliza logs e a serialização SMTP existente.

`HoursService.recordMentorshipSession()` cria uma entrada `mentorship_session` pendente com `hours = durationMin / 60`, deduplicada por membro/tipo/sessão. Repetir conclusão não duplica horas; cancelamento e no-show não geram crédito. A aprovação continua em `/admin/horas`.

## APIs, frontend e snapshot

As rotas de gestão ficam fora de `/admin/`: candidaturas, perfil, disponibilidade, sessões e insights. A listagem admin usa `{data,total,page,totalPages,limit}` e `PaginationControls`.

O convidado agenda com consentimento e acompanha por token. O cancelamento usa rotas explícitas e disjuntas: por ID com JWT de mentor/admin ou por token público; a rota ambígua que interpretava o token como ID foi removida. No login posterior, somente e-mails verificados pelo GitHub vinculam `menteeMemberId`.

O frontend entrega `/participe/mentoria`, `/membro/mentoria`, `/admin/mentoria` e `/mentoria/sessao/<token>`. Como o build é estático, a última rota usa rewrite 200 para o pretty path `/mentoria/sessao/` no Cloudflare Pages; o token é lido no cliente e a página é noindex/fora do sitemap. Formulários usam labels nativos, validação server-side, erros visíveis e controles de teclado.

`GET /mentorship/public` projeta mentores ativos e insights agregados. O UUID exposto é o **perfil de mentoria**, necessário para consultar slots e reservar; `memberId`, aprovadores e IDs de sessões não são públicos. O sync diário 06:21 UTC grava `static/mentors/index.json` atomicamente, preserva o arquivo anterior em erro e mantém `generatedAt` quando nada muda. O snapshot contém perfil público, disponibilidade e agregados de conclusão/no-show, nunca PII de mentorandos ou sessões individuais.

### Indicador de sincronização do Admin

`GET /mentorship/publication-status` (admin-only, fora de `/admin/`) retorna `{ latestMutationAt: string | null }`, sem dados pessoais: a maior `updatedAt` entre os perfis elegíveis à projeção pública e as disponibilidades desses mesmos perfis. A elegibilidade reutiliza exatamente a regra do snapshot — perfil ativo, membro ativo e designation `mentor @ program('mentoria')` ativa e vigente (`validUntil` nulo ou futuro) — extraída em ponto único do serviço para que as duas consultas não divirjam. O Admin compara o valor ao `generatedAt` de `/mentors/index.json` no `SnapshotStatus`: alteração posterior ao snapshot vira "Sincronização pendente"; snapshot ausente com alteração sinaliza pendência sem inventar data.

A restrição aos perfis públicos é deliberada: uma edição em perfil inativo, placeholder ou sem designation vigente nunca aparecerá no snapshot, e incluí-la fixaria o alerta para sempre, pois o `generatedAt` não avança para essa edição. Mutações fora da projeção retornam `null` (salvo outra mutação pública existente); desativações e remoções saem do ar pelo sync manual/diário normal, sem alerta permanente.

### Diagnóstico de disponibilidade (Fase 8b.2)

A página pública distingue `availability=[]` (regra semanal ainda não cadastrada) de regras existentes sem slots livres nas quatro semanas. A área do mentor orienta que ao menos um horário semanal é necessário para oferecer sessões. O código não cria disponibilidade automaticamente: configurar a agenda real permanece ação operacional do mentor. Uma jornada isolada com fixtures sintéticas validou regra → slot → solicitação `requested` → slot ocupado.

### Integridade de transições e disponibilidade (R4)

A confirmação de candidatura valida target/perfil antes de qualquer confirmação de designation, sync de roles ou auditoria: a busca é escopada a `mentor @ program('mentoria')` (designation de outro target retorna 404 sem mutação) e o perfil de mentor precisa existir previamente. A substituição de disponibilidade executa delete+save em uma única transação, com lock `pessimistic_write` na linha do perfil do mentor — falha no save restaura as regras anteriores e substituições concorrentes do mesmo mentor serializam sem misturar regras. A conclusão serializa `CONFIRMED→COMPLETED` com lock da sessão e grava as horas na mesma transação: duas chamadas concorrentes produzem uma conclusão e uma entrada de horas (a segunda recebe 409), e retry sequencial permanece idempotente. As defesas em profundidade (unique `(mentorId,scheduledAt)` do slot e unique parcial `(memberId,sourceType,sourceId)` do ledger) continuam valendo.

### Perfil, deep link e admin+mentor (1.8.0)

`GET /members/by-handle/:handle/engagement` expõe somente designations ativas/vigentes resolvíveis em comunidades ativas e no programa de mentoria, sem notas, atores ou IDs internos. `profileVisibility.designations=false` remove pills, comunidades e CTA do perfil individual; não altera o diretório público de mentoria já existente.

`/participe/mentoria?mentor=` aceita o UUID público do perfil ou handle, resolve somente contra mentores ativos do snapshot e carrega os horários uma vez. O caminho perfil → mentor → slot → solicitação foi validado em browser e PostgreSQL isolados até `requested`.

Admin que também é mentor permanece em `/membro/mentoria` para configurar o próprio perfil e disponibilidade; `/admin/mentoria` oferece atalho ao painel pessoal. A busca de membros para reatribuição ocorre somente ao abrir a edição, evitando request e erro antecipados.

## Ciclo de vida e vínculo manual (1.1.0)

`DesignationsService` conhece `MentorProfile` e sincroniza `profile.active` na mesma transação da designation, inclusive quando as roles derivadas não mudam. Somente `mentor @ program('mentoria')` ativo e vigente (`validUntil` nulo ou futuro) ativa o perfil. A recandidatura reutiliza o UUID e atualiza áreas/foco com perfil inativo; `grant()` aceita um `QueryRunner` opcional para que designation e perfil sejam gravados atomicamente. A migration 050 faz backup dos estados, reconcilia os perfis com designations vigentes e restaura os valores originais no down. O snapshot exige perfil/membro ativos e designation vigente em lote, sem cron adicional.

`GET /mentorship/member-options?search=` retorna até 10 membros ativos com somente `{id,name,githubHandle,avatarUrl}`, com escape de coringas no ILIKE. `POST /mentorship/sessions/:id/mentee` permite admin ou mentor ativo dono da sessão alterar apenas `menteeMemberId`, sem tocar nome/e-mail/consentimento/status/horas. As listagens do mentor e do admin enriquecem `menteeMember` com uma consulta em lote, sem N+1. O frontend compartilha participante, data/fuso, status traduzidos e o Dialog de vínculo entre `/membro/mentoria` e `/admin/mentoria`; o perfil público usa o rótulo `Mentor(a)` para a role derivada.

## Conta, convidado e continuidade (#711)

A solicitação pública oferece login GitHub depois da escolha do horário e mantém “Continuar sem conta” como alternativa. O retorno OAuth contém somente mentor, horário e duração; a disponibilidade é consultada novamente antes de restaurar o slot. A conta preenche nome/e-mail de forma editável e vincula a reserva pelo JWT. O convidado informa consentimento e Turnstile com ação `mentorship_request`; quem está autenticado não passa pelo desafio.

`GET /mentorship/capabilities` retorna somente `{canMentor}` e reutiliza a elegibilidade de perfil/membro ativos e designation vigente do programa. `/membro/mentoria` sempre oferece a área do participante e só carrega o painel do mentor quando essa capacidade é verdadeira, sem confiar na role genérica `mentor`.

As rotas JWT `GET /mentorship/sessions/mine`, `GET /mentorship/sessions/mine/:id`, `POST /mentorship/sessions/mine/:id/cancel` e `POST /mentorship/sessions/mine/:id/rating` usam `menteeMemberId=actor.sub`. Listam próximas/histórico com paginação, e UUID alheio ou inexistente retorna 404 sem mutação ou notificação. As respostas projetam mentor público, data, temas, estado e ações, sem token, e-mail ou IDs internos. Cancelamento e avaliação compartilham as transições existentes com mentor/admin e token; o calendário da conta usa `/membro/mentoria?session=<UUID>`, nunca o token.

## Privacidade e retenção

Nome, e-mail, notas, feedback, links e tokens não entram no snapshot. `meetLink` aparece somente ao mentor e ao convidado com token. Convidados precisam registrar consentimento quando não autenticados.

O cron diário anonimiza `menteeName/menteeEmail` de sessões com mais de 365 dias somente quando `menteeMemberId` é nulo. Usa identificadores reservados `@anon.invalid` para evitar novo vínculo acidental. Status, horas, datas, avaliação e estatísticas permanecem; sessões vinculadas não entram no job.

## Verificação e rollout

- Unitários e integração cobrem candidatura, escopo, slots/fusos, lock, conflito sem e-mail, estados, falha de template, horas exactly-once, vínculo verificado, retenção, projeção e sync atômico.
- E2E PostgreSQL em dump real cobriu candidatura → aprovação → disponibilidade → duas reservas simultâneas (201/409) → confirmação → conclusão → uma hora pendente → avaliação.
- A migration 044 foi aplicada e exercitada down/up com backup/restauração das fixtures; a designation e as horas permaneceram consistentes.
- A migration 046 foi exercitada duas vezes e revertida no dump: 173 sessões, 6 perfis, 5 placeholders e zero horas retroativas; a conta real foi preservada.
- O E2E administrativo cobriu autorização, paginação sem e-mail, desativação e reatribuição, verificando designations e roles no PostgreSQL.
- `v0.19.0-backend` foi publicada. Mentoria Operations segue: merge autorizado → `v0.22.0-backend` → redeploy/migration 046 → vinculação manual dos placeholders → validação controlada. Nenhum release, sync real ou e-mail real ocorre sem comando explícito.
