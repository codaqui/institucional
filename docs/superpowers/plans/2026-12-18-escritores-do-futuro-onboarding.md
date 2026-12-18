# Escritores do Futuro Onboarding Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Construir um onboarding público, local e acessível que conceitua uma ideia cidadã, usa OpenStreetMap e gera um ZIP completo para continuação jurídica no provedor de LLM escolhido.

**Architecture:** Uma página Astro pública contém uma ilha React/MUI organizada em seis capítulos, com reducer e rascunho versionado no navegador. Um sync de build preserva os DOCX-base, cria edições web com o link OSM e prepara um modelo DOCX; o cliente preenche esse modelo e monta o ZIP sem backend. O mapa usa Leaflet/OSM e uma camada municipal GeoJSON opcional, validada e convertida no build.

**Tech Stack:** Node 24+, Astro 7, React 19, TypeScript, MUI v9, Vitest/Testing Library, Leaflet, OpenStreetMap/Nominatim, PizZip, Docxtemplater, fast-xml-parser, Proj4.

**Spec:** `docs/superpowers/specs/2026-12-18-escritores-do-futuro-onboarding-design.md`

## Global Constraints

- Trabalhar no branch local `develop`; preservar os arquivos-fonte de `escritores-do-futuro/` byte por byte.
- A experiência é “ferramenta cívica de autoria de Matheus Barros, secretário de Planejamento da Prefeitura de Maringá, com apoio da Codaqui”; não se apresenta como canal oficial municipal.
- Usar `PublicLayout`, tokens de `frontend/src/styles/tokens.css`, MUI v9 com `slotProps`/`sx` e a composição aprovada `.impeccable/mocks/decision/capitulos.html`.
- Rotas públicas: `/escritores-do-futuro/` e `/escritores-do-futuro/mapa/`; sem login, backend, IA integrada ou conteúdo de respostas em analytics/logs/URLs.
- Portabilidade entre provedores, preservando os requisitos atuais de contexto, fontes oficiais, comandos e geração de arquivos.
- Conceituação antes dos instrumentos; ordem oficial e numeração das perguntas permanecem no DOCX.
- Perguntas 72–79 e 80–99, ao menos um instrumento e sua atividade textual são obrigatórios para o ZIP; 71 e 100–105 são opcionais; 993–999 ficam em branco.
- Local pode ser “ainda não sei”; mapa nunca é a única entrada e dados municipais ausentes são declarados.
- OSM usa atribuição `© OpenStreetMap contributors`; Nominatim só por ação explícita, no máximo uma requisição por segundo e sem autocomplete.
- GeoJSON entregue segue RFC 7946/WGS 84; a ingestão usa allow-list e elimina dados pessoais.
- Os anexos mantêm os nomes originais; a passagem entre conversas usa os TXT gerados pela LLM, sem `passagem-inicial.json`.
- O primeiro contato com a LLM usa somente Anexo I preenchido e Anexo II, sem comando; a montagem usa `Iniciar`, `Continuar` e a revisão humana obrigatória do Anexo II.
- Sem JavaScript, a explicação e as edições web dos anexos continuam disponíveis.
- Novas capacidades ausentes no manifesto são instaladas explicitamente e fixadas pelo lockfile; não adicionar backend ou serviço externo pago.

## Review Focus

- **Rascunho truncado, versão desconhecida ou storage indisponível:** a pessoa mantém os dados em memória, recebe aviso e pode baixar JSON; coberto pelo teste de `parseDraft`/`saveDraft` na Task 3, Step 1.
- **GeoJSON com CRS desconhecido, geometria inválida ou atributos com PII:** a ingestão rejeita o conjunto ou elimina atributos fora da allow-list; coberto na Task 4, Step 1.
- **Busca OSM offline, sem resultados ou mapa sem JavaScript:** campos manuais e “ainda não sei” continuam utilizáveis; coberto na Task 6, Step 1 e na verificação da Task 10.
- **Texto longo, Unicode, quebras de linha e caracteres XML nas respostas:** o DOCX permanece válido e o texto reaparece integralmente; coberto na Task 9, Step 1.
- **Cidadão anexa arquivos errados ou digita comando na fase errada:** o guia lista anexos e comandos literais por conversa e mantém a revisão entre elas; coberto na Task 9, Step 1 e na homologação da Task 10.

---

### Task 1: Pipeline dos documentos e modelo do Anexo I

**Files:**
- Modify: `frontend/package.json`, `frontend/package-lock.json`
- Create: `frontend/scripts/lib/escritores-docx.mjs`
- Create: `frontend/scripts/sync-escritores-futuro.mjs`
- Create: `frontend/scripts/sync-escritores-futuro.test.mjs`
- Generate: `frontend/public/escritores-do-futuro/anexos/*.docx`
- Generate: `frontend/public/escritores-do-futuro/modelos/anexo_I_modelo.docx`
- Generate: `frontend/src/data/escritores-futuro/anexo-i.generated.json`
- Source: `escritores-do-futuro/*.docx`

**Interfaces:**
- Produces `compileAnexoITemplate(source: Buffer): Buffer`, inserindo delimitadores `[[q1]]` a `[[q105]]` somente nos espaços de resposta.
- Produces `buildAnexoIModel(source: Buffer): AnexoIModel`, com `questions`, `instruments` e hash da fonte; o sync acrescenta `documents` e `sourceVersion` agregada.
- Produces `syncEscritoresFuturo({ rootDir, frontendDir }): { modelPath: string; documentCount: number }`.
- `AnexoIModel.questions` é um mapa por número; `instruments` contém `id`, `questionNumber`, `title`, `prompt` e `caderno`; `documents` contém nome, caminho público, `sourceSha256` e `sha256`.

