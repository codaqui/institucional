<!-- AGENT-INDEX
purpose: Proposta de design da release 1.21.0 — Pendências dinâmicas por papel (Parte A) e Censo Codaqui opcional e privacy-preserving (Parte B).
audience: Presidência, diretoria, DPO/canal de privacidade, mantenedores, implementadores e revisores.
status: PROPOSTA — aguardando ratificação de produto, privacidade/jurídico e diretoria; nada aqui está aprovado ou implementado.
sections:
  - Contexto e evidências de código
  - Parte A — Pendências dinâmicas por papel
  - Parte B — Censo Codaqui
  - Segurança, privacidade e revisão
  - Testes e verificação
  - Rollout 1.21.0
  - Decisões pendentes de ratificação
related-docs:
  - ../plans/2026-11-30-member-journeys-census-1-21-0.md — plano TDD desta proposta.
  - ../../plans/codaqui-1-5/README.md — roadmap dos painéis adiados que a Parte A endereça.
  - ../../plans/pos-1-0/README.md — roadmap vivo pós-1.0.
  - ../../adrs/019-privacy-self-service.md — autosserviço de privacidade publicado em 1.2.0.
  - ../../modules/privacy/README.md e treatments.md — gates e inventário de tratamentos.
  - ../../modules/events/ROLES.md — mapa vivo de roles e permissões.
agent-protocol:
  - Não implementar sem ratificação registrada de produto, privacidade/jurídico e diretoria.
  - Não criar roles, não expandir privilégios e não expor respostas individuais do censo.
  - Revalidar cada endpoint e transição citados contra o código antes de executar o plano.
-->

# Pendências dinâmicas por papel e Censo Codaqui — design da release 1.21.0

> **Status: PROPOSTA.** Este documento aguarda ratificação de produto, privacidade/jurídico e diretoria. Nenhuma capacidade descrita aqui está aprovada ou implementada. A Parte B (Censo) exige parecer do canal de privacidade/DPO e da diretoria antes de qualquer código; este texto não constitui garantia de conformidade legal.

## 1. Contexto e evidências de código

A Fase 9 (1.2.0) simplificou `/membro` e o admin e adiou explicitamente três capacidades, registradas em `docs/plans/codaqui-1-5/README.md`: próximos passos dinâmicos no Início do membro, contadores de pendências na sidebar/admin e dashboard unificado de pendências por papel. A razão do adiamento foi a inexistência de uma agregação de backend com autorização, paginação e distinção entre indisponibilidade parcial e zero real. A Parte A endereça exatamente esses três itens.

A Parte B propõe o CENSO CODAQUI, um levantamento demográfico opcional (vínculo empregatício, renda, sexo e identidade de gênero) com agregados públicos protegidos por supressão estatística, consentimento explícito e ciclo completo de autosserviço, estendendo o padrão do ADR 019.

### 1.1 Inventário de roles globais (fonte: `backend/src/members/entities/member.entity.ts`)

| Role | Origem | Jornada operacional existente |
|---|---|---|
| `membro` | Padrão ao logar | Painel `/membro` (4 seções), inscrições, certificados, horas, mentoria como mentorando, projetos, reembolsos próprios. |
| `finance-analyzer` | Manual | Lê finanças; aprova/rejeita horas (`/admin/horas`) e reembolsos (`/admin/reembolsos`); cria transferências; não aprova transferências nem despesas. |
| `admin` | Manual | Acesso total: membros/roles (`/admin`), fila de exclusão, designations, selos, transferências, despesas, configurações. |
| `event_organizer` | Manual | Cria/edita/publica eventos; eventos externos exigem designation `organizer @ event` compatível. |
| `event_finance` | Manual | Estorna pedidos de ingressos (`POST /events/orders/:id/refund`), relatórios financeiros de eventos. |
| `event_checker` | Manual | Scanner de check-in; sem staff no evento, não vê lista de participantes. |
| `event_host` | **Legado no enum** | Valor presente em `MemberRole` e na UI admin, mas sem uso como string no backend fora da declaração; a capacidade de anfitrião real é o staff por evento (`event_staff.host`). Não ganha pendências próprias. |
| `diretor` | Derivada (`director @ directorate`) | Edita a própria diretoria e lança `directorate_activity` para si como `pending`. |
| `voluntario` | Derivada (`volunteer`/`director @ directorate`) | Papel organizacional, sem fila própria. |
| `mentor` | Derivada (`mentor @ program(mentoria)` ou `mentor @ extension_project`) | `/membro/mentoria`: confirma sessões, fecha sessões, configura disponibilidade e perfil. |
| `gestor_universitario` | Derivada (`manager @ program(universitario)`) | `/admin/universitario`: confirma/rejeita candidaturas de embaixadores (via `assertUniversityManager`, que também aceita admin). |

### 1.2 Jornadas com escopo sem role global (fontes: designations, `event_staff`)

