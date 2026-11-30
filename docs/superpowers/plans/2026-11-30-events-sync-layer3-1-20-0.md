<!-- AGENT-INDEX
purpose: Plano de implementação da release 1.20.0 — Camada 3 do sync de eventos: automatizar o snapshot internal:codaqui via repository_dispatch do backend para o workflow existente e aposentar o force-sync legado via PR somente após paridade comprovada.
audience: Implementadores, revisores e revisor de segurança independente.
status: BLOQUEADO — requer ratificação de segurança (seção "Ratificação de segurança obrigatória") antes de qualquer execução.
read-first: true
sections:
  - Ratificação de segurança obrigatória
  - Contexto e mapa do código atual
  - Gate G1 — dependência da 1.19.0 e revalidação de âncoras (seção 2.1)
  - Decisões de segurança e desenho (S1–S8)
  - Global Constraints
  - Review Focus
  - Mapa de arquivos
  - Tasks 1–11
  - Rollout, dual-run e rollback
  - Verificação final e revisão de segurança independente
  - Decisões abertas
related-docs:
  - ../../plans/events-sync-improvements/layer3-sem-pr-design.md — spec ratificada do design (DESIGN ONLY até aqui).
  - ../../plans/events-sync-improvements/MAP.md — mapa e status das camadas 1–2.
  - ../../adrs/001-event-platform.md — ADR da plataforma de eventos (recebe adendo na Task 8).
  - ../../modules/events/CODE_MANUAL.md — manual de código de eventos (atualizado na Task 8).
agent-protocol:
  - NÃO execute este plano sem a ratificação de segurança registrada (seção 1). O design original é "DESIGN ONLY"; este plano é o passo seguinte, mas ainda não é autorização.
  - Nenhum dispatch real, deploy, escrita em produção ou configuração de secret faz parte da verificação rotineira das Tasks 1–8 e 10–11. O piloto ao vivo é exclusivo da Task 9 e exige autorização explícita do mantenedor.
  - Caminhos do design original foram revalidados em 2026-11-30; use o mapa da seção 2, não os números de linha do design.
  - Âncoras de linha deste plano referem-se a develop/1.17.0 e não são estáveis: re-grep obrigatório antes de cada task; a Task 7 tem gate bloqueante pós-1.19.0 (seção 2.1).
  - A atualização de docs/plans/README.md é permitida somente na Task 11 (PR de release); fora dela, o índice fica a cargo do mantenedor.
-->

# Eventos Sync — Camada 3 (sem PR) 1.20.0 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Eliminar o último fluxo de PR do sync de eventos: o backend passa a disparar o workflow `sync-event-snapshots` via `repository_dispatch` (sem token OAuth do membro, sem PR), e o force-sync legado `POST /events/internal/snapshot` + `GitHubDBService.createPRWithFiles` em `EventsService` são removidos somente após paridade comprovada em dual-run.

**Architecture:** Novo `EventSyncDispatchService` no backend (token de máquina fine-grained em env, debounce de 60s, payload mínimo, auditoria sem segredos) chamado fire-and-forget pelos hooks de ciclo de vida de eventos managed e pelo novo endpoint autenticado `POST /events/internal/sync-trigger`; o workflow existente ganha apenas o gatilho `on.repository_dispatch` com allow-list de um `event_type`; um script de comparação read-only (`scripts/compare-internal-snapshot.mjs`) prova paridade entre `GET /events/public/managed` + overrides e os snapshots commitados antes da aposentadoria do caminho de PR.

**Tech Stack:** NestJS 11 (backend, Jest), GitHub Actions (`repository_dispatch`, fine-grained PAT), Node 24 `node:test` (scripts), Astro/React 19 + Vitest (ilha admin).

**Spec:** `docs/plans/events-sync-improvements/layer3-sem-pr-design.md` (com o MAP em `docs/plans/events-sync-improvements/MAP.md`).

## 1. Ratificação de segurança obrigatória

**Este plano NÃO pode ser executado antes de um revisor de segurança (não autor do plano) ratificar por escrito, neste arquivo ou em comentário de PR, as decisões D1–D5 da seção "Decisões abertas" e o desenho S1–S8.** Motivo: a mudança introduz um token de máquina com escrita no repositório dentro do backend e um gatilho remoto novo no workflow que commita em `main`. Até a ratificação, este documento tem o mesmo status do design original: referência, não autorização.

## 2. Contexto e mapa do código atual (revalidado em 2026-11-30)

O design original cita caminhos do app Docusaurus e números de linha antigos. Mapa para o código atual:

| Design original | Código atual |
|---|---|
| `events.service.ts:3068-3215` (`syncInternalSnapshot`) | `backend/src/events/events.service.ts:4451-4608` (constantes em 4441-4448) |
| Rota `POST /events/internal/snapshot` | `backend/src/events/events.controller.ts:484-494` — `JwtAuthGuard` + `RolesGuard`, `@Roles('admin','event_organizer')` |
| `requireUserToken` (token OAuth do membro) | `backend/src/event-organizer/event-organizer.service.ts:81-89`; único consumidor é `syncInternalSnapshot` |
| `GitHubDBService.createPRWithFiles` | `backend/src/github-db/github-db.service.ts:444`; em `EventsService` só é usado pelo force-sync (construtor em `events.service.ts:201`) |
| Botão force-sync em `src/pages/admin/eventos.tsx` | Ilha `frontend/src/components/islands/admin/eventos/`: hook `useEventosData.ts:182-224`, alerta `HubAlerts.tsx:40-66`, tipo `SnapshotResult` em `types.ts:132`; página `frontend/src/pages/admin/eventos.astro` |
| Workflow de sync | `.github/workflows/sync-event-snapshots.yml` — gatilhos `workflow_dispatch` (input `full_consolidation`) + `schedule` horário (`0 * * * *`); `permissions: contents: write`; concurrency `sync-event-snapshots` com `cancel-in-progress: true`; token via GitHub App (`vars.GH_APP_ID` / `secrets.GH_APP_PRIVATE_KEY`); commit direto em `main` |
| Script de sync | `scripts/sync-events.mjs` — `processInternalSource()` (linhas 1928-1957) busca `GET {INTERNAL_EVENTS_API_URL}/events/public/managed` com fallback ao cache; overrides de `GET /events/overrides/public`; `applyOverride` já é exportado (linha 2016) para reuso em testes |
| Testes do sync | `scripts/sync-events.test.mjs` (`node --test`, rodado por `npm run test:scripts` = `node --test scripts/*.test.mjs`) |
| Teste estático de workflow (padrão) | `scripts/publish-backend-workflow.test.mjs` — `readFileSync` + asserts de string sobre o YAML |
| Dispatch já existente no repo (padrão de referência) | `scripts/sync-analytics.mjs:36-101` — dispara `workflow_dispatch` em `codaqui/dados` com PAT `DADOS_DISPATCH_TOKEN`, trata 204 como sucesso |
| Auditoria | `AuditAction.EVENT_INTERNAL_SYNCED` em `backend/src/audit/entities/audit-log.entity.ts:101`; categoria default `operational` em `backend/src/audit/audit-category.ts`; asserção explícita em `audit-category.spec.ts:70` |
| Guards/roles | `JwtAuthGuard`, `RolesGuard`, `@Roles(...)`; `EventsService.assertGlobalManager` (`events.service.ts:402-408`) exige `event_organizer` ou `admin` via `canManageAll` |
| Hooks de ciclo de vida | `publishEvent` (`events.service.ts:1072`), `cancelEvent` (:1101), `updateEvent` (:997) — todos salvam e auditam hoje |
| Overrides | `EventOverridesService.upsert`/`remove` (`backend/src/events/event-overrides.service.ts:69-154`) já auditam; `sourceKey` interno é `internal:codaqui` |
| Env no backend | sem `ConfigService` no módulo; `process.env` lido direto com defaults (`github-db.service.ts:104-120`: `GITHUB_REPO_OWNER`/`GITHUB_REPO_NAME`/`GITHUB_BASE_BRANCH`) |
| Docs que citam o fluxo legado | `DEVELOPMENT.md:459` (fluxo GitHub-as-Database "usado apenas pelo force-sync"), `docs/modules/events/CODE_MANUAL.md:96` (passo 4 do snapshot), tabela de secrets em `DEVELOPMENT.md:693-707` |

