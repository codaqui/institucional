<!-- AGENT-INDEX
purpose: Plano TDD de implementação da issue #691 — vínculo de atividades internas e externas das comunidades ao Codaqui Universitário.
audience: Engenheiros, agentes de IA executores/revisores e mantenedores.
status: Pronto para revisão e escolha do método de execução.
sections:
  - Global Constraints
  - Review Focus
  - Task 1: Entidade UniversityActivityLink, auditoria e Migration 063
  - Task 2: Backend CRUD, GET /universities/activity-options, permissões e auditoria
  - Task 3: Projeção pública enriquecida e deduplicação de fallback
  - Task 4: Sync de snapshot e leitor frontend/src/data/universities.ts
  - Task 5: Frontend — Admin e página pública /universitario
  - Task 6: E2E PostgreSQL real, ADR 015 e verificação final
related-docs:
  - ../specs/2026-12-21-universities-community-activities-design.md — spec aprovada
  - ../../adrs/015-codaqui-universitario.md — ADR do programa
  - ../../adrs/007-community-registry.md — registro de comunidades
agent-protocol:
  - Não executar antes da confirmação do plano e escolha do método de execução.
  - Seguir cada task em ciclo RED → GREEN → commit; nunca commitar snapshots untracked em frontend/public/.
-->

# Vínculo de atividades das comunidades ao Codaqui Universitário Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Permitir vincular atividades internas (`managed_events`) e externas (`static/events/index.json`) das comunidades ativas às IES no Codaqui Universitário, sem duplicar eventos, inscrições, certificados ou horas, e exibindo claramente quem realizou cada atividade em `/universitario`.

**Architecture:** Adicionar apenas a tabela de relação `university_activity_links` (Migration 063, com backfill idempotente de `managed_events.institutionId`), expor endpoints autenticados para curadoria central (`admin` e `manager @ program('universitario')`) incluindo `GET /universities/activity-options`, enriquecer `GET /universities/public` com `activityLinks` e fallback deduplicado, cruzar links externos com `static/events/index.json` em `scripts/sync-universities.mjs` consolidando múltiplas relações num único card (`relations[]`), e atualizar `/admin/universitario` e `/universitario`.

**Tech Stack:** NestJS 11, TypeORM, PostgreSQL 18 (Podman), class-validator, Node 24 (`node:test`), Astro 7, React 19, MUI v9, Tailwind v4, Jest, Vitest.

**Spec:** `docs/superpowers/specs/2026-12-21-universities-community-activities-design.md`

## Global Constraints

- Node 24+, zero dependências npm novas.
- Migration **063** (`backend/src/migrations/1796700000000-Migration063_UniversityActivityLinks.ts`), reversível (`down()` remove apenas `university_activity_links`), sem tocar em `managed_events.institutionId`, inscrições, certificados ou `hour_ledger`.
- Compatibilidade retroativa em `GET /universities/public` e `static/universities/index.json` (preservar `cities`, `institutions` e `events`; adicionar `activityLinks` e `activities`).
- Zero campos privados (`applications`, `applicationNotes`, `contactEmail`, `createdById`, `registeredById`) e zero eventos `draft`/`canceled` nas projeções e snapshots públicos.
- Frontend em MUI v9 (`slotProps`, `sx`, `Grid` com `size`), zero hex solto (usar `tokens.css` / tema MUI), acessibilidade (headings, labels nativos, foco, `aria-label`), renderização inicial útil mesmo sem JS, e vocabulário do repositório (“participantes”, “programa”, “encontros”, “Associação”).
- Proxy `frontend/src/lib/api-proxy-paths.ts` já libera `/universities/` e preserva `/universities/index.json` como exceção estática (nenhuma rota de API sob `/admin/`).
- Ordem de rollout: **backend/migration → `sync:universities` → frontend**.
- Nunca incluir diretórios untracked gerados em `frontend/public/{announcements,assemblies,badges,c4p,mentors,projects,universities}/` em commits.

## Review Focus

