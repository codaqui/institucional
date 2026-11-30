<!-- AGENT-INDEX
purpose: Plano TDD da release 1.22.0 — gate de validação do inventário do frontend, remoção de dead code somente com evidência de uso e consolidação incremental de duplicatas comprovadas, sem broad rewrite.
audience: Implementadores e revisores.
status: Não executado; execução depende da revisão das mudanças até 1.21.0 — as âncoras de arquivo/linha deste plano foram levantadas em 1.17.0 (develop) e devem ser revalidadas.
sections:
  - Global Constraints
  - Review Focus
  - Dependência de execução (1.18.0–1.21.0)
  - Mapa de arquivos
  - Task 1 a Task 9
  - Fora de escopo e critérios de parada
related-docs:
  - ../../plans/frontend-jornadas/README.md — inventário vivo do frontend e roadmap de ondas (spec deste plano).
  - ../../plans/pos-1-0/README.md — roadmap pós-1.0.0 (candidato "Consolidação de frontend — ondas 2/3").
  - ../../plans/frontend-jornadas/2026-11-24-followup-links-discovery.md — gate de links/órfãs planejado para a 1.18.0 (reutilizado aqui, não recriado).
  - ../../modules/MONOREPO_OPERATIONS.md — tokens, proxy, paginação, anti-patterns e checklist de PR.
agent-protocol:
  - Executar com TDD em branch feat/ a partir de develop; não fazer merge nem deploy sem autorização explícita.
  - Revalidar todas as âncoras de arquivo/linha contra develop pós-1.21.0 antes da Task 1.
  - Parar e emendar a spec se surgir necessidade de contrato de backend ou migration.
-->

# Frontend Inventory Consolidation 1.22.0 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Validar o inventário do frontend com um gate que classifica cada asset (used / dynamic / tenant-only / test-only / unused, mais variações intencionais curadas), remover somente dead code com dupla evidência e consolidar duplicatas comprovadamente idênticas — sem broad rewrite e sem alterar URLs públicas, conteúdo, branding de tenants, RBAC/noindex ou fronteiras geradas/estáticas.

**Architecture:** Dois scripts dependency-free em `frontend/scripts/` (grafo de imports para classificação de assets; métricas de bundle/prerender reutilizando `url-walk.mjs`) e um gate de design tokens em Vitest. Toda consolidação é precedida por testes de caracterização que comparam o comportamento dos candidatos; somente formas idênticas migram, e variações intencionais são documentadas, não fundidas. O gate de links internos/órfãs entregue pela 1.18.0 é reutilizado como verificação de regressão.

**Tech Stack:** Astro 7, React 19, MUI v9, Tailwind v4, Vitest, Node 24 (scripts `.mjs` sem novas dependências).

**Spec:** `docs/plans/frontend-jornadas/README.md` — inventário vivo do frontend e roadmap de ondas (Onda 3 = consolidação estrutural), com o candidato "Consolidação de frontend — ondas 2/3" de `docs/plans/pos-1-0/README.md`.

## Global Constraints

- **Dependência de execução:** começar somente após revisar as mudanças integradas até 1.21.0. As âncoras deste plano são de 1.17.0 (develop); a Task 1 revalida cada uma e descarta o que já foi entregue por 1.18.0–1.21.0.
- **Gate de links/órfãs:** reutilizar o gate de links internos e páginas órfãs planejado para a 1.18.0 (origem: `docs/plans/frontend-jornadas/2026-11-24-followup-links-discovery.md`, item "Manter um gate de links internos e páginas órfãs"). Não recriar; se o gate não existir no início da execução, PARAR.
- **Backend:** nenhuma mudança de contrato de API, nenhuma migration, nenhuma role/permissão nova ou alterada. Se qualquer task revelar essa necessidade, PARAR e emendar a spec antes de codar.
- **Dependências:** nenhuma dependência nova (runtime ou dev). Se o tooling existente (Node 24, Vitest, scripts `.mjs`) não conseguir produzir o inventário, registrar a decisão na task que atingir o limite antes de propor exceção.
- **Versões:** `frontend/package.json` e `backend/package.json` + lockfiles em 1.22.0 (versionamento compartilhado); migration: nenhuma.
- **URLs públicas:** paridade 100% via `node frontend/scripts/diff-urls.mjs` contra `frontend/scripts/url-reference.json` (nunca regenerar a referência); slugs publicados intactos; redirects somente em `build-tenant-redirects.mjs`.
- **Tenants:** `frontend/tenants.config.mjs` e os matrices de `deploy-astro.yml`/`pr-check.yml` inalterados; `make astro-verify-tenants` verde para tisocial, elasnocodigo e devparana; branding e configs de `comunidades/` intocados.
- **RBAC/noindex:** rotas privadas (`/admin/*`, `/auth/*`, `/membro*`) permanecem `noindex` e fora do sitemap; guards migrados preservam exatamente o comportamento de redirect/alerta atual; backend continua sendo a autoridade.
- **Fronteiras geradas/estáticas:** nunca editar `static/`, as cópias em `frontend/src/content/`, `build/`, `dist/` nem os symlinks de `frontend/src-tenants/`; editar somente fontes canônicas.
- **Tokens:** cores somente de `frontend/src/styles/tokens.css` ou do tema MUI (`src/lib/mui-theme.ts`); zero hex solto fora da allowlist do gate da Task 3.
- **API no cliente:** somente `resolveApiUrl(import.meta.env.SITE)` + `authFetch` + `parseAuthJson`/`extractErrorMessage`; nunca `API_URL` cru.
- **Sem broad rewrite:** consolidação apenas de duplicatas com comportamento comprovadamente idêntico por testes de caracterização; na dúvida, documentar variação e manter o código como está.
- **Fluxo de branch e release (AGENTS.md §6):** todo o trabalho acontece em `feat/frontend-consolidation-1-22-0` criada a partir de `develop`; um commit por task com os paths exatos listados; gates da camada ao fim de cada task; PR para `develop` na Task 9, homologação no branch deployment do Pages e somente depois promoção de `develop` para `main`; nenhum merge ou deploy sem autorização explícita.

