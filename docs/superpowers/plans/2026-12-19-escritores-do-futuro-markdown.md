# Escritores do Futuro Markdown Integral Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Migrar todo o fluxo ativo do Escritores do Futuro de DOCX para Markdown público, preservando conteúdo, imagens, contratos da LLM e o onboarding existente.

**Architecture:** Um conversor temporário gera Markdowns e um manifesto de comparação; depois os Markdowns adaptados viram a única fonte canônica e o sync passa a copiar texto sem editar a fonte. O preenchimento do Anexo I é uma transformação de texto puro e o ZIP passa a usar fflate. Os DOCX originais ficam arquivados fora do fluxo até a revisão humana do mantenedor.

**Tech Stack:** Node 24+, TypeScript, Astro 7, React 19, Vitest, Markdown com HTML limitado para tabelas, fflate, JSON, GeoJSON.

**Spec:** `docs/superpowers/specs/2026-12-18-escritores-do-futuro-markdown-design.md`

## Global Constraints

- Trabalhar no `develop` local; preservar alterações paralelas em `frontend/scripts/build-tenant-redirects*` e artefatos de sync fora dos commits.
- Não apagar os DOCX originais antes da revisão humana; arquivá-los em `escritores-do-futuro/migracao/docx-original/` quando os Markdowns forem ativados.
- Não alterar onboarding, mapa, prontidão, instrumentos ou requisitos normativos; IDs e referências de regras permanecem.
- Formato ativo: anexos `.md`, Anexo I `anexo_I_preenchido.md`, relatórios/documentos finais `.md`, passagens `.txt`, dados `.json`, local `.geojson` e pacote `.zip`.
- O decreto permanece canônico-only, fora do catálogo/kit, com seu My Maps e QR originais; anexos ativos e kit não contêm My Maps.
- Tabelas simples usam pipe Markdown; mesclas e múltiplos cabeçalhos usam somente os elementos HTML permitidos pela spec.
- O sync copia e valida os Markdowns canônicos já adaptados; não reaplica patches nem reescreve conteúdo.
- Markdown não altera automaticamente os requisitos de contexto, leitura integral, fontes oficiais ou revisão humana.
- Não criar editor Markdown ou importação de Markdown; o onboarding e os links de texto/download são suficientes.
- `document-manifest.json` é registro histórico congelado; revisão humana nunca é marcada como concluída sem evidência real.
- Remover ao final `docxtemplater`, `pizzip` e `fast-xml-parser`; adicionar `fflate` para o ZIP.
- Não executar uploads para LLMs, VoiceOver, push ou deploy.

## Review Focus

- **Tabelas mescladas e headings com múltiplas linhas:** valores e cabeçalhos devem continuar associados; coberto pelo teste de conversão da Task 1, Step 1.
- **Respostas com `---`, backticks, HTML, underscores ou `[[qN]]`:** não podem alterar o template ou desaparecer; coberto na Task 3, Step 1.
- **Documentos citados dentro das passagens:** nomes `.md` devem coincidir com os arquivos entregues, mantendo TXT e dez seções; coberto na Task 3, Step 1.
- **Imagens relativas em `anexos/` e no ZIP:** todos os links devem resolver sem rede externa; coberto na Task 2, Step 1 e na Task 5.
- **Originais aguardando revisão humana:** nenhuma tarefa pode excluí-los ou declarar aprovação; coberto por asserção na Task 5, Step 1.

---

### Task 1: Conversão DOCX→Markdown auditável em staging

**Files:**
- Create temporary: `frontend/scripts/lib/docx-to-markdown.mjs`
- Create temporary: `frontend/scripts/migrate-escritores-docx-to-markdown.mjs`
- Create temporary: `frontend/scripts/migrate-escritores-docx-to-markdown.test.mjs`
- Generate: `escritores-do-futuro/migracao/markdown/*.md`
- Generate: `escritores-do-futuro/migracao/assets/*`
- Generate: `escritores-do-futuro/migracao/document-manifest.json`

**Interfaces:**
- `convertDocxBuffer(source: Buffer, options: { documentName: string; assetsDir: string }): ConversionResult`.
- `ConversionResult` contém `markdown`, `assets`, `counts`, `textComparison` e `adaptations`.
- O runner produz um objeto por DOCX e falha antes de escrever quando a comparação tem divergência não autorizada.

- [ ] **Step 1: Escrever testes reais de preservação**

