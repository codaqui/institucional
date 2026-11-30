<!-- AGENT-INDEX
purpose: Plano de implementação da release 1.18.0 — concluir o follow-up de links e descoberta de 2026-11-24 (entradas para páginas órfãs, decisão do /design-system, reverificação de destinos externos, debounce determinístico e gate repetível de links internos/órfãs).
audience: Implementadores e revisores da release 1.18.0.
status: Proposto em 2026-11-30; aguardando revisão e a decisão de produto sobre /design-system (Task 4).
sections:
  - Goal / Architecture / Tech Stack / Spec
  - Global Constraints
  - Review Focus
  - Mapa de arquivos
  - Tasks 1–9 (entradas de descoberta, gates, robustez, release)
related-docs:
  - ../../plans/frontend-jornadas/2026-11-24-followup-links-discovery.md — spec origem (itens restantes e critérios de aceite).
  - ../../CHANGELOG.md — 1.14.0 (itens já resolvidos: não refazer) e formato de entrada de release.
  - ../../../AGENTS.md — regras críticas de conteúdo canônico, tenants, URLs e releases.
agent-protocol:
  - Não refazer itens da 1.14.0 (três externos quebrados, /universitario via /projetos); revalidar antes de concluir os demais.
  - Preservar slugs publicados; corrigir links somente nos canônicos (blog/, trilhas/, comunidades/); nunca editar cópias geradas nem static/.
  - Não editar docs/plans/README.md neste ciclo — o índice é atualizado pelo mantenedor no PR.
-->

# Links e Descoberta 1.18.0 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Concluir o follow-up de links e descoberta aprovado em 2026-11-24: toda página pública órfã restante ganha uma entrada interna coerente (ou intenção documentada e testada), os 56 destinos externos inconclusivos são reverificados sem suposição de quebra, o teste de debounce da busca de mentores fica determinístico e um gate repetível de links internos/páginas órfãs passa a proteger portal e tenants — tudo na release 1.18.0.

**Architecture:** Três frentes sem mudança de arquitetura. (1) Descoberta: as entradas usam as superfícies de navegação já existentes — `FOOTER_NAVIGATION` (rodapé do portal, `SiteFooter.astro`), nav row nas listagens do blog do portal e prop `indexLinks` no `CommunityBlogListPage.astro` compartilhado, que cobre portal (`/comunidades/tisocial/blog`) e domínio da T.I. Social (`/blog`) com uma única mudança de componente. (2) Gates: dois scripts novos em `frontend/scripts/` reutilizando `url-walk.mjs` (`walkFiles`, `collectPageUrls`, `parseRedirects`, `matchesDynamicRoute`) — `link-graph.mjs` (bloqueante, no `make astro-verify`, `astro-verify-tenants` e CI) e `external-links.mjs` (relatório sob demanda, nunca gate de CI por depender de rede externa). (3) Robustez: reescrita do teste de debounce com fake timers ponta a ponta (sem tocar o componente) e monitoramento do `/universitario` sem alteração de código salvo reprodução.

**Tech Stack:** Astro 7 (build estático), ilhas React 19/MUI v9, Tailwind v4, Vitest (frontend; inclui `scripts/**/*.test.mjs`), Node 24 (`fetch`/`URL` nativos — nenhuma dependência nova), Cloudflare Pages (`_redirects`, Pages Function de proxy), gates `make astro-verify` / `make astro-verify-tenants`.

**Spec:** `docs/plans/frontend-jornadas/2026-11-24-followup-links-discovery.md` — o plano argumenta a partir dela; executores leem os dois. Itens marcados "Resolvido na 1.14.0" na spec estão fora de escopo (não refazer).

## Global Constraints

- Preservar slugs publicados; correções de link acontecem em `blog/`, `trilhas/` e `comunidades/` (canônicos), nunca nas cópias geradas em `frontend/src/content/` nem em `static/`.
- Não regerar `frontend/scripts/url-reference.json` (gate de paridade `diff-urls.mjs` permanece intacto).
- Nenhuma dependência nova sem provar ausência da capacidade: Node 24 já tem `fetch`, `URL`, `AbortSignal.timeout`; a extração de hrefs segue o padrão regex já usado em `tenant-urls.mjs`.
- Não alargar a allow-list de `frontend/src/lib/api-proxy-paths.ts` (fora de escopo; regra crítica 3).
- UI: cores somente de `frontend/src/styles/tokens.css`/tema MUI (zero hex solto); hierarquia de headings correta; nav rows com `aria-label`; vocabulário "participantes", "programa", "encontros", "Associação".
- O rodapé do portal (`SiteFooter`/`FOOTER_NAVIGATION`) não aparece nos tenants — o rodapé de comunidade vem de `navMenu` em `CommunityLayout.astro`. Não "corrigir" o rodapé dos tenants (falso positivo descartado na spec).
- `frontend/tenants.config.mjs` e os matrices de `deploy-astro.yml`/`pr-check.yml` mudam juntos — este plano não adiciona tenants; apenas adiciona steps de gate.
- TDD RED→GREEN por task; gates obrigatórios na release: `npm run test:scripts`, backend build+Jest, `make astro-verify`, `make astro-verify-tenants`.
- Versões iguais em `frontend/package.json`, `backend/package.json` e lockfiles: **1.18.0**. **Migration: nenhuma** (nenhuma mudança de backend).
- Sem merge/deploy; PR para `develop`. Não editar `docs/plans/README.md` (o mantenedor atualiza o índice no PR).
- `/universitario`: somente monitorar; nenhuma alteração de código sem reprodução do HTTP 500.

## Review Focus

