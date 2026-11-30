<!-- AGENT-INDEX
purpose: Plano TDD da release 1.21.0 — Pendências dinâmicas por papel (Parte A) e Censo Codaqui (Parte B).
audience: Implementadores e revisores.
status: PROPOSTA — aguardando ratificação de produto, privacidade/jurídico e diretoria; não executar sem aprovação registrada.
sections:
  - Global Constraints
  - Review Focus
  - Mapa de arquivos
  - Task 1 a Task 10
related-docs:
  - ../specs/2026-11-30-member-journeys-census-design.md — design proposto (Partes A e B).
  - ../../plans/codaqui-1-5/README.md — painéis adiados que a Parte A endereça.
  - ../../adrs/019-privacy-self-service.md — padrão de autosserviço de privacidade estendido pela Parte B.
agent-protocol:
  - Executar somente após ratificação; revalidar endpoints e transições contra o código antes de cada task.
  - TDD estrito (RED→GREEN), commit por task, gates de revisão humana G1/G2/G3 não substituíveis por CI.
  - Dados exclusivamente sintéticos em testes, seeds e verificações de browser.
-->

# Member Journeys Pendências + Censo Codaqui 1.21.0 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Entregar a agregação backend de pendências por papel (conta/membro/mentor/financeiro/eventos/governança/universidade/projetos) com painel e badges no frontend, e o Censo Codaqui opcional com consentimento, autosserviço, agregados públicos suprimidos (< 10) e snapshot estático — sem criar roles nem expandir privilégios.

**Architecture:** Parte A: módulo NestJS `pending-actions` stateless que projeta pendências por request via providers por domínio (mesmas regras de escopo das APIs de origem), envelope paginado com `summary`/`sources`/`partial`, cache por membro de 30 s, e painel “Próximos passos” + badges alimentados por endpoint de resumo. Parte B: tabela `census_responses` (migration 057, uma linha por membro), endpoints de autosserviço com consentimento versionado, agregados públicos com supressão e supressão complementar, sync `static/census/index.json` e página pública `/censo`.

**Tech Stack:** NestJS 11, TypeORM, PostgreSQL 18, Jest; Astro 7, React 19, MUI v9, Vitest; scripts Node `.mjs`; GitHub Actions.

**Spec:** `docs/superpowers/specs/2026-11-30-member-journeys-census-design.md`

## Global Constraints

- **Ratificação antes de código:** produto (catálogo 2.5 da spec), privacidade/DPO (taxonomia, consentimento, supressão) e diretoria precisam aprovar; o status deste plano é proposta.
- **Fluxo de release (AGENTS.md):** branch `feat/member-journeys-census` a partir de `develop` → PR para `develop` → homologação no branch deployment do Pages → promoção de `develop` para `main` somente após homologação e autorização; nenhum merge/deploy sem autorização.
- Nenhuma role nova, nenhuma expansão de privilégio; `event_host` legado e `voluntario` não ganham tipos próprios.
- Resolução de pendência usa somente transições já existentes; a agregação não cria endpoints de resolução.
- Paginação no padrão `{data,total,page,totalPages,limit}` (default 50, cap 100); zero real somente com todas as fontes `ok`.
- Censo: sem endpoint público de resposta crua, sem cross-tabs, sem texto livre, sem filtros no agregado público; célula < 10 suprimida com supressão complementar; `respondents`/`activeMembers` só publicados quando ≥ 10.
- Audit do censo sem valores de resposta (`details` apenas `{ consentVersion }` no save, `{}` no delete).
- Migration **057** (`1796100000000-Migration057_CensusResponses.ts`), após a 056; nenhuma outra migration na release.
- Proxy: **nenhum prefixo novo** em `frontend/src/lib/api-proxy-paths.ts` — `/censo` lê o snapshot em build-time, o formulário do membro usa o prefixo `/members/` já existente e o sync consome a API diretamente; teste garante `/census/public` e `/census/index.json` fora do proxy (asset estático), sem exclusão explícita por não haver regra ampla que os case.
- Testes, seeds, screenshots e fixtures exclusivamente sintéticos (`.test`, nomes fictícios); nenhuma resposta real de membro.
- Frontend/backend em **1.21.0** com lockfiles; entrada no `CHANGELOG.md`; `docs/plans/README.md` e `AGENTS.md` só são atualizados na ratificação (fora dos commits deste plano).
- Gates por camada: `cd backend && npm run build && npx jest --silent`; `make astro-verify`; `make astro-verify-tenants`; `npm run test:scripts`.

## Review Focus