Versão atual em develop: **1.17.0** (frontend/backend). Alvo desta release: **1.20.0**.

Todos os números de linha citados neste plano são **âncoras de navegação revalidadas em 2026-11-30 sobre develop/1.17.0 — não são estáveis**. Re-grep obrigatório antes de cada task; para os arquivos do hub admin de eventos, o Gate G1 abaixo é bloqueante.

### 2.1 Gate G1 — dependência da 1.19.0 (frontend compartilhado)

A release 1.19.0 (plano `2026-11-30-events-uiux-1-19-0.md`) altera os mesmos arquivos do hub admin que a Task 7 deste plano: `useEventosData.ts` (`fetchEvents` passa a aceitar `search`/`community`), `types.ts` (`matchesSearch` ampliado, helpers de query string, `buildEventPayload`/`buildTicketPayload`), `HubAlerts.tsx` e dialogs do hub (deep-links `?override=`, `?organizers=1`, override de metadados no hub) e `__tests__/eventos.test.tsx` (novos casos). Regras:

1. **Ordem de execução:** a Task 7 só inicia após o merge da 1.19.0 em develop. Se a 1.20.0 for executada antes, revalidar este plano inteiro contra o estado real e registrar a emenda na PR.
2. **Re-grep antes do primeiro teste da Task 7:** localizar as âncoras vigentes com `grep -n "useAdminEventosSnapshot\|handleSnapshot\|SnapshotResult\|snapshotResult" frontend/src/components/islands/admin/eventos/` e atualizar as referências desta task no plano — os números de 1.17.0 não são tratados como estáveis.
3. **Preservação do comportamento 1.19.0:** o cutover altera somente o fluxo de snapshot (`handleSnapshot`, `SnapshotResult` e o bloco de alertas de snapshot em `HubAlerts.tsx`). Busca/filtros do hub, estado na URL, deep-links e o dialog de override de metadados introduzidos na 1.19.0 permanecem intactos — em caso de conflito, resolve-se a favor da 1.19.0 e registra-se na PR.

## 3. Decisões de segurança e desenho (S1–S8)

- **S1 — Allow-list exata de `event_type`:** o único `event_type` despachado é a constante `sync-event-snapshots` (definida uma única vez em `EventSyncDispatchService.EVENT_TYPE`, nunca vinda de input). No workflow, `on.repository_dispatch.types: [sync-event-snapshots]` — qualquer outro `event_type` enviado ao repo é ignorado pelo workflow.
- **S2 — Chamador autenticado e autorização:** o endpoint manual novo (`POST /events/internal/sync-trigger`) usa o mesmo padrão do legado: `JwtAuthGuard` + `RolesGuard` + `@Roles('admin','event_organizer')` + `assertGlobalManager` no service (defesa em profundidade). Os hooks automáticos rodam no backend após mutações já autorizadas. O token GitHub nunca sai do backend: nada de dispatch no cliente (o design já descartou essa alternativa).
- **S3 — Permissão mínima do token:** fine-grained PAT (ou token de GitHub App) restrito **somente ao repositório `codaqui/institucional`**, com a permissão **"Contents: write"** — exigência documentada do endpoint `POST /repos/{owner}/{repo}/dispatches` para tokens fine-grained (o design dizia "escopo actions"; a doc oficial do endpoint `dispatches` pede Contents write — ver D1). Sem outras permissões além da `Metadata: read` obrigatória. Armazenado como env `GITHUB_DISPATCH_TOKEN` no backend (Coolify), nunca em `vars`/frontend; documentado em `.env.example` e `DEVELOPMENT.md`. Sem o token, o serviço é no-op (`not_configured`) — dev e testes nunca despacham.
- **S4 — Validação de payload/ref:** `repository_dispatch` **não aceita `ref`** — o workflow sempre roda a partir do branch default (`main`), então ref arbitrário é impossível por construção (vantagem sobre `workflow_dispatch`, que aceita `ref`). `client_payload` carrega somente `{reason, actorHandle?}`: `reason` é união fechada (`event_published | event_updated | event_canceled | override_saved | manual_trigger`), `actorHandle` é sanitizado (`[^a-zA-Z0-9-]` removido, máx. 39 chars). O workflow **não consome `client_payload`** em nenhum step — garantido por teste estático.
- **S5 — Rejeição de workflow/ref arbitrário:** o endpoint `dispatches` não permite escolher workflow nem ref; só dispara workflows que declaram o `event_type` correspondente. O token não tem permissão de alterar workflows além do que `Contents: write` já implicaria — mitigação: token restrito a 1 repo, segredo no backend, rotação documentada. Alternativa mais estrita (D1): `workflow_dispatch` no workflow específico exige apenas `Actions: write`, mas aceita `ref` — se escolhida, o backend fixa `ref: "main"` em constante e rejeita qualquer outro valor.
- **S6 — Concorrência e idempotência:** o sync é idempotente (regenera do banco a cada run); o concurrency group `sync-event-snapshots` (`cancel-in-progress: true`) serializa runs — um dispatch durante run em andamento cancela e recomeça do estado mais recente (auto-recuperação, última escrita vence). Backend aplica debounce de 60s em memória (`DEBOUNCE_MS = 60_000`): rajadas de publish/edit coalescem em 1 dispatch. Rate limit do GitHub (500 dispatches/hora/repo) é folgado para o volume.
- **S7 — Auditoria e logs sem segredos:** nova ação `AuditAction.EVENT_SYNC_DISPATCHED = 'event.sync_dispatched'` registrada em toda tentativa com `details: {reason, outcome, httpStatus?}` + `actorId`/`actorHandle` quando houver. Nunca logar/gravar token, header `Authorization` ou payload completo. Logs usam `Logger` do Nest com a mesma regra.
- **S8 — Falha e retry:** timeout de 10s (`AbortController`); resposta não-204 → `github_error` + `httpStatus`; exceção/abort → `network_error`; ambos sem throw. Hooks são fire-and-forget (`.catch` com warn) — falha de dispatch **nunca** derruba publish/cancel/update/override. Não há fila de retry: o schedule horário é o backstop natural (pior caso = comportamento atual) e o botão admin permite retry manual imediato. 204 é o único sucesso.