## Review Focus

- **Import dinâmico ou por string classificado como "unused"** — `ApiDocsIsland.tsx` (`import("swagger-ui-dist/...")`), `DonationReceiptPdf/index.tsx` (`jspdf`, `html2canvas`, `qrcode.react`), `src/lib/community.ts` (`import()` de `comunidades/<slug>/community.config`) e mocks via `vi.mock(..., () => import(...))` não aparecem em imports estáticos; tratá-los como unused quebraria build/runtime. Expectativa: o gate classifica como `dynamic` e bloqueia remoção — teste na Task 1, Step 1.
- **Asset tenant-only invisível para as entries do portal** — páginas de `src-tenants/` e configs de `comunidades/` não são alcançáveis a partir de `src/pages`; um gate só-portal os marcaria unused e uma remoção destruiria branding/conteúdo de tenant. Expectativa: classificação `tenant-only`, nunca candidata a remoção — teste na Task 1, Step 1.
- **Helper test-only sem import de produção** — `src/test/render-mui.tsx`, fixtures e `src/test/mocks/qr-scanner.ts` só são referenciados por `*.test.*`; classificá-los como unused apagaria a infraestrutura de testes. Expectativa: classificação `test-only`, fora da lista de remoção — teste na Task 1, Step 1.
- **Variação intencional fundida como duplicata** — `ExternalEventAutocomplete.tsx`, se ainda tiver importadores vivos pós-1.19, busca eventos (não membros) e não pode ser fundido à família de membros; guards com escopo de designation (`CommunitiesAdminApp` usa `useDesignations` + `isAdmin`) diferem de guards puros de role; autocomplete de check-in pode ter debounce mínimo distinto. Expectativa: o relatório de comparação documenta a variação e bloqueia a consolidação; somente formas idênticas migram — testes nas Tasks 6 e 7 (Step de caracterização).
- **Página/rota intencionalmente não referenciada removida como dead code** — `/membros/perfil` é fallback intencional de perfis dinâmicos; rotas `noindex` não aparecem em navegação. Expectativa: a Task 4 remove somente módulos (componentes/lib/data/styles/test helpers), nunca rotas de `src/pages`, e cruza candidatos com a lista de fallbacks intencionais do gate de órfãs da 1.18.0 e com `url-reference.json` — verificação na Task 4, Step 2.

## Dependência de execução (1.18.0–1.21.0)

Este plano **não pode começar** antes de:

1. **Revisão das mudanças até 1.21.0:** ler os changelogs/planos de 1.18.0, 1.19.0, 1.20.0 e 1.21.0 e marcar neste plano (na descrição da PR de execução) cada âncora já resolvida — candidatos conhecidos: itens de robustez do follow-up de links (teste de debounce de `ProjectMentorFields`), consolidações antecipadas e qualquer remoção de dead code já feita.
2. **Gate de links/órfãs da 1.18.0 presente:** verificar `frontend/scripts/link-graph.mjs` e o comando registrado na entrada 1.18.0 do `CHANGELOG.md`; a Task 2 o executa no baseline. Se não existir, PARAR — não recriar.
3. **Revalidação das âncoras:** todos os arquivos/linhas citados nas Tasks 4–7 foram verificados em 1.17.0 (develop); reexecutar os greps de cada task contra develop pós-1.21.0 e atualizar a lista de alvos na descrição da PR antes de escrever o primeiro teste.

## Mapa de arquivos

**Criar:**

| Arquivo | Responsabilidade |
|---|---|
| `frontend/scripts/inventory-assets.mjs` | Gate de inventário: grafo de imports a partir das entries (portal, tenants, functions, content config) e classificação `used`/`dynamic`/`tenant-only`/`test-only`/`unused`; modo relatório e modo gate (exit 1 para `unused` fora da allowlist) |
| `frontend/scripts/inventory-allowlist.mjs` | Allowlist curada: variações intencionais e `unused` justificados, cada entrada com `path`, `kind` (`variation`/`keep`) e `justification`; toda entrada é revalidada contra o código vigente na execução — premissa que deixou de valer remove a entrada, nunca mascara `unused` |
| `frontend/scripts/inventory-assets.test.mjs` | Testes do gate com árvores-fixture em tmpdir (cadeia estática, import dinâmico, barrel re-export, tenant-only, test-only, unused, allowlist) |
| `frontend/scripts/build-metrics.mjs` | Métricas do `dist/`: páginas pré-renderizadas (reusa `collectPageUrls` de `url-walk.mjs`), chunks JS/CSS em bytes raw+gzip (`node:zlib`); saída JSON |
| `frontend/scripts/build-metrics.test.mjs` | Testes com `dist/` fixture |
| `frontend/src/styles/no-loose-hex.test.ts` | Gate de tokens: varre `src/**/*.{astro,tsx,ts,css}` atrás de hex fora da allowlist (`tokens.css`, `mui-theme.ts`, `ds-palette.ts`, testes) |
| `frontend/src/components/islands/ui/MemberAutocomplete.tsx` + `.test.tsx` | Componente compartilhado de busca de membros — **somente se** a Task 6 provar identidade comportamental |
| `frontend/src/lib/use-require-access.ts` + `.test.tsx` | Hook de guarda de acesso — **somente se** a Task 7 provar forma exata comum |