1. **Escopo por papel na agregação** — um provider que vaze fila fora do escopo (ex.: `finance-analyzer` recebendo `finance.transfers_to_approve`, organizer vendo rascunho sem ownership) é o pior defeito da Parte A; testes de autorização na Task 3 e gate humano G1.
2. **Parcial vs zero real** — provider em falha não pode renderizar “tudo em dia”; asserções de `partial`/`sources` nas Tasks 1–4.
3. **Supressão e derivação** — célula única suprimida permite subtração pelo `answered`; supressão complementar e forma fixa do contrato na Task 7, com gate humano G2.
4. **Consentimento** — PUT sem `consent: true` literal não grava; edição preserva `consentedAt` original; testes na Task 6.
5. **PII em filas agregadoras** — itens de fila carregam somente contagem + link; revisar `title`/`description` de cada provider nas Tasks 1–3.
6. **Colisão proxy/estático** — a allow-list não pode ganhar `/census/`: a asserção na Task 8 garante que nenhum prefixo novo é introduzido e que `/census/index.json` permanece asset estático.

## Mapa de arquivos

**Backend — Parte A (novos):**
- `backend/src/pending-actions/pending-actions.module.ts` — módulo e registro de providers.
- `backend/src/pending-actions/pending-actions.controller.ts` — `GET /members/me/pending-actions` e `GET /members/me/pending-actions/summary` (JWT).
- `backend/src/pending-actions/pending-actions.service.ts` — orquestra providers, dedup, ordenação, paginação, cache 30 s.
- `backend/src/pending-actions/pending-actions.types.ts` — `PendingActionItem`, `PendingActionProvider`, domínios/kinds/prioridades.
- `backend/src/pending-actions/dto/list-pending-actions.dto.ts` — `domain`, `kind`, `page`, `limit`.
- `backend/src/pending-actions/providers/{account,events,mentorship,hours,finance,events-staff,governance,university,projects}.provider.ts` — um arquivo por domínio.
- Specs `.spec.ts` ao lado de cada arquivo; integração PostgreSQL em `pending-actions.integration.spec.ts`.

**Backend — Parte A (modificados):** `backend/src/app.module.ts` (registro do módulo).

**Backend — Parte B (novos):**
- `backend/src/migrations/1796100000000-Migration057_CensusResponses.ts`.
- `backend/src/census/census.module.ts`, `census.controller.ts`, `census.service.ts`, `census-aggregates.service.ts`, `census.constants.ts`, `entities/census-response.entity.ts`, `dto/upsert-census-response.dto.ts`, `census-member-throttle.guard.ts`.
- Specs ao lado; `census.migration.spec.ts`; integração em `census.integration.spec.ts`.

**Backend — Parte B (modificados):** `backend/src/app.module.ts`; `backend/src/audit/entities/audit-log.entity.ts` (duas ações); `backend/src/audit/audit-category.ts` (categoria governance); `backend/src/privacy/privacy-export.service.ts` e `privacy-export.types.ts` (seção `census`).

**Frontend — Parte A (novos):** `frontend/src/lib/pending-actions.ts` (+ teste), `frontend/src/components/islands/member/pending/PendingActionsPanel.tsx` (+ teste).

**Frontend — Parte A (modificados):** `frontend/src/components/islands/member/dashboard/OverviewTab.tsx` (+ teste), `frontend/src/components/islands/AppNavIsland.tsx` (+ teste).

**Frontend — Parte B (novos):** `frontend/src/data/census.ts` (+ teste), `frontend/src/pages/censo.astro`, `frontend/src/components/islands/member/census/CensusFormTab.tsx` (+ teste).

**Frontend — Parte B (modificados):** `frontend/src/lib/member-navigation.ts` (+ teste), `frontend/src/components/islands/member/dashboard/MemberDashboardApp.tsx`, `frontend/src/lib/api-proxy-paths.test.ts` (somente asserções de não-proxy; fonte inalterada), `frontend/scripts/copy-snapshots.mjs`, `frontend/src/pages/sobre/privacidade.astro`.

**Raiz/CI (novos):** `scripts/sync-census.mjs` (+ `sync-census.test.mjs`), `.github/workflows/sync-census.yml`.

**Raiz (modificados):** `package.json` (`sync:census`), `Makefile` (`sync-census`), `docs/modules/privacy/treatments.md`, `CHANGELOG.md`, `frontend/package.json` + lockfile, `backend/package.json` + lockfile.

---

### Task 1: Backend — esqueleto pending-actions + providers account/events + endpoint de lista