- [ ] **Step 1: Instalar as capacidades de documento e mapa**

Run:
```bash
cd frontend && npm install docxtemplater pizzip leaflet && npm install -D fast-xml-parser proj4 @types/leaflet
```
Expected: manifesto e lockfile atualizados; nenhuma dependência de backend ou LLM.

- [ ] **Step 2: Escrever os testes de preservação, patches e placeholders**

```js
test("preserva a fonte, cria 105 placeholders e mantém 993–999 em branco", () => {
  const before = sha256(readFileSync(ANEXO_I));
  const template = compileAnexoITemplate(readFileSync(ANEXO_I));
  assert.equal(sha256(readFileSync(ANEXO_I)), before);
  assert.equal(countUniquePlaceholders(template), 105);
  assert.equal(hasPlaceholder(template, 993), false);
});

test("edições web substituem My Maps inclusive no relacionamento do hyperlink", () => {
  syncEscritoresFuturo({ rootDir, frontendDir: tempFrontend });
  for (const name of [ANEXO_I, ANEXO_II, REGRAS_COMUNS]) {
    const output = publicDocumentPath(tempFrontend, name);
    assert.equal(containsGoogleMaps(output), false);
    assert.equal(containsText(output, OSM_MAP_URL), true);
  }
});

test("patch ausente, DOCX inválido ou pergunta sem espaço interrompe o build", () => {
  assert.throws(() => syncWithFixtureSemMapa(), /patch|mapa|resposta/i);
});
```
Também verificar 999 perguntas no modelo, 46 instrumentos, três documentos obrigatórios e nomes originais dos cadernos.

- [ ] **Step 3: Rodar os testes e confirmar a falha**

Run: `cd frontend && npx vitest run scripts/sync-escritores-futuro.test.mjs`
Expected: FAIL por módulo `escritores-docx.mjs` ainda ausente.

- [ ] **Step 4: Implementar o sync e o compilador DOCX**

Ler `word/document.xml` e `word/_rels/document.xml.rels` com PizZip; substituir literalmente o My Maps por `https://codaqui.dev/escritores-do-futuro/mapa/` apenas nas três edições web. Falhar quando o trecho esperado não existir. Percorrer parágrafos XML com fast-xml-parser para identificar `Pergunta N.` e inserir `[[qN]]` no primeiro espaço de resposta de 1–105. Serializar sem alterar os DOCX-base. Copiar os demais cadernos sem alteração e gerar modelo JSON e hashes.

Adicionar `node scripts/sync-escritores-futuro.mjs` ao final de `sync:content`, tornando o sync parte de `predev` e `prebuild`.

- [ ] **Step 5: Verificar sync e testes**

Run:
```bash
cd frontend && npm run sync:content && npx vitest run scripts/sync-escritores-futuro.test.mjs
```
Expected: PASS; 999 perguntas, 46 instrumentos, 105 placeholders, nenhuma URL de My Maps nas edições web e fontes inalteradas.

- [ ] **Step 6: Commit**

```bash
git add escritores-do-futuro frontend/package.json frontend/package-lock.json frontend/scripts frontend/src/data/escritores-futuro frontend/public/escritores-do-futuro
git commit -m "feat(escritores): preparar documentos portáteis"
```

### Task 2: Modelo da ideia, regras de instrumentos e prontidão do kit

**Files:**
- Create: `frontend/src/lib/escritores-futuro/types.ts`
- Create: `frontend/src/lib/escritores-futuro/instrument-rules.ts`
- Create: `frontend/src/lib/escritores-futuro/catalog.ts`
- Create: `frontend/src/lib/escritores-futuro/readiness.ts`
- Create: `frontend/src/lib/escritores-futuro/catalog.test.ts`
- Create: `frontend/src/lib/escritores-futuro/readiness.test.ts`
- Create: `frontend/src/test/fixtures/escritores-futuro.ts`

**Interfaces:**
- `IdeaDraftV1` usa `schemaVersion: "escritores-do-futuro/ideia-v1"`, UUID local, timestamps, `concept`, `location`, `execution`, `communication`, `openQuestions`, `sourceVersion` e `files`; `LocationData` e os demais tipos públicos são exportados de `types.ts`.
- `execution` contém `actionTags`, `participantTags`, `hasWorks`, `answers: Record<string, string>` e `selectedInstruments: string[]`.
- Produces `createEmptyIdea(now: string, id: string): IdeaDraftV1`.
- Produces `getInstrumentHighlights(actionTags: ActionTag[], participantTags: ParticipantTag[]): InstrumentDefinition[]`.
- Produces `selectKitDocuments(execution: ExecutionData): KitDocumentRef[]`, incluindo os três obrigatórios e cada caderno uma única vez.
- Produces `getKitReadiness(draft: IdeaDraftV1): { ready: boolean; missing: MissingField[] }`.
- Fixture compartilhada `createKitReadyDraft(overrides?: Partial<IdeaDraftV1>): IdeaDraftV1`.

- [ ] **Step 1: Escrever testes de catálogo e prontidão**