1. `managed_events."createdByMemberId"` legado com string não-UUID ou ID órfão durante o backfill da Migration 063 → converte para `NULL` sem abortar a migration (testado em Task 1 e Task 6).
2. `manager @ program('universitario')` não-admin operando `/admin/universitario` → carrega comunidades com UUID e eventos internos via `GET /universities/activity-options`, sem receber `403` em `GET /events` nem slug-vs-UUID de `GET /communities/public` (testado em Task 2, Task 5 e Task 6).
3. Múltiplos vínculos explícitos para o mesmo `(institutionId, sourceKey, eventId)` com `relationType` diferentes → consolidados em **um único card** (`relations[]`) em `activities`, com desempate determinístico (`createdAt ASC, id ASC`) no array legado `events` (testado em Task 3, Task 4 e Task 5).
4. Comunidade suspensa/saída após o vínculo → vínculo omitido de `activityLinks` público; se for o único vínculo de um `managed_event` ainda com `institutionId` ativo, o fallback mantém o evento visível como “Associação Codaqui” (`community: null`) (testado em Task 3).
5. Evento externo ausente em `static/events/index.json` ou com `status === 'canceled'` → `sync:universities` emite `console.warn` (para ausente) e omite o item sem quebrar o sync ou o build (testado em Task 4).

---

### Task 1: Entidade `UniversityActivityLink`, auditoria e Migration 063

**Files:**
- Create: `backend/src/universities/entities/university-activity-link.entity.ts`
- Create: `backend/src/migrations/1796700000000-Migration063_UniversityActivityLinks.ts`
- Create: `backend/src/universities/university-activity-links.migration.spec.ts`
- Modify: `backend/src/audit/entities/audit-log.entity.ts` (seção `// Codaqui Universitário`)
- Modify: `backend/src/audit/audit-category.ts`
- Modify: `backend/src/audit/audit-category.spec.ts`
- Modify: `backend/src/universities/universities.module.ts`

**Interfaces:**
- Produces:
  - `export type UniversityActivityRelationType = 'partner' | 'host' | 'sponsor'`
  - `export const UNIVERSITY_ACTIVITY_RELATION_TYPES: readonly UniversityActivityRelationType[]`
  - `export class UniversityActivityLink` (tabela `university_activity_links`: `id`, `institutionId`, `communityId: string | null`, `sourceKey`, `eventId`, `relationType`, `createdById: string | null`, `createdAt`, `updatedAt`)
  - `AuditAction.UNIVERSITY_ACTIVITY_LINK_CREATED = 'university.activity_link_created'`
  - `AuditAction.UNIVERSITY_ACTIVITY_LINK_REMOVED = 'university.activity_link_removed'` (ambas classificadas como `governance`)
  - `Migration063UniversityActivityLinks1796700000000`

- [ ] **Step 1: Write the failing tests**
  - Em `backend/src/universities/university-activity-links.migration.spec.ts`:
    - `up()` cria tabela `university_activity_links` com colunas `institutionId`, `communityId` (nullable), `sourceKey`, `eventId`, `relationType` (`CHECK ("relationType" IN ('partner', 'host', 'sponsor'))`), `createdById` (nullable, `ON DELETE SET NULL`), unique `UQ_university_activity_link` em `("institutionId", "sourceKey", "eventId", "relationType")`, índices em `"institutionId"`, `"communityId"` e `("sourceKey", "eventId")`.
    - `up()` executa backfill idempotente (`ON CONFLICT ("institutionId", "sourceKey", "eventId", "relationType") DO NOTHING`) resolvendo `'campostech' → 'campostechpg'`, mantendo `communityId` `NULL` para projetos sem comunidade e protegendo `createdById` com regex UUID + `EXISTS (SELECT 1 FROM "members" m WHERE m."id" = ...)`.
    - `down()` executa `DROP TABLE IF EXISTS "university_activity_links"` e não toca em `managed_events`, `entities` ou `communities`.
  - Em `backend/src/audit/audit-category.spec.ts`:
    - Incluir `UNIVERSITY_ACTIVITY_LINK_CREATED` e `UNIVERSITY_ACTIVITY_LINK_REMOVED` no `it.each` de `governance` e atualizar `expect(actions).toHaveLength(103)`.

- [ ] **Step 2: Run RED**
  - Run: `cd backend && npx jest src/universities/university-activity-links.migration.spec.ts src/audit/audit-category.spec.ts --runInBand`
  - Expected: FAIL (arquivos/enum ainda inexistentes e contagem `101 != 103`).