## Global Constraints

- **Ratificação antes de execução:** seção 1 é gate obrigatório; D1–D5 respondidas por escrito.
- **Nenhuma migration de banco.** O design não exige mudança de schema: `AuditAction` é enum TypeScript persistido em coluna varchar existente (`audit_logs.action`). Se qualquer task concluir que precisa de migration, pare e escale — não crie.
- **`static/events/**` continua sendo escrito somente pelo workflow** (regra "generated-by-workflow"). Backend nunca commita snapshot; `scripts/compare-internal-snapshot.mjs` é estritamente read-only (GETs + leitura de disco).
- **Comportamento atual do sync preservado:** `schedule` horário, `workflow_dispatch` com `full_consolidation`, `scripts/sync-events.mjs`, `events.config.json` e o step de commit permanecem funcionalmente idênticos; o gatilho novo é aditivo.
- **Nenhum dispatch real em verificação rotineira:** testes de backend usam `fetch` mockado; o workflow é validado estaticamente; testes de script usam API falsa local (`node:http`) e diretórios temporários. Piloto ao vivo somente na Task 9, com autorização explícita.
- **Legado só morre após paridade:** `syncInternalSnapshot`, a rota `/events/internal/snapshot` e o uso de `GitHubDBService` em `EventsService` permanecem até a Task 10, que exige a evidência de dual-run da Task 9.
- **Token fora de código e de logs:** `GITHUB_DISPATCH_TOKEN` só existe em env/secret; nenhum teste usa valor real; nenhum assert imprime o valor.
- **Permissões de evento inalteradas:** nenhuma role global nova; `assertGlobalManager`/`canManageAll` seguem a matriz de `docs/modules/events/ROLES.md`.
- **Versões iguais:** `frontend/package.json`, `backend/package.json` e lockfiles em **1.20.0** na Task 11, com entrada no `CHANGELOG.md`.
- **TDD RED→GREEN por task, commit por task** (`feat(eventos): ...` / `test(eventos): ...` / `docs(eventos): ...` / `refactor(eventos): ...` / `chore(release): ...`).
- **Sem merge/deploy nesta execução:** push e PR somente ao final; redeploy do backend no Coolify é operação manual fora deste plano (exceto o passo autorizado da Task 9).

## Review Focus

1. **Vazamento de token em log/auditoria/erro** — um `Logger.warn` com o erro cru do `fetch` ou um `details` de auditoria com headers vazaria o PAT. Esperado: nenhum caminho registra `Authorization`/token. → Teste na Task 1 (spy de logger + auditoria em todos os outcomes).
2. **Rajada de publishes gerando tempestade de dispatches** — 5 publishes em 30s devem virar 1 dispatch. Esperado: debounce de 60s coalesce; o schedule horário continua existindo. → Teste na Task 1 (timers falsos).
3. **Falha do GitHub derrubando ação do admin** — publish/cancel/update/override não podem falhar porque o dispatch falhou. Esperado: fire-and-forget com catch; endpoint manual retorna 200 com `reason` de falha. → Testes nas Tasks 2, 3 e 4.
4. **Injeção via `client_payload` no workflow** — um token vazado permite enviar payload arbitrário; se algum step usasse `github.event.client_payload` em `run`, viraria execução remota. Esperado: workflow não referencia `client_payload` em lugar nenhum e checkout não usa `ref` vindo de payload. → Teste estático na Task 5.
5. **Falso positivo de paridade** — comparar só IDs de eventos deixaria passar drift de campos, arquivo órfão de evento despublicado ou override não aplicado. Esperado: comparação profunda por evento + detecção de órfãos + overrides reaplicados do endpoint público. → Testes na Task 6 (uma classe de drift por teste).

## Mapa de arquivos

**Criar:**
- `backend/src/events/event-sync-dispatch.service.ts` — serviço de dispatch (S1–S8).
- `backend/src/events/event-sync-dispatch.service.spec.ts` — testes do serviço.
- `scripts/compare-internal-snapshot.mjs` — comparação read-only de paridade (dual-run).
- `scripts/compare-internal-snapshot.test.mjs` — testes com fixtures + API falsa local.
- `scripts/sync-event-snapshots-workflow.test.mjs` — validação estática do workflow (padrão de `publish-backend-workflow.test.mjs`).

**Modificar:**
- `.github/workflows/sync-event-snapshots.yml` — adicionar gatilho `repository_dispatch` (somente).
- `backend/src/events/events.module.ts` — registrar `EventSyncDispatchService` em `providers`.
- `backend/src/events/events.service.ts` — hooks em `publishEvent` (:1072), `cancelEvent` (:1101), `updateEvent` (:997); método `requestInternalSync`; **Task 10:** remover `syncInternalSnapshot` (:4451-4608), constantes (:4441-4448), `githubDb` do construtor (:201) e import (:44) se ficarem sem uso.
- `backend/src/events/events.controller.ts` — nova rota `internal/sync-trigger` junto à :484; **Task 10:** remover a rota legada :484-494.
- `backend/src/events/events.controller.spec.ts` — mock + testes da rota nova; **Task 10:** remover mock/teste do legado (:57).
- `backend/src/events/events.service.spec.ts` — testes dos hooks de ciclo de vida.
- `backend/src/events/events-external.spec.ts` — **Task 10:** remover o `describe('syncInternalSnapshot')` (:1341-1487) e mocks associados (:185-191).
- `backend/src/events/event-overrides.service.ts` — hook em `upsert` (:69) e `remove` (:123) quando `sourceKey === 'internal:codaqui'`.
- `backend/src/events/event-overrides.service.spec.ts` (ou spec existente do service) — testes do hook.
- `backend/src/audit/entities/audit-log.entity.ts` — `EVENT_SYNC_DISPATCHED = 'event.sync_dispatched'` junto a :101.
- `backend/src/audit/audit-category.spec.ts` — asserção explícita da categoria (junto a :70); `audit-category.ts` só muda se a categoria default deixar de ser `operational`.
- `frontend/src/components/islands/admin/eventos/useEventosData.ts` — `handleSnapshot` (:189-214) chama o endpoint novo e trata o novo resultado (âncora 1.17.0 — Gate G1, seção 2.1).
- `frontend/src/components/islands/admin/eventos/types.ts` — novo `SnapshotResult` (:132) (âncora 1.17.0 — Gate G1).
- `frontend/src/components/islands/admin/eventos/HubAlerts.tsx` — alertas sem PR (:40-66) (âncora 1.17.0 — Gate G1).
- `frontend/src/components/islands/admin/eventos/__tests__/eventos.test.tsx` — testes do novo fluxo (arquivo alterado pela 1.19.0 — Gate G1).
- `.env.example` — `GITHUB_DISPATCH_TOKEN` + `EVENT_SYNC_DISPATCH_DRY_RUN` na seção GitHub-as-Database (:73-92).
- `DEVELOPMENT.md` — nota do fluxo legado (:459) e tabela de secrets (:693-707).
- `docs/modules/events/CODE_MANUAL.md` — passo 4 do snapshot (:96).
- `docs/adrs/001-event-platform.md` — adendo de decisão (Camada 3).
- `CHANGELOG.md` — entrada da release (Task 11).
- `docs/plans/README.md` — status deste plano no índice, **somente na Task 11**: este plano autoriza explicitamente a atualização do índice na PR de release (diferente dos planos irmãos 1.19.0/1.22.0, em que o índice fica a cargo do mantenedor); as demais regras de fonte de verdade da lista "Não tocar" permanecem.
- `docs/plans/events-sync-improvements/MAP.md` — status L3 (Task 10).
- `frontend/package.json`, `backend/package.json`, `frontend/package-lock.json`, `backend/package-lock.json` — 1.20.0 (Task 11).
- `AGENTS.md` — **somente verificar:** não há menção ao force-sync via PR em 2026-11-30; se surgir menção até a execução, remover na Task 8.