**Modificar:**

| Arquivo | Task |
|---|---|
| `frontend/src/components/islands/projects/MentorProjectsIsland.tsx` (+ teste) | 5 — `window.confirm` → `ModalConfirm` |
| `frontend/src/components/islands/admin/settings/AuditRetentionSettings.tsx` (+ teste) | 5 |
| `frontend/src/components/islands/admin/directorates/DirectoratesAdminApp.tsx` (+ teste) | 5 |
| `frontend/src/components/islands/admin/communities/CommunitiesAdminApp.tsx` (+ teste) | 5 |
| Consumidores de autocomplete comprovadamente idênticos (lista final da Task 6; candidatos: `admin/projects/ProjectMentorFields.tsx`, `mentorship/MenteeLinkDialog.tsx`, `admin/mentorship/MentorEditorDialog.tsx`, `admin/eventos/EventFormDialog.tsx`, `admin/eventos/InternalEventAccordion.tsx`, `admin/vendors/VendorTransactionForm.tsx`, `admin/pagamentos/PagamentosApp.tsx`, `admin/empresas/SubscriptionConversionPanel.tsx`) | 6 |
| Ilhas piloto de guarda com forma exata (lista final da Task 7) | 7 |
| Arquivos mortos com dupla evidência (lista produzida na execução, nunca pré-autorizada) | 4 |
| `frontend/package.json`, `frontend/package-lock.json`, `backend/package.json`, `backend/package-lock.json`, `CHANGELOG.md` | 9 |

**Não modificar neste plano:** `docs/plans/README.md` (atualização do índice fica a cargo do mantenedor na release), `static/`, `frontend/src/content/`, `frontend/tenants.config.mjs`, workflows, `frontend/scripts/url-reference.json`, qualquer arquivo de `backend/src/`.

---

### Task 1: Gate de validação de inventário

**Files:**
- Create: `frontend/scripts/inventory-assets.mjs`
- Create: `frontend/scripts/inventory-allowlist.mjs`
- Test: `frontend/scripts/inventory-assets.test.mjs`

**Interfaces:**
- Consumes: estrutura de entries existente — `src/pages/**/*.astro`, `src-tenants/**/*.astro`, `src/content.config.ts`, `functions/**/*.ts`, `astro.config.mjs`; `comunidades/<slug>/community.config.*` referenciado por `src/lib/community.ts`.
- Produces: `node frontend/scripts/inventory-assets.mjs [--gate] [--report <path>]` — exit 0 sempre em modo relatório; em `--gate`, exit 1 se houver `unused` fora da allowlist. Relatório JSON: `{ generatedAt, summary: { used, dynamic, tenantOnly, testOnly, unused }, assets: [{ path, classification, referencedBy: string[] }] }`. Tasks 2 e 4 consomem o relatório; a Task 9 roda `--gate`.

- [ ] **Step 1: Revalidar âncoras pós-1.21.0 e escrever os testes que falham**

Confirmar a Dependência de execução (seção acima). Criar a branch `feat/frontend-consolidation-1-22-0` a partir de `develop` atualizado — todos os commits das Tasks 1–9 acontecem nela. Escrever `inventory-assets.test.mjs` com árvores-fixture em `fs.mkdtempSync` cobrindo: (a) cadeia estática página→layout→componente = `used`; (b) `await import("x")` e `import("...")` em Astro = `dynamic` (nunca `unused`); (c) barrel `index.ts` re-exportando = seguido como `used`; (d) arquivo alcançável só por `src-tenants/tisocial/pages/**` = `tenant-only`; (e) helper alcançável só por `*.test.*`/`src/test/**` = `test-only`; (f) módulo sem nenhuma referência = `unused`; (g) `unused` presente na allowlist com `kind: "keep"` não falha o `--gate`; (h) `unused` fora da allowlist falha o `--gate` com exit 1.

- [ ] **Step 2: Rodar os testes e verificar a falha**

Run: `cd frontend && npx vitest run scripts/inventory-assets.test.mjs`
Expected: FAIL — `inventory-assets.mjs` não existe.

- [ ] **Step 3: Implementar o gate**

Varredura regex de `import ... from`, `export ... from`, `import("...")` e frontmatter Astro (mesmo estilo pragmático de `copy-content.mjs`/`url-walk.mjs`, sem dependência nova); grafo a partir das entries. Classificações por exclusividade: `used` = alcançável estaticamente por entry do portal (mesmo que também referenciado em teste ou tenant); `dynamic` = alcançável somente via `import()`/referência por string; `tenant-only` = alcançável somente por entries de `src-tenants/`/`comunidades/`; `test-only` = alcançável somente por `*.test.*`/`src/test/**`; `unused` = nenhuma das anteriores. Allowlist em `inventory-allowlist.mjs` exportando `ALLOWLIST: { path: string; kind: "variation" | "keep"; justification: string }[]`. A seed inicial contém somente os fallbacks documentados no follow-up de links, cada um revalidado contra o código pós-1.21.0 no momento da escrita. `ExternalEventAutocomplete.tsx` **não** entra pré-aprovado, independentemente da 1.19: sua classificação sai do grafo real de importadores — com importadores vivos pós-1.19 e comportamento distinto, pode receber entrada `variation` justificada; se a 1.19 o orfanou, é `unused` e segue a regra de dupla evidência da Task 4. Regra permanente: toda entrada curada da allowlist é revalidada contra o código vigente na execução; premissa que deixou de valer remove a entrada em vez de mascarar o asset.

- [ ] **Step 4: Rodar os testes e o gate no repositório real**