- [ ] **Step 3: Implement entity, audit actions, module registration, and Migration 063**
  - Criar `university-activity-link.entity.ts` espelhando as colunas e `@Index('UQ_university_activity_link', ['institutionId', 'sourceKey', 'eventId', 'relationType'], { unique: true })`.
  - Adicionar `UNIVERSITY_ACTIVITY_LINK_CREATED` e `UNIVERSITY_ACTIVITY_LINK_REMOVED` em `audit-log.entity.ts` e em `GOVERNANCE_ACTIONS` (`audit-category.ts`).
  - Criar `1796700000000-Migration063_UniversityActivityLinks.ts` com o DDL exato, FKs `ON DELETE RESTRICT` (`institutionId`, `communityId`) e `ON DELETE SET NULL` (`createdById`), backfill com `CASE WHEN e."communityProjectKey" = 'campostech' THEN 'campostechpg' ELSE e."communityProjectKey" END` e guarda UUID para `createdByMemberId`:
    ```sql
    CASE
      WHEN e."createdByMemberId" ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
        AND EXISTS (SELECT 1 FROM "members" m WHERE m."id" = e."createdByMemberId"::uuid)
      THEN e."createdByMemberId"::uuid
      ELSE NULL
    END
    ```
  - Registrar `UniversityActivityLink` e `Community` em `TypeOrmModule.forFeature([...])` em `universities.module.ts`.

- [ ] **Step 4: Run GREEN**
  - Run: `cd backend && npx jest src/universities/university-activity-links.migration.spec.ts src/audit/audit-category.spec.ts --runInBand && npm run build`
  - Expected: PASS e build limpo.

- [ ] **Step 5: Commit**
  ```bash
  git add backend/src/universities/entities/university-activity-link.entity.ts backend/src/migrations/1796700000000-Migration063_UniversityActivityLinks.ts backend/src/universities/university-activity-links.migration.spec.ts backend/src/audit/entities/audit-log.entity.ts backend/src/audit/audit-category.ts backend/src/audit/audit-category.spec.ts backend/src/universities/universities.module.ts
  git commit -m "feat(universitario): adiciona tabela e migration 063 de vínculos de atividades"
  ```

---

### Task 2: Backend CRUD, `GET /universities/activity-options`, permissões e auditoria

**Files:**
- Modify: `backend/src/universities/dto/university.dto.ts`
- Modify: `backend/src/universities/universities.service.ts`
- Modify: `backend/src/universities/universities.controller.ts`
- Test: `backend/src/universities/universities.service.spec.ts`
- Test: `backend/src/universities/universities.controller.spec.ts`

**Interfaces:**
- Consumes: `UniversityActivityLink`, `UNIVERSITY_ACTIVITY_RELATION_TYPES`, `Community`, `AuditAction.UNIVERSITY_ACTIVITY_LINK_CREATED`, `AuditAction.UNIVERSITY_ACTIVITY_LINK_REMOVED`.
- Produces:
  - `CreateUniversityActivityLinkDto`: `{ institutionId: string (UUID), communityId: string (UUID), sourceKey: string (/^[a-z0-9-]+:[a-z0-9-]+$/ <=120), eventId: string (trimmed 1..160), relationType: UniversityActivityRelationType }`
  - `ListUniversityActivityLinksQueryDto`: `{ page?: number = 1, limit?: number = 25 (max 100), institutionId?: string, communityId?: string, sourceKey?: string }`
  - `UniversitiesService.getActivityOptions(actor: JwtPayload)` → `{ communities: Array<{ id, slug, name, level }>, internalEvents: Array<{ id, slug, title, startAt, status, location, institutionId }> }`
  - `UniversitiesService.listActivityLinks(query: ListUniversityActivityLinksQueryDto, actor: JwtPayload)` → `{ data, total, page, totalPages, limit }`
  - `UniversitiesService.createActivityLink(dto: CreateUniversityActivityLinkDto, actor: JwtPayload)` → `UniversityActivityLink`
  - `UniversitiesService.removeActivityLink(id: string, actor: JwtPayload)` → `Promise<void>`
  - Rotas: `GET /universities/activity-options`, `GET /universities/activity-links`, `POST /universities/activity-links`, `DELETE /universities/activity-links/:id` (`@HttpCode(204)`), todas com `@UseGuards(JwtAuthGuard)`.

