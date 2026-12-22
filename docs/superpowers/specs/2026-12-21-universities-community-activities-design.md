<!-- AGENT-INDEX
purpose: Design doc da issue #691 — vínculo de atividades internas e externas das comunidades às IES no Codaqui Universitário.
audience: Mantenedores, engenheiros, gestores do Codaqui Universitário e agentes de IA.
status: Rascunho para aprovação (pós-brainstorming, pré-plano de implementação).
sections:
  - Intenção e porquê
  - Objetivos, não-objetivos e anti-objetivos
  - Restrições globais
  - Abordagens consideradas
  - Decisões de design
  - Decisões assumidas (para conferência)
  - O que fica a cargo do implementador
  - Verificação e rollout
related-docs:
  - ../../adrs/015-codaqui-universitario.md — arquitetura atual do Codaqui Universitário
  - ../../adrs/007-community-registry.md — registro de comunidades e níveis
  - ../../adrs/006-directorates-designations.md — designations e papéis derivados
  - ../../../scripts/sync-universities.mjs — sync atual do snapshot público
agent-protocol:
  - Não iniciar implementação nem plano antes da aprovação explícita deste documento.
  - Não duplicar conteúdo de eventos, inscrições, certificados ou hour_ledger no Postgres.
  - Não expor dados privados ou eventos draft/canceled no endpoint ou snapshot público.
-->

# Design — Vínculo de atividades das comunidades ao Codaqui Universitário (#691)