```ts
it("cobre os 46 instrumentos com regras curadas e não usa palavras-chave", () => {
  expect(instrumentRules).toHaveLength(46);
  expect(new Set(instrumentRules.map((rule) => rule.instrumentId)).size).toBe(46);
});

it("inclui caderno agrupado uma única vez", () => {
  const draft = createKitReadyDraft();
  draft.execution.selectedInstruments = ["q7-subvencao", "q8-bonus"];
  expect(selectKitDocuments(draft.execution).map((file) => file.name)
    .filter((name) => name === "anexo_III_caderno_documentos_14_a_17.docx")).toHaveLength(1);
});

it("bloqueia instrumento sem atividade e campos obrigatórios vazios", () => {
  const draft = createKitReadyDraft();
  draft.execution.selectedInstruments = ["q24-colaboracao"];
  draft.execution.answers["24"] = "";
  expect(getKitReadiness(draft).ready).toBe(false);
  expect(getKitReadiness(draft).missing.map((item) => item.kind)).toContain("instrument-answer");
});
```
Testar ainda 72–79 e 80–99 obrigatórias, 71/100–105 opcionais, local desconhecido aceito e ausência de instrumento bloqueada.

- [ ] **Step 2: Rodar os testes e confirmar a falha**

Run: `cd frontend && npx vitest run src/lib/escritores-futuro/catalog.test.ts src/lib/escritores-futuro/readiness.test.ts`
Expected: FAIL por tipos e funções ausentes.

- [ ] **Step 3: Implementar tipos, regras curadas e validação**

Criar uniões `ActionTag`/`ParticipantTag` e mapa manual dos 46 instrumentos baseado nas descrições do Anexo I. Não analisar texto livre. Implementar seleção determinística e `getKitReadiness`; `q75` aceita estado `unknown`, e perguntas de obra vazias entram em `openQuestions` sem bloquear o kit.

- [ ] **Step 4: Rodar os testes e confirmar o passe**

Run: `cd frontend && npx vitest run src/lib/escritores-futuro/catalog.test.ts src/lib/escritores-futuro/readiness.test.ts`
Expected: PASS para todas as regras de seleção e prontidão.

- [ ] **Step 5: Commit**

```bash
git add frontend/src/lib/escritores-futuro frontend/src/test/fixtures/escritores-futuro.ts
git commit -m "feat(escritores): validar ideia e instrumentos"
```

### Task 3: Rascunho versionado e estado dos capítulos

**Files:**
- Create: `frontend/src/lib/escritores-futuro/draft.ts`
- Create: `frontend/src/lib/escritores-futuro/draft.test.ts`
- Create: `frontend/src/lib/escritores-futuro/onboarding-state.ts`
- Create: `frontend/src/lib/escritores-futuro/onboarding-state.test.ts`

**Interfaces:**
- Exporta `DRAFT_KEY = "codaqui:escritores-do-futuro:draft:v1"`; limite de importação: 2.000.000 caracteres.
- Produces `parseDraft(input: string): IdeaDraftV1`, `serializeDraft(draft): string`, `loadDraft(storage: Storage): DraftLoadResult`, `saveDraft(storage, draft): void` e `clearDraft(storage): void`.
- `DraftLoadResult = { draft: IdeaDraftV1 | null; warning: "invalid" | "incompatible" | "unavailable" | null }`.
- Produces `onboardingReducer(state: OnboardingState, action: OnboardingAction): OnboardingState`.
- `StepId = "welcome" | "concept" | "location" | "execution" | "communication" | "review"`.
- Ações: `setConcept`, `setLocation`, `setExecution`, `setCommunication`, `completeStep`, `goToStep`, `reset`.
- `OnboardingState` contém `draft`, `currentStep`, `visitedSteps`, `errors` e `storageWarning`; `FieldError`, `OnboardingAction` e `OnboardingState` são exportados de `onboarding-state.ts`.

- [ ] **Step 1: Escrever testes de recuperação e navegação**

```ts
it("rejeita JSON inválido ou versão desconhecida sem apagar o rascunho", () => {
  expect(() => parseDraft("{")).toThrow(DraftValidationError);
  expect(loadDraft(storageComVersaoFutura)).toMatchObject({ draft: null, warning: "incompatible" });
});

it("storage indisponível preserva o estado em memória", () => {
  const next = onboardingReducer(state, { type: "setConcept", field: "q73", value: "Problema" });
  expect(() => saveDraft(storageQueFalha, next.draft)).toThrow(DraftStorageError);
  expect(next.draft.concept.q73).toBe("Problema");
});

it("avança validando, volta sem perda e impede salto para capítulo não visitado", () => {
  const next = onboardingReducer(estadoValido, { type: "completeStep" });
  expect(next.currentStep).toBe("location");
  expect(onboardingReducer(next, { type: "goToStep", step: "review" }).currentStep).toBe("location");
});
```
Incluir texto truncado, limite de 2 MB, exclusão explícita e ordem estável dos códigos de erro.

- [ ] **Step 2: Rodar os testes e confirmar a falha**

Run: `cd frontend && npx vitest run src/lib/escritores-futuro/draft.test.ts src/lib/escritores-futuro/onboarding-state.test.ts`
Expected: FAIL por módulos ausentes.

- [ ] **Step 3: Implementar validação, persistência e reducer**

Usar type guards locais, sem biblioteca de schema. Não registrar conteúdo em erros. `saveDraft` lança `DraftStorageError`; o componente converte isso em aviso sem limpar o estado. `completeStep` valida o capítulo, registra visita e avança; `goToStep` abre somente capítulos anteriores/visitados, exceto edição iniciada pela revisão.

- [ ] **Step 4: Rodar os testes e confirmar o passe**