```js
test("preserva 112 perguntas explícitas, referências até 999 e 46 instrumentos", () => {
  const result = convertFixture("02_anexo_I_rascunho_da_ideia.docx");
  assert.equal(countExplicitQuestions(result.markdown), 112);
  assert.deepEqual(explicitQuestionRanges(result.markdown), [[1, 105], [993, 999]]);
  assert.equal(countInstruments(result.markdown), 46);
  assert.match(result.markdown, /9\. Siga o passo a passo/);
});

test("preserva gridSpan/vMerge e imagens referenciadas", () => {
  const result = convertFixture(complexTableDoc);
  assert.match(result.markdown, /<td[^>]*colspan=/);
  assert.match(result.markdown, /<td[^>]*rowspan=/);
  assert.equal(result.textComparison.unauthorizedDifferences, 0);
  assert.equal(result.assets.every((asset) => result.markdown.includes(asset.relativePath)), true);
});
```
Cobrir headings, listas, hyperlinks, parágrafos vazios significativos, pipe escaping, tabelas simples vs HTML permitido e rejeição de qualquer outro HTML.

- [ ] **Step 2: Rodar os testes e confirmar RED**

Run: `cd frontend && npx vitest run scripts/migrate-escritores-docx-to-markdown.test.mjs`
Expected: FAIL por conversor ausente.

- [ ] **Step 3: Implementar conversor e tabela literal de adaptações**

Usar PizZip/fast-xml-parser ainda instalados. Extrair estilos, listas, tabelas, relacionamentos e mídia. Aplicar uma lista literal e auditável para extensões de arquivos, regras de apresentação física e orientação OSM; IDs/títulos de regras ficam inalterados. Mapear imagens incorporadas para nomes estáveis e reutilizar os QR existentes por hash. O manifesto registra adaptações e revisão humana `pending`.

- [ ] **Step 4: Executar migração em staging e verificar o manifesto**

Run: `cd frontend && node scripts/migrate-escritores-docx-to-markdown.mjs && npx vitest run scripts/migrate-escritores-docx-to-markdown.test.mjs`
Expected: 33 Markdowns, assets e manifesto; zero divergências não autorizadas; DOCX originais ainda na raiz e inalterados.

- [ ] **Step 5: Commit**

```bash
git add frontend/scripts/migrate-escritores-docx-to-markdown* frontend/scripts/lib/docx-to-markdown.mjs escritores-do-futuro/migracao
git commit -m "feat(escritores): converter documentos para Markdown auditável"
```

### Task 2: Ativar Markdown canônico e sync de texto

**Files:**
- Move: `escritores-do-futuro/*.docx` → `escritores-do-futuro/migracao/docx-original/`
- Move: `escritores-do-futuro/migracao/markdown/*.md` → `escritores-do-futuro/`
- Move/copy: assets para `escritores-do-futuro/assets/` e manifesto para `escritores-do-futuro/document-manifest.json`
- Replace: `frontend/scripts/lib/escritores-docx.mjs` → `frontend/scripts/lib/escritores-markdown.mjs`
- Modify: `frontend/scripts/sync-escritores-futuro.mjs`, `frontend/scripts/sync-escritores-futuro.test.mjs`
- Generate: `frontend/public/escritores-do-futuro/anexos/*.md`, `assets/*`, `modelos/anexo_I_modelo.md`
- Regenerate: `frontend/src/data/escritores-futuro/anexo-i.generated.json`

**Interfaces:**
- `compileAnexoITemplate(source: string): string`.
- `buildAnexoIModel(source: string): AnexoIModelCore`.
- `syncEscritoresFuturo` mantém sua assinatura e adiciona `bytes` e `assetPaths` ao catálogo.
- O modelo contém 32 anexos ativos; o decreto não entra no catálogo.

- [ ] **Step 1: Escrever testes de sync e assets**

```js
test("copia Markdown sem reescrever e resolve todos os assets", () => {
  const result = syncEscritoresFuturo({ rootDir, frontendDir: tempFrontend });
  assert.equal(result.documentCount, 32);
  assert.equal(readPublic(doc.publicPath), readCanonical(doc.name));
  assert.equal(doc.bytes, Buffer.byteLength(readCanonical(doc.name)));
  assert.equal(allReferencedAssetsExist(result), true);
});

test("falha com DOCX ativo, My Maps ou link de asset ausente", () => {
  assert.throws(() => syncFixture(invalidMarkdown), /DOCX|My Maps|asset/i);
});
```
Verificar 999 perguntas, 46 instrumentos, cadernos únicos, `sourceSha256 === sha256`, decreto fora do catálogo e originais ainda arquivados.

- [ ] **Step 2: Rodar os testes e confirmar RED**

Run: `cd frontend && npx vitest run scripts/sync-escritores-futuro.test.mjs`
Expected: FAIL pelo parser/sync DOCX anterior ou módulo Markdown ausente.