**Files:**
- Create: `backend/src/pending-actions/pending-actions.module.ts`, `pending-actions.controller.ts`, `pending-actions.service.ts`, `pending-actions.types.ts`, `dto/list-pending-actions.dto.ts`, `providers/account.provider.ts`, `providers/events.provider.ts` e specs.
- Modify: `backend/src/app.module.ts`.

**Interfaces:**
- Produces: `PendingActionProvider { key: string; collect(user: JwtPayload): Promise<PendingActionItem[]> }`; `PendingActionItem` conforme spec 2.4; `GET /members/me/pending-actions` com envelope completo (`data,total,page,totalPages,limit,summary,sources,partial,generatedAt`).
- Consumes: `JwtAuthGuard`; repositories `Member`, `AccountDeletionRequest`, `EventRegistration`/`ManagedEvent` via TypeORM; regra de `certificateAvailability` espelhada no backend (status `pending_match` ⇒ `events.certificate_pending_account`; `confirmed` + `certificateGrantedAt` ⇒ `events.certificate_available`).

- [ ] **Step 1: Write failing tests**

`pending-actions.service.spec.ts`: envelope pagina (`page/limit/totalPages`), ordena por `priority → expiresAt (null por último) → createdAt desc`, rejeita `key` duplicada, filtra por `domain`/`kind`, e `partial: true` quando um provider rejeita (fonte `unavailable`, itens das demais preservados). `account.provider.spec.ts`: emite `account.profile_incomplete` somente com bio vazia **e** linkedin nulo; emite `account.deletion_request_pending` somente com solicitação `pending` do próprio membro. `events.provider.spec.ts`: emite `events.upcoming_checkin` somente para `confirmed` sem check-in com `startAt` em ≤ 72 h (e exclui expirado), `events.certificate_pending_account` para `pending_match`, `events.certificate_available` para concessão presente, `events.registration_waitlist` para `waitlist`. Controller spec: 401 sem JWT; membro comum não recebe tipos de fila admin.

- [ ] **Step 2: Run tests to verify they fail**

Run: `cd backend && npx jest --runInBand src/pending-actions`
Expected: FAIL — módulo inexistente.

- [ ] **Step 3: Implement module, providers and endpoint**

Tipos e envelope conforme spec 2.4; `Promise.allSettled` com isolamento por provider; dedup por `key`; ordenação fixa; cache em memória por `memberId` (TTL 30 s) aplicado antes dos providers; providers `account` e `events` com as consultas exatas da spec 2.5; textos pt-BR sem PII de terceiros; registro no `AppModule`.

- [ ] **Step 4: Run tests to verify they pass**

Run: `cd backend && npx jest --runInBand src/pending-actions`
Expected: todos PASS.

- [ ] **Step 5: Commit**

```bash
git add backend/src/pending-actions backend/src/app.module.ts
git commit -m "feat(pending-actions): agrega pendências de conta e eventos do membro"
```

### Task 2: Backend — providers mentorship, hours e finance

**Files:**
- Create: `backend/src/pending-actions/providers/{mentorship,hours,finance}.provider.ts` e specs.
- Modify: `backend/src/pending-actions/pending-actions.module.ts` (registro), `pending-actions.service.ts` (ordem dos providers).

**Interfaces:**
- Consumes: `MentorshipSession` (`requested/confirmed/completed`), `MentorAvailability`, perfil de mentor (`GET /mentorship/profile` via service), `HourEntry` (`pending`), `ReimbursementRequest` (`pending`), `AccountTransferRequest` (`pending`), `Expense` (`PENDING/APPROVED`); `DesignationsService.hasDesignation` para `mentor @ program(mentoria)`/`mentor @ extension_project`.
- Produces: tipos `mentorship.*`, `hours.*`, `finance.*` da spec 2.5 com escopo exato (mentorando vs mentor; filas por role).

- [ ] **Step 1: Write failing tests**

`mentorship.provider.spec.ts`: mentor com designation ativa recebe `session_to_confirm` (requested, `expiresAt = scheduledAt`), `session_to_close` (confirmed no passado), `availability_missing` (sem regras) e `profile_incomplete`; mentorando recebe `session_requested_waiting` (info) e `session_to_rate` (completed sem rating); membro sem designation mentor não recebe tipos de mentor. `hours.provider.spec.ts`: próprias entradas `pending` ⇒ `hours.own_pending` (info); admin/`finance-analyzer` recebem `hours.review_pending` agregador com contagem; membro comum não recebe o agregador. `finance.provider.spec.ts`: reembolso próprio pendente ⇒ info; admin/`finance-analyzer` recebem `finance.reimbursements_to_review`; `finance.transfers_to_approve` e `finance.expenses_to_review` **somente admin** (asserção negativa para `finance-analyzer`).