Run: `cd frontend && npx vitest run src/lib/escritores-futuro/draft.test.ts src/lib/escritores-futuro/onboarding-state.test.ts`
Expected: PASS, incluindo storage com exceção e importações inválidas.

- [ ] **Step 5: Commit**

```bash
git add frontend/src/lib/escritores-futuro/draft* frontend/src/lib/escritores-futuro/onboarding-state*
git commit -m "feat(escritores): salvar rascunho local"
```

### Task 4: GeoJSON municipal e mapa público OSM

**Files:**
- Create: `frontend/src/lib/escritores-futuro/geojson.ts`
- Create: `frontend/src/lib/escritores-futuro/geojson.test.ts`
- Create: `frontend/scripts/lib/municipal-geojson.mjs`
- Create: `frontend/src/components/islands/escritores-futuro/MunicipalMap.tsx`
- Create: `frontend/src/components/islands/escritores-futuro/MunicipalMap.test.tsx`
- Create: `frontend/src/pages/escritores-do-futuro/mapa.astro`
- Generate: `frontend/src/data/escritores-futuro/imoveis-municipais.generated.json`
- Optional input: `escritores-do-futuro/dados/imoveis-municipais.geojson`

**Interfaces:**
- Produces `normalizeMunicipalDataset(input: unknown): MunicipalDataset`, com geometria Point/Polygon/MultiPolygon e allow-list de propriedades do art. 6º, § 7º.
- `MunicipalDataset` contém `type: "FeatureCollection"`, `features`, `updatedAt`, `sourceCrs` e `sourceSha256`.
- Build aceita `EPSG:4326`, `EPSG:4674` e `EPSG:31982`; Proj4 converte para WGS 84. Outros CRSs abortam.
- Produces `MunicipalMap({ features, updatedAt, selectedId?, onSelect? }: MunicipalMapProps)`.
- Camada pública: `/escritores-do-futuro/dados/imoveis-municipais.geojson`; quando ausente, dataset vazio com aviso explícito.

- [ ] **Step 1: Escrever testes de dados e alternativa acessível**

```ts
it("elimina atributos fora da allow-list e nunca expõe ocupante PF", () => {
  const result = normalizeMunicipalDataset(featureComCpfEOcupantePf);
  expect(result.features[0].properties).not.toHaveProperty("cpf");
  expect(result.features[0].properties).not.toHaveProperty("ocupantePessoaFisica");
});

it("rejeita CRS desconhecido e coordenadas fora do domínio", () => {
  expect(() => normalizeComCrs("EPSG:9999", feature)).toThrow(/CRS|coordenada/i);
});

it("lista os mesmos imóveis do mapa e permite seleção sem Leaflet", async () => {
  renderWithMui(<MunicipalMap features={[imóvel]} onSelect={onSelect} />);
  await user.click(screen.getByRole("button", { name: /selecionar.*matrícula/i }));
  expect(onSelect).toHaveBeenCalledWith(imóvel.id);
});
```
Testar conversão conhecida 31982→4326 com tolerância numérica, dataset ausente, data geral e download.

- [ ] **Step 2: Rodar os testes e confirmar a falha**

Run: `cd frontend && npx vitest run src/lib/escritores-futuro/geojson.test.ts src/components/islands/escritores-futuro/MunicipalMap.test.tsx`
Expected: FAIL por módulos/componentes ausentes.

- [ ] **Step 3: Implementar ingestão, mapa e página pública**

Integrar a normalização ao sync da Task 1. Usar Leaflet diretamente em efeito React, `circleMarker`/geometrias sem imagens de marcador e tiles `https://tile.openstreetmap.org/{z}/{x}/{y}.png` com atribuição e link. Destruir a instância no cleanup. Renderizar lista pesquisável semanticamente equivalente, estado vazio e botões de seleção. Criar `mapa.astro` com `PublicLayout`, título, explicação da fonte e link de download.

- [ ] **Step 4: Verificar testes e build da rota**

Run:
```bash
cd frontend && npx vitest run src/lib/escritores-futuro/geojson.test.ts src/components/islands/escritores-futuro/MunicipalMap.test.tsx && npm run build
```
Expected: PASS e `dist/escritores-do-futuro/mapa/index.html` gerado.

- [ ] **Step 5: Commit**

```bash
git add frontend/src/lib/escritores-futuro/geojson* frontend/scripts/lib/municipal-geojson.mjs frontend/scripts/sync-escritores-futuro* frontend/src/components/islands/escritores-futuro/MunicipalMap* frontend/src/pages/escritores-do-futuro/mapa.astro frontend/src/data/escritores-futuro/imoveis-municipais.generated.json frontend/public/escritores-do-futuro/dados
git commit -m "feat(escritores): publicar mapa OpenStreetMap"
```

### Task 5: Shell Capítulos da proposta e conceituação

**Files:**
- Create: `frontend/src/components/islands/escritores-futuro/OnboardingShell.tsx`
- Create: `frontend/src/components/islands/escritores-futuro/ChapterNav.tsx`
- Create: `frontend/src/components/islands/escritores-futuro/KitSummary.tsx`
- Create: `frontend/src/components/islands/escritores-futuro/ConceptStep.tsx`
- Create: `frontend/src/components/islands/escritores-futuro/OnboardingShell.test.tsx`
- Create: `frontend/src/components/islands/escritores-futuro/ConceptStep.test.tsx`