**Não tocar:** `scripts/sync-events.mjs` (importa-se `applyOverride` sem modificá-lo), `events.config.json`, demais workflows, `frontend/tenants.config.mjs`, qualquer arquivo em `static/`.

---

### Task 1: `EventSyncDispatchService` (núcleo do dispatch)

**Files:**
- Create: `backend/src/events/event-sync-dispatch.service.ts`
- Test: `backend/src/events/event-sync-dispatch.service.spec.ts`

**Interfaces:**
- Produces (consumido pelas Tasks 2, 3 e 4):
  ```ts
  export type EventSyncDispatchReason =
    | 'event_published' | 'event_updated' | 'event_canceled'
    | 'override_saved' | 'manual_trigger';
  export type EventSyncDispatchResult =
    | { dispatched: true }
    | { dispatched: false;
        reason: 'not_configured' | 'debounced' | 'dry_run' | 'github_error' | 'network_error';
        httpStatus?: number };
  @Injectable()
  export class EventSyncDispatchService {
    static readonly EVENT_TYPE = 'sync-event-snapshots';
    static readonly DEBOUNCE_MS = 60_000;
    static readonly TIMEOUT_MS = 10_000;
    constructor(private readonly auditService: AuditService) {}
    triggerSnapshotSync(input: {
      reason: EventSyncDispatchReason;
      actor?: { id: string; handle: string };
    }): Promise<EventSyncDispatchResult>;
  }
  ```
- Comportamento (S1–S8): env lidas **em tempo de chamada** (facilita teste): `GITHUB_DISPATCH_TOKEN` (ausente → `not_configured`, fetch não chamado), `EVENT_SYNC_DISPATCH_DRY_RUN === 'true'` → `dry_run`, `GITHUB_REPO_OWNER`/`GITHUB_REPO_NAME` com defaults `codaqui`/`institucional` (mesmo padrão de `github-db.service.ts:104-108`). POST `https://api.github.com/repos/{owner}/{repo}/dispatches` com headers `Authorization: Bearer`, `Accept: application/vnd.github+json`, `X-GitHub-Api-Version: 2022-11-28` e body `{event_type: EVENT_TYPE, client_payload: {reason, actorHandle?}}`; `actorHandle` sanitizado (`replace(/[^a-zA-Z0-9-]/g, '').slice(0, 39)`). Debounce em memória (`lastDispatchAt`); 204 → sucesso; demais status → `github_error` com `httpStatus`; throw/abort → `network_error`. Toda tentativa gera `auditService.log({action: EVENT_SYNC_DISPATCHED, actorId?, actorHandle?, targetType: 'event-sync', details: {reason, outcome, httpStatus?}})` — o enum da Task 2 pode ser referenciado já; se a Task 1 for executada antes da 2, criar o enum nesta task e a categoria na 2.

- [ ] **Step 1: Escrever os testes (RED)** em `event-sync-dispatch.service.spec.ts` com `jest.spyOn(globalThis, 'fetch')` mockado e `AuditService` mockado; salvar/restaurar `process.env` por teste. Casos e asserções:
  1. `sem GITHUB_DISPATCH_TOKEN retorna not_configured e não chama fetch` — resultado `{dispatched:false, reason:'not_configured'}`; `fetch` 0 chamadas; auditoria registrada com `outcome: 'not_configured'`.
  2. `despacha com event_type fixo, payload mínimo e headers corretos` — env token `t`, chamar com `{reason:'manual_trigger', actor:{id:'u1', handle:'octocat'}}`, fetch resolve `{status:204}`; assert URL exata `https://api.github.com/repos/codaqui/institucional/dispatches`; `init.method === 'POST'`; `init.headers.Authorization === 'Bearer t'`; body parseado deep-equal `{event_type:'sync-event-snapshots', client_payload:{reason:'manual_trigger', actorHandle:'octocat'}}`; resultado `{dispatched:true}`.
  3. `respeita GITHUB_REPO_OWNER/GITHUB_REPO_NAME do ambiente` — env `foo`/`bar` → URL `.../repos/foo/bar/dispatches`.
  4. `sanitiza actorHandle` — handle `'octo cat!\nX'` → `client_payload.actorHandle === 'octocatX'`; handle com 60 chars → truncado em 39.
  5. `debounce coalesce chamadas em 60s` — duas chamadas seguidas → fetch 1 vez, segunda `{dispatched:false, reason:'debounced'}`; avançar `Date.now` em 61s (spy em `Date.now` ou fake timers) → fetch 2 vezes.
  6. `dry_run não chama fetch` — `EVENT_SYNC_DISPATCH_DRY_RUN='true'` → `{dispatched:false, reason:'dry_run'}`.
  7. `status não-204 vira github_error sem throw` — fetch resolve `{status:422}` → `{dispatched:false, reason:'github_error', httpStatus:422}`.
  8. `falha de rede vira network_error sem throw` — fetch rejeita `new Error('aborted')` → `{dispatched:false, reason:'network_error'}`.
  9. `nenhum log/auditoria contém o token` — em todos os casos acima, serializar as chamadas de `auditService.log` e do `Logger` (spy em `warn`/`log`) e assertar que `JSON.stringify(calls)` não contém o valor do token nem a substring `Authorization`.
- [ ] **Step 2: Rodar e ver falhar** — `cd backend && npx jest event-sync-dispatch --silent` → FAIL (módulo inexistente).
- [ ] **Step 3: Implementar** `event-sync-dispatch.service.ts` conforme Interfaces acima (fetch global do Node 24, `AbortController` com `TIMEOUT_MS`, `Logger` Nest). Corpo livre, exceto: `EVENT_TYPE` constante de módulo; nenhum `console.log`; nenhum dado além de `{reason, actorHandle}` no payload.
- [ ] **Step 4: Rodar e ver passar** — `cd backend && npx jest event-sync-dispatch --silent` → PASS (9 testes).
- [ ] **Step 5: Commit** — `git add backend/src/events/event-sync-dispatch.service.ts backend/src/events/event-sync-dispatch.service.spec.ts backend/src/audit/entities/audit-log.entity.ts && git commit -m "feat(eventos): adiciona serviço de dispatch de sync via repository_dispatch"` (incluir o enum se criado aqui).

### Task 2: Auditoria, wiring no módulo e hooks de ciclo de vida

**Files:**
- Modify: `backend/src/audit/entities/audit-log.entity.ts` (:101), `backend/src/audit/audit-category.spec.ts` (:70), `backend/src/events/events.module.ts` (providers), `backend/src/events/events.service.ts` (:997, :1072, :1101, construtor :201), `backend/src/events/events.service.spec.ts`