- [ ] **Step 1: Write the failing tests**
  - Atualizar o fixture de `UniversitiesService` em `universities.service.spec.ts` (adicionando `eventRepo`, `activityLinkRepo`, `communityRepo` no construtor de 9 argumentos).
  - Em `universities.service.spec.ts`:
    - `getActivityOptions`: permite `admin` e `manager`, rejeita membro comum (`403`), retorna somente comunidades `status: 'active'` com `id` (UUID), `slug`, `name`, `level` e eventos internos `draft`/`published`/`completed` (sem `canceled` e sem dados privados).
    - `listActivityLinks`: aplica filtros (`institutionId`, `communityId`, `sourceKey`), paginação (`skip`/`take`), enriquece IES/comunidade/evento interno em lote sem N+1 e exige gestor/admin (`403`).
    - `createActivityLink`: cria vínculo externo válido (`meetup:devparana`, `eventId: '226163759'`) e interno válido (`draft`/`published`/`completed`), grava auditoria `UNIVERSITY_ACTIVITY_LINK_CREATED`; rejeita `403` sem permissão, `404` para IES inativa/não-`instituicao_ensino` ou comunidade não-`active`, `400` para `internal:codaqui` com `eventId` não-UUID ou status `canceled`, `404` para evento interno inexistente, `409` em duplicidade (query prévia ou erro PG `23505`).
    - `removeActivityLink`: remove vínculo existente gravando auditoria `UNIVERSITY_ACTIVITY_LINK_REMOVED` com `before`; retorna `404` se inexistente e `403` sem permissão.
  - Em `universities.controller.spec.ts`:
    - Verifica delegação e metadata `[JwtAuthGuard]` nas 4 novas rotas e `@HttpCode(204)` em `removeActivityLink`.
    - Valida `CreateUniversityActivityLinkDto` (sourceKey válido/inválido, `eventId` vazio, `relationType` fora do enum, `communityId` não-UUID).

- [ ] **Step 2: Run RED**
  - Run: `cd backend && npx jest src/universities/universities.service.spec.ts src/universities/universities.controller.spec.ts --runInBand`
  - Expected: FAIL (DTOs, métodos e rotas ausentes).

- [ ] **Step 3: Implement DTOs, service methods, and controller routes**
  - Adicionar `CreateUniversityActivityLinkDto` e `ListUniversityActivityLinksQueryDto` em `university.dto.ts` (usando `@Type(() => Number)` para `page`/`limit`, `@IsIn(UNIVERSITY_ACTIVITY_RELATION_TYPES)` e `@Matches(/^[a-z0-9-]+:[a-z0-9-]+$/)`).
  - Injetar `@InjectRepository(UniversityActivityLink)` e `@InjectRepository(Community)` em `UniversitiesService` (no final do construtor para manter diffs mínimos).
  - Implementar `getActivityOptions`, `listActivityLinks`, `createActivityLink`, `removeActivityLink` reutilizando `assertUniversityManager` e `requireInstitution`; para `sourceKey === 'internal:codaqui'`, validar UUID (`^[0-9a-f]{8}-...$`), buscar em `eventRepo.findOneBy({ id })` (`404` se ausente) e rejeitar `status === ManagedEventStatus.CANCELED` (`400`).
  - Expor as 4 rotas em `universities.controller.ts` com `ParseUUIDPipe` em `:id`.

- [ ] **Step 4: Run GREEN**
  - Run: `cd backend && npx jest src/universities/universities.service.spec.ts src/universities/universities.controller.spec.ts --runInBand && npm run build`
  - Expected: PASS e build limpo.

- [ ] **Step 5: Commit**
  ```bash
  git add backend/src/universities/dto/university.dto.ts backend/src/universities/universities.service.ts backend/src/universities/universities.controller.ts backend/src/universities/universities.service.spec.ts backend/src/universities/universities.controller.spec.ts
  git commit -m "feat(universitario): adiciona CRUD e opções de vínculos de atividades"
  ```

---

### Task 3: Projeção pública enriquecida (`GET /universities/public`) e deduplicação

**Files:**
- Modify: `backend/src/universities/universities.service.ts` (`getSnapshot`)
- Test: `backend/src/universities/universities-public.spec.ts`

**Interfaces:**
- Consumes: `UniversityActivityLink`, `Community`, `ManagedEvent`.
- Produces (em `GET /universities/public`):
  - `events`: cada item mantém `{ id, slug, title, startAt, status, location, institutionId }` + `community: { slug: string; name: string } | null` + `relationType: UniversityActivityRelationType`
  - `activityLinks`: array de `{ id, institutionId, community: { slug: string; name: string } | null, sourceKey, eventId, relationType, ...(event?: { id, slug, title, startAt, status, location }) }` (sem `createdById`, `contactEmail`, `registeredById`, `applicationNotes`, `applications`).