Run: `cd frontend && npx vitest run scripts/inventory-assets.test.mjs && node scripts/inventory-assets.mjs --report ../.cache/inventory-baseline.json`
Expected: testes PASS; relatório gerado com as cinco classificações; `ApiDocsIsland.tsx`, `DonationReceiptPdf/index.tsx` e `src/lib/community.ts` marcados `dynamic`; fixtures de `src/test/` marcadas `test-only`; nenhum arquivo de `src-tenants/` ou `comunidades/` marcado `unused`. Se o volume de `unused` reais for grande, **não** removê-los aqui — a lista alimenta a Task 4.

- [ ] **Step 5: Commit**

```bash
git add frontend/scripts/inventory-assets.mjs frontend/scripts/inventory-allowlist.mjs frontend/scripts/inventory-assets.test.mjs
git commit -m "feat(frontend): adiciona gate de validação de inventário de assets"
```

### Task 2: Baseline de métricas e reúso do gate de links/órfãs da 1.18.0

**Files:**
- Create: `frontend/scripts/build-metrics.mjs`
- Test: `frontend/scripts/build-metrics.test.mjs`

**Interfaces:**
- Consumes: `collectPageUrls(base, { exclude })` de `frontend/scripts/url-walk.mjs` (existente); gate de links/órfãs entregue pela 1.18.0 (caminho confirmado no Step 1).
- Produces: `node frontend/scripts/build-metrics.mjs <distDir>` → JSON `{ pages, jsChunks, jsBytes, jsGzipBytes, cssChunks, cssBytes, cssGzipBytes }`. A Task 9 compara o resultado pós-consolidação com `.cache/metrics-1.22.0-baseline.json`.

- [ ] **Step 1: Localizar o gate da 1.18.0 e escrever os testes que falham**

Confirmar `frontend/scripts/link-graph.mjs` e, no `CHANGELOG.md` (entrada 1.18.0), o comando do gate de links/órfãs; registrar o comando exato na descrição da PR. Se ausente, PARAR. Escrever `build-metrics.test.mjs`: fixture `dist/` em tmpdir com 2 páginas `index.html`, 1 feed, 2 chunks JS e 1 CSS em `_astro/`; afirmar contagem de páginas via `collectPageUrls`, soma de bytes raw e gzip (`node:zlib.gzipSync`) e formato do JSON.

- [ ] **Step 2: Rodar os testes e verificar a falha**

Run: `cd frontend && npx vitest run scripts/build-metrics.test.mjs`
Expected: FAIL — `build-metrics.mjs` não existe.

- [ ] **Step 3: Implementar build-metrics**

Walk de `dist/_astro/` somando `*.js`/`*.css` (raw + gzip via `node:zlib`); páginas via `collectPageUrls(dist)`; saída JSON em stdout. Sem dependência nova.

- [ ] **Step 4: Rodar testes, capturar baseline e rodar o gate de links/órfãs**

Run: `cd frontend && npx vitest run scripts/build-metrics.test.mjs && npm run build && node scripts/build-metrics.mjs dist | tee ../.cache/metrics-1.22.0-baseline.json`
Expected: testes PASS; baseline gravado (verificar antes com `git check-ignore .cache/` que o diretório não é versionado; se for, gravar em `$(mktemp -d)` e registrar o caminho na PR). Em seguida rodar o gate de links/órfãs da 1.18.0 contra o `dist/` baseline.
Expected: 0 links internos quebrados; lista de órfãs idêntica à allowlist de fallbacks intencionais (ex.: `/membros/perfil`). Qualquer regressão aqui indica que 1.18.0–1.21.0 não está estável — PARAR e reportar antes de consolidar.

- [ ] **Step 5: Commit**

```bash
git add frontend/scripts/build-metrics.mjs frontend/scripts/build-metrics.test.mjs
git commit -m "feat(frontend): adiciona métricas de bundle e pré-render do build"
```

### Task 3: Gate de design tokens / no-loose-hex

**Files:**
- Test: `frontend/src/styles/no-loose-hex.test.ts`

**Interfaces:**
- Consumes: padrão de teste que lê fontes de `ui-production-review.test.ts` (`readFileSync` + `fileURLToPath`); allowlist inicial: `styles/tokens.css` (fonte única), `lib/mui-theme.ts` (espelho MUI documentado, 37 hex), `data/ds-palette.ts` (swatches da página `/design-system`, 35 hex), `**/*.test.*` e `src/test/**` (dados de teste, ex.: pares de `contrast.test.ts`).
- Produces: gate em `npm run test` / `make astro-verify`: qualquer hex `#RGB`–`#RRGGBBAA` fora da allowlist falha com a lista arquivo:linha.

- [ ] **Step 1: Medir o estado atual e escrever o teste que falha**

Rodar uma varredura manual (`grep -rnE '#[0-9A-Fa-f]{3,8}\b' frontend/src --include='*.astro' --include='*.tsx' --include='*.ts' --include='*.css' | grep -v '\.test\.' | grep -v 'tokens.css\|mui-theme.ts\|ds-palette.ts'`) e registrar a contagem na PR. Escrever `no-loose-hex.test.ts` afirmando zero ocorrências fora da allowlist, com mensagem listando cada violação `arquivo:linha`.

- [ ] **Step 2: Rodar o teste e verificar o resultado**

Run: `cd frontend && npx vitest run src/styles/no-loose-hex.test.ts`
Expected: PASS imediato se a varredura do Step 1 estiver limpa; se houver violações pontuais, FAIL listando-as — corrigir cada uma trocando o hex pelo token `--cq-*`/tema MUI correspondente (mudança cosmética de valor idêntico; se o valor não existir nos tokens, PARAR — criar token novo é decisão de DS fora deste plano). Se as violações excederem ~20 arquivos, reduzir o escopo do gate para `src/components/**`, `src/layouts/**` e `src/styles/**` e registrar o restante como follow-up na PR.