- `responsible @ community`: edita a própria comunidade e solicita selo (`POST /communities/:id/seal/request`); concessão é admin.
- `organizer @ event`: escopo de ownership para eventos externos (dual-write com `event_organizer_ownerships`).
- `ambassador @ ies`: candidatura `pending` aguarda gestor universitário; posse ativa é representação pública.
- Staff por evento (`event_staff`): `host` (edita dados básicos, inscritos, convites guest, check-in), `checker` (scanner/lista), `finance` (relatório do evento). `GET /events/checkin-scope` projeta esse escopo para a Central de check-in.

### 1.3 Mecanismos de pendência já existentes (a agregação os reutiliza, sem alterá-los)

| Pendência | Fonte atual | Transição de resolução |
|---|---|---|
| Horas pendentes de aprovação | `GET /hours/pending` (admin/finance-analyzer) | `POST /hours/:id/approve`, `POST /hours/:id/reject` |
| Solicitações de exclusão | `GET /admin/members/deletion-requests` (admin) | `POST /admin/members/deletion-requests/:id/complete` |
| Candidaturas de embaixador | `GET /universities/ambassador-applications` (gestor/admin) | `POST /universities/ambassador-applications/:id/confirm` e `/reject` |
| Sessões de mentoria solicitadas | `GET /mentorship/sessions` (mentor) | `POST /mentorship/sessions/:id/confirm`, `/complete`, `/no-show`, `/cancel` |
| Reembolsos de membros | `GET /reimbursements` (finance-analyzer/admin) | `PATCH /reimbursements/:id/approve` |
| Transferências entre contas | `GET /account-transfers` (finance-analyzer/admin) | `PATCH /account-transfers/:id/approve`, `/reject` (**somente admin**) |
| Despesas | `GET /expenses` | `POST /expenses/:id/approve`, `/pay` (**somente admin**) |
| Selo de comunidade | `sealStatus='applied'` | `POST /communities/:id/seal` (admin) |
| Designations pendentes | `GET /designations?status=pending` (admin, 1.17.0) | `POST /designations/:id/confirm`, `/revoke` (admin) |
| Estorno de pedido pago | Pedidos `paid` de eventos | `POST /events/orders/:id/refund` (admin/event_finance) |
| Certificado de evento | `certificateAvailability()` no frontend | `GET /events/registrations/:id/certificate` |
| Certificado de projeto de extensão | Projeto `finished` com participação | `POST /project-certificates/projects/:projectId` |
| Escopo de check-in | `GET /events/checkin-scope` | Scanner/lista em `/admin/eventos-checkin` |

## 2. Parte A — Pendências dinâmicas por papel

### 2.1 Objetivos e não objetivos

**Objetivos**

1. Agregação de pendências no backend (zero N+1 no cliente), com um único contrato paginado para todos os papéis.
2. Cobrir conta/pessoal/membro e todas as jornadas com escopo do inventário 1.1–1.2, usando somente transições de resolução já existentes.
3. Distinguir “zero pendências” de “fonte parcialmente indisponível” no contrato e na UI.
4. Contadores na sidebar alimentados por endpoint de resumo barato, com polling somente com a aba visível.
5. Deep links para o módulo de origem e atualização do painel após a resolução.

**Não objetivos**

- Não criar, renomear ou remover roles; não expandir privilégios (modo **Operate**: o painel opera o que cada papel já pode fazer).
- Não persistir pendências em tabela nova na Parte A (projeção stateless calculada por request; ver 2.3).
- Não criar transições novas nos módulos de origem nem alterar guards, ledger, Stripe ou autenticação.
- Não incluir dados de terceiros nas pendências (sem e-mail/nome de mentorandos, compradores ou candidatos além do necessário à ação).
- Não transformar preferências opcionais (opt-in promocional, censo) em cobrança: elas **não entram no agregador de pendências**; eventual descoberta ocorre fora desse fluxo, com texto explícito de opcionalidade.

### 2.2 Arquitetura

Novo módulo `backend/src/pending-actions/`, com um controller JWT-only e um service orquestrador de *providers* por domínio. Cada provider recebe o `JwtPayload` (roles já recarregadas do banco pela `JwtStrategy` a cada request) e devolve itens **somente** dentro do escopo que o membro já teria nas APIs de origem — o provider aplica as mesmas regras dos guards/services atuais (roles globais, designations via `DesignationsService`, ownership, staff por evento). Nenhum provider consulta domínio fora do escopo do membro.

```
GET /members/me/pending-actions          → lista paginada + summary + sources
GET /members/me/pending-actions/summary  → contadores baratos (sidebar)
```

O service executa os providers em paralelo (`Promise.allSettled`), isola falhas por provider e monta o envelope. Falha de um provider **não** derruba a resposta: ela marca a fonte como `unavailable` e o envelope como `partial: true`.

### 2.3 Decisão: projeção stateless, sem tabela nova na Parte A