1. **Hrefs com query string, hash ou trailing slash** (`/eventos?recurso=c4p`, `/blog/page/2/`): o gate de links deve normalizar antes de resolver, senão reporta quebrados falsos. Coberto pelo teste "normaliza query, hash e trailing slash antes de resolver destinos" (Task 5).
2. **Páginas alcançáveis só por ilhas client-side** (`/@handle` via `MembersDirectoryIsland`, `/membros/perfil` via redirect do 404): o HTML estático não tem o link; comportamento esperado é exceção de rota dinâmica/exceção documentada — nunca criar link artificial. Coberto pelos testes "ignora noindex, 404 e rotas dinâmicas na detecção de órfãs" e "marca página pública sem entrada como órfã e respeita exceções documentadas" (Task 5).
3. **Destinos externos com 403/429/999/timeout/falha de rede**: comportamento esperado é classificação "inconclusivo" com veredito humano via navegador; nenhum link é removido ou trocado sem confirmação de 404/410. Coberto pelos testes "classifica 404/410 como quebrados, 2xx/3xx como ok e 403/429/999/5xx como inconclusivos" e "trata timeout e erro de rede como inconclusivos" (Task 6).
4. **HTTP 500 intermitente do `/universitario`**: página estática (o proxy da Pages Function não cobre o path); comportamento esperado é monitorar e só investigar logs do Pages se reproduzir — código intacto caso contrário. Coberto pelo runbook da Task 8 (sem teste automatizado de propósito).
5. **Fake timers vazando para testes irmãos** no arquivo do debounce (os outros testes usam `userEvent` com timers reais): comportamento esperado é `afterEach(() => vi.useRealTimers())` preservado e suíte do arquivo inteira verde. Coberto pelo passo de verificação da Task 7 (arquivo completo + loop 20×).

## Mapa de arquivos

| Arquivo | Responsabilidade | Task |
|---|---|---|
| `frontend/src/lib/site-navigation.ts` | `FOOTER_NAVIGATION` — adicionar Termos de compra, Pais e responsáveis e (se aprovado) Design System | 1, 4 |
| `frontend/src/lib/site-navigation.test.ts` | Pinar as novas entradas do rodapé | 1, 4 |
| `frontend/src/pages/blog/index.astro` · `frontend/src/pages/blog/page/[page].astro` | Nav row "Índices do blog" (Autores, Etiquetas) | 2 |
| `frontend/src/lib/blog-discovery.test.ts` **(novo)** | Source pins das entradas de descoberta do blog portal e T.I. Social | 2, 3 |
| `frontend/src/components/astro/community/CommunityBlogListPage.astro` | Prop opcional `indexLinks` renderizada como nav visível em todo viewport | 3 |
| `frontend/src/pages/comunidades/tisocial/blog/index.astro` · `.../page/[page].astro` | Passar `indexLinks` (portal) | 3 |
| `frontend/src-tenants/tisocial/pages/blog/index.astro` · `.../page/[page].astro` | Passar `indexLinks` (tenant) | 3 |
| `frontend/src/pages/design-system.astro` | Somente no caminho "interno": `noindex` | 4 |
| `frontend/src/lib/sitemap-filter.mjs` · `frontend/scripts/sitemap-filter.test.mjs` | Somente no caminho "interno": excluir `/design-system` do sitemap | 4 |
| `frontend/scripts/link-graph.mjs` **(novo)** | Gate de links internos quebrados + páginas órfãs (CLI e funções puras) | 5 |
| `frontend/scripts/link-graph-exceptions.mjs` **(novo)** | Exceções documentadas de órfãs/quebrados | 5 |
| `frontend/scripts/link-graph.test.mjs` **(novo)** | Testes do gate com fixtures em `mkdtemp` | 5 |
| `Makefile` | Ligar o gate em `astro-verify` e `astro-verify-tenants` | 5 |
| `.github/workflows/pr-check.yml` · `.github/workflows/deploy-astro.yml` | Ligar o gate na CI (jobs astro) | 5 |
| `frontend/scripts/external-links.mjs` **(novo)** | Extrator/verificador de destinos externos com limite por host (relatório, não gate) | 6 |
| `frontend/scripts/external-links.test.mjs` **(novo)** | Testes de classificação e concorrência com `fetchImpl` fake | 6 |
| `frontend/src/components/islands/admin/projects/ProjectMentorFields.test.tsx` | Reescrita determinística do teste de debounce (componente intacto) | 7 |
| `frontend/package.json` + lock · `backend/package.json` + lock · `CHANGELOG.md` · spec follow-up | Metadados da release 1.18.0 e status da spec | 9 |

Fora de escopo (não tocar): itens resolvidos na 1.14.0; `static/`; `url-reference.json`; slugs; conteúdo gerado; `docs/plans/README.md`; backend (nenhuma mudança — **migration: nenhuma**).

---

### Task 1: Rodapé legal — Termos de compra e Pais e responsáveis

**Files:**
- Modify: `frontend/src/lib/site-navigation.ts` (grupo "Conteúdo e contato" de `FOOTER_NAVIGATION`, linhas 82–94)
- Test: `frontend/src/lib/site-navigation.test.ts`

**Interfaces:**
- Consumes: `FOOTER_NAVIGATION` existente; `SiteFooter.astro` renderiza todos os grupos automaticamente (nenhuma mudança de componente).
- Produces: entradas `{ label: "Termos de compra", href: "/termos-de-compra" }` e `{ label: "Pais e responsáveis", href: "/sobre/pais-responsaveis" }` no grupo "Conteúdo e contato" — consumidas pelo gate da Task 5 (links de entrada para as duas páginas) e pela verificação visual da Task 9.

- [ ] **Step 1: Escrever o teste que falha**

Adicionar em `site-navigation.test.ts`, dentro de `describe("journey navigation")`:

```ts
it("links legal and guardianship pages from the footer", () => {
  const links = FOOTER_NAVIGATION.find(
    (group) => group.title === "Conteúdo e contato",
  )?.links;
  expect(links).toContainEqual({ label: "Termos de compra", href: "/termos-de-compra" });
  expect(links).toContainEqual({ label: "Pais e responsáveis", href: "/sobre/pais-responsaveis" });
});
```

- [ ] **Step 2: Rodar e confirmar RED**

Run: `cd frontend && npx vitest run src/lib/site-navigation.test.ts`
Expected: FAIL — as duas entradas ainda não existem.

- [ ] **Step 3: Implementar**

Em `site-navigation.ts`, adicionar as duas entradas ao final de `links` do grupo "Conteúdo e contato" (depois de "Privacidade", antes de "Código no GitHub"), labels exatas: `Termos de compra`, `Pais e responsáveis`. Não criar grupo novo (o grid do rodapé é `xl:grid-cols-5` com 4 grupos + "Comunidade online").