**Interfaces:**
- Consumes: `EventSyncDispatchService.triggerSnapshotSync` (Task 1).
- Produces: `EventsService.requestInternalSync(user: JwtPayload): Promise<EventSyncDispatchResult>` (usado na Task 4); helper privado `EventsService.fireSnapshotSync(reason, user): void` (fire-and-forget com `.catch` + `Logger.warn`).

- [ ] **Step 1: Testes RED** em `events.service.spec.ts` (seguir o padrão de mocks existente; adicionar `eventSyncDispatch: { triggerSnapshotSync: jest.fn().mockResolvedValue({dispatched:true}) }` aos providers do módulo de teste):
  1. `publishEvent dispara dispatch com reason event_published após salvar` — assert `triggerSnapshotSync` chamado 1x com `{reason:'event_published', actor:{id, handle}}` do usuário.
  2. `publishEvent succeed mesmo se dispatch rejeita` — mock rejeita; `await publishEvent(...)` resolve o evento; warn logado.
  3. `cancelEvent dispara event_canceled` — idem.
  4. `updateEvent em rascunho não dispara` — evento `status: draft`; `triggerSnapshotSync` 0 chamadas.
  5. `updateEvent em publicado dispara event_updated` — evento `status: published`; 1 chamada.
  6. `requestInternalSync exige manager global` — usuário sem roles → rejeita `ForbiddenException`; com `admin` → retorna o resultado do dispatch com `reason:'manual_trigger'`.
  7. Em `audit-category.spec.ts`: asserção de que `EVENT_SYNC_DISPATCHED` tem categoria `operational` (mesmo bloco de `EVENT_INTERNAL_SYNCED`, :70).
- [ ] **Step 2: Rodar e ver falhar** — `cd backend && npx jest events.service audit-category --silent` → FAIL (`requestInternalSync`/enum inexistentes).
- [ ] **Step 3: Implementar** — adicionar `EVENT_SYNC_DISPATCHED = 'event.sync_dispatched'` ao enum (se ainda não criado na Task 1); registrar `EventSyncDispatchService` em `providers` de `events.module.ts`; injetar no construtor de `EventsService`; implementar `fireSnapshotSync` (void + catch) e chamá-lo **após** `eventRepo.save` + auditoria existente em `publishEvent`/`cancelEvent`, e em `updateEvent` somente quando `event.status === ManagedEventStatus.PUBLISHED`; implementar `requestInternalSync` com `assertGlobalManager`.
- [ ] **Step 4: Rodar e ver passar** — `cd backend && npx jest events.service audit-category event-sync-dispatch --silent` → PASS.
- [ ] **Step 5: Commit** — `git add backend/src && git commit -m "feat(eventos): dispara sync de snapshot nos ciclos de vida de eventos"`.

### Task 3: Hook de override interno (`internal:codaqui`)

**Files:**
- Modify: `backend/src/events/event-overrides.service.ts` (:69-154), spec do service (mesmo diretório; se não houver spec própria, criar `event-overrides.service.spec.ts` seguindo o padrão de `events.service.spec.ts`)

**Interfaces:**
- Consumes: `EventSyncDispatchService.triggerSnapshotSync` (Task 1).
- Produces: `upsert`/`remove` disparam `{reason:'override_saved'}` somente quando `sourceKey === 'internal:codaqui'`, após save/remove + auditoria existente, fire-and-forget.

- [ ] **Step 1: Testes RED** — `upsert com sourceKey internal:codaqui dispara override_saved` (1 chamada); `upsert com outro sourceKey não dispara` (0 chamadas); `remove com internal:codaqui dispara override_saved`; `falha do dispatch não impede upsert` (mock rejeita; upsert resolve).
- [ ] **Step 2: Rodar e ver falhar** — `cd backend && npx jest event-overrides --silent` → FAIL.
- [ ] **Step 3: Implementar** — injetar o serviço no construtor e disparar nos dois métodos com o mesmo helper fire-and-forget (duplicar 3 linhas ou extrair utilidade local; não criar módulo novo).
- [ ] **Step 4: Rodar e ver passar** — `cd backend && npx jest event-overrides --silent` → PASS.
- [ ] **Step 5: Commit** — `git add backend/src/events && git commit -m "feat(eventos): dispara sync ao salvar override interno"`.

### Task 4: Endpoint manual `POST /events/internal/sync-trigger`

**Files:**
- Modify: `backend/src/events/events.controller.ts` (junto a :484), `backend/src/events/events.controller.spec.ts` (:57)

**Interfaces:**
- Consumes: `EventsService.requestInternalSync` (Task 2).
- Produces: rota `POST /events/internal/sync-trigger` → 200 com corpo `EventSyncDispatchResult` (`{dispatched:true}` ou `{dispatched:false, reason, httpStatus?}`); guards idênticos ao legado (`JwtAuthGuard, RolesGuard`, `@Roles('admin','event_organizer')`, `@ApiBearerAuth('jwt')`). O legado `/events/internal/snapshot` **permanece intacto** até a Task 10.

- [ ] **Step 1: Testes RED** no controller spec — mock `requestInternalSync: jest.fn().mockResolvedValue({dispatched:true})`; teste `POST internal/sync-trigger delega ao service com o usuário do JWT` (assert chamada com `req.user`) e `resposta 200 serializa o resultado do service`. Manter o teste do legado passando.
- [ ] **Step 2: Rodar e ver falhar** — `cd backend && npx jest events.controller --silent` → FAIL (rota inexistente).
- [ ] **Step 3: Implementar** a rota com `@ApiOperation({summary: '🔒 Disparar sync do snapshot internal:codaqui via repository_dispatch (sem PR) [admin | event_organizer]'})`, posicionada **antes** de qualquer rota `@Get(':id')`-like conflitante (mesma atenção de ordenação documentada em `events.module.ts`).
- [ ] **Step 4: Rodar e ver passar** — `cd backend && npx jest events.controller events.service event-sync-dispatch event-overrides --silent` → PASS; depois `cd backend && npm run build && npx jest --silent` → suíte inteira verde.
- [ ] **Step 5: Commit** — `git add backend/src && git commit -m "feat(eventos): expõe POST /events/internal/sync-trigger sem PR"`.

### Task 5: Gatilho `repository_dispatch` no workflow + validação estática

**Files:**
- Modify: `.github/workflows/sync-event-snapshots.yml` (bloco `on:`, linhas 3-11)
- Test: `scripts/sync-event-snapshots-workflow.test.mjs` (novo)

**Interfaces:**
- Produces: workflow dispara em `repository_dispatch` com `types: [sync-event-snapshots]`; todo o restante inalterado (schedule, `workflow_dispatch` + `full_consolidation`, `permissions: contents: write`, concurrency, steps, envs do step de sync, commit em `main`).