As pendências são derivadas do estado atual dos módulos de origem; persistir cópias criaria problema de invalidação e risco de divergência. A projeção é recalculada por request com cache em memória por membro (TTL 30 s, chave `memberId`, invalidada implicitamente pela expiração — sem invalidação ativa nesta fase). Consequência aceita: o “resolvido” é observado na próxima leitura após a transição na origem, o que o frontend reforça com refetch pós-ação e no foco da janela (padrão já existente no `useAuth`).

### 2.4 Contrato

`PendingActionItem`:

| Campo | Tipo | Regra |
|---|---|---|
| `key` | string | Dedup estável: `<type>:<sourceId>`. O service rejeita chaves duplicadas entre providers (fail-fast em desenvolvimento; em produção, primeiro item vence e registra warn). |
| `type` | enum string | Um dos tipos do catálogo 2.5. |
| `domain` | enum | `account`, `events`, `mentorship`, `hours`, `finance`, `events_staff`, `governance`, `university`, `projects`. |
| `kind` | enum | `action` (há transição que o membro executa) ou `info` (acompanhamento; resolução por terceiros ou pelo tempo). |
| `priority` | 1–3 | 1 = sensível a tempo (check-in iminente, sessão a confirmar, filas de revisão); 2 = operacional; 3 = onboarding/opcional. |
| `title`/`description` | string | Texto pt-BR sem PII de terceiros; descrição explica a ação e o efeito. |
| `href` | string | Deep link interno para o módulo de origem (tabela 2.6). |
| `createdAt` | ISO string | Data do fato na origem (ex.: `requestedAt`, `createdAt` da fila). |
| `expiresAt` | ISO string \| null | Quando a pendência deixa de fazer sentido (ex.: início do evento). Itens expirados são excluídos na consulta. |
| `source` | `{ module, id }` | Rastreio interno para dedup/testes; não expõe IDs de terceiros. |

Envelope de `GET /members/me/pending-actions`:

```json
{
  "data": [PendingActionItem],
  "total": 7, "page": 1, "limit": 50, "totalPages": 1,
  "summary": { "actionable": 4, "informational": 3, "byDomain": { "events": 2 } },
  "sources": [{ "key": "events", "status": "ok" }, { "key": "mentorship", "status": "unavailable" }],
  "partial": true,
  "generatedAt": "2026-11-30T12:00:00.000Z"
}
```

- Paginação no padrão do monorepo (`{data,total,page,totalPages,limit}`, default 50, cap 100 — `backend/src/ledger/dto/paginated-result.dto.ts` e `frontend/src/lib/pagination.ts`). `summary` e `sources` refletem o conjunto **completo** filtrado, não apenas a página.
- Filtros: `domain`, `kind`. Ordenação fixa: `priority` asc → `expiresAt` asc (null por último) → `createdAt` desc.
- `GET /members/me/pending-actions/summary` retorna `{ actionable, informational, byDomain, partial, sources, generatedAt }` sem itens — resposta barata para badges.
- Erros: provider falho ⇒ fonte `unavailable` + `partial: true`; **zero real** somente quando todas as fontes estão `ok` e `total = 0`. A UI nunca mostra “tudo em dia” com `partial: true`.

### 2.5 Catálogo de pendências (tipos, escopo, resolução)

Conta/pessoal (qualquer membro autenticado):

| `type` | Fonte (consulta) | Resolução (transição existente) | kind | prio | Expira |
|---|---|---|---|---|---|
| `account.profile_incomplete` | `members.bio` vazio **e** `linkedinUrl` nulo | `PUT /members/me` (`/membro/editar`) | action | 3 | — |
| `account.deletion_request_pending` | `account_deletion_requests` pendente do membro | Cancelar: `POST /members/me/deletion-request/cancel`; conclusão é da diretoria | info | 2 | — |
O Censo não gera tipo de pendência: ausência de resposta é uma escolha válida e nunca aparece como conta em aberto.

Membro — participação:

| `type` | Fonte | Resolução | kind | prio | Expira |
|---|---|---|---|---|---|
| `events.upcoming_checkin` | Inscrição `confirmed`, `checkedInAt` nulo, evento começa em ≤ 72 h e ainda não terminou | Comparecer/check-in; QR na aba Eventos | info | 1 | `startAt` |
| `events.certificate_pending_account` | Inscrição `pending_match` do membro (mesma regra de `certificateAvailability`) | Fluxo de vínculo de conta/convite existente | action | 2 | — |
| `events.certificate_available` | `confirmed` + `certificateGrantedAt` | `GET /events/registrations/:id/certificate` | action | 3 | — |
| `events.registration_waitlist` | Inscrição `waitlist` | Aguardar liberação ou cancelar inscrição | info | 3 | — |
| `mentorship.session_requested_waiting` | Sessão `requested` como mentorando | Aguardar mentor; cancelar pela página da sessão | info | 2 | — |
| `mentorship.session_to_rate` | Sessão `completed` como mentorando sem avaliação | `POST /mentorship/sessions/:token/rating` | action | 3 | — |
| `finance.own_reimbursement_pending` | `reimbursement_requests` própria `pending` | Aguardar revisão financeira | info | 3 | — |
| `hours.own_pending` | `hour_ledger` próprio `pending` | Aguardar aprovação; ver extrato | info | 3 | — |
| `university.own_application_pending` | Designation `ambassador @ ies` `pending` do membro | Aguardar gestor; acompanhar em `/universitario` | info | 3 | — |
| `projects.certificate_available` | Participação ativa (`project_participants`) em extensão `finished` sem certificado do próprio papel | `POST /project-certificates/projects/:projectId` | action | 3 | — |