- [ ] **Step 3: Commit**

```bash
git add frontend/src/styles/no-loose-hex.test.ts frontend/src
git commit -m "feat(frontend): adiciona gate de tokens sem hex solto"
```

### Task 4: Remoção de dead code com dupla evidência

**Files:**
- Modify (delete): lista produzida na execução — somente módulos de `src/components/`, `src/lib/`, `src/data/`, `src/styles/` e `src/test/`; **nunca** rotas de `src/pages/`, conteúdo, snapshots ou configs.

**Interfaces:**
- Consumes: relatório da Task 1 (`.cache/inventory-baseline.json`), allowlist da Task 1, lista de órfãs/fallbacks intencionais do gate da 1.18.0 (Task 2), `frontend/scripts/url-reference.json`.
- Produces: relatório final sem `unused` fora da allowlist; cada remoção registrada na PR com as duas evidências.

- [ ] **Step 1: Gerar a lista de candidatos**

Run: `cd frontend && node scripts/inventory-assets.mjs --report ../.cache/inventory-task4.json`
Extrair os `unused` fora da allowlist. Se a lista estiver vazia, registrar "nenhum dead code removível" na PR e ir direto ao Step 4 (a task termina sem commit de remoção).

- [ ] **Step 2: Coletar a segunda evidência por candidato**

Para cada candidato: (a) zero referências por string — `grep -rn "<basename-sem-extensao>" frontend/src frontend/src-tenants frontend/functions frontend/astro.config.mjs frontend/scripts`; (b) ausência em `url-reference.json` e na lista de fallbacks intencionais do gate de órfãs; (c) `git log --oneline -5 -- <path>` sem reintrodução recente. Candidato que falhar em qualquer evidência sai da lista e, se for variação intencional ainda viva, ganha entrada justificada em `inventory-allowlist.mjs`. Se a 1.19 removeu os importadores de `ExternalEventAutocomplete.tsx`, ele aparece como `unused` nesta task e é removido somente sob esta dupla evidência — a allowlist nunca é usada para mascará-lo. Antes de fechar a lista de remoção, revalidar cada entrada curada da allowlist contra o código vigente e baixar para `unused` as que perderam a premissa.

- [ ] **Step 3: Remover em grupos pequenos com verificação**

Remover um diretório/grupo coeso por vez (ex.: um componente e seu CSS órfão). Após cada grupo:
Run: `cd frontend && npx vitest run && npm run build && node scripts/diff-urls.mjs`
Expected: suíte verde, build verde, paridade de URLs 100%. Se qualquer falha apontar o arquivo removido, restaurar (`git checkout -- <path>`) e mover o arquivo para a allowlist com justificativa.

- [ ] **Step 4: Rodar o gate de inventário e commitar**

Run: `cd frontend && node scripts/inventory-assets.mjs --gate`
Expected: exit 0.
Commit (um por grupo removido, ou um único se a lista for pequena):

```bash
git add -A frontend/src frontend/scripts/inventory-allowlist.mjs
git commit -m "chore(frontend): remove dead code com evidência de não uso"
```

### Task 5: Consolidação — confirmações nativas restantes → ModalConfirm

**Files:**
- Modify: `frontend/src/components/islands/projects/MentorProjectsIsland.tsx` (âncora 1.17.0: linha 160, finalizar projeto)
- Modify: `frontend/src/components/islands/admin/settings/AuditRetentionSettings.tsx` (âncora: linha 83, retenção)
- Modify: `frontend/src/components/islands/admin/directorates/DirectoratesAdminApp.tsx` (âncoras: linhas 235, 271, 326)
- Modify: `frontend/src/components/islands/admin/communities/CommunitiesAdminApp.tsx` (âncoras: linhas 404, 436, 504)
- Test: os `*.test.tsx` correspondentes de cada ilha

**Interfaces:**
- Consumes: `ModalConfirm` de `frontend/src/components/islands/admin/ui/ModalConfirm.tsx` com props `{ open, onClose, title, description?, confirmLabel?, cancelLabel?, variant?: "warning"|"error"|"success"|"info", loading?, confirmDisabled?, error?, onConfirm: () => void | Promise<void> }` — mesmo padrão aplicado na 1.16.0.
- Produces: zero `window.confirm` em `frontend/src` (verificável por grep); comportamento de cada ação inalterado (mesmo endpoint, mesmo payload, mesma mensagem de confirmação).

- [ ] **Step 1: Revalidar âncoras e escrever os testes de interação que falham**

Reexecutar `grep -rn 'window.confirm' frontend/src --include='*.tsx' | grep -v '\.test\.'` e ajustar a lista de alvos (itens entregues por 1.18.0–1.21.0 saem; novos `window.confirm` entram). Para cada módulo, teste de interação com `renderWithMui` + `user-event`: abrir a ação, **cancelar não chama a API** (fetch mock em zero chamadas de mutação), **confirmar chama exatamente uma vez** com o mesmo payload de hoje; fechar com ESC não chama a API; foco permanece preso no diálogo enquanto aberto.

- [ ] **Step 2: Rodar os testes e verificar a falha**

Run: `cd frontend && npx vitest run src/components/islands/projects src/components/islands/admin/settings src/components/islands/admin/directorates src/components/islands/admin/communities`
Expected: FAIL — os fluxos atuais usam `window.confirm` (jsdom não renderiza `ModalConfirm`).