- [ ] **Step 2: Run tests to verify they fail**

Run: `cd backend && npx jest --runInBand src/pending-actions`
Expected: FAIL — providers inexistentes.

- [ ] **Step 3: Implement providers**

Consultas com `count` para filas agregadoras (um item por fila, sem dados de terceiros); `href` conforme tabela 2.6 da spec; prioridades da spec 2.5.

- [ ] **Step 4: Run tests to verify they pass**

Run: `cd backend && npx jest --runInBand src/pending-actions`
Expected: todos PASS.

- [ ] **Step 5: Commit**

```bash
git add backend/src/pending-actions
git commit -m "feat(pending-actions): agrega mentoria, horas e financeiro por papel"
```

### Task 3: Backend — providers events-staff, governance, university, projects + summary + integração PostgreSQL + gate G1

**Files:**
- Create: `backend/src/pending-actions/providers/{events-staff,governance,university,projects}.provider.ts`, `pending-actions.integration.spec.ts` e specs.
- Modify: `backend/src/pending-actions/pending-actions.module.ts`, `pending-actions.controller.ts` (`GET /members/me/pending-actions/summary`).

**Interfaces:**
- Consumes: `EventStaff`/`getCheckinScope` (reuso da regra de escopo de `EventsService`), `ManagedEvent` draft + ownership (`DesignationsService`/`event_organizer_ownerships`), `EventOrder` `paid` com `EventRegistration` `cancelled`, `AccountDeletionRequest`, `MemberDesignation` (`pending`; `ambassador @ ies`), `Community.sealStatus='applied'`, `ProjectParticipant` + `ExtensionProject` `finished` + `ProjectCertificate`.
- Produces: tipos `events_staff.checkin_today`, `events_admin.draft_events`, `events_admin.refund_review`, `governance.*`, `university.*`, `projects.certificate_available`; endpoint de summary `{ actionable, informational, byDomain, partial, sources, generatedAt }`.

- [ ] **Step 1: Write failing tests**

Unitários por provider com asserções de escopo: organizer sem ownership não recebe `events_admin.draft_events` do evento alheio; `event_finance` recebe `refund_review`, `event_checker` não; gestor universitário (designation) e admin recebem `university.ambassador_applications`, membro comum não; admin recebe filas de governança; participante de extensão `finished` sem certificado recebe `projects.certificate_available`. Summary spec: contagens batem com a lista completa (não com a página). Integração PostgreSQL (`TEST_POSTGRES_URL`, schema por teste, padrão `members.concurrency.integration.spec.ts`): com dados sintéticos, organizer com e sem designation `organizer @ event` produz listas distintas; duas leituras dentro do TTL usam cache (spy no provider).

- [ ] **Step 2: Run tests to verify they fail**

Run: `cd backend && npx jest --runInBand src/pending-actions`
Expected: FAIL — providers/endpoint inexistentes.

- [ ] **Step 3: Implement providers and summary**

Reusar a lógica de `getCheckinScope` (extrair função compartilhada sem alterar o contrato atual); filas agregadoras com `count`; summary calculado sobre o conjunto completo filtrado.

- [ ] **Step 4: Run tests incl. disposable PostgreSQL**

Run: `cd backend && TEST_POSTGRES_URL=<url-do-postgres-descartavel-local> npx jest --runInBand src/pending-actions`
Expected: todos PASS (unit + integração). Sem `TEST_POSTGRES_URL`, a suíte de integração é pulada — registrar a execução com banco real no PR.

- [ ] **Step 5: Gate G1 — revisão humana de autorização**

Revisor confere provider a provider contra ROLES.md e os controllers de origem (checklist na descrição do PR). Correções voltam ao Step 1.

- [ ] **Step 6: Commit**

```bash
git add backend/src/pending-actions
git commit -m "feat(pending-actions): agrega filas por papel com resumo e escopo verificado"
```

### Task 4: Frontend — lib + painel Próximos passos no Início do membro

**Files:**
- Create: `frontend/src/lib/pending-actions.ts` (+ `pending-actions.test.ts`), `frontend/src/components/islands/member/pending/PendingActionsPanel.tsx` (+ `PendingActionsPanel.test.tsx`).
- Modify: `frontend/src/components/islands/member/dashboard/OverviewTab.tsx` (+ `OverviewTab.test.tsx`), `MemberDashboardApp.tsx` (passar `authFetch` e refresh).