- [ ] **Step 4: Rodar e confirmar GREEN**

Run: `cd frontend && npx vitest run src/lib/site-navigation.test.ts`
Expected: PASS (arquivo inteiro).

- [ ] **Step 5: Commit**

```bash
git add frontend/src/lib/site-navigation.ts frontend/src/lib/site-navigation.test.ts
git commit -m "feat(navegacao): liga termos de compra e pais responsaveis no rodape"
```

### Task 2: Blog do portal — índices Autores e Etiquetas

**Files:**
- Modify: `frontend/src/pages/blog/index.astro` (após o `<h1>Blog</h1>`, linha 17)
- Modify: `frontend/src/pages/blog/page/[page].astro` (após o `<h1>Blog</h1>`, linha 28)
- Test: `frontend/src/lib/blog-discovery.test.ts` (novo)

**Interfaces:**
- Consumes: padrão de source-pin de `frontend/src/lib/ui-production-review.test.ts` (`readSource` via `readFileSync`); páginas `/blog/authors` (h1 "Autores") e `/blog/category` (h1 "Etiquetas") já existentes.
- Produces: `frontend/src/lib/blog-discovery.test.ts` com `readSource(path)` (resolve `frontend/src/`) e `readTenantSource(path)` (resolve `frontend/src-tenants/`) — reutilizados pela Task 3; nav `<nav aria-label="Índices do blog">` nas duas listagens — consumida pelo gate da Task 5.

- [ ] **Step 1: Escrever o teste que falha**

Criar `frontend/src/lib/blog-discovery.test.ts`:

```ts
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

function readSource(path: string): string {
  return readFileSync(fileURLToPath(new URL(`../${path}`, import.meta.url)), "utf8");
}

function readTenantSource(path: string): string {
  return readFileSync(fileURLToPath(new URL(`../../src-tenants/${path}`, import.meta.url)), "utf8");
}

describe("descoberta de índices do blog", () => {
  it("liga Autores e Etiquetas na listagem do blog do portal", () => {
    for (const page of ["pages/blog/index.astro", "pages/blog/page/[page].astro"]) {
      const source = readSource(page);
      expect(source).toContain('aria-label="Índices do blog"');
      expect(source).toContain('href="/blog/authors"');
      expect(source).toContain('href="/blog/category"');
    }
  });
});
```

- [ ] **Step 2: Rodar e confirmar RED**

Run: `cd frontend && npx vitest run src/lib/blog-discovery.test.ts`
Expected: FAIL — `aria-label="Índices do blog"` ausente nas duas listagens.

- [ ] **Step 3: Implementar**

Nas duas listagens, inserir imediatamente após o `<h1>Blog</h1>` uma nav visível em todos os viewports (a `BlogSidebar` é `hidden lg:block` — não usar): `<nav class="mb-6 flex gap-4" aria-label="Índices do blog">` com dois links no estilo dos links de paginação existentes (`text-sm font-bold text-link hover:text-link-hover`): `Autores` → `/blog/authors` e `Etiquetas` → `/blog/category`. Não remover nem alterar os links de categoria/autor específicos dos cards e posts.

- [ ] **Step 4: Rodar e confirmar GREEN**

Run: `cd frontend && npx vitest run src/lib/blog-discovery.test.ts`
Expected: PASS.

- [ ] **Step 5: Verificação visual rápida (desktop/mobile, claro/escuro)**

`cd frontend && npm run build && npm run preview` e inspecionar `/blog` em 1440×900 e 390×844, claro e escuro: nav row visível nos dois viewports, sem overflow, links respondem 200. Registrar evidência no PR.

- [ ] **Step 6: Commit**

```bash
git add frontend/src/pages/blog/index.astro "frontend/src/pages/blog/page/[page].astro" frontend/src/lib/blog-discovery.test.ts
git commit -m "feat(blog): liga indices de autores e etiquetas na listagem"
```

### Task 3: Blog da T.I. Social — Arquivo, Autores e Etiquetas no portal e no tenant

**Files:**
- Modify: `frontend/src/components/astro/community/CommunityBlogListPage.astro`
- Modify: `frontend/src/pages/comunidades/tisocial/blog/index.astro` e `frontend/src/pages/comunidades/tisocial/blog/page/[page].astro`
- Modify: `frontend/src-tenants/tisocial/pages/blog/index.astro` e `frontend/src-tenants/tisocial/pages/blog/page/[page].astro`
- Test: `frontend/src/lib/blog-discovery.test.ts`

**Interfaces:**
- Consumes: `readSource`/`readTenantSource` da Task 2; `basePath` já calculado em cada listagem (`/comunidades/tisocial/blog` no portal, `/blog` no tenant) — os hrefs nascem corretos nos dois domínios sem lógica nova.
- Produces: `CommunityBlogListPage` aceita prop opcional `indexLinks?: { label: string; href: string }[]`; quando presente, renderiza `<nav aria-label="Índices do blog">` fora do hero (fundo `bg-body`, links `text-link`), visível em todos os viewports, imediatamente antes do container sidebar+posts; quando ausente, nada muda (demais comunidades inalteradas). Títulos das rotas de destino: "Arquivo", "Autores", "Etiquetas".

- [ ] **Step 1: Escrever os testes que falham**

Adicionar em `blog-discovery.test.ts`:

```ts
it("renderiza nav de índices no CommunityBlogListPage quando indexLinks é informado", () => {
  const component = readSource("components/astro/community/CommunityBlogListPage.astro");
  expect(component).toContain("indexLinks");
  expect(component).toContain('aria-label="Índices do blog"');
});

it("passa Arquivo, Autores e Etiquetas nas listagens da T.I. Social do portal e do tenant", () => {
  const portalPages = [
    "pages/comunidades/tisocial/blog/index.astro",
    "pages/comunidades/tisocial/blog/page/[page].astro",
  ];
  for (const page of portalPages) {
    const source = readSource(page);
    expect(source).toContain("indexLinks");
    expect(source).toContain("${basePath}/archive");
    expect(source).toContain("${basePath}/authors");
    expect(source).toContain("${basePath}/tags");
  }
  const tenantPages = [
    "tisocial/pages/blog/index.astro",
    "tisocial/pages/blog/page/[page].astro",
  ];
  for (const page of tenantPages) {
    const source = readTenantSource(page);
    expect(source).toContain("indexLinks");
    expect(source).toContain("${basePath}/archive");
    expect(source).toContain("${basePath}/authors");
    expect(source).toContain("${basePath}/tags");
  }
});
```