**Interfaces:**
- `StepProps = { draft: IdeaDraftV1; dispatch: Dispatch<OnboardingAction>; errors: FieldError[]; onContinue(): void; onBack(): void }`.
- `OnboardingShell({ state, onNavigate, kitDocuments, children })` recebe o conteúdo do capítulo; não conhece os formulários.
- `ConceptStep(props: StepProps)` usa a ordem 73, 74, 76, 77, 78, 79, 72.

- [ ] **Step 1: Escrever testes de estrutura, ordem e foco**

```tsx
it("mostra capítulos, progresso e kit sem depender só de cor", () => {
  renderWithMui(<OnboardingShell {...props}><h2>Conteúdo atual</h2></OnboardingShell>);
  expect(screen.getByRole("navigation", { name: /capítulos/i })).toBeTruthy();
  expect(screen.getByRole("heading", { name: "Conteúdo atual" })).toBeTruthy();
  expect(screen.getByText(/DOCX editável/i)).toBeTruthy();
});

it("pergunta problema antes do nome e anuncia erro sem apagar a resposta", async () => {
  renderWithMui(<ConceptStep {...props} />);
  expect(screen.getAllByRole("textbox")[0]).toHaveAccessibleName(/problema/i);
  await user.type(screen.getAllByRole("textbox")[0], "Falta de leitura aos sábados");
  await user.click(screen.getByRole("button", { name: /salvar e continuar/i }));
  expect(screen.getAllByRole("textbox")[0]).toHaveValue("Falta de leitura aos sábados");
});
```
Verificar `aria-current="step"`, labels, hints via `aria-describedby`, etapas inativas fora da árvore e foco no heading após navegação.

- [ ] **Step 2: Rodar os testes e confirmar a falha**

Run: `cd frontend && npx vitest run src/components/islands/escritores-futuro/OnboardingShell.test.tsx src/components/islands/escritores-futuro/ConceptStep.test.tsx`
Expected: FAIL por componentes ausentes.

- [ ] **Step 3: Implementar shell e capítulo de conceituação**

Envolver com `MuiIslandProvider` somente na composição raiz; componentes internos usam imports MUI profundos. Desktop segue navegação ameixa à esquerda, trabalho ao centro e kit à direita; mobile empilha progresso, tarefa e kit. Cada pergunta tem exemplo e aviso de privacidade. Não publicar estimativa de tempo antes de medição.

- [ ] **Step 4: Rodar testes e typecheck**

Run: `cd frontend && npx vitest run src/components/islands/escritores-futuro/OnboardingShell.test.tsx src/components/islands/escritores-futuro/ConceptStep.test.tsx && npm run check`
Expected: PASS e typecheck sem novos erros.

- [ ] **Step 5: Commit**

```bash
git add frontend/src/components/islands/escritores-futuro/OnboardingShell* frontend/src/components/islands/escritores-futuro/ChapterNav.tsx frontend/src/components/islands/escritores-futuro/KitSummary.tsx frontend/src/components/islands/escritores-futuro/ConceptStep*
git commit -m "feat(escritores): iniciar conceituação guiada"
```

### Task 6: Localização com OSM, busca e entrada manual

**Files:**
- Create: `frontend/src/lib/escritores-futuro/osm-search.ts`
- Create: `frontend/src/lib/escritores-futuro/osm-search.test.ts`
- Create: `frontend/src/components/islands/escritores-futuro/AddressSearch.tsx`
- Create: `frontend/src/components/islands/escritores-futuro/LocationStep.tsx`
- Create: `frontend/src/components/islands/escritores-futuro/LocationStep.test.tsx`

**Interfaces:**
- Produces `searchAddress(query: string, options?: { fetcher?: typeof fetch; endpoint?: string; signal?: AbortSignal }): Promise<OsmSearchResult[]>`.
- Endpoint padrão `https://nominatim.openstreetmap.org/search`, parâmetros `format=jsonv2`, `countrycodes=br` e consulta explícita; nenhuma URL arbitrária do rascunho.
- `LocationStep(props: StepProps & { features: MunicipalPropertyFeature[]; updatedAt: string | null })`.
- `LocationData.status = "known" | "unknown"`; ponto usa `[longitude, latitude]`.

- [ ] **Step 1: Escrever testes de rede, ausência de dados e fallback**

```ts
it("não consulta enquanto digita e limita chamadas explícitas a uma por segundo", async () => {
  await user.type(screen.getByLabelText(/buscar endereço/i), "Avenida Brasil");
  expect(fetcher).not.toHaveBeenCalled();
  await user.click(screen.getByRole("button", { name: /^buscar$/i }));
  await user.click(screen.getByRole("button", { name: /^buscar$/i }));
  expect(fetcher).toHaveBeenCalledTimes(1);
});

it("timeout ou zero resultados mantém endereço, coordenadas e local desconhecido utilizáveis", async () => {
  fetcher.mockRejectedValue(new DOMException("Timeout", "TimeoutError"));
  renderLocationStep();
  expect(await screen.findByRole("alert")).toHaveTextContent(/não foi possível buscar/i);
  expect(screen.getByLabelText(/descreva o local/i)).toBeEnabled();
  expect(screen.getByLabelText(/ainda não sei o local/i)).toBeEnabled();
});
```
Verificar que somente a consulta é enviada, que nenhuma resposta dos capítulos aparece na URL e que a seleção de imóvel reutiliza `MunicipalMap`.

- [ ] **Step 2: Rodar os testes e confirmar a falha**

Run: `cd frontend && npx vitest run src/lib/escritores-futuro/osm-search.test.ts src/components/islands/escritores-futuro/LocationStep.test.tsx`
Expected: FAIL por módulos/componentes ausentes.