**Interfaces:**
- Produces: `fetchPendingActions(authFetch, { domain?, kind?, page? })` e `fetchPendingActionsSummary(authFetch)` tipados; `<PendingActionsPanel />` com chips de domínio (FilterChipGroup), estados loading/erro/parcial/zero-real, lista com `href` por item e botão “ver todas” paginado.
- Consumes: endpoints da Task 3; `FilterChipGroup`; padrão de foco/visibilidade do `useAuth`.

- [ ] **Step 1: Write failing tests**

`pending-actions.test.ts`: monta query string, trata envelope e erro. `PendingActionsPanel.test.tsx`: renderiza itens com link correto; `partial: true` mostra `Alert` de fontes indisponíveis e **não** mostra estado “tudo em dia”; zero real (todas fontes `ok`, `total=0`) mostra empty state; filtro por domínio refaz fetch; após ação resolvida (callback `onResolved`), refaz fetch da lista e do summary; polling usa `setInterval` somente com `document.visibilityState === 'visible'` (fake timers + evento `visibilitychange`). `OverviewTab.test.tsx`: painel aparece acima dos cards atuais.

- [ ] **Step 2: Run tests to verify they fail**

Run: `cd frontend && npx vitest run src/lib/pending-actions.test.ts src/components/islands/member/pending src/components/islands/member/dashboard/OverviewTab.test.tsx`
Expected: FAIL — módulos inexistentes.

- [ ] **Step 3: Implement lib and panel**

Textos pt-BR; `aria-live` discreto na lista; badge de prioridade sem depender só de cor; nenhuma chamada N+1 (somente os dois endpoints).

- [ ] **Step 4: Run tests to verify they pass**

Run: `cd frontend && npx vitest run src/lib/pending-actions.test.ts src/components/islands/member/pending src/components/islands/member/dashboard`
Expected: todos PASS.

- [ ] **Step 5: Commit**

```bash
git add frontend/src/lib/pending-actions.ts frontend/src/lib/pending-actions.test.ts frontend/src/components/islands/member
git commit -m "feat(membro): painel de próximos passos com pendências agregadas"
```

### Task 5: Frontend — badges de pendências na sidebar

**Files:**
- Modify: `frontend/src/components/islands/AppNavIsland.tsx` (+ `AppNavIsland.test.tsx`).

**Interfaces:**
- Consumes: `GET /members/me/pending-actions/summary`; mapa `byDomain` → itens de navegação (`/membro` recebe total geral; `/admin/horas`, `/admin/reembolsos`, `/admin/universitario`, `/admin/comunidades`, `/admin/eventos` recebem seus domínios).
- Produces: badge numérico por item, omitido quando `0`, quando `partial` sem dados do domínio, ou quando o item não é visível para as roles do usuário.

- [ ] **Step 1: Write failing tests**

`AppNavIsland.test.tsx`: com summary `{ byDomain: { hours: 3, governance: 1 } }`, item “Horas” exibe badge 3 e “Painel e pendências” exibe o total; usuário sem role admin não renderiza itens admin nem badges; `total=0` omite badges; fetch de summary ocorre uma vez por montagem + em `focus`/`visibilitychange` visível, nunca em intervalo com aba oculta.

- [ ] **Step 2: Run tests to verify they fail**

Run: `cd frontend && npx vitest run src/components/islands/AppNavIsland.test.tsx`
Expected: FAIL — badges inexistentes.

- [ ] **Step 3: Implement badges**

Chip MUI `size="small"` com `aria-label` (“3 pendências em Horas”); sem mudança de layout dos grupos; falha do summary não quebra a navegação (badges simplesmente omitem).

- [ ] **Step 4: Run tests to verify they pass**

Run: `cd frontend && npx vitest run src/components/islands/AppNavIsland.test.tsx`
Expected: todos PASS.

- [ ] **Step 5: Commit**

```bash
git add frontend/src/components/islands/AppNavIsland.tsx frontend/src/components/islands/AppNavIsland.test.tsx
git commit -m "feat(nav): badges de pendências por papel na sidebar"
```

### Task 6: Backend — censo: migration 057, autosserviço, audit e exportação

**Files:**
- Create: `backend/src/migrations/1796100000000-Migration057_CensusResponses.ts`, `backend/src/census/{census.module.ts,census.controller.ts,census.service.ts,census.constants.ts,census-member-throttle.guard.ts}`, `entities/census-response.entity.ts`, `dto/upsert-census-response.dto.ts`, specs e `census.migration.spec.ts`.
- Modify: `backend/src/app.module.ts`, `backend/src/audit/entities/audit-log.entity.ts`, `backend/src/audit/audit-category.ts`, `backend/src/privacy/privacy-export.service.ts`, `privacy-export.types.ts` e specs.
- Test: `backend/src/pending-actions/providers/account.provider.spec.ts` — provar que ausência de resposta ao Censo não gera pendência; nenhum provider consulta `census_responses` para cobrança.