- [ ] **Step 1: Write the failing tests**
  - Atualizar o fixture de `universities-public.spec.ts` para os 9 argumentos do construtor.
  - Cobrir todos os casos em `universities-public.spec.ts`:
    - Vínculo interno `published` e `completed` com comunidade ativa aparece em `activityLinks` (com `event`) e enriquece `events` sem duplicar o evento.
    - Vínculos internos `draft` ou `canceled` e vínculos de IES inativas **não** aparecem no público.
    - Múltiplos vínculos explícitos para o mesmo `(institutionId, 'internal:codaqui', eventId)` (ex.: `host` e `partner`) permanecem ambos em `activityLinks`, enquanto `events` escolhe o vínculo mais antigo (`createdAt ASC, id ASC`) sem duplicar o evento.
    - Evento interno em `managed_events` com `institutionId` ativo e sem vínculo explícito (fallback legado) aparece em `events` com `community` resolvida via `communityProjectKey` (incluindo alias `'campostech' → 'campostechpg'`) ou `null` quando não casar com comunidade ativa, e `relationType: 'partner'`.
    - Vínculo cuja comunidade está `suspended`/`exited` é omitido de `activityLinks`; se for o único vínculo de um `managed_event` com `institutionId` ativo, o evento permanece em `events` via fallback com `community: null`.
    - Vínculo externo (`meetup:devparana`) com comunidade ativa aparece em `activityLinks` sem campo `event` e sem campos privados (`createdById`, `contactEmail`).

- [ ] **Step 2: Run RED**
  - Run: `cd backend && npx jest src/universities/universities-public.spec.ts --runInBand`
  - Expected: FAIL (`activityLinks` ausente e `events` sem `community`/`relationType`).

- [ ] **Step 3: Implement enriched `getSnapshot` in `universities.service.ts`**
  - Extrair helper `resolveCommunitySlug(projectKey: string): string` (aplicando `'campostech' → 'campostechpg'`).
  - Carregar em lote `activityLinkRepo.find({ order: { createdAt: 'ASC', id: 'ASC' } })`, `communityRepo.find({ where: { status: 'active' } })`, e `eventRepo.find({ where: { status: In([ManagedEventStatus.PUBLISHED, ManagedEventStatus.COMPLETED]) }, order: { startAt: 'ASC' } })` (incluindo eventos vinculados via `activityLinks` mesmo quando `managed_events.institutionId` for `null`).
  - Filtrar `activityLinks` públicos: IES presente em `activeInstitutionIds`; se `communityId !== null`, comunidade presente em `activeCommunityById`; se `sourceKey === 'internal:codaqui'`, evento presente em `publicEventById`.
  - Montar `events` sem duplicar: para cada `managed_event` com `institutionId` em `activeInstitutionIds`, usar o primeiro vínculo publicável em `publicActivityLinks` para `(institutionId, 'internal:codaqui', id)` ou cair no fallback com `community` resolvida por `communityProjectKey` (`activeCommunityBySlug`) / `null` e `relationType: 'partner'`.

- [ ] **Step 4: Run GREEN**
  - Run: `cd backend && npx jest src/universities/universities-public.spec.ts src/universities/universities.service.spec.ts --runInBand && npm run build`
  - Expected: PASS e build limpo.

- [ ] **Step 5: Commit**
  ```bash
  git add backend/src/universities/universities.service.ts backend/src/universities/universities-public.spec.ts
  git commit -m "feat(universitario): projeta activityLinks públicos com fallback deduplicado"
  ```

---

### Task 4: Sync (`scripts/sync-universities.mjs`) e leitor (`frontend/src/data/universities.ts`)

**Files:**
- Modify: `scripts/sync-universities.mjs`
- Modify: `scripts/sync-universities.test.mjs`
- Modify: `frontend/src/data/universities.ts`
- Modify: `frontend/src/data/universities.test.ts`