- [ ] **Step 3: Implementar busca e capítulo de local**

Usar `AbortController`, timeout e erro com recuperação. Explicar antes da busca que o texto digitado será enviado ao serviço OSM. Oferecer descrição, endereço, bairro, referência, coordenadas e “ainda não sei”. Atualizar `q75` com texto e referência escolhida; não inventar matrícula.

- [ ] **Step 4: Rodar testes e confirmar o passe**

Run: `cd frontend && npx vitest run src/lib/escritores-futuro/osm-search.test.ts src/components/islands/escritores-futuro/LocationStep.test.tsx`
Expected: PASS para rede, erro, lista e entrada manual.

- [ ] **Step 5: Commit**

```bash
git add frontend/src/lib/escritores-futuro/osm-search* frontend/src/components/islands/escritores-futuro/AddressSearch.tsx frontend/src/components/islands/escritores-futuro/LocationStep*
git commit -m "feat(escritores): selecionar local com OSM"
```

### Task 7: Instrumentos, atividades e obras

**Files:**
- Create: `frontend/src/components/islands/escritores-futuro/InstrumentCard.tsx`
- Create: `frontend/src/components/islands/escritores-futuro/ExecutionStep.tsx`
- Create: `frontend/src/components/islands/escritores-futuro/ExecutionStep.test.tsx`

**Interfaces:**
- `ExecutionStep(props: StepProps)` consome `getInstrumentHighlights`, o modelo e as regras da Task 2.
- Selecionar instrumento atualiza `selectedInstruments`; a atividade fica em `execution.answers[questionNumber]`.
- `hasWorks: true` revela 30–53; `q71` fica em bloco próprio opcional.

- [ ] **Step 1: Escrever testes de seleção e conteúdo obrigatório**

```tsx
it("destaca somente por tags e exige atividade textual no instrumento confirmado", async () => {
  renderExecutionStep({ actionTags: ["cultura"], participantTags: ["osc"] });
  expect(screen.getByText(/termo de colaboração/i)).toHaveTextContent(/pode se aplicar/i);
  await user.click(screen.getByRole("checkbox", { name: /usar termo de colaboração/i }));
  await user.click(screen.getByRole("button", { name: /salvar e continuar/i }));
  expect(screen.getByRole("alert")).toHaveTextContent(/descreva a atividade/i);
});

it("mostra obra somente após confirmação e mantém q71 opcional", async () => {
  renderExecutionStep();
  expect(screen.queryByLabelText(/pergunta 30/i)).toBeNull();
  await user.click(screen.getByLabelText(/envolve obra/i));
  expect(screen.getByLabelText(/pergunta 30/i)).toBeTruthy();
  expect(screen.getByLabelText(/pergunta 71/i)).not.toBeRequired();
});
```
Testar mudança de tags sem apagar respostas, cadernos exibidos por seleção e instrumentos ignorados em branco.

- [ ] **Step 2: Rodar os testes e confirmar a falha**

Run: `cd frontend && npx vitest run src/components/islands/escritores-futuro/ExecutionStep.test.tsx`
Expected: FAIL por componentes ausentes.

- [ ] **Step 3: Implementar o capítulo de execução**

Apresentar checkboxes de ações/participantes antes da lista. Usar o mapa curado, sem inferência de texto. Cada cartão contém “o que permite”, “quem participa”, confirmação, pergunta original e área de atividade. Mostrar os cadernos correspondentes e agrupar obra e regra comum sem apresentá-los como instrumentos.

- [ ] **Step 4: Rodar testes e confirmar o passe**

Run: `cd frontend && npx vitest run src/components/islands/escritores-futuro/ExecutionStep.test.tsx`
Expected: PASS para tags, validação, obras e cadernos.

- [ ] **Step 5: Commit**

```bash
git add frontend/src/components/islands/escritores-futuro/InstrumentCard.tsx frontend/src/components/islands/escritores-futuro/ExecutionStep*
git commit -m "feat(escritores): detalhar instrumentos da ideia"
```

### Task 8: Divulgação e revisão completa

**Files:**
- Create: `frontend/src/components/islands/escritores-futuro/CommunicationStep.tsx`
- Create: `frontend/src/components/islands/escritores-futuro/CommunicationStep.test.tsx`
- Create: `frontend/src/components/islands/escritores-futuro/ReviewStep.tsx`
- Create: `frontend/src/components/islands/escritores-futuro/ReviewStep.test.tsx`

**Interfaces:**
- `CommunicationStep(props: StepProps)` escreve `communication.q80` a `q105`.
- `ReviewStep({ draft, readiness, documents, onEdit, onDownloadDraft, onDownloadKit, onClear })`.
- `onEdit(step: StepId)` abre capítulos para correção e retorno à revisão.

- [ ] **Step 1: Escrever testes de obrigatórios e revisão**

```tsx
it("exige 80–99 e mantém 100–105 opcionais", () => {
  expect(getKitReadiness(createKitReadyDraft()).ready).toBe(true);
  const draft = createKitReadyDraft();
  draft.communication.q99 = "";
  expect(getKitReadiness(draft).missing.map((field) => field.questionNumber)).toContain(99);
  draft.communication.q99 = "Cartaz respondido";
  draft.communication.q100 = "";
  expect(getKitReadiness(draft).ready).toBe(true);
});

it("revisão lista arquivos e pendências e permite editar sem perder dados", async () => {
  renderReviewStep(createKitReadyDraft());
  expect(screen.getByText(/anexo_III_regras_comuns\.docx/i)).toBeTruthy();
  await user.click(screen.getByRole("button", { name: /editar conceituação/i }));
  expect(onEdit).toHaveBeenCalledWith("concept");
});
```
Incluir bloqueio do ZIP quando `ready=false`, download JSON permitido e exclusão com confirmação explícita.