- [ ] **Step 2: Rodar e confirmar RED**

Run: `cd frontend && npx vitest run src/lib/blog-discovery.test.ts`
Expected: FAIL nos dois testes novos.

- [ ] **Step 3: Implementar**

1. `CommunityBlogListPage.astro`: declarar `indexLinks?: { label: string; href: string }[]` nas `Props`, e renderizar (somente quando informado) logo após o `</PageHero>`: `<nav class="mx-auto max-w-6xl px-4 pt-6" aria-label="Índices do blog">` com `indexLinks.map(...)` em links `text-sm font-bold text-link hover:text-link-hover` separados por gap.
2. Nas quatro listagens da T.I. Social, passar a prop com labels e hrefs derivados do `basePath` local: `indexLinks={[{ label: "Arquivo", href: `${basePath}/archive` }, { label: "Autores", href: `${basePath}/authors` }, { label: "Etiquetas", href: `${basePath}/tags` }]}`.
3. Não alterar `navMenu` do `community.config.ts` (header/footer de comunidade) — a spec pede vínculo a partir do blog, e três itens novos no header lotariam a nav.

- [ ] **Step 4: Rodar e confirmar GREEN**

Run: `cd frontend && npx vitest run src/lib/blog-discovery.test.ts`
Expected: PASS (arquivo inteiro).

- [ ] **Step 5: Verificar os dois domínios**

Build portal: `cd frontend && npm run build` — conferir em `dist/comunidades/tisocial/blog/index.html` que há `href="/comunidades/tisocial/blog/archive"` (e authors/tags). Build tenant: `TENANT=tisocial npm run build` — conferir em `dist/blog/index.html` que há `href="/blog/archive"` (e authors/tags). Preview do tenant (`npm run preview`): inspecionar `/blog` em 1440×900 e 390×844, claro e escuro — nav row visível, sem overflow, footer da comunidade inalterado.

- [ ] **Step 6: Commit**

```bash
git add frontend/src/components/astro/community/CommunityBlogListPage.astro \
  frontend/src/pages/comunidades/tisocial/blog/index.astro "frontend/src/pages/comunidades/tisocial/blog/page/[page].astro" \
  frontend/src-tenants/tisocial/pages/blog/index.astro "frontend/src-tenants/tisocial/pages/blog/page/[page].astro" \
  frontend/src/lib/blog-discovery.test.ts
git commit -m "feat(comunidades): liga indices do blog da ti social no portal e no tenant"
```

### Task 4: Decisão `/design-system` — público com entrada ou interno com noindex

**Files (caminho A — público):** Modify `frontend/src/lib/site-navigation.ts`; Test `frontend/src/lib/site-navigation.test.ts`
**Files (caminho B — interno):** Modify `frontend/src/pages/design-system.astro` (prop `noindex` no `PublicLayout`); Modify `frontend/src/lib/sitemap-filter.mjs`; Test `frontend/scripts/sitemap-filter.test.mjs`

**Interfaces:**
- Consumes: `PublicLayout`/`BaseLayout` já aceitam `noindex` (emite `<meta name="robots" content="noindex">` e `data-pagefind-ignore`); `isExcludedFromSitemap` alimenta o `@astrojs/sitemap` em `astro.config.mjs`.
- Produces: caminho A → entrada `{ label: "Design System", href: "/design-system" }` no rodapé (gate da Task 5 passa por link de entrada); caminho B → `/design-system` noindex + fora do sitemap (gate da Task 5 passa por isenção de noindex). A decisão fica registrada na spec follow-up (Task 9).

- [ ] **Step 1: GATE DE APROVAÇÃO (bloqueante) — visibilidade do /design-system**

Único ponto do plano que exige decisão de produto antes de codar. **Default proposto: manter público e ganhar entrada no rodapé (caminho A).** Justificativa: a página nasceu "brand book público" (Fase 0.3), já está no sitemap e na lista do gate `make astro-lighthouse`, e serve comunidades/imprensa. Tradeoff do default: mais uma página indexada para manter precisa (cores/tokens mudam) e exposição pública de decisões internas de design. Caminho B (interno): `noindex` + exclusão do sitemap, mantendo a página acessível por URL direta para uso interno — menor superfície de manutenção, mas contradiz a intenção original e esconde material de marca útil. **Sem aprovação explícita, executar o caminho A (default).**

- [ ] **Step 2 (caminho A): teste RED do rodapé**

Adicionar em `site-navigation.test.ts`, dentro do teste `"links legal and guardianship pages from the footer"` criado na Task 1:

```ts
expect(links).toContainEqual({ label: "Design System", href: "/design-system" });
```

Run: `cd frontend && npx vitest run src/lib/site-navigation.test.ts` → FAIL.

- [ ] **Step 3 (caminho A): implementar e GREEN**

Adicionar `{ label: "Design System", href: "/design-system" }` ao grupo "Conteúdo e contato" (após "Guia de Regex"). Run: `cd frontend && npx vitest run src/lib/site-navigation.test.ts` → PASS.

- [ ] **Step 4 (caminho A): commit**

```bash
git add frontend/src/lib/site-navigation.ts frontend/src/lib/site-navigation.test.ts
git commit -m "feat(navegacao): liga design system no rodape"
```

- [ ] **Step 2 (caminho B — somente se produto decidir interno): testes RED**

Em `frontend/scripts/sitemap-filter.test.mjs`, mover/adicionar `"/design-system"` para o `it.each` de exclusão. Em `blog-discovery.test.ts`, adicionar:

```ts
it("marca o design system como noindex quando interno", () => {
  const source = readSource("pages/design-system.astro");
  expect(source).toContain("noindex");
});
```

Run: `cd frontend && npx vitest run scripts/sitemap-filter.test.mjs src/lib/blog-discovery.test.ts` → FAIL.

- [ ] **Step 3 (caminho B): implementar e GREEN**

Adicionar `noindex` ao `<PublicLayout>` de `design-system.astro`; adicionar `"/design-system"` a `EXCLUDED_PATHS` em `sitemap-filter.mjs`. Run: `cd frontend && npx vitest run scripts/sitemap-filter.test.mjs src/lib/blog-discovery.test.ts` → PASS. Confirmar no próximo build que `/design-system` some de `dist/sitemap-0.xml`.

- [ ] **Step 4 (caminho B): commit**

```bash
git add frontend/src/pages/design-system.astro frontend/src/lib/sitemap-filter.mjs frontend/scripts/sitemap-filter.test.mjs frontend/src/lib/blog-discovery.test.ts
git commit -m "fix(design-system): marca brand book como interno com noindex"
```

### Task 5: Gate repetível de links internos e páginas órfãs

**Files:**
- Create: `frontend/scripts/link-graph.mjs`
- Create: `frontend/scripts/link-graph-exceptions.mjs`
- Test: `frontend/scripts/link-graph.test.mjs` (novo; vitest inclui `scripts/**/*.test.mjs`)
- Modify: `Makefile` (alvos `astro-verify` e `astro-verify-tenants`)
- Modify: `.github/workflows/pr-check.yml` (jobs `astro-codaqui` e `astro-tenants`)
- Modify: `.github/workflows/deploy-astro.yml` (após o gate `tenant-urls`)

**Interfaces:**
- Consumes: `walkFiles`, `collectPageUrls`, `parseRedirects`, `matchesDynamicRoute` e as regexes `PAGE_PATTERN`/`FEED_PATTERN` de `frontend/scripts/url-walk.mjs` (não duplicar lógica de walk/redirect); padrão de fixtures `mkdtemp` de `tenant-urls.test.mjs`; `TENANT_BY_NAME` de `frontend/tenants.config.mjs`.
- Produces (contratos que Makefile/CI consomem):
  - `extractPageHrefs(html: string): string[]` — hrefs internos crus (`href="..."` começando com `/` e não `//`).
  - `normalizeInternalHref(href: string): string | null` — `null` para externos/mailto/tel/`#`/javascript:; remove query e hash; remove trailing slash (raiz permanece `/`).
  - `buildLinkGraph({ distDir, pagesDir, orphanExceptions?, brokenExceptions? }): { pages: number, checkedLinks: number, broken: Array<{ target: string, sources: string[] }>, orphans: string[] }`.
  - CLI: `node scripts/link-graph.mjs <distDir> [tenant]` — tenant de `argv[3]` ?? `process.env.TENANT`; `pagesDir` = `src-tenants/<tenant>/pages` ou `src/pages`; imprime resumo e sai 1 listando quebrados e órfãs.
  - `link-graph-exceptions.mjs`: `export const ORPHAN_EXCEPTIONS = [{ pattern: /^\/membros\/perfil$/, reason: "Fallback intencional de perfis dinâmicos (spec 2026-11-24): recebe tráfego do redirect client-side do 404 e de ilhas." }]` e `export const BROKEN_EXCEPTIONS = []`.
- Regras do grafo: destinos válidos = páginas e feeds do dist (`collectPageUrls`) ∪ sources ∪ targets de `dist/_redirects` (`parseRedirects`) ∪ URLs casando rota dinâmica (`matchesDynamicRoute` contra `walkFiles(pagesDir, /\.astro$/)`); somente hrefs "de página" (último segmento sem extensão de arquivo) são validados — hrefs com extensão (assets) são ignorados. Órfãs: somente páginas `.html` (`PAGE_PATTERN` — feeds nunca são órfãs); isentas: HTML com `<meta name="robots" content="noindex"`, a página `/404`, URLs casando rota dinâmica (ex.: `/[@handle]` de `[...handle].astro` — entradas chegam por ilha/runtime) e `ORPHAN_EXCEPTIONS`; self-link não conta como descoberta; links de páginas noindex contam como fonte.

- [ ] **Step 1: Escrever os testes que falham**

Criar `frontend/scripts/link-graph.test.mjs` com fixtures em `mkdtemp` (espelhando `tenant-urls.test.mjs`): dist fake com `index.html`, páginas e `_redirects`; `pagesDir` fake com rotas `.astro`. Testes e asserções exatas:

1. `"reporta link interno quebrado com as páginas de origem"` — `index.html` linka `/nao-existe`; espera `broken` = `[{ target: "/nao-existe", sources: ["/"] }]`.
2. `"aceita redirects, feeds e rotas dinâmicas como destinos válidos"` — `_redirects` com `/velho /novo 301`, hrefs `/velho`, `/rss.xml` e `/qualquer/coisa` (coberto por `[...slug].astro` no pagesDir fake) → `broken` vazio.
3. `"marca página pública sem entrada como órfã e respeita exceções documentadas"` — `/orfa.html` sem links → `orphans` = `["/orfa"]`; com `orphanExceptions: [{ pattern: /^\/orfa$/, reason: "teste" }]` → `orphans` vazio.
4. `"ignora noindex, 404 e rotas dinâmicas na detecção de órfãs"` — página com `<meta name="robots" content="noindex">`, `404.html` e página casando `[...slug].astro` → `orphans` vazio.
5. `"normaliza query, hash e trailing slash antes de resolver destinos"` — hrefs `/sobre/?x=1#y` e `/sobre/` com `sobre/index.html` presente → `broken` vazio e a página `/sobre` não é órfã.
6. `"não conta link da própria página como descoberta"` — página que só linka para si mesma → consta em `orphans`.

- [ ] **Step 2: Rodar e confirmar RED**

Run: `cd frontend && npx vitest run scripts/link-graph.test.mjs`
Expected: FAIL — `Cannot find module './link-graph.mjs'`.

- [ ] **Step 3: Implementar `link-graph.mjs` e `link-graph-exceptions.mjs`**