Mentor (designation `mentor` ativa):

| `type` | Fonte | Resolução | kind | prio | Expira |
|---|---|---|---|---|---|
| `mentorship.session_to_confirm` | Sessões `requested` do mentor | `POST /mentorship/sessions/:id/confirm` ou `/cancel` | action | 1 | `scheduledAt` |
| `mentorship.session_to_close` | Sessões `confirmed` com `scheduledAt` no passado | `/complete` ou `/no-show` | action | 1 | — |
| `mentorship.availability_missing` | Mentor sem nenhuma regra em `GET /mentorship/availability/mine` | `PUT /mentorship/availability/:weekday` | action | 2 | — |
| `mentorship.profile_incomplete` | `GET /mentorship/profile` sem áreas/foco | `PATCH /mentorship/profile` | action | 3 | — |

Diretor (`diretor`): coberto por `hours.own_pending` (seus lançamentos `directorate_activity` nascem `pending`); não há fila de aprovação própria — aprovação é admin/finance-analyzer. Nenhum tipo adicional é criado.

Eventos — staff e papéis de evento:

| `type` | Fonte | Escopo | Resolução | kind | prio | Expira |
|---|---|---|---|---|---|---|
| `events_staff.checkin_today` | `GET /events/checkin-scope` com `startAt` no dia corrente (America/Sao_Paulo) | Quem já tem escopo de check-in | Abrir scanner/lista em `/admin/eventos-checkin` | info | 1 | fim do dia |
| `events_admin.draft_events` | `managed_events` `draft` | admin: todos; `event_organizer`: somente com ownership (`organizer @ event`/legacy dual-write) | `POST /events/:id/publish` | action | 2 | — |
| `events_admin.refund_review` | Orders `paid` com inscrições `cancelled` no mesmo evento | admin/`event_finance` | `POST /events/orders/:id/refund` | action | 2 | — |

Financeiro:

| `type` | Fonte | Escopo | Resolução | kind | prio |
|---|---|---|---|---|---|
| `hours.review_pending` | `hour_ledger` `pending` (count) | admin/`finance-analyzer` | `POST /hours/:id/approve` `/reject` em `/admin/horas` | action | 1 |
| `finance.reimbursements_to_review` | `reimbursement_requests` `pending` | admin/`finance-analyzer` | `PATCH /reimbursements/:id/approve` em `/admin/reembolsos` | action | 1 |
| `finance.transfers_to_approve` | `account_transfer_requests` `pending` | **somente admin** (aprovação é admin-only no controller) | `PATCH /account-transfers/:id/approve` `/reject` | action | 2 |
| `finance.expenses_to_review` | `expenses` `PENDING`/`APPROVED` | **somente admin** | `POST /expenses/:id/approve` `/pay` | action | 2 |

Governança e universidade:

| `type` | Fonte | Escopo | Resolução | kind | prio |
|---|---|---|---|---|---|
| `governance.deletion_requests` | `account_deletion_requests` `pending` | admin | `POST /admin/members/deletion-requests/:id/complete` (após offboarding manual) | action | 1 |
| `governance.designations_pending` | `member_designations` `pending` | admin | `POST /designations/:id/confirm` `/revoke` | action | 2 |
| `governance.community_seal_applications` | `communities.sealStatus='applied'` | admin | `POST /communities/:id/seal` | action | 2 |
| `university.ambassador_applications` | Designations `ambassador @ ies` `pending` | admin/`gestor_universitario` (mesma regra de `assertUniversityManager`) | `POST /universities/ambassador-applications/:id/confirm` `/reject` | action | 2 |

Regras do catálogo:

1. Cada tipo tem exatamente uma transição de resolução existente; a agregação **nunca** cria endpoint de resolução novo.
2. Filas administrativas entram como **um item agregador por fila** (ex.: “5 horas aguardando revisão”), não um item por registro — evita vazar volume de terceiros e mantém a lista curta. A fila detalhada continua na tela do módulo.
3. Itens sobre registros do próprio membro (ex.: reembolso próprio pendente, horas próprias pendentes) somem da lista quando o estado de origem muda, independentemente de quem executou a transição — a projeção não guarda estado próprio.
4. `finance.transfers_to_approve` e `finance.expenses_to_review` **não** aparecem para `finance-analyzer`: o controller reserva a transição a admin, e a pendência reflete exatamente quem pode agir.
5. `event_host` (legado) e `voluntario` não geram tipos próprios: suas capacidades reais já estão cobertas por `events_staff.*` e pelos tipos de membro.

### 2.6 Deep links e pós-resolução

| Domínio | href canônico |
|---|---|
| Conta/perfil | `/membro/editar`, `/membro?section=account&tab=privacy` |
| Eventos do membro | `/membro?section=participation&tab=events&event=future` (e `certificates`, `projects`) |
| Mentoria | `/membro/mentoria`; mentorando: página pública da sessão `/mentoria/sessao/<token>` |
| Horas do membro | `/membro/horas` |
| Financeiro do membro | `/membro?section=finance&tab=reimbursements` |
| Filas admin | `/admin/horas`, `/admin/reembolsos`, `/admin/lancamento?tab=transferencias`, `/admin/pagamentos`, `/admin`, `/admin/comunidades`, `/admin/universitario`, `/admin/eventos`, `/admin/eventos-checkin` |

Os hrefs usam o `buildMemberHref` existente (aliases legados preservados) e rotas admin já publicadas — nenhuma rota nova de destino é criada na Parte A. Pós-resolução: o painel refaz o fetch do resumo/lista após mutations disparadas a partir dele, no foco da janela e em polling de 60 s **somente com `document.visibilityState === 'visible'`**; ao voltar de uma tela de origem (ex.: `/admin/horas`), o foco da janela já dispara a revalidação. O item resolvido desaparece porque a projeção é recalculada — não há estado local para sincronizar.

### 2.7 Frontend da Parte A

- `OverviewTab` (`/membro`, seção Início) ganha o bloco **Próximos passos** acima dos cards atuais: lista paginada (primeira página + “ver todas” com filtro `kind`), chips de domínio, estados de carregando/erro/parcial/zero-real. O aviso de parcial usa `Alert` e lista as fontes indisponíveis em linguagem simples.
- `AppNavIsland`: badge numérico nos itens “Painel e pendências” (`/membro`) e nos destinos admin com fila própria, alimentado por `/members/me/pending-actions/summary` (um fetch por sessão de navegação + foco/visibilidade; sem polling com aba oculta). Badge omite quando `total = 0` ou quando o usuário não tem escopo para o destino (as roles do `useAuth` já filtram a navegação).
- Nada muda em `/admin/*` além dos badges: as filas detalhadas permanecem nas telas atuais.

## 3. Parte B — Censo Codaqui (CENSO CODAQUI)

### 3.1 Princípios (inegociáveis sem nova ratificação)

1. **Opcional e sem coerção**: responder é escolha; não responder não bloqueia nem rebaixa nada. Sem impacto em acesso, roles, designations, certificados, horas ou selos. Sem uso publicitário, de marketing ou de segmentação de campanhas.
2. **Minimização**: quatro dimensões (vínculo, renda, sexo, gênero), enums fechados, sem texto livre, sem idade, localização, escolaridade ou qualquer outra dimensão nesta fase.
3. **Sem indivíduos em público**: nenhuma resposta individual é exposta em endpoint público, snapshot, página, log ou audit. Não existe endpoint público de membro/resposta crua.
4. **Consentimento explícito**: gravar exige consentimento afirmativo registrado (versão do texto + timestamp). Ver, editar e apagar a própria resposta é self-service autenticado.
5. **Agregados protegidos**: células públicas com menos de 10 respondentes são suprimidas, com supressão complementar e sem cross-tabs arbitrários (3.6).
6. **Governança**: texto de consentimento, taxonomia e página pública passam por revisão do canal de privacidade/DPO, jurídico e diretoria antes de `main`. Este design não afirma conformidade legal; registra as medidas técnicas e deixa o parecer para os responsáveis.

### 3.2 Campos e taxonomia propostos (enums exatos)

Tabela `census_responses` (migration **057**, após a 056):

| Coluna | Tipo | Valores | Pergunta e finalidade |
|---|---|---|---|
| `employmentStatus` | varchar(32) null | `employed`, `self_employed`, `unemployed`, `student`, `retired` | “Qual sua situação principal de trabalho hoje?” — retrato ocupacional da comunidade para prestação de contas e planejamento de programas. Categorias amplas de propósito (minimização); não distinguimos CLT/PJ nem setor. |
| `incomeRange` | varchar(32) null | `no_income`, `up_to_1_mw`, `1_to_3_mw`, `3_to_5_mw`, `5_to_10_mw`, `above_10_mw` | “Faixa de renda individual mensal, em salários mínimos (SM)?” — múltiplos do SM (não valores em R$) para não envelhecer com reajustes; seis faixas largas reduzem risco de reidentificação. |
| `sex` | varchar(16) null | `female`, `male`, `intersex` | “Sexo” — categorias amplas para retrato demográfico; `intersex` evita apagar pessoas intersexo e toda célula pequena permanece sujeita à supressão. Taxonomia e necessidade de coletar esta dimensão exigem ratificação de privacidade/DPO (seção 7, item 2). |
| `genderIdentity` | varchar(32) null | `woman`, `man`, `non_binary`, `another_identity` | “Como você se identifica em gênero?” — `another_identity` existe para inclusão **sem texto livre** (minimização e proteção contra exposição acidental). |