- [ ] **Step 2: Rodar os testes e confirmar a falha**

Run: `cd frontend && npx vitest run src/components/islands/escritores-futuro/CommunicationStep.test.tsx src/components/islands/escritores-futuro/ReviewStep.test.tsx`
Expected: FAIL por componentes ausentes.

- [ ] **Step 3: Implementar divulgação e revisão**

Agrupar 80–99 em públicos, mensagem, dúvidas, números e peças; 100–105 em seção opcional. Revisão apresenta conteúdo, local, instrumentos, arquivos, tamanho conhecido/estimado e `openQuestions`. Não coletar 993–999. Exibir botões com ações específicas e confirmação antes de apagar.

- [ ] **Step 4: Rodar testes e confirmar o passe**

Run: `cd frontend && npx vitest run src/components/islands/escritores-futuro/CommunicationStep.test.tsx src/components/islands/escritores-futuro/ReviewStep.test.tsx`
Expected: PASS para validação, edição e ações de download/exclusão.

- [ ] **Step 5: Commit**

```bash
git add frontend/src/components/islands/escritores-futuro/CommunicationStep* frontend/src/components/islands/escritores-futuro/ReviewStep*
git commit -m "feat(escritores): revisar proposta antes do download"
```

### Task 9: DOCX preenchido, guia de continuação e ZIP

**Files:**
- Create: `frontend/src/lib/escritores-futuro/docx.ts`
- Create: `frontend/src/lib/escritores-futuro/guide.ts`
- Create: `frontend/src/lib/escritores-futuro/kit.ts`
- Create: `frontend/src/lib/escritores-futuro/download.ts`
- Create: `frontend/src/lib/escritores-futuro/kit.test.ts`

**Interfaces:**
- Produces `createFilledAnexoI(template: Uint8Array, draft: IdeaDraftV1): Uint8Array`.
- Produces `buildContinuationGuide(draft: IdeaDraftV1, documents: KitDocumentRef[]): string`.
- Produces `buildKit(draft: IdeaDraftV1, assets: KitAssets): Promise<Uint8Array>`; `KitAssets` contém modelo e DOCX indexados pelo manifesto, nunca URLs fornecidas pelo usuário.
- Produces `downloadBlob(data: Uint8Array, filename: string, type: string): void`.
- Saída contém `LEIA-PRIMEIRO.md`, `conceituacao.md`, `ideia.json`, `anexo_I_preenchido.docx`, `local.geojson`, `manifest.json` e `anexos/<nomes-originais>`.

- [ ] **Step 1: Escrever testes de integridade documental e do guia**

```ts
it("preserva Unicode, quebras e XML sem apagar instruções ou perguntas de protocolo", async () => {
  const draft = createKitReadyDraft();
  draft.concept.q73 = "Leitura & cultura <bairro>\nLinha 2 😀";
  const docx = createFilledAnexoI(template, draft);
  const xml = readDocumentXml(docx);
  expect(readAllText(xml)).toContain("Leitura & cultura <bairro>\nLinha 2 😀");
  expect(readAllText(xml)).toContain("Instruções para uma ferramenta");
  expect(readAllText(xml)).toContain("Pergunta 999.");
  expect(readAllText(xml)).not.toContain("[[q");
});

it("guia separa preenchimento, revisão e Iniciar sem criar passagem JSON", async () => {
  const kit = await buildKit(createKitReadyDraft(), assets);
  const guide = readZipText(kit, "LEIA-PRIMEIRO.md");
  expect(guide).toMatch(/somente.*anexo_I_preenchido\.docx.*03_anexo_II/is);
  expect(guide).toMatch(/sem comando/i);
  expect(guide).toMatch(/confira.*Anexo II/i);
  expect(guide).toMatch(/Iniciar/);
  expect(guide).toMatch(/arquivo_de_passagem_01\.txt/);
  expect(hasZipFile(kit, "passagem-inicial.json")).toBe(false);
});
```
Verificar nomes originais, cadernos únicos, SHA-256, WGS 84, manifesto com `sourceSha256`, tamanho do ZIP e download com revogação do object URL.

- [ ] **Step 2: Rodar os testes e confirmar a falha**

Run: `cd frontend && npx vitest run src/lib/escritores-futuro/kit.test.ts`
Expected: FAIL por funções de exportação ausentes.

- [ ] **Step 3: Implementar geração local do pacote**

Preencher Docxtemplater com delimitadores `[[`/`]]`, `linebreaks: true` e todas as chaves q1–q105, usando string vazia para não respondidas. Usar PizZip para o ZIP e Web Crypto para SHA-256. Renderizar texto como conteúdo, não HTML. O guia reproduz a sequência exata da spec, inclusive revisão do Anexo II e arquivos TXT fora dos ZIPs; não prometer conversão de saídas parciais nem suporte de modelos sem recursos necessários.

- [ ] **Step 4: Rodar testes e abrir o DOCX gerado**

Run:
```bash
cd frontend && npx vitest run src/lib/escritores-futuro/kit.test.ts && npm run check
```
Expected: PASS; teste lê o DOCX pelo ZIP interno e encontra todas as respostas, instruções e 999 perguntas sem placeholders restantes.

- [ ] **Step 5: Commit**