Implementar as quatro exportações e o CLI conforme os contratos acima, importando de `./url-walk.mjs`. Guard anti falso-verde no CLI: `distDir` inexistente → erro com instrução de build (mesmo padrão do `diff-urls.mjs`).

- [ ] **Step 4: Rodar e confirmar GREEN**

Run: `cd frontend && npx vitest run scripts/link-graph.test.mjs`
Expected: PASS (6 testes).

- [ ] **Step 5: Rodar o gate nos builds reais e triar**

`make astro-verify` (build codaqui) → `node frontend/scripts/link-graph.mjs frontend/dist`: esperado **0 quebrados** (a auditoria de 2026-11-24 não achou nenhum) e **0 órfãs fora das exceções** (as Tasks 1–4 deram entrada a todas as páginas da spec). Se surgir órfã nova fora da lista da spec (páginas criadas após 2026-11-24): adicionar entrada real óbvia em navegação existente ou exceção com `reason` — cada decisão registrada no PR; necessidades maiores viram follow-up, não escopo desta release. Depois `make astro-verify-tenants` e rodar o gate por tenant (`node scripts/link-graph.mjs dist <slug>` ao fim de cada build, antes do próximo sobrescrever `dist/`): esperado 0/0 nos três, com as rotas `/blog/archive|authors|tags` da T.I. Social cobertas pela Task 3.

- [ ] **Step 6: Ligar o gate nos alvos e na CI**

1. `Makefile` `astro-verify`: após a linha do `diff-urls.mjs`, adicionar `node $(ASTRO_DIR)/scripts/link-graph.mjs $(ASTRO_DIR)/dist` com `@printf` de status no padrão do alvo.
2. `Makefile` `astro-verify-tenants`: no branch codaqui do loop, `env -u TENANT node scripts/link-graph.mjs dist` após o build; no branch tenant, acrescentar `&& node scripts/link-graph.mjs dist $$t` após `tenant-urls.mjs`.
3. `pr-check.yml` job `astro-codaqui`: step após "Build (codaqui)": `run: node scripts/link-graph.mjs dist` (`working-directory: frontend`).
4. `pr-check.yml` job `astro-tenants`: step após o build: `run: node scripts/link-graph.mjs dist` (o `TENANT` do matrix já está no env; matrix codaqui tem `tenant: ""` e cai em `src/pages`).
5. `deploy-astro.yml`: step "Gate de links internos e órfãs do tenant" após o gate `tenant-urls`, com o mesmo `if` (`matrix.tenant != ''` + condição de input) e `run: node scripts/link-graph.mjs dist ${{ matrix.tenant }}` — o build codaqui do deploy já é coberto pelo gate local/CI.

Validar: `make astro-verify` e `make astro-verify-tenants` verdes de ponta a ponta.

- [ ] **Step 7: Commit**

```bash
git add frontend/scripts/link-graph.mjs frontend/scripts/link-graph-exceptions.mjs frontend/scripts/link-graph.test.mjs Makefile .github/workflows/pr-check.yml .github/workflows/deploy-astro.yml
git commit -m "test(scripts): adiciona gate de links internos e paginas orfas"
```

### Task 6: Reverificação dos destinos externos inconclusivos

**Files:**
- Create: `frontend/scripts/external-links.mjs`
- Test: `frontend/scripts/external-links.test.mjs` (novo)
- Modify (somente se confirmação de quebra): fontes canônicas em `blog/`, `trilhas/`, `comunidades/tisocial/blog/` ou `frontend/src/content/pages/`

**Interfaces:**
- Consumes: `walkFiles` + `PAGE_PATTERN` de `./url-walk.mjs`; nenhuma dependência nova (`fetch` nativo do Node 24); ausência de verificador externo no repo confirmada (não existe script equivalente — não é duplicata).
- Produces:
  - `extractExternalLinks(html: string): string[]` — URLs `http(s)` absolutas únicas, sem hash; ignora `mailto:`/`tel:`.
  - `classifyHttpStatus(status: number): "ok" | "broken" | "inconclusive"` — `broken` somente 404/410; `ok` 200–399; todo o resto (403, 429, 999, 5xx…) `inconclusive`.
  - `checkExternalLinks({ urls, fetchImpl?, timeoutMs = 10000, perHostConcurrency = 2 }): Promise<Array<{ url, status: number | null, classification, error? }>>` — hosts em paralelo, no máximo `perHostConcurrency` requests simultâneos por host; GET com `redirect: "follow"` e `AbortSignal.timeout`; timeout/erro de rede → `inconclusive`.
  - CLI: `node scripts/external-links.mjs <distDir> [--json <arquivo>]` — relatório ok/quebrados/inconclusivos com hosts e páginas de origem; exit 1 somente com quebrados confirmados (inconclusivos nunca falham). **Não** entra no `make astro-verify` nem na CI (rede externa é instável); é ferramenta de auditoria sob demanda.

- [ ] **Step 1: Escrever os testes que falham**

Criar `frontend/scripts/external-links.test.mjs`:

1. `"extrai destinos externos únicos ignorando mailto, tel e âncoras"` — HTML com `https://a.com/x#y`, `https://a.com/x`, `mailto:a@b.com`, `tel:+55…`, `/interno` → `["https://a.com/x"]`.
2. `"classifica 404/410 como quebrados, 2xx/3xx como ok e 403/429/999/5xx como inconclusivos"` — tabela via `it.each` sobre `classifyHttpStatus`.
3. `"limita a concorrência por host"` — 5 URLs no mesmo host + 2 em outro; `fetchImpl` fake que conta concorrência por host e resolve após tick; assertiva: máximo observado por host ≤ 2.
4. `"trata timeout e erro de rede como inconclusivos"` — `fetchImpl` rejeitando com `AbortError`/`TypeError` → `classification: "inconclusive"`, `status: null`.

- [ ] **Step 2: Rodar e confirmar RED**

Run: `cd frontend && npx vitest run scripts/external-links.test.mjs`
Expected: FAIL — módulo inexistente.

- [ ] **Step 3: Implementar `external-links.mjs`**