**Interfaces:**
- Produces: `CENSUS_EMPLOYMENT_STATUSES`, `CENSUS_INCOME_RANGES`, `CENSUS_SEX_VALUES`, `CENSUS_GENDER_IDENTITIES` (fonte única); `GET/PUT/DELETE /members/me/census-response`; `AuditAction.CENSUS_RESPONSE_SAVED`/`CENSUS_RESPONSE_DELETED` (governance); seção `census` na exportação.
- Consumes: padrão do `privacy.controller.ts` (rotas completas), `MemberExportThrottleGuard` (modelo do throttle 10/hora por membro), `AuditService`.

- [ ] **Step 1: Write failing tests**

`census.migration.spec.ts`: up cria tabela com unique em `memberId` e CHECKs dos quatro enums; down remove **somente no banco descartável do teste**. `census.service.spec.ts`: PUT sem `consent: true` ⇒ 400; PUT sem nenhum campo respondido ⇒ 400; enum inválido ⇒ 400; primeiro PUT grava `consentedAt`/`consentVersion`; segundo PUT atualiza campos **preservando** `consentedAt`; GET retorna a própria resposta ou `null`; DELETE remove e é idempotente; audit do save tem `details` exatamente `{ consentVersion }` e o delete `{}` (asserção de ausência de valores). Controller spec: 401 sem JWT; throttle 11ª requisição/hora ⇒ 429. `privacy-export.service.spec.ts`: exportação inclui `census` com a própria resposta e consta em `coverage`. `account.provider.spec.ts`: membro sem resposta ao Censo não recebe nenhuma pendência relacionada, com ou sem resposta.

- [ ] **Step 2: Run tests to verify they fail**

Run: `cd backend && npx jest --runInBand src/census src/privacy`
Expected: FAIL — módulo inexistente.

- [ ] **Step 3: Implement migration, module and export section**

Migration no padrão SQL explícito da 056; upsert por `memberId`; validação de enums via constantes; throttle por `req.user.sub`; registro das ações de audit na categoria governance.

- [ ] **Step 4: Run tests incl. disposable PostgreSQL**

Run: `cd backend && TEST_POSTGRES_URL=<url-do-postgres-descartavel-local> npx jest --runInBand src/census src/privacy`
Expected: todos PASS, incluindo integração: dois PUTs concorrentes do mesmo membro ⇒ uma única linha (unique + tratamento de `23505` como no fluxo de exclusão); migration up/down/up em banco descartável.

- [ ] **Step 5: Commit**

```bash
git add backend/src/census backend/src/migrations/1796100000000-Migration057_CensusResponses.ts backend/src/app.module.ts backend/src/audit backend/src/privacy backend/src/pending-actions
git commit -m "feat(census): autosserviço de resposta do censo com consentimento e audit sem valores"
```

### Task 7: Backend — agregados públicos com supressão + gate G2

**Files:**
- Create: `backend/src/census/census-aggregates.service.ts` (+ spec), rota `GET /census/public` no `census.controller.ts`.

**Interfaces:**
- Produces: payload da spec 3.6 (`generatedAt, available, respondents, activeMembers, dimensions`); função pura `suppressDimension(counts: Record<string, number>, answered: number)` exportada para teste.
- Consumes: `census_responses` ⋈ `members` (`isActive = true`).

- [ ] **Step 1: Write failing tests**

`census-aggregates.service.spec.ts` (dados 100% sintéticos): `respondents < 10` ⇒ `{ available: false }` sem números; dimensão com `answered < 10` omitida; célula com 9 ⇒ `suppressed` e `count: null`; **exatamente uma** célula suprimida ⇒ a menor visível também é suprimida (complementar); duas+ suprimidas ⇒ demais preservadas; percentuais não existem no payload; shape não aceita query params (controller ignora/rejeita). Integração PostgreSQL: agregado sobre massa sintética confere contagens e exclusão de membros inativos.

- [ ] **Step 2: Run tests to verify they fail**

Run: `cd backend && npx jest --runInBand src/census`
Expected: FAIL — agregados inexistentes.

- [ ] **Step 3: Implement aggregates and public route**

Função pura + service; `Cache-Control: public, max-age=60`; nenhum parâmetro de filtro; nenhum endpoint adicional.