- [ ] **Step 3: Implementar modelo e sync Markdown**

Extrair perguntas e a tabela simples de instrumentos/cadernos do Anexo I Markdown. Inserir `[[q1]]`–`[[q105]]` por estado entre perguntas. Coletar imagens relativas de cada documento e publicar apenas assets permitidos. Não reescrever o conteúdo canônico. Mover originais para o arquivo de migração somente depois de todos os testes de conversão/sync passarem.

- [ ] **Step 4: Rodar sync real e testes**

Run: `cd frontend && node scripts/sync-escritores-futuro.mjs && npx vitest run scripts/sync-escritores-futuro.test.mjs`
Expected: PASS; Markdowns públicos e modelo gerados; DOCX originais preservados no arquivo, fora de `public/`.

- [ ] **Step 5: Commit**

```bash
git add escritores-do-futuro frontend/scripts frontend/src/data/escritores-futuro frontend/public/escritores-do-futuro
git commit -m "feat(escritores): ativar Markdown como fonte canônica"
```

### Task 3: Anexo I e kit Markdown com fflate

**Files:**
- Create: `frontend/src/lib/escritores-futuro/anexo-markdown.ts`
- Delete: `frontend/src/lib/escritores-futuro/docx.ts`
- Modify: `frontend/src/lib/escritores-futuro/kit.ts`, `guide.ts`, `types.ts`
- Modify: `frontend/src/lib/escritores-futuro/kit.test.ts`
- Modify: `frontend/src/components/islands/escritores-futuro/EscritoresFuturoOnboarding.tsx`
- Modify: `frontend/src/components/islands/escritores-futuro/ReviewStep.tsx`, `KitSummary.tsx`
- Modify testes afetados de integração, revisão e catálogo.
- Delete generated: `frontend/public/escritores-do-futuro/anexos/*.docx`, `modelos/anexo_I_modelo.docx`

**Interfaces:**
- `buildAnexoIAnswers(draft)` mantém o contrato atual.
- `createFilledAnexoIMarkdown(template: string, draft: IdeaDraftV1): string`.
- `KitAssets` usa `templateMarkdown: string`, `documents: Map<string, Uint8Array>` e `assets: Map<string, Uint8Array>`.
- `manifestVersion: 2`; entradas de assets têm caminho `assets/<nome>`.

- [ ] **Step 1: Escrever testes de preenchimento, pacote e guia**

```ts
it("preserva linhas externas às respostas e trata markup como texto", () => {
  const output = createFilledAnexoIMarkdown(template, draftComRespostasMarkdown);
  expect(output).toContain("9. Siga o passo a passo");
  expect(paragraphsForUnchangedLines(output)).toEqual(paragraphsForUnchangedLines(template));
  expect(output).toContain(draftComRespostasMarkdown.concept.q73);
  expect(output).not.toContain("[[q");
});

it("entrega Markdown, TXT e assets com nomes coerentes", async () => {
  const kit = await buildKit(createKitReadyDraft(), assets);
  expect(files(kit)).toContain("anexo_I_preenchido.md");
  expect(files(kit).some((name) => name.endsWith(".docx"))).toBe(false);
  expect(readGuide(kit)).toMatch(/arquivo_de_passagem_01\.txt/);
  expect(allManifestAssetPathsExist(kit)).toBe(true);
});
```
Cobrir `---`, fences, backticks, `<script>`, `[[qN]]` digitado pelo cidadão, Unicode, q75, obras, instrumentos e 993–999.

- [ ] **Step 2: Rodar os testes e confirmar RED**

Run: `cd frontend && npx vitest run src/lib/escritores-futuro/kit.test.ts src/components/islands/escritores-futuro/EscritoresFuturoOnboarding.test.tsx`
Expected: FAIL por gerador DOCX/assinatura anterior.

- [ ] **Step 3: Implementar preenchimento e ZIP Markdown**

Instalar `fflate` nesta tarefa. Preencher por linhas associadas à pergunta, nunca por replace global. Escapar apenas delimitadores estruturais sem remover o texto. Usar `zipSync`/`unzipSync` com timestamps determinísticos. Adaptar guia, nomes e manifesto; passagens continuam TXT. Atualizar rótulos para `Markdown editável` e usar `bytes` do catálogo em vez da tabela manual.

- [ ] **Step 4: Verificar pacote real**

Run:
```bash
cd frontend && npx vitest run src/lib/escritores-futuro/kit.test.ts src/components/islands/escritores-futuro/EscritoresFuturoOnboarding.test.tsx && npm run check
```
Expected: PASS; ZIP abre com `unzip -t`; nenhuma entrada DOCX.

- [ ] **Step 5: Commit**