Implementar as três exportações e o CLI conforme contratos; fila por host simples (processar hosts em paralelo, URLs do mesmo host em série ou janela de 2); User-Agent identificável (`codaqui-link-audit/1.0`).

- [ ] **Step 4: Rodar e confirmar GREEN**

Run: `cd frontend && npx vitest run scripts/external-links.test.mjs`
Expected: PASS (4 testes).

- [ ] **Step 5: Executar a reverificação nos quatro builds**

Para cada build (`env -u TENANT npm run build`; `TENANT=tisocial npm run build`; `TENANT=elasnocodigo …`; `TENANT=devparana …`), rodar `node scripts/external-links.mjs dist --json /tmp/external-<alvo>.json` logo após o build (cada build sobrescreve `dist/`). Consolidar os quatro relatórios por URL (o portal já cobre os wrappers `/comunidades/*`). Critérios de aceite da spec: os três quebrados de 2026-11-24 (corrigidos na 1.14.0) não reaparecem; todos os destinos classificados `inconclusive` (os ~56 da auditoria e quaisquer novos) recebem veredito individual.

- [ ] **Step 6: Veredito de navegador nos inconclusivos e correção dos confirmados**

Abrir cada URL inconclusiva em navegador real (Chrome DevTools MCP `new_page`), registrando: OK / quebrada (404/410 confirmado) / bloqueada (403/429/999 persiste — manter o link). Somente quebradas confirmadas são corrigidas, na fonte canônica correspondente (`blog/`, `trilhas/`, `comunidades/tisocial/blog/`, `frontend/src/content/pages/` — nunca nas cópias geradas); após cada correção, rebuild + rerodar a ferramenta + `make astro-verify`. Zero correções é resultado válido — registrar a evidência (relatórios + vereditos) no PR.

- [ ] **Step 7: Commit**

```bash
git add frontend/scripts/external-links.mjs frontend/scripts/external-links.test.mjs
git commit -m "test(scripts): adiciona verificador de destinos externos"
# Se houve correção de conteúdo, commit separado por correção:
# git commit -m "fix(conteudo): substitui destino externo quebrado em <arquivo>"
```

### Task 7: Teste de debounce determinístico da busca de mentores

**Files:**
- Modify: `frontend/src/components/islands/admin/projects/ProjectMentorFields.test.tsx` (somente o teste `"debounces member search by 300 ms"`; componente `ProjectMentorFields.tsx` **intocado**)

**Interfaces:**
- Consumes: comportamento real do componente (debounce de 300 ms via `window.setTimeout` no `useEffect`, `ProjectMentorFields.tsx:33-55`) — a spec proíbe alterá-lo ou ampliar timeouts.
- Produces: teste sem nenhuma dependência de relógio de parede (fake timers desde antes do render); histórico: a versão `userEvent.type` + timeout 700 ms falhava sob CPU lenta (digitação > debounce); a versão atual ainda espera a busca inicial com `waitFor` em tempo real (timeout default de 1 s) — é essa janela que a reescrita elimina.

- [ ] **Step 1: Reescrever o teste com fake timers ponta a ponta**

Substituir o corpo de `"debounces member search by 300 ms"` por:

```tsx
it("debounces member search by 300 ms", async () => {
  vi.useFakeTimers();
  renderWithMui(
    <ProjectMentorFields mentor={null} coMentors={[]} onChange={vi.fn()} />,
  );
  await vi.advanceTimersByTimeAsync(300);
  expect(mocks.authFetch).toHaveBeenCalledWith("/mentorship/member-options?search=");
  mocks.authFetch.mockClear();

  fireEvent.change(screen.getByLabelText("Mentor principal"), {
    target: { value: "ana" },
  });
  expect(mocks.authFetch).not.toHaveBeenCalled();
  await vi.advanceTimersByTimeAsync(299);
  expect(mocks.authFetch).not.toHaveBeenCalled();
  await vi.advanceTimersByTimeAsync(1);
  expect(mocks.authFetch).toHaveBeenCalledWith("/mentorship/member-options?search=ana");
});
```

Remover o `fireEvent.focus` (desnecessário) e o import de `waitFor` se ficar sem uso no arquivo. Manter `afterEach(() => { vi.useRealTimers(); })` — os testes irmãos usam `userEvent` com timers reais (Review Focus 5).

- [ ] **Step 2: Rodar o arquivo e o loop de estresse**

Run: `cd frontend && npx vitest run src/components/islands/admin/projects/ProjectMentorFields.test.tsx`
Expected: PASS (3 testes).
Run: `cd frontend && for i in $(seq 1 20); do npx vitest run src/components/islands/admin/projects/ProjectMentorFields.test.tsx >/dev/null 2>&1 || { echo "falhou na iteracao $i"; exit 1; }; done && echo "20/20 verde"`
Expected: `20/20 verde` — sem janela de tempo real, não há o que a CPU lenta possa estourar.

- [ ] **Step 3: Confirmar componente intacto e suíte completa**

Run: `git diff --stat -- frontend/src/components/islands/admin/projects/ProjectMentorFields.tsx` → saída vazia.
Run: `cd frontend && npm run test` → suíte inteira verde.

- [ ] **Step 4: Commit**

```bash
git add frontend/src/components/islands/admin/projects/ProjectMentorFields.test.tsx
git commit -m "test(projetos): torna deterministico o debounce da busca de mentores"
```

### Task 8: Monitoramento do `/universitario` (sem mudança de código)

**Files:** nenhum — runbook de verificação; evidência registrada no PR.

**Interfaces:**
- Consumes: `/universitario` é página estática (`frontend/src/pages/universitario/index.astro`, snapshot em build); a Pages Function (`frontend/functions/[[path]].ts`) só faz proxy de paths de API (`isApiProxyPath`) — `/universitario` não passa por ela.
- Produces: veredito "estável" (esperado) ou pacote de evidência para investigação (timestamp, `cf-ray`, frequência).

- [ ] **Step 1: Sondar produção**

```bash
for i in $(seq 1 20); do curl -sS -o /dev/null -w "%{http_code} %{time_total}s\n" https://codaqui.dev/universitario; sleep 15; done
```