Regras:

- Todas as colunas aceitam `NULL` = **não informado**. Pular qualquer pergunta é sempre permitido; a alternativa “prefiro não informar” explícita por campo fica registrada como decisão de ratificação (seção 7, item 2) — a proposta adota o skip silencioso por ser mais simples e igualmente protetivo.
- CHECK constraints no banco limitam os valores aos enums acima; DTO valida com a mesma lista (fonte única em `census.constants.ts`).
- `consentedAt` (timestamptz, obrigatório) e `consentVersion` (varchar(16), obrigatório, ex.: `v1`) registram o aceite; salvar exige `consent: true` no corpo (literal), e o texto exibido é versionado junto do frontend.
- Metadados: `id` uuid PK, `memberId` uuid FK → `members.id` com **índice único** (uma resposta por membro), `createdAt`/`updatedAt`.

“Uma resposta por membro ativo”: o índice único garante uma linha por membro; agregados públicos contam somente respostas de membros `isActive = true` (mesma regra das demais projeções públicas). Offboarding/exclusão de conta remove a linha (etapa do checklist manual de exclusão, ADR 019) e o titular pode apagar a qualquer momento.

### 3.3 API

Controller `backend/src/census/census.controller.ts` (padrão do `privacy.controller.ts`, rotas completas no método):

| Rota | Guard | Descrição |
|---|---|---|
| `GET /census/public` | pública | Agregados com supressão (3.6). Sem parâmetros de filtro — forma fixa. Cache público curto (60 s) e `Cache-Control: public, max-age=60`. |
| `GET /members/me/census-response` | JWT | A própria resposta ou `null`. |
| `PUT /members/me/census-response` | JWT | Cria/atualiza (upsert pela unique de `memberId`). Corpo: `{ consent: true, employmentStatus?, incomeRange?, sex?, genderIdentity? }`. Exige `consent === true` e ao menos um campo respondido; valida enums; registra `consentedAt`/`consentVersion` na primeira gravação e preserva em edições. Throttle por membro (10/hora, guard no padrão `MemberExportThrottleGuard`). |
| `DELETE /members/me/census-response` | JWT | Apaga a própria resposta (204); idempotente (204 mesmo sem linha). |

Não existem: listagem admin de respostas, endpoint por membro, exportação em massa ou parâmetros de recorte. **Navegação admin de respostas cruas está fora de escopo por padrão**; se um dia for proposta, exige ADR e ratificação próprios.

### 3.4 Auditoria sem valores

Novas ações em `AuditAction` (categoria `governance`, retenção permanente, sem IP — padrão do módulo):

- `census.response_saved` — ator, alvo (próprio membro), `details: { consentVersion }`. **Nunca** valores, campos respondidos ou diff.
- `census.response_deleted` — ator, alvo, `details: {}`.

O log prova a existência do consentimento e da revogação sem registrar conteúdo. A resposta em si guarda `consentedAt`/`consentVersion`; o histórico de edições não é versionado (a última forma vale).

### 3.5 Integração com a exportação do titular

`PrivacyExportService` (ADR 019) ganha a seção `census`: a própria resposta com valores e metadados de consentimento — é dado do titular, então entra na exportação dele. `coverage` passa a listar o censo; `exclusions` reafirma que agregados públicos não contêm indivíduos. A mudança é aditiva ao schema `1` (decisão de versionamento registrada na seção 7, item 4).

### 3.6 Agregados públicos e supressão (anti-reidentificação)

Shape de `GET /census/public`:

```json
{
  "generatedAt": "2026-11-30T12:00:00.000Z",
  "available": true,
  "respondents": 42,
  "activeMembers": 130,
  "dimensions": {
    "employmentStatus": {
      "answered": 40,
      "cells": [
        { "value": "employed", "count": 25 },
        { "value": "self_employed", "count": null, "suppressed": true },
        { "value": "student", "count": null, "suppressed": true }
      ]
    }
  }
}
```

(No exemplo, `student` tinha menos de 10 respostas e `self_employed` foi suprimida por complementaridade — regra 4 abaixo.)

Algoritmo (`CensusAggregatesService`, puro e 100% testável):