- [ ] **Step 1: Escrever o teste estático (RED)** `scripts/sync-event-snapshots-workflow.test.mjs` no padrão de `publish-backend-workflow.test.mjs` (`readFileSync` do YAML + `node:test`):
  1. `declara repository_dispatch com allow-list exata` — o YAML contém `repository_dispatch:` seguido de `types: [sync-event-snapshots]`; não contém outro `event_type`.
  2. `preserva gatilhos e permissões existentes` — contém `workflow_dispatch:`, `cron: "0 * * * *"`, e o bloco `permissions:` tem `contents: write` e nenhuma outra chave de permissão.
  3. `mantém serialização` — contém `group: sync-event-snapshots` e `cancel-in-progress: true`.
  4. `não consome client_payload nem ref do evento` — o YAML **não** contém `client_payload` e o step `actions/checkout` não tem chave `ref:`.
  5. `step de sync inalterado` — contém `run: npm run sync:events` e as envs `INTERNAL_EVENTS_API_URL: https://api.codaqui.dev` e `EVENT_OVERRIDES_API_URL: https://api.codaqui.dev/events/overrides/public`.
- [ ] **Step 2: Rodar e ver falhar** — `node --test scripts/sync-event-snapshots-workflow.test.mjs` → FAIL (gatilho ausente).
- [ ] **Step 3: Editar o workflow** — adicionar ao bloco `on:` (sem tocar no resto):
  ```yaml
    repository_dispatch:
      types: [sync-event-snapshots]
  ```
- [ ] **Step 4: Rodar e ver passar** — `node --test scripts/sync-event-snapshots-workflow.test.mjs` → PASS; `npm run test:scripts` → todos verdes.
- [ ] **Step 5: Commit** — `git add .github/workflows/sync-event-snapshots.yml scripts/sync-event-snapshots-workflow.test.mjs && git commit -m "feat(eventos): workflow aceita repository_dispatch sync-event-snapshots"`.

### Task 6: Script de paridade (dual-run) com API falsa local

**Files:**
- Create: `scripts/compare-internal-snapshot.mjs`
- Test: `scripts/compare-internal-snapshot.test.mjs`

**Interfaces:**
- Consumes: `applyOverride` exportado de `scripts/sync-events.mjs` (:2016) — sem modificá-lo.
- Produces:
  ```js
  export function compareInternalSnapshot({ managedEvents, overrides, sourceIndex, eventFiles, rootIndex })
  // → { ok: boolean, mismatches: string[] }
  // managedEvents: EventItem[] de GET /events/public/managed (payload.events)
  // overrides: array de GET /events/overrides/public (filtrar sourceKey 'internal:codaqui')
  // sourceIndex: conteúdo de static/events/internal/codaqui/index.json
  // eventFiles: Map<string, object> nome-do-arquivo → JSON parseado de static/events/internal/codaqui/<id>.json
  // rootIndex: conteúdo de static/events/index.json
  ```
  CLI: `node scripts/compare-internal-snapshot.mjs [--api <url>] [--dir <path>]` — defaults `--api $INTERNAL_EVENTS_API_URL || http://localhost:3001`, `--dir static/events`; busca `/events/public/managed` e `/events/overrides/public`, lê disco, imprime mismatches e sai 0/1. Read-only: nenhuma escrita em disco ou API.
- Regras de comparação (ignorar apenas `generatedAt` e campos de meta textual `refreshStrategy`/`description` da fonte): (a) conjunto de IDs do índice da fonte == IDs publicados; (b) deep-equal de cada evento do índice contra o evento managed com `applyOverride` aplicado (quando houver override para `internal:codaqui:<id>`) + campos enriquecidos do índice (`source`, `sourceId`, `sourceKey`, `itemPath`, `hasOverride`); (c) cada `<id>.json` em disco tem `event.id` correspondente publicado (órfão = mismatch) e seu `event` casa com o índice; (d) seção `internal:codaqui` do `index.json` raiz: `sources[]` tem exatamente 1 entrada com `itemCount` correto e `events[]` internos == summaries da fonte (mesma ordenação por `startAt`).

- [ ] **Step 1: Testes RED** em `compare-internal-snapshot.test.mjs` (`node:test` + `node:fs/promises` mkdtemp + fixtures inline; uma classe de drift por teste):
  1. `ok quando snapshot espelha API e overrides` — fixture com 2 eventos, 1 override aplicado → `{ok:true, mismatches:[]}`.
  2. `detecta evento publicado ausente do snapshot` — remove 1 do índice → `ok:false`, mismatch nomeia o id.
  3. `detecta arquivo órfão de evento despublicado` — `eventFiles` com `<id>.json` extra → mismatch de órfão.
  4. `detecta drift de campo` — título divergente → mismatch com o campo.
  5. `detecta override não aplicado` — snapshot sem o merge do payload → mismatch.
  6. `detecta seção interna defasada no index raiz` — `itemCount` errado → mismatch.
  7. `CLI end-to-end contra API falsa local` — `node:http.createServer` servindo `/events/public/managed` e `/events/overrides/public` + dir temporário com snapshots coerentes; spawn de `node scripts/compare-internal-snapshot.mjs --api http://127.0.0.1:<porta> --dir <tmp>` → exit 0; repetir com drift → exit 1. **Nenhuma chamada a api.codaqui.dev.**
- [ ] **Step 2: Rodar e ver falhar** — `node --test scripts/compare-internal-snapshot.test.mjs` → FAIL (módulo inexistente).
- [ ] **Step 3: Implementar** o script (fetch com timeout como em `sync-events.mjs:6-14`; comparação profunda com chaves ordenadas; mensagens de mismatch em PT-BR nomeando arquivo/campo).
- [ ] **Step 4: Rodar e ver passar** — `node --test scripts/compare-internal-snapshot.test.mjs` → PASS; `npm run test:scripts` → todos verdes.
- [ ] **Step 5: Commit** — `git add scripts/compare-internal-snapshot.mjs scripts/compare-internal-snapshot.test.mjs && git commit -m "test(eventos): adiciona comparador de paridade do snapshot interno"`.

### Task 7: Cutover do botão admin (frontend)

**Files:**
- Modify: `frontend/src/components/islands/admin/eventos/useEventosData.ts`, `types.ts`, `HubAlerts.tsx`, `__tests__/eventos.test.tsx` — âncoras de 1.17.0 (`useEventosData.ts:182-224`, `types.ts:132`, `HubAlerts.tsx:40-66`) **não estáveis após a 1.19.0**: localizar via Gate G1 (seção 2.1) antes de editar.

**Interfaces:**
- Consumes: `POST /events/internal/sync-trigger` (Task 4) → `EventSyncDispatchResult`.
- Produces: `SnapshotResult` novo em `types.ts`:
  ```ts
  export type SnapshotResult =
    | { kind: "dispatched" }
    | { kind: "debounced" }
    | { kind: "not_configured" }
    | { kind: "failed" };
  ```
  Mapeamento: `dispatched:true` → `dispatched`; `reason:'debounced'` → `debounced`; `reason:'not_configured'|'dry_run'` → `not_configured`; demais → `failed`. `handleSnapshot` chama `authFetch('/events/internal/sync-trigger', { method: "POST" })`.