Expected: 20× `200` (a auditoria viu 1× 500 em 5 tentativas; taxa esperada baixa).

- [ ] **Step 2: Se algum 5xx ocorrer**

Repetir a sonda com `curl -i` para capturar `cf-ray` e timestamp; rodar mais 20 sondas para estimar frequência. Somente com reprodução: abrir investigação nos logs do Cloudflare Pages (dashboard → Pages → projeto → logs/deployment) antes de propor qualquer correção — a spec proíbe correção sem causa confirmada. Sem reprodução: registrar "20/20 200 em <data>" no PR e encerrar o item.

- [ ] **Step 3: Sem commit**

Nenhum arquivo alterado; a evidência entra na descrição do PR da release.

### Task 9: Verificação visual consolidada e release 1.18.0

**Files:**
- Modify: `frontend/package.json` + `frontend/package-lock.json`, `backend/package.json` + `backend/package-lock.json` (versão 1.18.0)
- Modify: `CHANGELOG.md` (entrada 1.18.0)
- Modify: `docs/plans/frontend-jornadas/2026-11-24-followup-links-discovery.md` (status dos itens no AGENT-INDEX e nas seções; decisão do /design-system registrada)

**Interfaces:**
- Consumes: Tasks 1–8 concluídas e verdes; convenção de release do `AGENTS.md` §6 (manifests/lockfiles na mesma versão + entrada no CHANGELOG; feature → minor).
- Produces: release 1.18.0 pronta para PR em `develop`; **Migration: nenhuma**.

- [ ] **Step 1: Verificação visual desktop/mobile, claro/escuro**

Build codaqui + `npm run preview`; inspecionar em 1440×900 e 390×844, claro e escuro (toggle `data-theme`): (a) rodapé de uma página pública qualquer — novas entradas nas colunas sem quebra do grid `xl:grid-cols-5` e sem overflow; (b) `/blog` — nav "Índices do blog" visível nos dois viewports; (c) `/comunidades/tisocial/blog` — nav de índices e footer da comunidade inalterado. Build `TENANT=tisocial` + preview: `/blog` com a mesma nav (hrefs `/blog/...`) e footer do tenant inalterado. Registrar evidência (screenshots ou notas) no PR.

- [ ] **Step 2: Bump de versão**

```bash
cd frontend && npm version 1.18.0 --no-git-tag-version
cd ../backend && npm version 1.18.0 --no-git-tag-version
grep '"version": "1.18.0"' frontend/package.json backend/package.json
```

- [ ] **Step 3: CHANGELOG e status da spec**

Adicionar entrada no topo de `CHANGELOG.md` (pt-BR, formato das anteriores):

```markdown
## [1.18.0] — 2026-11-30

**Estado:** em preparação em `develop`. **Migration:** nenhuma.

### Descoberta de páginas públicas

- Rodapé do portal liga Termos de compra e Pais e responsáveis (<e Design System, se caminho A>; ou: Design System passa a noindex e sai do sitemap, se caminho B — decisão de produto registrada).
- Listagens do blog ligam os índices Autores e Etiquetas.
- Blog da T.I. Social liga Arquivo, Autores e Etiquetas no portal e no domínio próprio.

### Gates e robustez

- Novo gate de links internos e páginas órfãs (`link-graph`) no `make astro-verify`, `astro-verify-tenants` e CI, com exceções documentadas para noindex, rotas dinâmicas e fallbacks intencionais.
- Verificador de destinos externos com limite por host; inconclusivos da auditoria de 2026-11-24 reverificados com navegador, sem tratamento como quebrados sem confirmação.
- Teste de debounce da busca de mentores reescrito com fake timers ponta a ponta (determinístico sob CPU lenta); componente inalterado.
- `/universitario` monitorado em produção: <resultado da Task 8>.

### Verificação

- <preencher com contagens reais: vitest frontend, gates make, verificação visual>
```

Atualizar `docs/plans/frontend-jornadas/2026-11-24-followup-links-discovery.md`: linha `status:` do AGENT-INDEX e marcadores dos itens concluídos (entradas criadas, decisão do /design-system, reverificação externa, debounce, gate), mantendo o histórico da 1.14.0. **Não** editar `docs/plans/README.md`.

- [ ] **Step 4: Gates completos da release**

```bash
npm run test:scripts
cd backend && npm run build && npx jest --silent
make astro-verify
make astro-verify-tenants
```

Expected: tudo verde; o gate `link-graph` novo passa nos quatro builds.

- [ ] **Step 5: Limpeza e commit de release**

`git status` sem artefatos (`dist/`, `.wrangler/`, relatórios `/tmp` fora do repo). Commit:

```bash
git add frontend/package.json frontend/package-lock.json backend/package.json backend/package-lock.json CHANGELOG.md docs/plans/frontend-jornadas/2026-11-24-followup-links-discovery.md
git commit -m "feat(links): prepara descoberta e gates da 1.18.0"
```

Abrir PR para `develop` com a evidência das Tasks 5, 6, 8 e 9. Sem merge/deploy — promoção a `main` segue o fluxo normal (homologação no branch deployment do Pages).

---

## Cobertura da spec (auto-revisão)

| Item da spec | Task |
|---|---|
| `/termos-de-compra` e `/sobre/pais-responsaveis` no rodapé legal/de participação | 1 |
| `/blog/authors` e `/blog/category` ligados da navegação do blog | 2 |
| Índices T.I. Social no portal e no domínio próprio | 3 |
| Decisão pública-vs-interna do `/design-system` | 4 (gate de aprovação, default documentado) |
| 56 destinos externos reverificados sem suposição de quebra | 6 |
| `/universitario` monitorado; investigar só se reproduzível | 8 |
| Debounce determinístico sem alterar componente nem ampliar timeouts | 7 |
| Gate de links internos/órfãs com noindex, dinâmicas, redirects e fallbacks | 5 |
| Critérios de aceite (200 internos, sem redirect sem destino, suíte + gates multi-tenant) | 5, 6 e 9 |
| Itens 1.14.0 e `/membros/perfil` (fallback intencional) | fora de escopo; exceção documentada na Task 5 |