1. Universo: respostas de membros `isActive = true`. `respondents` = membros distintos com ao menos uma resposta; `activeMembers` = total de membros ativos (denominador de cobertura).
2. Se `respondents < 10` ⇒ `{ available: false }` sem nenhum número (nem `respondents`, nem `activeMembers` derivável do recorte).
3. Por dimensão: `answered` = respostas não nulas; se `answered < 10`, a dimensão inteira é omitida (`available: false` nela, sem células).
4. Células com `count < 10` ⇒ `suppressed: true`, `count: null`. **Supressão complementar**: se exatamente uma célula for suprimida, suprime também a de menor contagem visível, para que a oculta não seja derivável por subtração do `answered`.
5. Sem cross-tabs: o endpoint não aceita filtros nem combina dimensões — a reidentificação por filtros combinados é bloqueada **pela forma do contrato**, não por heurística. Percentuais não são publicados; a página calcula participação relativa **somente sobre células visíveis** e rotula quando há supressão.
6. `activeMembers` só é publicado quando `>= 10` (regra 2 já cobre, mas a invariante fica explícita).

### 3.7 Snapshot estático, sync e página pública `/censo`

Segue o pipeline dos demais domínios públicos:

1. `scripts/sync-census.mjs` (novo, padrão `sync-mentors.mjs`): consome `GET /census/public`, valida o shape (sem campos desconhecidos, sem células não suprimidas com `count < 10` — validação defensiva), preserva `generatedAt` anterior se nada mudou e grava `static/census/index.json` atomicamente (tmp + rename). `generatedAt` é a **data do conteúdo**, não da execução do workflow.
2. `frontend/scripts/copy-snapshots.mjs`: adiciona `census` à lista de diretórios.
3. `frontend/src/lib/api-proxy-paths.ts`: **nenhuma alteração** — a página `/censo` lê o snapshot em build-time, o formulário do membro chama `/members/me/census-response` (o prefixo `/members/` já está na allow-list) e o sync consome a API diretamente; `GET /census/public` não tem consumidor via proxy do Pages. Um teste de regressão em `api-proxy-paths.test.ts` trava a decisão sem tocar a fonte: `/census/public` e `/census/index.json` **não** são proxy — o segundo é asset estático por ausência de qualquer regra que o case, portanto nenhuma exclusão explícita é necessária.
4. `frontend/src/data/census.ts` (loader, padrão `data/universities.ts`): lê o snapshot com validação e fallback vazio; **rejeita** qualquer payload com campos fora da forma pública.
5. `frontend/src/pages/censo.astro`: página pública estática (PublicLayout) com: propósito e base do levantamento; taxonomia das quatro dimensões explicada em linguagem simples; método (consentimento, opcionalidade, supressão < 10, sem dados individuais); data do conteúdo (`generatedAt`); barras CSS por dimensão com células suprimidas rotuladas “suprimido (menos de 10)”; CTA para `/membro?section=account&tab=census` (membros logados). Sem dados de exemplo inventados quando o snapshot está vazio — mostra estado “aguardando primeiras respostas” sem números.
6. `.github/workflows/sync-census.yml` (novo, padrão `sync-mentors.yml`): schedule diário + `workflow_dispatch`, commit do snapshot somente quando muda.

### 3.8 Formulário do membro

Nova aba **Censo** na seção Conta e privacidade (`/membro?section=account&tab=census`; `ACCOUNT_TABS` em `member-navigation.ts` ganha `census`):

1. Card explicativo: o que é, opcionalidade, sem efeito em acesso/roles, publicação somente agregada com supressão, link para `/censo` e para a Política de Privacidade.
2. Consentimento: checkbox obrigatório para salvar (“Li e concordo…”, versão `v1` do texto); sem ele o botão fica desabilitado.
3. Quatro selects com opção vazia “Não informado” (todas as perguntas puláveis).
4. Ações: Salvar (PUT), Apagar minha resposta (DELETE com `ModalConfirm` explicando que agregados já publicados não são reidentificáveis e que a remoção vale para os próximos syncs), estados de loading/erro/sucesso e foco acessível.
5. Nenhum item de pendência é emitido por ausência de resposta ao Censo; a Parte A nunca consulta `census_responses` para cobrar participação.

### 3.9 Documentação de privacidade obrigatória (mesmo PR)

- `docs/modules/privacy/treatments.md`: nova linha de titular “Membro (Censo)” — dados, finalidade, acesso (somente o titular; agregados públicos suprimidos), retenção (até apagar a resposta, excluir a conta ou fim da finalidade).
- `frontend/src/pages/sobre/privacidade.astro`: seção do censo com o mesmo vocabulário do formulário.
- ADR novo (020) proposto para o contrato do censo (consentimento, supressão, snapshot) — número a confirmar na implementação.

## 4. Segurança, privacidade e revisão