**Interfaces:**
- Consumes: payload de `GET /universities/public` (`cities`, `institutions`, `events`, `activityLinks?`) e `static/events/index.json`.
- Produces:
  - `syncUniversities({ apiUrl?, outputFile?, eventsFile?, now?, fetchImpl?, renameImpl?, warnImpl? })`
  - `validateUniversitiesPayload(payload)` (rejeita `applications`, `applicationNotes`, `contactEmail`, `createdById` em qualquer nível e duplicidades em `activityLinks`)
  - No snapshot `static/universities/index.json`: `activities: PublicUniversityActivity[]` consolidado por `(institutionId, sourceKey, eventId)` com `{ id, institutionId, community, sourceKey, eventId, relationType, relations, title, startAt, status, location, href, isExternal }`, preservando `cities`, `institutions`, `events` e `activityLinks`.
  - Em `frontend/src/data/universities.ts`: `export type UniversityActivityRelationType`, `export interface PublicUniversityCommunity`, `export interface PublicUniversityActivityRelation`, `export interface PublicUniversityActivity`, `loadUniversitiesIndex(filePath?)` retornando `{ generatedAt, cities, institutions, events, activities }` (com fallback automático de `events` para snapshots legados sem `activities`).

- [ ] **Step 1: Write the failing tests**
  - Em `scripts/sync-universities.test.mjs`:
    - Cruza vínculo interno (usando `event` da API, `href: '/eventos/<slug>'`, `isExternal: false`) e vínculo externo (usando `eventsFile`, `href: '/eventos/<source>/<sourceId>/<eventId>'`, `isExternal: true`).
    - Consolida dois vínculos com mesmo `(institutionId, sourceKey, eventId)` e `relationType` diferentes (`host` e `partner`) em **uma única** entrada em `activities` com `relations.length === 2`.
    - Mescla evento presente em `payload.events` sem vínculo correspondente (fallback) sem duplicar os já presentes em `activities`.
    - Rejeita payload com duplicidade exata `(institutionId, sourceKey, eventId, relationType)` em `activityLinks` e rejeita `contactEmail`/`createdById`/`applicationNotes`/`applications` sem sobrescrever o snapshot anterior.
    - Omite vínculo externo ausente em `eventsFile` emitindo warning (`warnImpl`) e omite vínculo externo com `status === 'canceled'` silenciosamente, sem falhar o sync.
    - Preserva `generatedAt` quando `cities`, `institutions`, `events`, `activityLinks` e `activities` não mudam.
  - Em `frontend/src/data/universities.test.ts`:
    - Lê snapshot novo com `activities` e `relations[]`.
    - Constrói `activities` automaticamente por fallback quando snapshot legado não possui `activities`.
    - Rejeita snapshot contendo `contactEmail` ou `createdById`.

- [ ] **Step 2: Run RED**
  - Run: `npm run test:scripts && cd frontend && npx vitest run src/data/universities.test.ts`
  - Expected: FAIL (`activities` ausente, duplicidade e campos privados novos não validados).

- [ ] **Step 3: Implement sync enrichment and frontend snapshot loader**
  - Atualizar `scripts/sync-universities.mjs`:
    - Adicionar `FORBIDDEN_PRIVATE_FIELDS = ['applications', 'applicationNotes', 'contactEmail', 'createdById']` verificado recursivamente.
    - Validar cada item de `activityLinks` (e duplicidade pela chave composta `institutionId::sourceKey::eventId::relationType`).
    - Montar `Map` dos eventos externos a partir de `eventsFile` (fallback seguro `{ events: [] }` com warning se arquivo ausente).
    - Consolidar por `${institutionId}::${sourceKey}::${eventId}`, anexando fallback não duplicado de `payload.events`, ordenando por `Date.parse(startAt)` crescente e depois `id.localeCompare`.
    - Incluir `activityLinks` e `activities` no `isDeepStrictEqual` de no-op.
  - Atualizar `frontend/src/data/universities.ts` com os novos tipos, checagem de campos privados e fallback de `events` → `activities`.

- [ ] **Step 4: Run GREEN**
  - Run: `npm run test:scripts && cd frontend && npx vitest run src/data/universities.test.ts`
  - Expected: PASS.

- [ ] **Step 5: Commit**
  ```bash
  git add scripts/sync-universities.mjs scripts/sync-universities.test.mjs frontend/src/data/universities.ts frontend/src/data/universities.test.ts
  git commit -m "feat(universitario): enriquece snapshot público com atividades das comunidades"
  ```

---

### Task 5: Frontend — Admin (`/admin/universitario`) e Página Pública (`/universitario`)