- [ ] **Step 3: Implementar ModalConfirm nos quatro módulos**

Guardar o alvo da ação em estado e abrir `ModalConfirm` com `variant` coerente (ações destrutivas `error`, demais `warning`), `loading` pelo estado de mutação já existente e `error` pelo feedback já existente. Remover os `window.confirm` sem alterar endpoints, payloads ou textos de confirmação. Se algum fluxo revelar necessidade de mudança de contrato no backend, PARAR e emendar a spec.

- [ ] **Step 4: Rodar os testes e o grep de verificação**

Run: `cd frontend && npx vitest run src/components/islands/projects src/components/islands/admin/settings src/components/islands/admin/directorates src/components/islands/admin/communities && ! grep -rn 'window.confirm' src --include='*.tsx' --include='*.ts' | grep -v '\.test\.'`
Expected: testes PASS; grep sem ocorrências.

- [ ] **Step 5: Commit**

```bash
git add frontend/src/components/islands/projects frontend/src/components/islands/admin/settings frontend/src/components/islands/admin/directorates frontend/src/components/islands/admin/communities
git commit -m "refactor(frontend): substitui window.confirm restante por ModalConfirm"
```

### Task 6: Consolidação condicional — autocomplete de membro

**Files:**
- Create (condicional): `frontend/src/components/islands/ui/MemberAutocomplete.tsx` e `MemberAutocomplete.test.tsx`
- Modify (condicional): somente consumidores comprovadamente idênticos — candidatos em 1.17.0: `admin/projects/ProjectMentorFields.tsx`, `mentorship/MenteeLinkDialog.tsx`, `admin/mentorship/MentorEditorDialog.tsx`, `admin/eventos/EventFormDialog.tsx`, `admin/eventos/InternalEventAccordion.tsx`, `admin/vendors/VendorTransactionForm.tsx`, `admin/pagamentos/PagamentosApp.tsx`, `admin/empresas/SubscriptionConversionPanel.tsx`
- Test: testes existentes dos consumidores + novo teste do componente

**Interfaces:**
- Consumes: `useAuth().authFetch`, `parseAuthJson` de `src/lib/auth-fetch-helpers.ts`; MUI `Autocomplete` (padrão atual dos candidatos).
- Produces: relatório de comparação (na descrição da PR) com o contrato de cada implementação — endpoint, debounce, mínimo de caracteres, renderização de opção, estados de erro/vazio/loading, `filterOptions` — e a decisão: quais migram. Assinatura do componente fixada pelo relatório; forma esperada do denominador comum: `MemberAutocomplete({ value, onChange, label, helperText?, error?, disabled?, required? })` buscando membros com debounce e exibindo nome + handle. `ExternalEventAutocomplete.tsx` busca eventos, não membros: se ainda tiver importadores vivos pós-1.19, é variação documentada e **não** entra na consolidação; se a 1.19 o orfanou, não recebe entrada de variação — é tratado como `unused` na Task 4.

- [ ] **Step 1: Escrever testes de caracterização que documentam cada implementação**

Para cada candidato, teste fixando o comportamento atual: endpoint chamado, tempo de debounce (fake timers), mínimo de caracteres, texto da opção renderizada, comportamento em erro/vazio. Incluir regressão do caso conhecido `ProjectMentorFields > debounces member search by 300 ms` (sincronização do teste sem alterar o componente nem ampliar timeouts, conforme follow-up de links).

Run: `cd frontend && npx vitest run src/components/islands/admin/projects src/components/islands/mentorship src/components/islands/admin/mentorship src/components/islands/admin/eventos src/components/islands/admin/vendors src/components/islands/admin/pagamentos src/components/islands/admin/empresas`
Expected: PASS caracterizando o estado atual (testes novos documentam comportamento; se algum já falha hoje, registrar e não consolidar esse candidato).

- [ ] **Step 2: Produzir o relatório de comparação e decidir**

Tabela na PR: candidato × (endpoint, debounce, min chars, render, erro, vazio, filterOptions). Regra de decisão: migram somente os idênticos em todos os eixos; os demais permanecem e ganham entrada `variation` justificada em `inventory-allowlist.mjs`. Se nenhum par for idêntico, a task termina aqui com o relatório commitado na PR e nenhuma consolidação — resultado válido, não é falha.

- [ ] **Step 3: Escrever o teste que falha do componente compartilhado**

`MemberAutocomplete.test.tsx`: digitação dispara busca após o debounce comum (fake timers), opção exibe nome + handle, seleção chama `onChange` com o membro, erro de rede exibe estado de erro, `disabled`/`required` propagados; navegação por setas + Enter seleciona (teclado), `aria-expanded`/`role="listbox"` presentes.

Run: `cd frontend && npx vitest run src/components/islands/ui/MemberAutocomplete.test.tsx`
Expected: FAIL — componente não existe.

- [ ] **Step 4: Implementar e migrar somente os idênticos**

Criar `MemberAutocomplete.tsx` no contrato do relatório; migrar cada consumidor idêntico mantendo endpoint, payload e textos; testes de caracterização do Step 1 devem passar sem alteração de asserção (prova de comportamento preservado).

Run: `cd frontend && npx vitest run src/components/islands`
Expected: PASS integral, incluindo caracterização.

- [ ] **Step 5: Commit**

```bash
git add frontend/src/components/islands/ui/MemberAutocomplete.tsx frontend/src/components/islands/ui/MemberAutocomplete.test.tsx frontend/src/components/islands frontend/scripts/inventory-allowlist.mjs
git commit -m "refactor(frontend): consolida autocomplete de membros comprovadamente idênticos"
```