- **Autorização**: Parte A não cria guards novos; providers reutilizam as regras existentes e a `JwtStrategy` (roles frescas por request). Testes provam que um membro sem a role/escopo não recebe o tipo correspondente (ex.: `finance-analyzer` não vê `finance.transfers_to_approve`; organizador vê apenas rascunhos com ownership).
- **Minimização na agregação**: itens de fila carregam somente contagem e link; nenhum dado de terceiros (nome/e-mail de candidatos, mentorandos, compradores) entra em `title`/`description`.
- **Reidentificação**: supressão < 10 + complementar + forma fixa do contrato público + proibição de cross-tabs e de endpoints crus. Revisão manual obrigatória do `CensusAggregatesService` e do snapshot antes de publicar.
- **Audit**: sem valores de resposta em nenhuma ação; revisar o diff de `audit-log.entity.ts` e dos services.
- **Segredos/PII em testes**: fixtures e screenshots exclusivamente sintéticos (`@example.test`, nomes fictícios); nenhuma resposta real de membro em testes, seeds, mockups ou documentação — mesma regra já aplicada ao dump de produção.
- **Gates de revisão humana**: (G1) revisão de autorização da Parte A antes do merge do backend; (G2) revisão de privacidade/supressão da Parte B + texto de consentimento pelo canal de privacidade/DPO e diretoria antes de `main`; (G3) revisão independente do range completo. Nenhum gate é substituído por CI.

## 5. Testes e verificação

- **Unitários (TDD)** para service/providers/agregados/DTOs/loaders/componentes, incluindo: dedup por `key`, ordenação, expiração, `partial` vs zero real, supressão simples e complementar, envelope paginado, validação de enums, consent obrigatório, DELETE idempotente, loader rejeitando payload fora da forma.
- **Integração PostgreSQL descartável real** (`TEST_POSTGRES_URL`, schema por teste — padrão `members.concurrency.integration.spec.ts`): migration 057 up/down, unique de `memberId` sob concorrência (duplo PUT simultâneo ⇒ uma linha), agregação com supressão sobre dados sintéticos, provider com escopo real (organizer com e sem ownership).
- **Frontend (Vitest)**: painel com parcial/zero/erro, deep links, refresh pós-ação, badges condicionais, formulário do censo (consent desabilita salvar, delete confirma), página `/censo` via loader com snapshot sintético.
- **Browser sintético (Chrome DevTools MCP)** em build local com dados sintéticos: `/membro` (Próximos passos + badges), `/membro?section=account&tab=census` (salvar/editar/apagar), `/censo` (agregados + supressão), desktop/mobile e claro/escuro. Nenhuma conta ou resposta real.
- **Gates completos da release**: `cd backend && npm run build && npx jest --silent`; `make astro-verify` e `make astro-verify-tenants`; `npm run test:scripts` (script novo de sync); lint do backend.

## 6. Rollout 1.21.0

1. Fluxo do AGENTS.md: branch `feat/` a partir de `develop`, PR para `develop`, homologação no branch deployment do Pages e, somente depois, promoção de `develop` para `main`; backend e frontend sobem juntos em **1.21.0** (feat → minor), lockfiles alinhados, entrada no `CHANGELOG.md`.
2. Ordem de publicação: backend + **migration 057** → validação controlada (resposta sintética, agregado com < 10 suprimido) → workflow `sync-census` (dispatch inicial) → frontend. Rollback operacional: desativar rotas/sync e reverter o frontend **preservando a tabela e as respostas**; `down` da migration somente em banco descartável ou por operação excepcional aprovada, com backup e revisão de privacidade — nunca como rollback automático.
3. A numeração 1.21.0 pressupõe o encadeamento atual do roadmap (develop em 1.17.0); se releases intermediárias mudarem a numeração, ajustar no ato da ratificação.
4. `docs/plans/README.md`, `AGENTS.md` e o ADR 020 são atualizados **no momento da ratificação/implementação**, não por esta proposta.

## 7. Decisões pendentes de ratificação

1. **Produto**: catálogo de pendências da 2.5 (tipos, prioridades, janelas de 72 h/check-in do dia), presença de badges na sidebar e texto dos estados vazios.
2. **Privacidade/DPO**: necessidade e taxonomia das quatro dimensões (incl. `intersex` e a opção `another_identity` sem texto livre), skip silencioso vs “prefiro não informar” explícito, retenção, texto de consentimento `v1`, categoria/retenção do audit de censo e redação da página pública.
3. **Diretoria**: finalidade declarada do censo, uso dos agregados em prestação de contas e ciência de que nenhum recorte individual ou cross-tab será produzido.
4. **Técnica**: schema da exportação do titular permanece `1` (adição da seção `census`) ou sobe para `2`; TTL do cache da Parte A (proposta: 30 s) e intervalo de polling (proposta: 60 s com aba visível). A ausência de resposta ao Censo nunca vira pendência.
5. **Legal**: parecer sobre base legal e necessidade de registro do tratamento; este design não presume conformidade.