**Files:**
- Create: `frontend/src/components/islands/admin/universities/ActivityLinkDialog.tsx`
- Create: `frontend/src/components/islands/universities/UniversityActivitiesIsland.tsx`
- Create: `frontend/src/components/islands/universities/UniversityActivitiesIsland.test.tsx`
- Modify: `frontend/src/components/islands/admin/universities/UniversitiesAdminApp.tsx`
- Modify: `frontend/src/components/islands/admin/universities/UniversitiesAdminApp.test.tsx`
- Modify: `frontend/src/pages/universitario/index.astro`

**Interfaces:**
- Consumes: `GET /universities/activity-options`, `GET /universities/activity-links`, `POST /universities/activity-links`, `DELETE /universities/activity-links/:id`, `/events/index.json`, `PublicUniversityActivity` / `PublicUniversityCommunity` / `UniversityActivityRelationType`.
- Produces:
  - `ActivityLinkDialog` (props: `open`, `institutions`, `authFetch`, `onClose`, `onSaved`) — carrega `GET /universities/activity-options` (comunidades com UUID + eventos internos) e `/events/index.json` (eventos externos), oferece busca por texto e modo manual (`sourceKey` + `eventId`), trata `409` em `Alert` preservando o formulário.
  - Seção “Atividades vinculadas” em `UniversitiesAdminApp.tsx` (somente `canManage`) com filtros por IES e comunidade, `PaginationControls` server-side e `ModalConfirm` para desvincular.
  - `UniversityActivitiesIsland` (props: `activities`, `institutions`) — cards com comunidade realizadora em destaque (ou “Associação Codaqui”), IES, cidade/UF, badges de relação (`Parceria`, `Anfitriã`, `Patrocínio`), data `pt-BR`, local, origem (`Evento interno` ou fonte externa) e link para o evento; filtros por IES e comunidade (casando qualquer comunidade em `relations`), contador de resultados e botão “Limpar filtros” no estado vazio.
  - `frontend/src/pages/universitario/index.astro` — renderiza `<UniversityActivitiesIsland activities={activities} institutions={institutions} client:load />` (SSR do Astro garante HTML completo no primeiro paint mesmo sem JS).

- [ ] **Step 1: Write the failing tests**
  - Em `frontend/src/components/islands/universities/UniversityActivitiesIsland.test.tsx`:
    - Renderiza atividades internas e externas destacando comunidade realizadora e “Associação Codaqui” quando `community === null`.
    - Exibe múltiplas relações (`Anfitriã`, `Parceria`) no mesmo card sem duplicar o título do evento.
    - Filtra por IES, filtra por comunidade (inclusive casando comunidade secundária em `relations`), atualiza contador de resultados e mostra estado vazio com botão “Limpar filtros” que restaura a lista.
  - Em `frontend/src/components/islands/admin/universities/UniversitiesAdminApp.test.tsx`:
    - Lista vínculos em “Atividades vinculadas” com paginação e filtros.
    - Abre “Vincular atividade” carregando `/universities/activity-options` (comunidade com UUID, **sem** chamar `GET /events` nem depender de `GET /communities/public`) e `/events/index.json`, envia `POST /universities/activity-links`.
    - Exibe erro `409` dentro do dialog preservando os campos preenchidos.
    - Desvincula usando `ModalConfirm` chamando `DELETE /universities/activity-links/:id`.
    - Membro comum / não-gestor não vê a seção “Atividades vinculadas”.

- [ ] **Step 2: Run RED**
  - Run: `cd frontend && npx vitest run src/components/islands/universities/UniversityActivitiesIsland.test.tsx src/components/islands/admin/universities/UniversitiesAdminApp.test.tsx`
  - Expected: FAIL (componentes e seção ainda ausentes).

- [ ] **Step 3: Implement `ActivityLinkDialog`, admin section, `UniversityActivitiesIsland`, and update `index.astro`**
  - Seguir MUI v9 (`slotProps`, `sx`, `Grid` com `size`), zero hex solto, labels nativos associados (`label` / `htmlFor`), headings em ordem (`h2` → `h3` → `h4`) e `ModalConfirm` já existente em `../ui/ModalConfirm`.
  - Em `index.astro`, trocar a seção estática `Eventos nas IES` por `Atividades nas IES` usando `activities` de `loadUniversitiesIndex()`.

- [ ] **Step 4: Run GREEN**
  - Run: `cd frontend && npx vitest run src/components/islands/universities/UniversityActivitiesIsland.test.tsx src/components/islands/admin/universities/UniversitiesAdminApp.test.tsx src/data/universities.test.ts && ASTRO_TELEMETRY_DISABLED=1 npm run check`
  - Expected: PASS, `astro check` com `0 errors` e `0 warnings`.