- **Data:** 2026-12-21
- **Issue:** [#691](https://github.com/codaqui/institucional/issues/691)
- **Status:** Rascunho para aprovação

## 1. Intenção e porquê

Manter a Associação Codaqui como guarda-chuva para que as comunidades federadas aproveitem os programas institucionais — começando pelo **Codaqui Universitário**.

Hoje o programa vincula eventos apenas à IES (`managed_events.institutionId`) e o snapshot de `/universitario` não identifica qual comunidade realizou cada atividade. Isso esconde o trabalho real das comunidades (inclusive os ~400 eventos externos em Meetup, Sympla, Doity, OCGroups e Discord) e faz o programa parecer centrado apenas na Associação.

Este desenho permite ligar atividades reais (internas e externas) das comunidades às IES sem duplicar eventos, inscrições, certificados ou horas, dando crédito explícito à comunidade realizadora em `/universitario`.

## 2. Objetivos, não-objetivos e anti-objetivos

### Objetivos
- Relacionamento N:N entre IES e comunidades: uma IES pode reunir atividades de várias comunidades, e uma comunidade pode atuar em várias IES.
- Suporte a eventos internos (`sourceKey = 'internal:codaqui'`, `managed_events`) e externos (`<source>:<sourceId>`, presentes em `static/events/index.json`).
- Backfill histórico e idempotente a partir de `managed_events.institutionId`, preservando a coluna legada durante a transição.
- Curadoria central em `/admin/universitario` para `admin` e `manager @ program('universitario')`: buscar comunidade e atividade, vincular com tipo de relação, desvincular com confirmação e impedir duplicidade (`409`).
- Projeção pública, snapshot (`static/universities/index.json`) e página `/universitario` evidenciando a comunidade realizadora (ou “Associação Codaqui” quando não houver comunidade vinculada), com filtros por IES e por comunidade e estado vazio.
- Auditoria permanente das criações e remoções de vínculos.

### Não-objetivos
- Painel ou permissão de auto-serviço para `responsible @ community` nesta entrega (fica como evolução futura).
- Duplicar títulos, descrições, inscrições, certificados ou `hour_ledger` no PostgreSQL.
- Remover `managed_events.institutionId` ou alterar o fluxo do embaixador em `POST /events`.
- Alterar tenants whitelabel ou a página de transparência comunitária (`/comunidades/:slug`).

### Anti-objetivos (falhas mesmo se “funcionar”)
- Duplicar o mesmo evento interno na listagem pública quando existir vínculo explícito e também `managed_events.institutionId`.
- Expor dados privados (`contactEmail`, `registeredById`, `createdById`, `applicationNotes`, `applications`) ou eventos `draft`/`canceled` na API pública ou no snapshot.
- Derrubar o sync ou o build do site caso um evento externo vinculado não esteja mais presente em `static/events/index.json`.
- Permitir novos vínculos com IES inativa, entity que não seja `instituicao_ensino` ou comunidade não ativa.

## 3. Restrições globais

- Node 24+, sem dependências novas.
- Migration **063** (`backend/src/migrations/1796700000000-Migration063_UniversityActivityLinks.ts`), reversível (`down()` remove apenas `university_activity_links`), sem tocar em `managed_events.institutionId`, inscrições, certificados ou `hour_ledger`.
- Compatibilidade retroativa no contrato de `GET /universities/public` e `static/universities/index.json` (mantendo `cities`, `institutions` e `events`).
- Frontend em MUI v9 (`slotProps`, `sx`, `Grid` com `size`), zero hex solto (usar tokens/tema), acessibilidade (headings, labels nativos, foco, `aria-label`) e conteúdo inicial renderizado em HTML mesmo sem JS.
- Proxy `frontend/src/lib/api-proxy-paths.ts` já libera `/universities/` e preserva `/universities/index.json` como exceção estática.
- Ordem de rollout: **backend/migration → `sync:universities` → frontend**.
- Linguagem do repositório: “participantes”, “programa”, “encontros” e “Associação”.

## 4. Abordagens consideradas

| Abordagem | Como funciona | Trade-off | Decisão |
|---|---|---|---|
| **A — Vínculo puro no Postgres + enriquecimento no sync** | Tabela `university_activity_links` guarda só a referência `(institutionId, communityId, sourceKey, eventId, relationType)`. Eventos internos são enriquecidos na API; externos são cruzados com `static/events/index.json` em `scripts/sync-universities.mjs`. | Zero duplicação de conteúdo; dados externos sempre alinhados ao snapshot de eventos. Exige que `sync:universities` leia `static/events/index.json` e trate com warning eventual evento ausente. | **Escolhida** (recomendada e confirmada) |
| **B — Vínculo + cache leve de metadados no Postgres** | Além da referência, grava `title`, `startAt`, `location` e `href` no banco no momento do vínculo. | API pública fica autossuficiente sem ler o snapshot de eventos, mas duplica metadados e pode ficar defasada se o evento mudar na origem. | Não escolhida |
| **C — Reutilizar apenas `managed_events.communityProjectKey`** | Usa somente a coluna já existente em `managed_events`. | Menor esforço para internos, mas exclui todos os ~400 eventos externos das comunidades. | Descartada |

## 5. Decisões de design

### 5.1 Modelo de dados e Migration 063

Criar tabela `university_activity_links`:

| Coluna | Tipo / Constraint | Observação |
|---|---|---|
| `id` | `uuid` PK default `uuid_generate_v4()` | Identificador do vínculo |
| `institutionId` | `uuid` NOT NULL FK → `entities(id)` `ON DELETE RESTRICT` | IES (`type = 'instituicao_ensino'`) |
| `communityId` | `uuid` NULL FK → `communities(id)` `ON DELETE RESTRICT` | Nullable **apenas** para preservar no backfill eventos internos da própria Associação sem comunidade correspondente; obrigatório no `POST` |
| `sourceKey` | `varchar(120)` NOT NULL | `internal:codaqui` ou `<source>:<sourceId>` (ex.: `meetup:devparana`, `sympla:elasnocodigo`) |
| `eventId` | `varchar(160)` NOT NULL | UUID em `managed_events` (quando interno) ou ID da fonte externa |
| `relationType` | `varchar(24)` NOT NULL DEFAULT `'partner'` CHECK `IN ('partner', 'host', 'sponsor')` | `partner` (Parceria), `host` (Anfitriã), `sponsor` (Patrocínio) |
| `createdById` | `uuid` NULL FK → `members(id)` `ON DELETE SET NULL` | Ator que criou o vínculo |
| `createdAt` | `timestamptz` NOT NULL DEFAULT `now()` | Criação |
| `updatedAt` | `timestamptz` NOT NULL DEFAULT `now()` | Atualização |

Constraints e índices:
- Unique `UQ_university_activity_link` em `("institutionId", "sourceKey", "eventId", "relationType")`.
- Índices em `"institutionId"`, `"communityId"` e `("sourceKey", "eventId")`.

Backfill idempotente no `up()`:
- Para todo registro em `managed_events` com `"institutionId" IS NOT NULL`:
  - `institutionId` = `managed_events."institutionId"`
  - `sourceKey` = `'internal:codaqui'`
  - `eventId` = `managed_events.id::text`
  - `relationType` = `'partner'`
  - `createdById` = `managed_events."createdByMemberId"` **somente** quando for UUID válido existente em `members(id)` (verificação via regex UUID + `JOIN`/`EXISTS` em `members`, já que `managed_events."createdByMemberId"` é `varchar` sem FK); caso contrário, `NULL`.
  - `communityId` = `communities.id` resolvido por `communities.slug = managed_events."communityProjectKey"`, aplicando o alias histórico `'campostech' → 'campostechpg'`; permanece `NULL` quando `communityProjectKey` não corresponder a nenhuma comunidade (ex.: `tesouro-geral`, `codaqui`).
  - Inserção com `ON CONFLICT ("institutionId", "sourceKey", "eventId", "relationType") DO NOTHING`.

`down()`:
- Remove somente a tabela `university_activity_links` (`DROP TABLE IF EXISTS "university_activity_links"`).

### 5.2 APIs, permissões e auditoria (Backend)

Novas ações em `AuditAction` (`backend/src/audit/entities/audit-log.entity.ts`):
- `UNIVERSITY_ACTIVITY_LINK_CREATED = 'university.activity_link_created'`
- `UNIVERSITY_ACTIVITY_LINK_REMOVED = 'university.activity_link_removed'`

Endpoints sob `@Controller('universities')`:

| Método | Rota | Acesso | Comportamento |
|---|---|---|---|
| `GET` | `/universities/activity-options` | `admin` ou `manager @ program('universitario')` | Fornece os catálogos necessários ao dialog de vínculo sem depender de `GET /communities/public` (onde `id` é o `slug`, não o UUID) nem de `GET /events` (restrito a `event_organizer`/`admin`/`event_finance`). Retorna `{ communities: [{ id, slug, name, level }], internalEvents: [{ id, slug, title, startAt, status, location, institutionId }] }` — somente comunidades `status = 'active'` e `managed_events` com status `draft`, `published` ou `completed` (sem dados privados). |
| `GET` | `/universities/activity-links` | `admin` ou `manager @ program('universitario')` | Lista paginada `{ data, total, page, totalPages, limit }` (`page` default `1`, `limit` default `25`, cap `100`). Filtros opcionais: `institutionId`, `communityId`, `sourceKey`. Inclui resumo da IES (`id`, `slug`, `name`, `isActive`), resumo da comunidade (`id`, `slug`, `name`, `level`, `status` ou `null`) e, para `internal:codaqui`, resumo do evento (`title`, `slug`, `startAt`, `status`, `location`). |
| `POST` | `/universities/activity-links` | `admin` ou `manager @ program('universitario')` | Body: `{ institutionId, communityId, sourceKey, eventId, relationType }`. Valida: IES ativa (`type='instituicao_ensino'`, `isActive=true`); comunidade ativa (`status='active'`, níveis `integrada` ou `parceira`); `sourceKey` casa `^[a-z0-9-]+:[a-z0-9-]+$`; `eventId` não vazio (<= 160 chars; se `sourceKey === 'internal:codaqui'`, exige UUID existente em `managed_events` com status `draft`, `published` ou `completed` — rejeita `canceled` com `400`); `relationType` em `partner \| host \| sponsor`. Duplicidade retorna `409 ConflictException`. Grava auditoria `UNIVERSITY_ACTIVITY_LINK_CREATED`. |
| `DELETE` | `/universities/activity-links/:id` | `admin` ou `manager @ program('universitario')` | Remove o vínculo (`204 No Content`), `404` se inexistente. Grava auditoria `UNIVERSITY_ACTIVITY_LINK_REMOVED` com snapshot `before`. |

Projeção pública `GET /universities/public`:
- Preserva `{ generatedAt, cities, institutions, events }` e adiciona `activityLinks`.
- **Somente** IES ativas (`isActive = true`) entram em `events` e `activityLinks`.
- Para vínculos com `communityId != null`, inclui `community: { slug, name }` **somente** se a comunidade estiver `status = 'active'` (se a comunidade estiver suspensa/inativa/saída, o vínculo é omitido de `activityLinks` até reativação — sem quebrar histórico no admin).
- Para vínculos com `sourceKey = 'internal:codaqui'`, só projeta eventos cujo status em `managed_events` seja `published` ou `completed` (nunca `draft` ou `canceled`).
- **Fallback legado deduplicado:** eventos em `managed_events` com `institutionId` ativo e status `published`/`completed` (por exemplo, criados por embaixador ou admin depois da migration sem vínculo explícito, ou cujo único vínculo explícito pertence a uma comunidade atualmente não `active`) continuam aparecendo em `events`, com `community` resolvida via `communityProjectKey` (quando corresponder a comunidade ativa, incluindo alias `campostech → campostechpg`) ou `null` (Associação Codaqui), e `relationType: 'partner'`. Quando já existe ao menos um vínculo explícito **publicável** em `activityLinks` para o mesmo `(institutionId, 'internal:codaqui', eventId)`, o fallback **não** duplica o evento e `events` usa o vínculo mais antigo (`ORDER BY createdAt ASC, id ASC`) como primário.
- Cada item de `events` mantém `{ id, slug, title, startAt, status, location, institutionId }` e passa a incluir `community: { slug, name } | null` e `relationType: 'partner' | 'host' | 'sponsor'`.
- Cada item de `activityLinks` expõe apenas:
  - `{ id, institutionId, community: { slug, name } | null, sourceKey, eventId, relationType }`
  - E quando `sourceKey === 'internal:codaqui'`, inclui `event: { id, slug, title, startAt, status, location }` (mesmos campos públicos já permitidos).
  - Zero `createdById`, `contactEmail`, `registeredById`, `applicationNotes` ou `applications`.

### 5.3 Sync (`scripts/sync-universities.mjs`) e snapshot (`static/universities/index.json`)

- `syncUniversities` aceita parâmetro opcional `eventsFile` (default `static/events/index.json`).
- Validações de contrato (`validateUniversitiesPayload`):
  - Rejeita presença de `applications`, `applicationNotes`, `contactEmail`, `createdById` em qualquer nível.
  - Valida unicidade de `(institutionId, sourceKey, eventId, relationType)` em `activityLinks` (rejeita duplicidade antes de gravar).
  - `activityLinks` é opcional apenas em snapshots legados no leitor do frontend; no sync vindo do backend novo, quando presente, é validado integralmente.
- Enriquecimento para `activities` no snapshot gerado:
  1. Constrói índice de eventos externos a partir de `eventsFile` usando chave `${event.sourceKey}::${event.id}` (e normaliza `href` como `/eventos/${source}/${sourceId}/${encodeURIComponent(id)}` com `encodeURIComponent` por segmento, espelhando `buildEventPublicPath`).
  2. Para cada item de `activityLinks`:
     - Se `sourceKey === 'internal:codaqui'` e `item.event` existir: resolve metadados com `href = '/eventos/' + encodeURIComponent(slug)` e `isExternal: false`.
     - Se externo: busca no índice de `eventsFile`. Se ausente, emite `console.warn` identificando `(sourceKey, eventId)` e omite a atividade do snapshot **sem falhar o sync**. Se encontrado com `status === 'canceled'`, omite silenciosamente. Caso contrário, resolve metadados com `href` e `isExternal: true`.
     - **Consolidação em um card por atividade:** agrupa vínculos com o mesmo `(institutionId, sourceKey, eventId)` em uma única entrada de `activities` com `relationType` (primeiro vínculo, em ordem estável) e `relations: Array<{ community: { slug: string; name: string } | null; relationType: 'partner' | 'host' | 'sponsor' }>` (mantendo também `community` igual ao primeiro item para leitura simples). Assim, mesmo quando um evento possui mais de uma relação (`host` e `partner`, por exemplo), `/universitario` nunca duplica o card.
  3. Adiciona eventos de `payload.events` que não possuam nenhuma entrada correspondente em `activities` com mesmo `(institutionId, 'internal:codaqui', event.id)` (garantindo que eventos criados por embaixador via `POST /events` — ou cujo único vínculo está em comunidade suspensa — apareçam sem duplicar os vinculados).
  4. Ordena `activities` por `startAt` crescente (estável por `id`).
- Preserva `cities`, `institutions` e `events` no snapshot para compatibilidade.
- Comparação `isDeepStrictEqual` inclui `activities` e `activityLinks`, preservando `generatedAt` quando não há mudança, e grava atomicamente (`tmp` + `rename`).

### 5.4 Frontend — Admin (`/admin/universitario`)

Em `frontend/src/components/islands/admin/universities/UniversitiesAdminApp.tsx` (somente quando `canManage`):
- Nova seção **“Atividades vinculadas”** com `PaginationControls` consumindo `GET /universities/activity-links`.
- Filtros opcionais por IES e por comunidade.
- Botão **“Vincular atividade”** abrindo dialog acessível:
  - Select **IES** (somente `isActive = true`).
  - Select **Comunidade** (carregado de `GET /universities/activity-options`, somente `status === 'active'`, com UUID real e exibindo nome + nível `Integrada` / `Parceira`).
  - Select **Tipo de relação**: `Parceria` (`partner`), `Anfitriã` (`host`), `Patrocínio` (`sponsor`).
  - Busca de atividade: carrega opções combinando `internalEvents` de `GET /universities/activity-options` (cobrindo inclusive `draft` e eventos internos recém-criados ainda fora do snapshot) e `/events/index.json` (eventos externos), exibindo título, data, fonte (`sourceKey`) e permitindo filtro por texto. Caso o evento externo ainda não esteja listado, oferece modo manual avançado com `sourceKey` + `eventId`.
  - Erro `409` (vínculo duplicado) e demais erros são exibidos em `Alert` dentro do dialog preservando os campos preenchidos.
- Cada linha/card exibe: título/ID do evento, `sourceKey`, IES, comunidade (ou “Associação Codaqui” quando `null`), tipo de relação e botão **“Desvincular”** com `ModalConfirm` chamando `DELETE /universities/activity-links/:id`.

### 5.5 Frontend — Página pública (`/universitario`)

Em `frontend/src/pages/universitario/index.astro` e nova ilha `frontend/src/components/islands/universities/UniversityActivitiesIsland.tsx`:
- `loadUniversitiesIndex()` (`frontend/src/data/universities.ts`) ganha o tipo `PublicUniversityActivity` (com `relations: Array<{ community: { slug: string; name: string } | null; relationType: 'partner' | 'host' | 'sponsor' }>`) e lê `activities` quando presente (fallback automático mapeando `events` legados com `community: null`, `relationType: 'partner'`, `relations: [{ community: null, relationType: 'partner' }]`, `sourceKey: 'internal:codaqui'`, `isExternal: false`).
- A seção **“Atividades nas IES”** apresenta um card por atividade com:
  - Título da atividade + link para o evento (`href`).
  - **Comunidade realizadora** em destaque (todas as comunidades em `relations`, ou “Associação Codaqui” quando `community === null`).
  - **IES** e cidade/UF.
  - **Tipos de relação** (`Parceria`, `Anfitriã` ou `Patrocínio`).
  - Data formatada (`pt-BR`), local e origem (`Evento interno` ou fonte externa).
- Controles de filtro acessíveis (labels nativos):
  - Select **Instituição (IES)** (“Todas as instituições” + IES com atividades ou ativas).
  - Select **Comunidade** (“Todas as comunidades” + comunidades presentes em `relations` + “Associação Codaqui” quando houver).
  - Contador de resultados (ex.: “3 atividades encontradas”) e botão **“Limpar filtros”** no estado vazio.
- Para funcionar bem mesmo sem JavaScript, `index.astro` renderiza a lista inicial de cards (ou passa para a ilha `client:load` já com SSR do Astro), garantindo conteúdo visível no primeiro paint.

## 6. Decisões assumidas (para conferência)

- **Comunidades elegíveis:** qualquer comunidade `active` (`integrada` e `parceira`), conforme alinhado na conversa.
- **Tipos de relação:** `partner` (padrão no backfill), `host` e `sponsor`.
- **`communityId` nullable apenas no banco:** permite preservar o histórico de `managed_events` da própria Associação no backfill sem fabricar uma comunidade falsa; na criação manual via `POST`, `communityId` é obrigatório.
- **Incluir eventos `completed` junto de `published`:** eventos passados realizados nas IES compõem o histórico do programa e dão crédito às comunidades; `draft` e `canceled` ficam fora do público.
- **Eventos externos ausentes do snapshot:** o `sync:universities` emite warning e omite o item sem quebrar o build/sync.
- **Mesma atividade em duas relações diferentes na mesma IES:** permitido pela unique `(institutionId, sourceKey, eventId, relationType)` prevista na issue #691; na UI pública (`/universitario`), essas relações são agrupadas em um único card (`relations[]`) para não duplicar o evento.
- **Endpoint dedicado `GET /universities/activity-options`:** resolve o fato de `GET /communities/public` usar `id = slug` (não UUID) e `GET /events` exigir `event_organizer`/`admin`/`event_finance` (bloqueando `manager @ program('universitario')` não-admin).
- **Backfill seguro de `createdById`:** como `managed_events."createdByMemberId"` é `varchar` sem FK, o backfill só copia o valor quando for UUID válido existente em `members(id)`; caso contrário grava `NULL`.
- **Status aceitos no `POST /universities/activity-links` para eventos internos:** permite `draft` (pré-vínculo antes da publicação), `published` e `completed` (histórico); rejeita `canceled` (`400`). Apenas `published` e `completed` aparecem no público.
- **Comunidade suspensa/saída em vínculo interno:** omite o vínculo de `activityLinks` público; se for o único vínculo de um `managed_event` ainda com `institutionId` ativo, o evento permanece visível no fallback como “Associação Codaqui” (`community: null`).

## 7. O que fica a cargo do implementador

- Organização de componentes internos (ex.: dialog de criação em arquivo próprio `ActivityLinkDialog.tsx` se `UniversitiesAdminApp.tsx` ficar longo).
- Helpers de tradução de rótulos (`RELATION_TYPE_LABEL`) e formatação compartilhada de `sourceKey`.
- Ajustes pontuais de layout responsivo e contraste seguindo tokens existentes.

## 8. Verificação e rollout

1. **Testes unitários backend:** validação do DTO, permissões (`admin` vs `manager` vs membro comum `403`), duplicidade `409`, IES/comunidade inativa, `internal:codaqui` inexistente, projeção pública sem dados privados, deduplicação do fallback legado, auditoria `created`/`removed` e spec da Migration 063.
2. **E2E PostgreSQL via Podman (banco descartável):** aplicar Migration 063 `up` → validar backfill (inclusive alias `campostech → campostechpg` e caso `NULL` para Associação) → `down` → `up` novamente → testar CRUD de `activity-links`, `409`, permissões, atividade interna + externa e projeção `/universities/public`.
3. **Sync (`scripts/sync-universities.test.mjs`):** cruzamento interno/externo, deduplicação de fallback, rejeição de duplicidade e campos privados, warning para externo ausente sem falhar, omissão de `canceled`, preservação de `generatedAt` quando nada muda.
4. **Frontend:** Vitest em `UniversityActivitiesIsland.test.tsx`, `UniversitiesAdminApp.test.tsx` e `universities.test.ts`; `make astro-verify` completo; verificação visual desktop/mobile e temas claro/escuro.
5. **Rollout:**
   - Integrar PR em `develop` e depois `main` (definindo versão conforme política vigente no momento da release).
   - Publicar backend e confirmar Migration 063.
   - Executar `npm run sync:universities` (após `sync:events` estar atualizado).
   - Publicar frontend e conferir `/universitario` e `/admin/universitario`.
   - Rollback: reverter frontend/backend e, se necessário, `migration:revert` (remove apenas `university_activity_links`, mantendo `managed_events.institutionId` intacto).