- [ ] **Step 0 (Gate G1 — bloqueante): Revalidar pós-1.19.0** — confirmar o merge da 1.19.0 em develop (se ainda não mergiou, parar aqui); rodar o re-grep da seção 2.1 e atualizar as âncoras desta task; rodar `cd frontend && npx vitest run src/components/islands/admin/eventos` e confirmar a suíte 1.19.0 verde (busca/filtros do hub, deep-links e override no hub caracterizados pelos testes existentes) **antes** de escrever qualquer teste novo.
- [ ] **Step 1: Testes RED** em `eventos.test.tsx` (padrão existente: `renderWithMui`, `mockAuth`, `authState`; mock de `fetch` global como nos demais testes da ilha):
  1. `clique em sincronizar chama /events/internal/sync-trigger e mostra alerta sem PR` — resposta `{dispatched:true}`; assert `fetch` chamado com path `/events/internal/sync-trigger` e `method: 'POST'`; alerta contém texto de sincronização disparada e **não** contém `PR #` nem link para `github.com/.../pull`.
  2. `resposta debounced mostra aviso de sincronização em andamento`.
  3. `resposta github_error mostra alerta de falha com orientação de retry`.
  4. `erro HTTP (403) mostra mensagem de erro do backend` (padrão `extractErrorMessage` já usado no hook).
- [ ] **Step 2: Rodar e ver falhar** — `cd frontend && npx vitest run src/components/islands/admin/eventos` → FAIL (endpoint/tipo antigos).
- [ ] **Step 3: Implementar** — atualizar `types.ts`, o hook (remover tratamento de `prUrl`/`prNumber`) e `HubAlerts.tsx`: sucesso → `Alert severity="success"` "Sincronização disparada — o workflow atualiza os snapshots e a página de eventos em alguns minutos, sem Pull Request."; `debounced` → `info` "Já existe uma sincronização em andamento; aguarde alguns minutos."; `not_configured` → `info` "Dispatch automático não configurado neste ambiente — o snapshot horário continua valendo."; `failed` → `error` "Falha ao disparar a sincronização. Tente novamente — o snapshot horário continua valendo." Remover o botão de link para PR e o ícone `OpenInNewIcon` se ficar sem uso nesse bloco.
- [ ] **Step 4: Rodar e ver passar** — `cd frontend && npx vitest run src/components/islands/admin/eventos` → PASS; `cd frontend && npm run check && npm run test` → verde.
- [ ] **Step 5: Commit** — `git add frontend/src && git commit -m "feat(eventos): admin dispara sync de snapshot sem PR"`.

### Task 8: Configuração e documentação viva

**Files:**
- Modify: `.env.example` (:73-92), `DEVELOPMENT.md` (:459 e :693-707), `docs/modules/events/CODE_MANUAL.md` (:96), `docs/adrs/001-event-platform.md` (adendo), `AGENTS.md` (somente se houver menção ao force-sync — verificar)

- [ ] **Step 1: `.env.example`** — na seção GitHub-as-Database, adicionar comentado:
  ```
  # Token de máquina (fine-grained PAT ou GitHub App) usado SOMENTE para disparar
  # o workflow de sync de eventos via repository_dispatch (Camada 3). Escopo:
  # repositório codaqui/institucional, permissão "Contents: write". Sem ele o
  # backend não despacha (o sync horário continua) e o admin vê "não configurado".
  # GITHUB_DISPATCH_TOKEN=
  # EVENT_SYNC_DISPATCH_DRY_RUN=true  # loga o dispatch sem chamar o GitHub
  ```
- [ ] **Step 2: `DEVELOPMENT.md`** — ajustar a nota de :459 (o fluxo GitHub-as-Database com token do membro deixa de ser usado pelo force-sync após a 1.20.0; o force-sync vira dispatch de máquina) e adicionar `GITHUB_DISPATCH_TOKEN` à tabela de secrets com: onde vive (env do backend/Coolify, **não** GitHub Actions), permissão exata (fine-grained, 1 repo, Contents: write), comportamento sem ele (no-op) e como rotacionar.
- [ ] **Step 3: `CODE_MANUAL.md`** — passo 4 do snapshot (:96) passa a descrever: workflow horário, `workflow_dispatch` manual **ou** dispatch automático do backend (hooks de publish/update/cancel/override + botão admin via `POST /events/internal/sync-trigger`); remover a menção a `POST /events/internal/snapshot` **somente na Task 10** — nesta task, marcar o endpoint legado como "(legado, em dual-run até a aposentadoria)".
- [ ] **Step 4: ADR 001** — adendo curto datado: decisão (repository_dispatch com token de máquina, sem PR), alternativas mantidas do design, permissão do token e regra de aposentadoria pós-paridade. Referenciar este plano e o design.
- [ ] **Step 5: Verificar AGENTS.md** — `grep -n "force-sync\|internal/snapshot" AGENTS.md`; se houver ocorrência, atualizar a linha correspondente; se não houver (estado atual), registrar no commit que nada mudou.
- [ ] **Step 6: Commit** — `git add .env.example DEVELOPMENT.md docs && git commit -m "docs(eventos): configuração e decisão do dispatch de sync sem PR"`.

### Task 9: Rollout em estágios, dual-run e evidência de paridade (operação autorizada)

**Sem código. Nenhum passo desta task roda sem autorização explícita do mantenedor registrada na issue/PR. Nenhum passo faz parte dos gates de CI.**

- [ ] **Step 1: Merge e deploy base** — PR das Tasks 1–8 para `develop`, homologação no branch deployment do Pages, PR para `main`, merge e redeploy manual do backend no Coolify **sem** `GITHUB_DISPATCH_TOKEN` configurado. Verificar: backend sobe; `POST /events/internal/sync-trigger` responde `{dispatched:false, reason:'not_configured'}` para admin; schedule horário do workflow continua verde; legado `/events/internal/snapshot` continua funcional.
- [ ] **Step 2: Configurar o token (autorizado)** — criar o fine-grained PAT conforme S3, configurar `GITHUB_DISPATCH_TOKEN` no Coolify, redeploy. Sem publicar nada: chamar o endpoint manual uma vez e confirmar no GitHub (Actions) que um run `repository_dispatch` iniciou e terminou verde, e que o commit (se houver diff) é do `github-actions[bot]` em `main` — comportamento idêntico ao do schedule.
- [ ] **Step 3: Dual-run** — por pelo menos **3 ciclos** (mistura de dispatch automático por publish/edit real autorizado + schedule horário): rodar `node scripts/compare-internal-snapshot.mjs --api https://api.codaqui.dev --dir static/events` após cada run e registrar `ok:true` (o script é read-only; rodar em checkout local atualizado de `main`). Medir a latência publish → commit do snapshot: alvo < 10 min (critério de aceite 1 do design).
- [ ] **Step 4: Evidência e go/no-go** — anexar à PR da Task 10: logs dos runs, saídas `ok:true` do comparador, latências medidas e confirmação de que o botão admin funcionou sem token OAuth do usuário (critério 2). **Sem essa evidência, a Task 10 não começa.**
- [ ] **Rollback em qualquer estágio** — remover `GITHUB_DISPATCH_TOKEN` + redeploy (hooks viram no-op; schedule horário segue); se o workflow precisar ser revertido, `git revert` do commit da Task 5 (o gatilho é inerte sem dispatches); o endpoint legado permanece disponível até a Task 10 como fallback manual.

### Task 10: Aposentadoria do force-sync legado (somente após paridade)

**Pré-requisito bloqueante:** evidência da Task 9 anexada e aprovada.