```bash
git add frontend/package.json frontend/package-lock.json frontend/src frontend/public/escritores-do-futuro
git commit -m "feat(escritores): exportar kit integralmente em Markdown"
```

### Task 4: Remover conversor/dependências e atualizar documentação viva

**Files:**
- Delete temporary: scripts e testes de `migrate-escritores-docx-to-markdown` e `docx-to-markdown`.
- Modify: `frontend/package.json`, `frontend/package-lock.json`.
- Modify: `frontend/src/pages/escritores-do-futuro/index.astro`.
- Modify: `AGENTS.md`, `DEVELOPMENT.md`, `PRODUCT.md`, `docs/modules/escritores-do-futuro/README.md`.
- Modify: especificação original e contrato de superfície quando mencionarem DOCX como fluxo atual.

**Interfaces:**
- O fluxo permanente não importa XML/DOCX.
- `document-manifest.json` permanece histórico e com revisão `pending`.

- [ ] **Step 1: Escrever testes de contrato público e inventário**

```ts
it("publica somente links Markdown e mantém fallback sem JS", () => {
  expect(staticDocumentLinks).toHaveLength(32);
  expect(staticDocumentLinks.every((href) => href.endsWith(".md"))).toBe(true);
  expect(staticDocumentLinks.some((href) => href.endsWith(".docx"))).toBe(false);
});

it("mantém originais arquivados e revisão humana pendente", () => {
  expect(archivedOriginals).toHaveLength(33);
  expect(manifest.humanReview.status).toBe("pending");
});
```
Adicionar busca estrutural no código/manifestos por imports e dependências proibidas; o registro histórico pode mencionar DOCX.

- [ ] **Step 2: Rodar testes e confirmar RED**

Run: `cd frontend && npx vitest run src/lib/escritores-futuro src/components/islands/escritores-futuro scripts/sync-escritores-futuro.test.mjs`
Expected: FAIL enquanto links/docs/dependências antigas existirem.

- [ ] **Step 3: Remover código temporário e atualizar textos**

Desinstalar `docxtemplater`, `pizzip` e `fast-xml-parser`; manter `fflate`. Atualizar comandos, formatos, fonte canônica, requisitos da LLM e evidências sem inventar homologação. Preservar o arquivo de originais e explicar o gate de revisão.

- [ ] **Step 4: Verificar instalação limpa e gates**

Run:
```bash
cd frontend && npm install && npm run check && npm run test && npm run build
```
Expected: PASS sem resolver módulos DOCX/XML; build contém anexos e assets Markdown.

- [ ] **Step 5: Commit**

```bash
git add AGENTS.md DEVELOPMENT.md PRODUCT.md docs frontend/package.json frontend/package-lock.json frontend/scripts frontend/src
git commit -m "refactor(escritores): remover dependências do fluxo DOCX"
```

### Task 5: Verificação ponta a ponta e handoff de revisão humana

**Files:**
- Review: todos os arquivos da migração e `document-manifest.json`.
- Update: documentação de verificação somente com resultados reais.
- Preserve: `escritores-do-futuro/migracao/docx-original/*.docx`.

- [ ] **Step 1: Escrever checklist executável de aceitação**

Verificar 33 originais arquivados, 33 Markdowns canônicos, 32 anexos públicos, revisão humana pendente, zero DOCX no ZIP/catálogo público e assets relativos resolvidos. O checklist falha se qualquer original for apagado ou revisão for marcada sem nome/data/evidência.

- [ ] **Step 2: Rodar todos os gates**

Run:
```bash
cd frontend && npm run check && npm run test && npm run build
cd .. && make astro-verify
```
Expected: PASS e paridade de URLs mantida.

- [ ] **Step 3: Exercitar o fluxo real**

Em Chrome, preencher uma ideia, usar mapa e fallback, revisar, baixar/abrir ZIP, conferir Anexo I Markdown e anexos, testar retomada, offline, mobile, dark/light e sem JavaScript. Abrir todos os tipos de tabela e imagens. Rodar Impeccable first-viewport/detect e obter revisão independente técnica/visual.

- [ ] **Step 4: Preparar revisão humana do mantenedor**

Entregar lista dos 16 documentos de revisão definidos pela spec, link para a tabela de adaptações e `document-manifest.json`. Registrar a homologação externa em duas LLMs como pendente; não executar sem autorização. Os originais continuam arquivados até o veredito do mantenedor.

- [ ] **Step 5: Commit final de evidência documental**

```bash
git add docs escritores-do-futuro/document-manifest.json .impeccable/surfaces
git commit -m "docs(escritores): registrar verificação do fluxo Markdown"
```