### Task 7: Consolidação condicional — guarda de acesso

**Files:**
- Create (condicional): `frontend/src/lib/use-require-access.ts` e `use-require-access.test.tsx`
- Modify (condicional): 2–3 ilhas piloto com forma exata — candidatos a verificar: `admin/c4p/C4pAdminApp.tsx`, `admin/announcements/AnnouncementsAdminApp.tsx`, demais ilhas admin com guarda "ready → redirect se deslogado → alerta se sem role"
- Test: testes existentes das ilhas piloto + novo teste do hook

**Interfaces:**
- Consumes: `useAuth()` (`ready`, `isLoggedIn`, `isAdmin`, demais `is*` de `src/lib/use-auth.ts`); padrão da 1.16.0 em `AnnouncementsAdminApp` (não autenticado redireciona após `ready`; autenticado sem role vê `Alert` de acesso restrito sem carregar dados).
- Produces: relatório de formas de guarda (na PR) classificando as 29 ilhas com checagem de role (âncora 1.17.0: `grep -rln 'isAdmin\|roles.includes\|hasRole' frontend/src/components/islands`) em: (a) redirect + alerta por role; (b) escopo por designation (`useDesignations`); (c) renderização condicional inline. Assinatura esperada do hook para a forma (a): `useRequireAccess({ anyRoles: string[] }): { ready: boolean; allowed: boolean; denied: boolean }` — redirect executado pelo hook via `window.location` somente após `ready`, espelhando o comportamento atual de cada piloto. Formas (b) e (c) são variações documentadas e **não** migram nesta release.

- [ ] **Step 1: Caracterizar as formas de guarda das ilhas piloto**

Testes fixando o comportamento atual de cada piloto: deslogado após `ready` → redirect para home; logado sem role → alerta de acesso restrito e nenhuma chamada à API administrativa; logado com role → conteúdo carrega. Se os pilotos divergirem entre si, registrar e reduzir o piloto ao subconjunto idêntico (mínimo 2; se não houver 2 idênticas, encerrar a task com o relatório e nenhuma consolidação).

Run: `cd frontend && npx vitest run src/components/islands/admin/c4p src/components/islands/admin/announcements`
Expected: PASS caracterizando o estado atual.

- [ ] **Step 2: Escrever o teste que falha do hook**

`use-require-access.test.tsx` (renderHook via `@testing-library/react`, `useAuth` mockado): `ready=false` → `{ ready: false }` sem redirect; deslogado + `ready` → redirect; logado sem role → `denied: true` e nenhum efeito colateral; logado com role → `allowed: true`.

Run: `cd frontend && npx vitest run src/lib/use-require-access.test.tsx`
Expected: FAIL — hook não existe.

- [ ] **Step 3: Implementar o hook e migrar os pilotos idênticos**

Criar `use-require-access.ts` no contrato acima; migrar os pilotos mantendo exatamente destino de redirect, texto do alerta e ordem de efeitos; os testes de caracterização do Step 1 passam sem alteração. Qualquer necessidade de mudar autorização no backend → PARAR e emendar a spec (RBAC é fronteira deste plano).

Run: `cd frontend && npx vitest run src/lib/use-require-access.test.tsx src/components/islands/admin`
Expected: PASS integral.

- [ ] **Step 4: Commit**

```bash
git add frontend/src/lib/use-require-access.ts frontend/src/lib/use-require-access.test.tsx frontend/src/components/islands/admin
git commit -m "refactor(frontend): extrai useRequireAccess para guardas de forma idêntica"
```

### Task 8: Verificação a11y/teclado/foco e responsivo claro/escuro em todos os tenants

**Files:**
- Modify: somente correções pontuais de a11y/responsivo reveladas pela verificação, nos arquivos já tocados pelas Tasks 5–7 (cada correção com seu teste).

**Interfaces:**
- Consumes: builds `dist/` do portal e dos três tenants; fluxos alterados nas Tasks 5–7; ferramenta de browser já usada nas releases anteriores (Playwright/chrome-devtools) — sem nova dependência.
- Produces: evidência na PR (screenshots + notas) de desktop 1440×900 e mobile 390×844, claro e escuro, para cada fluxo alterado; zero overflow horizontal; foco visível; contraste dos elementos alterados dentro dos tokens.

- [ ] **Step 1: Verificar teclado/foco nos componentes consolidados (nível de teste)**

Confirmar que os testes das Tasks 5–7 cobrem: ESC fecha `ModalConfirm` sem mutação e foco retorna ao acionador; `MemberAutocomplete` opera por setas + Enter com `aria-expanded`; página com guarda migrada anuncia o alerta (`role="alert"`). Lacuna encontrada → escrever o teste que falha, corrigir, verde.

Run: `cd frontend && npx vitest run src/components/islands src/lib`
Expected: PASS.

- [ ] **Step 2: Verificação em browser dos fluxos alterados**

Servir o build (`make astro-preview` ou equivalente) e percorrer em 1440×900 e 390×844, claro e escuro: (a) uma confirmação migrada da Task 5 (ex.: comunidades admin); (b) um formulário com autocomplete migrado da Task 6; (c) uma página com guarda migrada da Task 7 nos três estados (deslogado, sem role, com role); (d) spot-check de `/` e `/comunidades` para o gate de tokens. Assertivas: sem overflow horizontal, foco visível, drawer mobile abre (regressão conhecida da 1.17.0), contraste dos elementos alterados conforme tokens.

- [ ] **Step 3: Verificação dos tenants**

Run: `make astro-verify-tenants`
Expected: builds codaqui + tisocial + elasnocodigo + devparana verdes com `tenant-urls` 18/18, 6/6 e 8/8 (contagens de 1.17.0 — revalidar). Spot-check visual de uma home de tenant (ex.: devparana) em claro/escuro confirmando branding intacto.