- [ ] **Step 5: Commit**
  ```bash
  git add frontend/src/components/islands/admin/universities/ActivityLinkDialog.tsx frontend/src/components/islands/admin/universities/UniversitiesAdminApp.tsx frontend/src/components/islands/admin/universities/UniversitiesAdminApp.test.tsx frontend/src/components/islands/universities/UniversityActivitiesIsland.tsx frontend/src/components/islands/universities/UniversityActivitiesIsland.test.tsx frontend/src/pages/universitario/index.astro
  git commit -m "feat(universitario): exibe e cura atividades das comunidades no admin e portal"
  ```

---

### Task 6: E2E PostgreSQL real, ADR 015 e verificação final

**Files:**
- Modify: `backend/test/universities.e2e-spec.ts`
- Modify: `docs/adrs/015-codaqui-universitario.md`

**Interfaces:**
- Consumes: Migration 063, endpoints `/universities/activity-options`, `/universities/activity-links`, `/universities/public`, e `scripts/sync-universities.mjs`.
- Produces: cobertura E2E PostgreSQL real da #691 e ADR 015 atualizada.

- [ ] **Step 1: Add E2E test coverage in `backend/test/universities.e2e-spec.ts`**
  - Limpar `university_activity_links` e comunidades/eventos sintéticos em `removeFixtures()`.
  - Adicionar cenário exercitando:
    1. Migration 063 `down()` → inserir `managed_events` com `institutionId`, um com `communityProjectKey = 'campostech'` (alias), um com projeto sem comunidade (`'tesouro-geral'`), e um com `"createdByMemberId" = 'legacy-non-uuid'` → Migration 063 `up()` → validar backfill correto (`campostechpg`, `NULL`, `createdById: null`) e reaplicar `up()` (idempotência).
    2. `GET /universities/activity-options` como `manager` não-admin retorna `200` com UUID da comunidade ativa e evento interno; como `participant` retorna `403`.
    3. `POST /universities/activity-links` para evento externo (`meetup:devparana`) e interno → `201`; duplicidade → `409`; segunda relação (`host`) no mesmo evento → `201`; evento interno `canceled` → `400`; `participant` → `403`.
    4. `GET /universities/public` contém `activityLinks` sem campos privados (`createdById`, `contactEmail`, `applicationNotes`, `applications`), omite `draft`/`canceled`, deduplica `events`.
    5. `DELETE /universities/activity-links/:id` → `204` e auditoria `university.activity_link_created` / `university.activity_link_removed` gravadas em `audit_logs`.

- [ ] **Step 2: Run E2E against disposable Podman PostgreSQL DB**
  - Subir Postgres (`make db-up`), clonar `codaqui_db` em `universities_activities_test` (deixando `codaqui_db` intacto), aplicar migrations pendentes `055–061` + `063`, executar:
    `set -a && source .env && set +a && cd backend && NODE_ENV=test TURNSTILE_SECRET="" TURNSTILE_SECRET_KEY="" DB_HOST=localhost DB_PORT=5432 DB_NAME=universities_activities_test npm run test:e2e -- --runInBand universities.e2e-spec.ts`
  - Expected: PASS; depois remover `universities_activities_test` (`DROP DATABASE ...` + confirmar `0 rows`) e parar `postgres` (`podman compose -f compose.yaml stop postgres`).

- [ ] **Step 3: Update `docs/adrs/015-codaqui-universitario.md`**
  - Documentar `university_activity_links` (Migration 063), backfill seguro, os 4 novos endpoints (`/universities/activity-options`, `/universities/activity-links`, `POST`, `DELETE`), enriquecimento no `sync-universities.mjs` com `activities[]`/`relations[]`, fallback deduplicado, e ordem de rollout (`backend/migration → sync:universities → frontend`).

- [ ] **Step 4: Run full verification gates**
  - `cd backend && npm run build && npx jest --silent`
  - `npm run test:scripts`
  - `ASTRO_TELEMETRY_DISABLED=1 make astro-verify`
  - Revisar `git status` (garantir nenhum snapshot/build temporário staged).

- [ ] **Step 5: Commit**
  ```bash
  git add backend/test/universities.e2e-spec.ts docs/adrs/015-codaqui-universitario.md
  git commit -m "test(universitario): cobre vínculos de atividades em E2E e atualiza ADR 015"
  ```