- [ ] **Step 4: Run tests**

Run: `cd backend && TEST_POSTGRES_URL=<url-do-postgres-descartavel-local> npx jest --runInBand src/census`
Expected: todos PASS.

- [ ] **Step 5: Gate G2 — revisão de privacidade/supressão**

Canal de privacidade/DPO e diretoria revisam: taxonomia final, texto de consentimento `v1`, algoritmo de supressão (incl. complementar), shape público e redação da página. Sem aprovação registrada, a Parte B não avança para as Tasks 8–10.

- [ ] **Step 6: Commit**

```bash
git add backend/src/census
git commit -m "feat(census): agregados públicos com supressão estatística"
```

### Task 8: Sync, loader e página pública /censo

**Files:**
- Create: `scripts/sync-census.mjs` (+ `sync-census.test.mjs`), `.github/workflows/sync-census.yml`, `frontend/src/data/census.ts` (+ teste), `frontend/src/pages/censo.astro`.
- Modify: `package.json` (`sync:census`), `Makefile` (`sync-census`), `frontend/scripts/copy-snapshots.mjs`, `frontend/src/lib/api-proxy-paths.test.ts` (somente asserções de não-proxy; `api-proxy-paths.ts` permanece inalterado).

**Interfaces:**
- Produces: `npm run sync:census` gravando `static/census/index.json` (tmp + rename, `generatedAt` estável quando nada muda); loader `loadCensusIndex()` com fallback vazio; página `/censo`.
- Consumes: `GET /census/public`; padrões de `sync-mentors.mjs`, `data/universities.ts` e `sync-mentors.yml`.

- [ ] **Step 1: Write failing tests**

`sync-census.test.mjs`: valida shape (rejeita campo desconhecido e célula não suprimida com `count < 10`), preserva `generatedAt` anterior quando conteúdo idêntico, grava atomicamente. `api-proxy-paths.test.ts` (regressão, sem alterar a fonte): `/census/public` **não** é proxy (nenhum prefixo novo na allow-list) e `/census/index.json` **não** é proxy (asset estático; nenhuma regra existente o casa, logo nenhuma exclusão explícita é necessária). `data/census.test.ts`: snapshot válido carrega; payload com campo fora da forma cai no fallback vazio; `available: false` não renderiza números.

- [ ] **Step 2: Run tests to verify they fail**

Run: `npm run test:scripts && cd frontend && npx vitest run src/lib/api-proxy-paths.test.ts src/data/census.test.ts`
Expected: FAIL em `sync-census`/`data/census` — script e loader inexistentes. As asserções de não-proxy já passam (a fonte não muda) e ficam como regressão travando a decisão.

- [ ] **Step 3: Implement sync, loader and page**

Página estática com PublicLayout: propósito, taxonomia explicada, método (opcionalidade, consentimento, supressão), `generatedAt` como data do conteúdo, barras CSS com células suprimidas rotuladas, CTA para `/membro?section=account&tab=census`; estados vazio/erro sem números inventados; workflow diário + dispatch no padrão `sync-mentors.yml`.

- [ ] **Step 4: Run tests**

Run: `npm run test:scripts && cd frontend && npx vitest run src/lib/api-proxy-paths.test.ts src/data/census.test.ts`
Expected: todos PASS.

- [ ] **Step 5: Commit**

```bash
git add scripts/sync-census.mjs scripts/sync-census.test.mjs .github/workflows/sync-census.yml package.json Makefile frontend/scripts/copy-snapshots.mjs frontend/src/lib/api-proxy-paths.test.ts frontend/src/data/census.ts frontend/src/data/census.test.ts frontend/src/pages/censo.astro
git commit -m "feat(census): snapshot estático e página pública /censo"
```

### Task 9: Frontend — formulário do censo na Conta e privacidade

**Files:**
- Create: `frontend/src/components/islands/member/census/CensusFormTab.tsx` (+ teste), `frontend/src/lib/census-options.ts` (enums + labels pt-BR).
- Modify: `frontend/src/lib/member-navigation.ts` (+ teste: `ACCOUNT_TABS` ganha `census`), `frontend/src/components/islands/member/dashboard/MemberDashboardApp.tsx` (render da aba), `frontend/src/components/islands/member/privacy/MyDataTab.tsx` (link de descoberta).

**Interfaces:**
- Consumes: `GET/PUT/DELETE /members/me/census-response`; `ModalConfirm`; constantes de enum espelhadas em `frontend/src/lib/census-options.ts` (labels pt-BR por valor).
- Produces: aba Censo em `/membro?section=account&tab=census` com consent obrigatório, quatro selects com “Não informado”, salvar/editar/apagar.