**Files:**
- Modify: `backend/src/events/events.service.ts` (remover :4441-4608 e `githubDb`/import se sem uso), `events.controller.ts` (remover :484-494), `events.controller.spec.ts` (:57), `events-external.spec.ts` (:185-191, :1341-1487), `docs/modules/events/CODE_MANUAL.md` (:96), `DEVELOPMENT.md` (:459), `docs/plans/events-sync-improvements/MAP.md` (status L3)

- [ ] **Step 1: Verificar o que ficou morto** — `grep -rn "createPRWithFiles\|requireUserToken\|githubDb" backend/src/events backend/src/event-organizer`: confirmar que em `EventsService` só o bloco legado usa `githubDb`; confirmar consumidores restantes de `requireUserToken` (em 2026-11-30 só `syncInternalSnapshot`). **Não remover** `GithubDbModule`/`GitHubDBService` (usados por `event-organizer` e `app.module`) nem `getGithubAccessToken` em `members` sem evidência de morte — atualizar comentários que citarem o force-sync (ex.: `event-organizer.service.ts:76-80`, `members.service.ts:277-281`).
- [ ] **Step 2: Teste RED de ausência** — ajustar `events.controller.spec.ts` removendo o mock `syncInternalSnapshot` e qualquer teste da rota antiga; adicionar asserção de que `POST /events/internal/snapshot` não existe mais (404) no spec de controller, se o padrão do projeto permitir; rodar `cd backend && npx jest events --silent` → FAIL apenas onde o código legado ainda existe.
- [ ] **Step 3: Remover** — método `syncInternalSnapshot`, constantes `INTERNAL_DIR`/`INTERNAL_SOURCE_KEY`/`INTERNAL_REFRESH_STRATEGY`, rota legada, `githubDb` do construtor/imports de `events.service.ts` (se sem uso), describe e mocks do legado em `events-external.spec.ts`. Atualizar `CODE_MANUAL.md` (:96) removendo a menção ao endpoint legado e `DEVELOPMENT.md` (:459) fechando a nota do fluxo.
- [ ] **Step 4: Rodar e ver passar** — `cd backend && npm run build && npx jest --silent` → suíte inteira verde; `grep -rn "createPRWithFiles" backend/src/events` → 0 ocorrências (critério de aceite 3 do design).
- [ ] **Step 5: Atualizar MAP.md** — marcar L3 como implementada com data e evidência (link da PR).
- [ ] **Step 6: Commit** — `git add backend docs && git commit -m "refactor(eventos): remove force-sync legado via PR após paridade do dispatch"`.

### Task 11: Release 1.20.0 — gates, revisão de segurança independente e PR

- [ ] **Step 1: Versões e índice** — `frontend/package.json`, `backend/package.json` e os dois lockfiles para **1.20.0**; entrada no `CHANGELOG.md` (minor: dispatch de sync sem PR + aposentadoria do force-sync legado; **sem migration** — registrar explicitamente); status deste plano atualizado no próprio arquivo e em `docs/plans/README.md`. **Atualização do índice explicitamente permitida aqui:** diferente dos planos irmãos 1.19.0/1.22.0 (que deixam `docs/plans/README.md` a cargo do mantenedor na release), este plano executa a atualização do índice somente nesta task, na PR de release da 1.20.0; todas as demais regras de fonte de verdade (lista "Não tocar") permanecem intactas.
- [ ] **Step 2: Gates completos** — `npm run test:scripts`; `cd backend && npm run build && npx jest --silent`; `cd frontend && npm run check && npm run test`; `make astro-verify`; `make astro-verify-tenants`. Todos verdes.
- [ ] **Step 3: Revisão de segurança independente (obrigatória)** — revisor que não implementou as Tasks 1–10 revisa o range completo com este checklist, usando superpowers:requesting-code-review:
  1. Token: escopo mínimo (1 repo, Contents: write), origem (env/secret), nenhuma ocorrência em código, logs, auditoria ou testes com valor real;
  2. `event_type` único e constante; workflow com allow-list de 1 tipo e zero consumo de `client_payload`;
  3. Endpoint manual com os 3 níveis de autorização (guard, roles, assertGlobalManager);
  4. Debounce, timeout e fire-and-forget presentes e testados;
  5. Nenhuma escrita nova em `static/` fora do workflow; comparador read-only;
  6. Legado removido sem órfãos (`createPRWithFiles` fora de `EventsService`, comentários atualizados);
  7. Critical/Important encontrados são corrigidos antes do PR.
- [ ] **Step 4: Push e PR** — push com o usuário configurado do mantenedor, PR para `develop` referenciando este plano, o design e a evidência da Task 9. **Nenhum merge/deploy é executado por este plano.**
- [ ] **Step 5: Commit final** — `git commit -m "chore(release): prepara 1.20.0 — sync de eventos sem PR"`.

## Verificação final (resumo dos comandos)

```bash
npm run test:scripts                                  # scripts .mjs (sync, workflow estático, comparador)
cd backend && npm run build && npx jest --silent      # backend completo
cd frontend && npm run check && npm run test          # frontend completo
make astro-verify                                     # gate do site codaqui
make astro-verify-tenants                             # gate dos tenants
node scripts/compare-internal-snapshot.mjs --api http://localhost:3001 --dir static/events   # paridade local (API local/falsa)
```

Critérios de aceite do design (todos verificáveis nas Tasks 9–11): (1) publish em produção reflete no site em < 10 min sem ação manual e sem PR; (2) botão admin funciona sem token OAuth do usuário; (3) `syncInternalSnapshot` removido, zero `createPRWithFiles` em `EventsService`; (4) schedule horário continua verde (regressão zero).

## Decisões abertas (ratificar antes da execução — seção 1)

- **D1 — Permissão do token:** o endpoint `dispatches` (repository_dispatch) exige **"Contents: write"** em token fine-grained, mais amplo que o "actions" citado no design. Alternativa: usar `workflow_dispatch` (`POST /repos/{owner}/{repo}/actions/workflows/sync-event-snapshots.yml/dispatches`) com **"Actions: write"**, fixando `ref: "main"` em constante no backend (o endpoint aceita `ref` — validação obrigatória). Recomendação do plano: manter `repository_dispatch` (sem `ref` por construção, S4/S5) e aceitar `Contents: write` restrito a 1 repo; ratificar ou trocar.
- **D2 — Janela de debounce:** 60s (design) — confirmar ou ajustar (ex.: 30s/120s).
- **D3 — Hook de override:** o design marca como opcional; este plano inclui `upsert`/`remove` de `internal:codaqui` (Task 3). Confirmar inclusão.
- **D4 — Endpoint novo vs. reaproveitar `/events/internal/snapshot`:** plano cria `/events/internal/sync-trigger` e mantém o legado até a Task 10 (dual-run seguro). Alternativa: trocar o comportamento da rota existente na Task 4 e aposentar só o método. Confirmar.
- **D5 — Piloto ao vivo:** autorizar explicitamente o escopo da Task 9 (quantos publishes reais de teste, em qual janela, e quem executa). Sem essa autorização, a release sai sem a Task 10 (legado permanece) e o critério 3 fica para a release seguinte — registrar essa decisão no CHANGELOG se ocorrer.