- [ ] **Step 4: Commit (somente se houve correções)**

```bash
git add frontend/src
git commit -m "fix(frontend): ajustes de acessibilidade e responsivo da consolidação"
```

### Task 9: Release 1.22.0 — versões, changelog, gates completos, métricas e revisão independente

**Files:**
- Modify: `frontend/package.json`, `frontend/package-lock.json`
- Modify: `backend/package.json`, `backend/package-lock.json`
- Modify: `CHANGELOG.md`
- Modify: este plano (`status` no AGENT-INDEX)

**Interfaces:**
- Consumes: Tasks 1–8 concluídas; baseline de métricas da Task 2; relatórios de comparação das Tasks 6–7; gate de links/órfãs da 1.18.0.
- Produces: release 1.22.0 com PR da branch `feat/frontend-consolidation-1-22-0` para `develop`; métricas antes/depois na PR; homologação no branch deployment do Pages; promoção de `develop` para `main` somente após homologação; nenhum merge ou deploy executado por este plano sem autorização explícita.

- [ ] **Step 1: Atualizar versões e changelog**

Editar `version` para `1.22.0` em `frontend/package.json` e `backend/package.json`; sincronizar lockfiles com `npm install --package-lock-only` em cada diretório. Entrada no `CHANGELOG.md`: gate de inventário + allowlist, gate de tokens, dead code removido (lista + evidências), consolidações efetivadas e variações documentadas (relatórios das Tasks 6–7), métricas antes/depois, verificação (testes, gates, browser) e rollout — sem migration, sem mudança de contrato; bump do backend é metadado de versão compartilhada; ordem: somente frontend. **Não** editar `docs/plans/README.md` neste plano — a atualização do índice fica a cargo do mantenedor na release (decisão registrada).

- [ ] **Step 2: Rodar todos os gates**

Run: `npm run test:scripts && cd backend && npm run build && npx jest --silent`
Run: `cd .. && make astro-verify && make astro-verify-tenants`
Run: `cd frontend && node scripts/inventory-assets.mjs --gate && node scripts/build-metrics.mjs dist > ../.cache/metrics-1.22.0-after.json`
Expected: todos exit 0; paridade de URLs 100%; gate de inventário sem `unused` fora da allowlist; gate de links/órfãs da 1.18.0 verde no `dist/` final. Limpar artefatos temporários não versionados.

- [ ] **Step 3: Comparar métricas antes/depois**

Comparar `.cache/metrics-1.22.0-baseline.json` × `.cache/metrics-1.22.0-after.json`: `pages` idêntico (paridade já garantida pelo diff-urls); `jsBytes`/`cssBytes` totais e por chunk na PR. Esperado: neutro ou negativo após remoções/consolidações; aumento total de JS > 5% exige justificativa explícita na PR (ex.: novo gate não vai para o bundle — scripts não são empacotados).

- [ ] **Step 4: Revisão independente e publicação da PR**

Revisão independente do range completo (subagente revisor ou revisor humano, conforme o fluxo da release); corrigir achados Critical/Important e repetir o gate afetado. Push da branch `feat/frontend-consolidation-1-22-0` e abertura de PR para `develop` com: lista de remoções + evidências, relatórios de comparação, métricas antes/depois, evidências de browser (desktop/mobile × claro/escuro) e confirmação de tenants. Nenhum merge ou deploy é executado por este plano sem autorização explícita; com autorização, o fluxo é: merge da PR em `develop` → homologação no branch deployment do Pages → promoção de `develop` para `main`.

- [ ] **Step 5: Commit**

```bash
git add CHANGELOG.md frontend/package.json frontend/package-lock.json backend/package.json backend/package-lock.json docs/superpowers/plans/2026-11-30-frontend-consolidation-1-22-0.md
git commit -m "feat(frontend): prepara consolidação e inventário 1.22.0"
```

## Fora de escopo e critérios de parada

**Fora de escopo (cada item exige spec própria; não iniciar nesta release):**
- `useFeedback`/`FeedbackAlert` (âncora 1.17.0: 23 ilhas com padrões de feedback) e `useAuthQuery` (41 consumidores de `parseAuthJson`) — superfície ampla demais para consolidação segura nesta release.
- Expansão do `DataTable`, extração dos monólitos >800 linhas (`EmailsCampaignsTab` 1449, `CommunitiesAdminApp` 1111, `MemberProfileIsland` 1088, `ActivationTab` 1081, `AssembliesAdminApp` 1004 em 1.17.0) e revisão de `client:only` → `client:visible`.
- Fonte única de comunidades (`src/data/communities.ts` × snapshot) e números hardcoded de mentoria — mudança de dados/conteúdo, não de estrutura.
- Qualquer item de conteúdo da fila UX (`docs/plans/frontend-jornadas/2026-11-23-fila-ux-operacional.md`) e qualquer mudança de backend, migration, role ou contrato de API.

**Critérios de parada (PARAR e devolver à spec `docs/plans/frontend-jornadas/README.md` antes de codar):**
1. Necessidade de mudança de contrato de backend, migration ou permissão.
2. Gate de links/órfãs da 1.18.0 ausente ou vermelho no baseline.
3. Comparação da Task 6/7 sem nenhum par idêntico — encerrar a task com relatório, sem consolidação forçada.
4. Violações de hex fora da allowlist em escala >20 arquivos (reduzir escopo do gate e registrar follow-up).
5. Regressão de URL, sitemap, `noindex`, branding de tenant ou métricas além do limiar da Task 9.