- [ ] **Step 1: Write failing tests**

`member-navigation.test.ts`: `section=account&tab=census` resolve e serializa. `CensusFormTab.test.tsx`: salvar desabilitado sem consent; consent marcado + um campo ⇒ PUT com `consent: true`; resposta existente pré-preenche e permite editar (PUT) e apagar (DELETE após `ModalConfirm`); erro de API não limpa o formulário; textos afirmam opcionalidade e ausência de efeito em acesso/roles; nenhum texto livre renderizado.

- [ ] **Step 2: Run tests to verify they fail**

Run: `cd frontend && npx vitest run src/lib/member-navigation.test.ts src/components/islands/member/census`
Expected: FAIL — aba inexistente.

- [ ] **Step 3: Implement form and navigation**

Selects MUI com labels da taxonomia ratificada no G2; foco movido para o título da aba ao abrir; `Alert` de sucesso/erro; link para `/censo` e para a Política.

- [ ] **Step 4: Run tests**

Run: `cd frontend && npx vitest run src/lib/member-navigation.test.ts src/components/islands/member`
Expected: todos PASS.

- [ ] **Step 5: Commit**

```bash
git add frontend/src/components/islands/member frontend/src/lib/member-navigation.ts frontend/src/lib/member-navigation.test.ts frontend/src/lib/census-options.ts
git commit -m "feat(census): formulário opcional do censo na conta do membro"
```

### Task 10: Documentação de privacidade, release 1.21.0, gates completos e verificação real

**Files:**
- Modify: `docs/modules/privacy/treatments.md`, `frontend/src/pages/sobre/privacidade.astro`, `CHANGELOG.md`, `frontend/package.json` + `frontend/package-lock.json`, `backend/package.json` + `backend/package-lock.json`.

**Interfaces:**
- Consumes: Tasks 1–9 concluídas e gates G1/G2 aprovados.

- [ ] **Step 1: Update privacy docs and release metadata**

`treatments.md`: linha “Membro (Censo)” (dados, finalidade, acesso, retenção). `privacidade.astro`: seção do censo com o mesmo vocabulário do formulário. Versões 1.21.0 nos dois pacotes e lockfiles; entrada no `CHANGELOG.md` cobrindo Partes A e B, migration 057, novo sync/workflow e rollout (backend/migration → validação sintética → dispatch do sync → frontend).

- [ ] **Step 2: Run all gates**

Run: `npm run test:scripts && cd backend && npm run build && npx jest --silent`
Run: `cd .. && make astro-verify && make astro-verify-tenants`
Expected: todos exit 0; limpar artefatos gerados (`git status` sem arquivos temporários).

- [ ] **Step 3: Verify with real disposable PostgreSQL**

Com `TEST_POSTGRES_URL` em banco descartável: suítes de integração de `pending-actions` e `census` verdes; migration 057 up/down/up; cenário sintético ponta a ponta via API (membro cria/edita/apaga resposta; agregado público suprime < 10; fila de pendências respeita escopo).

- [ ] **Step 4: Verify in synthetic browser**

Chrome DevTools MCP contra build local com dados sintéticos: `/membro` (Próximos passos, parcial vs zero, badges), `/membro?section=account&tab=census` (consent/salvar/editar/apagar), `/censo` (agregados, supressão rotulada, data do conteúdo), `/admin/horas` resolvendo uma pendência sintética e o painel refletindo após foco; desktop/mobile e claro/escuro; nenhuma conta ou resposta real.

- [ ] **Step 5: Gate G3 — independent review, PR para develop e homologação**

Revisão independente do range completo (autorização, privacidade, supressão, PII); correção de Critical/Important. Fluxo do AGENTS.md: PR da branch `feat/member-journeys-census` para `develop`; homologação no branch deployment do Pages; somente após homologação e autorização explícita, promoção de `develop` para `main`. Sem merge, deploy ou promoção sem autorização; os gates de privacidade/jurídico (G2) e de diretoria continuam obrigatórios antes de `main`; atualização de `docs/plans/README.md`, `AGENTS.md` e ADR 020 ocorre na ratificação, fora deste plano.

- [ ] **Step 6: Commit**

```bash
git add docs/modules/privacy/treatments.md frontend/src/pages/sobre/privacidade.astro CHANGELOG.md frontend/package.json frontend/package-lock.json backend/package.json backend/package-lock.json
git commit -m "feat(release): prepara pendências por papel e censo 1.21.0"
```