```bash
git add frontend/src/lib/escritores-futuro/docx.ts frontend/src/lib/escritores-futuro/guide.ts frontend/src/lib/escritores-futuro/kit.ts frontend/src/lib/escritores-futuro/download.ts frontend/src/lib/escritores-futuro/kit.test.ts
git commit -m "feat(escritores): exportar kit para LLMs"
```

### Task 10: Integração pública, verificação ponta a ponta e documentação viva

**Files:**
- Create: `frontend/src/components/islands/escritores-futuro/EscritoresFuturoOnboarding.tsx`
- Create: `frontend/src/components/islands/escritores-futuro/EscritoresFuturoOnboarding.test.tsx`
- Create: `frontend/src/pages/escritores-do-futuro/index.astro`
- Create: `docs/modules/escritores-do-futuro/README.md`
- Modify: `AGENTS.md`, `docs/README.md`, `DEVELOPMENT.md`, `PRODUCT.md`
- Review: `.impeccable/surfaces/frontend-src-pages-escritores-do-futuro-astro.md`

**Interfaces:**
- `EscritoresFuturoOnboarding()` compõe reducer, storage, capítulos, mapa e exportação; não recebe credenciais nem chama backend.
- `index.astro` usa `PublicLayout`, apresenta autoria/apoio e mantém fallback sem JavaScript com links para as edições web.
- O fluxo produz o ZIP da Task 9 e preserva rascunho após download.

- [ ] **Step 1: Escrever teste de integração da ilha**

```tsx
it("retoma rascunho, revisa, gera o kit e não apaga os dados", async () => {
  localStorage.setItem(DRAFT_KEY, serializeDraft(createKitReadyDraft()));
  mockKitAssets();
  renderWithMui(<EscritoresFuturoOnboarding />);
  await user.click(screen.getByRole("button", { name: /retomar rascunho/i }));
  await user.click(screen.getByRole("button", { name: /revisar/i }));
  await user.click(screen.getByRole("button", { name: /baixar kit completo/i }));
  await waitFor(() => expect(downloadBlob).toHaveBeenCalled());
  expect(JSON.parse(localStorage.getItem(DRAFT_KEY)!)).toMatchObject({ schemaVersion: "escritores-do-futuro/ideia-v1" });
  const requestedUrls = vi.mocked(fetch).mock.calls.map(([input]) => String(input));
  expect(requestedUrls.every((url) => !/api\.codaqui|gemini|openai/i.test(url))).toBe(true);
});
```
Adicionar casos para storage indisponível, apagar com confirmação, navegação por teclado e foco na nova etapa.

- [ ] **Step 2: Rodar o teste e confirmar a falha**

Run: `cd frontend && npx vitest run src/components/islands/escritores-futuro/EscritoresFuturoOnboarding.test.tsx`
Expected: FAIL por composição/página ausentes.

- [ ] **Step 3: Implementar a composição e a rota pública**

Montar `MuiIslandProvider`, estado inicial via `loadDraft`, autosave com aviso, switch do capítulo e assets do manifesto. Adicionar importação de rascunho por `input type="file"`, limite de 2 MB e `parseDraft`, sem enviar o arquivo. A página identifica Matheus Barros e o apoio Codaqui, descreve a minuta e oferece anexos em HTML estático. Adicionar links entre onboarding e mapa. Não incluir rotas privadas, formulários de contato ou protocolo.

- [ ] **Step 4: Atualizar a documentação viva**

Documentar em `AGENTS.md` que `escritores-do-futuro/` é fonte canônica e que as edições web são geradas. Criar o módulo com fluxo, esquema, contratos de LLM, dados municipais e operação; ligar no índice. Em `DEVELOPMENT.md`, registrar sync, testes, Nominatim e ingestão GeoJSON. Em `PRODUCT.md`, adicionar a ferramenta somente depois de o fluxo estar verificado. Manter AGENT-INDEX dos Markdowns.

- [ ] **Step 5: Rodar gates e exercitar o cenário real**

Run:
```bash
cd frontend && npm run check && npm run test && npm run build
cd .. && make astro-verify
```
Expected: todos os gates PASS; ambas as rotas presentes e nenhum artefato temporário incluído.

No navegador, preencher uma ideia real de teste em desktop e mobile, voltar/editar, recarregar/retomar, usar busca e fallback manual, escolher instrumento, revisar, baixar e abrir o ZIP/DOCX. Testar teclado, zoom, leitor de tela, temas, reduced motion, offline e sem JavaScript. Capturar desktop/mobile com o comando `impeccable first-viewport` e submeter a revisão visual ao reviewer da superfície escolhida.

- [ ] **Step 6: Homologar a portabilidade documental**

Em duas LLMs de fornecedores diferentes e com os recursos exigidos, anexar somente Anexo I + Anexo II sem comando e confirmar o início; revisar o Anexo II gerado e, em nova conversa, anexar os quatro documentos previstos e digitar `Iniciar`. Registrar limitações reais sem alterar os requisitos jurídicos. Essa homologação usa contas/arquivos do mantenedor e não envia dados pessoais.

- [ ] **Step 7: Commit**

```bash
git add frontend/src/components/islands/escritores-futuro frontend/src/pages/escritores-do-futuro docs/modules/escritores-do-futuro docs/README.md DEVELOPMENT.md PRODUCT.md AGENTS.md .impeccable/surfaces/frontend-src-pages-escritores-do-futuro-astro.md
git commit -m "feat(escritores): publicar onboarding cívico portátil"
```
