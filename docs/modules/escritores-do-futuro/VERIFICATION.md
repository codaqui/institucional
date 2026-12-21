<!-- AGENT-INDEX
purpose: Verificação ponta a ponta do fluxo Markdown do Escritores do Futuro — checklist executável de aceitação, evidências reais de gates/navegador/Impeccable e handoff da revisão humana dos originais DOCX.
audience: Mantenedores, Codaqui, Matheus Barros e AI agents validando o fluxo ou conduzindo a revisão humana da conversão.
status: Verificação Markdown concluída em 2026-12-21 sobre o build final da migração. Revisões técnica e visual independentes concluídas com aprovação/ship. Homologação externa em duas LLMs e a revisão humana da conversão permanecem pendentes; os DOCX originais seguem arquivados em `escritores-do-futuro/migracao/docx-original/` até o veredito registrado no `document-manifest.json`.
sections:
  - Como usar este documento
  - Checklist executável de aceitação
  - Gates automatizados
  - Verificação em navegador real (build Markdown)
  - Impeccable
  - Handoff de revisão humana da conversão (16 itens)
  - Pendências explícitas
related-docs:
  - README.md — documentação viva do módulo (fonte canônica, sync, kit, mapa e homologação).
  - ../../../escritores-do-futuro/document-manifest.json — registro histórico congelado da conversão (hashes, contagens, comparação textual, tabela de adaptações normativas).
  - ../../../escritores-do-futuro/ — fonte canônica Markdown; originais em `migracao/docx-original/`.
  - ../../superpowers/specs/2026-12-18-escritores-do-futuro-markdown-design.md — spec da migração.
agent-protocol:
  - Execute o checklist antes de alterar documentos, sync ou kit; qualquer FAIL bloqueia a mudança.
  - Este documento registra apenas evidência real executada na data indicada; não transforme os resultados históricos em estado atual sem reexecutar os comandos.
  - Não preencha os campos de veredito da revisão humana sem a revisão realmente executada (nome, data, seções comparadas e evidência).
-->

# Escritores do Futuro — verificação ponta a ponta do fluxo Markdown

## Como usar este documento

- Seção 1 é o checklist de aceitação executável: cada item traz o comando exato e o resultado real observado em **2026-12-21**, sobre o build do commit `b46080ca4122` (develop local, Node 24, macOS), servido com `npx wrangler pages dev dist --port 8795`.
- A evidência bruta da verificação fica em `.impeccable/review/markdown-migration/` (área local de revisão, fora do git): `checklist.mjs` + `checklist-results.txt` (execução do checklist), `gates/*.log` (saída completa de check/test/build/astro-verify), `browser/*.json` (resultados estruturados do Chrome real), `impeccable/*.log` (saída do first-viewport/detect) e `captures/` (capturas finais por tema/viewport). O ZIP recapturado (945.901 bytes) está em `kit-download.zip`; o tamanho da captura anterior era 945.889 bytes.
- A seção 6 entrega a revisão humana: 16 itens com links para Markdown canônico, DOCX arquivado e hashes do manifesto, com os campos de veredito em branco para o mantenedor.

## 1. Checklist executável de aceitação

O checklist **falha** se qualquer original DOCX for apagado/alterado ou se a revisão humana for marcada como concluída sem nome, data e evidência reais. Todos os itens abaixo PASSaram em 2026-12-21.

| # | Check | Comando (raiz do repo) | Resultado |
|---|---|---|---|
| 1 | 33 originais DOCX arquivados | `ls escritores-do-futuro/migracao/docx-original/*.docx \| wc -l` | 33 |
| 2 | DOCX byte-idênticos ao manifesto | SHA-256 de cada arquivo vs `sourceSha256` de `document-manifest.json` | 33/33 iguais |
| 3 | 33 Markdowns canônicos | arquivos do manifesto presentes em `escritores-do-futuro/` | 33/33 |
| 4 | Hashes canônicos conferem | SHA-256 de cada `.md` vs `canonicalMarkdownSha256` | 33/33 iguais |
| 5 | Sem DOCX ativo na raiz canônica | `find escritores-do-futuro -maxdepth 1 -name "*.docx"` | vazio |
| 6 | 32 anexos públicos | `ls frontend/public/escritores-do-futuro/anexos/*.md \| wc -l` | 32 |
| 7 | Catálogo JSON com 32 documentos | `frontend/src/data/escritores-futuro/anexo-i.generated.json` → `documents.length` | 32, todos `publicPath` terminando em `.md` |
| 8 | `sourceSha256 === sha256` no catálogo | comparar campos dos 32 documentos de `frontend/src/data/escritores-futuro/anexo-i.generated.json` | 32/32 |
| 9 | Revisão humana pendente | `humanReviewStatus` e `review.log` do manifesto | `"pending"` e `[]` |
| 10 | Sem aprovação fabricada | nenhum campo revisor/data/evidência preenchido nos 33 documentos | confirmado |
| 11 | Zero DOCX no kit/catálogo público | `find frontend/public/escritores-do-futuro -name "*.docx"` e `grep -c docx anexo-i.generated.json` | 0 e 0 |
| 12 | Assets relativos resolvem na fonte | cada `](./assets/...)` e `](./qr_*.png)` dos 33 `.md` existe em `escritores-do-futuro/` | 10/10 refs |
| 13 | Assets publicados = referenciados | `anexos/assets/` tem exatamente os 3 arquivos citados pelos 32 anexos públicos | 3/3 |
| 14 | Assets relativos resolvem no público | cada `](./assets/...)` dos 32 anexos públicos existe | 3/3 refs |
| 15 | Imagem do decreto fora do kit | existe em `escritores-do-futuro/assets/`, ausente de `anexos/assets/` | confirmado |
| 16 | Divergência textual não autorizada | `textComparison.unauthorizedDifferences` dos 33 documentos | 0 em todos |
| 17 | Zero DOCX no `dist/` | `find frontend/dist/escritores-do-futuro -name "*.docx"` | 0 |
| 18 | 32 links estáticos no fallback sem JS | `grep -o 'href="/escritores-do-futuro/anexos/[^"]*\.md"' dist/escritores-do-futuro/index.html \| sort -u \| wc -l` | 32 |

Comando único de apoio (usado na execução; varre itens 2–16):

```bash
node -e '<script de verificação de hashes/refs no manifesto e no catálogo>'
```

O mesmo estado está travado por teste permanente em `frontend/scripts/sync-escritores-futuro.test.mjs` (describe `contrato público Markdown`).

## 2. Gates automatizados

Todos executados em 2026-12-21 sobre `develop` local (commit `b46080c`):

| Gate | Comando | Resultado |
|---|---|---|
| Type check | `cd frontend && npm run check` | 0 errors, 0 warnings, 108 hints (749 arquivos) |
| Testes | `cd frontend && npm run test` | 197 arquivos passed \| 1 skipped; 1885 testes passed \| 3 skipped |
| Build | `cd frontend && npm run build` | 683 páginas; sync publica 32 Markdown em `anexos/` |
| Verificação Astro | `make astro-verify` (raiz) | PASS: smoke do dist, type-check da Function e paridade de URLs 100% (646 na referência, 64 extras informativas) |

## 3. Verificação em navegador real (build Markdown)

Chrome real (desktop 1360×900 e mobile 390×844, temas claro e escuro), servidor `wrangler pages dev dist --port 8795`, contexto isolado do navegador. Ideia fictícia “Literatura nos bairros”, sem dados pessoais. Resultados em 2026-12-21:

- **Onboarding completo:** boas-vindas → conceituação (q72–q79 validadas, erro de avanço com pendências mantém respostas) → local → execução → divulgação (q80–q99) → revisão. Autosave a cada mudança confirmado em `localStorage`.
- **Mapa e fallback do local:** clique no mapa-base Leaflet grava `point [lng,lat]` com `status:"known"`, `source:"osm"`, sem reverse geocoding; edição manual de endereço limpa o ponto e define `source:"manual"`; “Ainda não sei o local” define `status:"unknown"` e compõe q75 como “Ainda não sei o local” + notas. q75 sincronizada no rascunho em todos os casos.
- **Revisão e download:** revisão mostra prontidão liberada; download do kit (botão real) anunciado como concluído e rascunho mantido.
- **ZIP baixado (945.889 bytes, `PK`):** abre com `unzip`; raiz tem `LEIA-PRIMEIRO.md`, `conceituacao.md`, `ideia.json`, `anexo_I_preenchido.md`, `local.geojson`, `manifest.json`; `anexos/` com Anexo II, caderno 06, `01_a_05_e_07`, `27_a_29` (instrumento selecionado) e regras comuns; `anexos/assets/` com as 3 imagens. **Zero `.docx` no pacote** e nenhuma menção a DOCX nos Markdown do kit. `anexo_I_preenchido.md` tem 0 marcadores `[[qN]]` restantes, respostas nas perguntas corretas, 993–999 em branco. `manifest.json` (manifestVersion 2) tem 13 arquivos com `sha256`/`bytes` conferidos byte a byte; única diferença `sourceSha256 ≠ sha256` é o Anexo I preenchido (kind `generated`, esperado). Anexos do ZIP byte-idênticos às edições web públicas. `local.geojson` RFC 7946 com `features: []` (endereço manual sem geometria), `sourceCrs:"EPSG:4326"`.
- **Retomada:** recarregar a página oferece “Retomar rascunho”; clicar restaura o rascunho completo (conceituação, divulgação e instrumentos conferidos).
- **Offline (rede desligada via CDP):** download do kit falha com a mensagem documentada de carregamento da rede; “Baixar rascunho em JSON” continua funcionando (geração local).
- **Temas:** claro e escuro corretos no desktop e no mobile (capturas em `.impeccable/live/` da execução).
- **Sem JavaScript:** HTML estático entrega h1, autoria/minuta, `<noscript>` visível, sequência manual e 32 links `.md` (HTTP 200, `Content-Type: text/markdown; charset=utf-8`); assets de imagem com `Content-Type` correto.
- **Página do mapa** (`/escritores-do-futuro/mapa/`): h1, mapa Leaflet montado e aviso honesto “Dados oficiais de imóveis ainda não publicados”; GeoJSON municipal com `status:"unpublished"`, `features:[]`, `sourceSha256:null`.
- **Tabelas e imagens:** anexos exibidos como texto puro no navegador (comportamento previsto pela spec); 31 anexos com tabelas pipe e 29 com tabelas HTML (`colspan`/`rowspan`) presentes; imagens abrem no navegador (ex.: `anexo_III_regras_comuns_image2.png`, 2600×1198).

Evidência histórica do build DOCX (2026-12-18, wave Task 10) permanece registrada no `README.md` do módulo como referência histórica; os achados de UI independentes de formato (geometria, contraste, navegação, política de local) seguem válidos, e as partes DOCX-específicas (PizZip, rels) estão superadas.

## 4. Impeccable

- `impeccable first-viewport http://localhost:8795/escritores-do-futuro/ --thesis h1 --action #welcome-start-button` em 1360×900 e 390×844: **ok em todos os checks** (tese 100% visível, ação primária na primeira viewport, figuras com marca, vazios controlados, ação responde a clique).
- `impeccable first-viewport .../mapa/ --thesis h1`: tese **ok** nas duas viewports; o check de “ação primária na primeira viewport” falha para qualquer seletor abaixo do herói — a página do mapa é propositalmente hero primeiro (contexto antes da ferramenta, desenho aprovado na Task 10), não é regressão da migração Markdown.
- `impeccable detect --json` nas duas rotas: **`[]` (vazio)**, igual à baseline da Task 10.

A revisão visual e técnica independente fica com o controlador da execução (instrução explícita: o implementador não despacha revisores).

## 5. Handoff de revisão humana da conversão (16 itens)

Cobertura exigida pela spec: decreto, Anexos I e II, regras comuns, a tabela de adaptações normativas e cada um dos 11 cadernos multi-Document (incluindo suas tabelas mescladas). Para cada item, compare o Markdown canônico com o DOCX arquivado (abrir o DOCX com Word/LibreOffice e conferir numeração, perguntas, títulos, tabelas, links, comandos e regras jurídicas).

Originais (byte-idênticos, fora do fluxo ativo): `escritores-do-futuro/migracao/docx-original/`. Hashes e comparação textual da conversão: `escritores-do-futuro/document-manifest.json` (`documents[]` → `sourceSha256`, `canonicalMarkdownSha256`, `counts`, `textComparison`; adaptações em `adaptationTable` e `normativeAdaptationDisclosure` — cobertura **parcial** das regras de apresentação física `[1.5.x]`/`[1.6.x]`, listadas em `pendingPhysicalPresentationRules`).

| # | Item de revisão | Markdown canônico | DOCX arquivado |
|---|---|---|---|
| 1 | Decreto | `escritores-do-futuro/01_decreto_programa_escritores_do_futuro.md` | `migracao/docx-original/01_decreto_programa_escritores_do_futuro.docx` |
| 2 | Anexo I — rascunho da ideia | `escritores-do-futuro/02_anexo_I_rascunho_da_ideia.md` | `migracao/docx-original/02_anexo_I_rascunho_da_ideia.docx` |
| 3 | Anexo II — procedimentos e exigências legais | `escritores-do-futuro/03_anexo_II_procedimentos_e_exigencias_legais.md` | `migracao/docx-original/03_anexo_II_procedimentos_e_exigencias_legais.docx` |
| 4 | Anexo III — regras comuns | `escritores-do-futuro/anexo_III_regras_comuns.md` | `migracao/docx-original/anexo_III_regras_comuns.docx` |
| 5 | Tabela de adaptações normativas | `document-manifest.json` → `adaptationTable` + `normativeAdaptationDisclosure` | regras `[1.5.x]`/`[1.6.x]` no DOCX das regras comuns |
| 6 | Caderno Documentos 01 a 05 e 07 | `escritores-do-futuro/anexo_III_caderno_documentos_01_a_05_e_07.md` | `migracao/docx-original/anexo_III_caderno_documentos_01_a_05_e_07.docx` |
| 7 | Caderno Documentos 08 e 09 | `escritores-do-futuro/anexo_III_caderno_documentos_08_e_09.md` | `migracao/docx-original/anexo_III_caderno_documentos_08_e_09.docx` |
| 8 | Caderno Documentos 14 a 17 | `escritores-do-futuro/anexo_III_caderno_documentos_14_a_17.md` | `migracao/docx-original/anexo_III_caderno_documentos_14_a_17.docx` |
| 9 | Caderno Documentos 19 e 20 | `escritores-do-futuro/anexo_III_caderno_documentos_19_e_20.md` | `migracao/docx-original/anexo_III_caderno_documentos_19_e_20.docx` |
| 10 | Caderno Documentos 22 e 23 | `escritores-do-futuro/anexo_III_caderno_documentos_22_e_23.md` | `migracao/docx-original/anexo_III_caderno_documentos_22_e_23.docx` |
| 11 | Caderno Documentos 25 e 26 | `escritores-do-futuro/anexo_III_caderno_documentos_25_e_26.md` | `migracao/docx-original/anexo_III_caderno_documentos_25_e_26.docx` |
| 12 | Caderno Documentos 27 a 29 | `escritores-do-futuro/anexo_III_caderno_documentos_27_a_29.md` | `migracao/docx-original/anexo_III_caderno_documentos_27_a_29.docx` |
| 13 | Caderno Documentos 30, 33, 46 e 47 | `escritores-do-futuro/anexo_III_caderno_documentos_30_33_46_e_47.md` | `migracao/docx-original/anexo_III_caderno_documentos_30_33_46_e_47.docx` |
| 14 | Caderno Documentos 34 e 35 | `escritores-do-futuro/anexo_III_caderno_documentos_34_e_35.md` | `migracao/docx-original/anexo_III_caderno_documentos_34_e_35.docx` |
| 15 | Caderno Documentos 38 a 41 | `escritores-do-futuro/anexo_III_caderno_documentos_38_a_41.md` | `migracao/docx-original/anexo_III_caderno_documentos_38_a_41.docx` |
| 16 | Caderno Documentos 42 a 45 | `escritores-do-futuro/anexo_III_caderno_documentos_42_a_45.md` | `migracao/docx-original/anexo_III_caderno_documentos_42_a_45.docx` |

**Campos de veredito (não preencher sem a revisão real):** para cada item, registrar revisor (nome e qualidade), data, seções/arquivos comparados e veredito. O registro oficial é o `review.log` de `document-manifest.json`, no formato:

```json
{
  "reviewer": "Nome do revisor (qualidade, ex.: advogado, servidor, mantenedor)",
  "date": "AAAA-MM-DD",
  "items": ["01_decreto_programa_escritores_do_futuro", "..."],
  "sectionsCompared": ["descrição das seções comparadas"],
  "verdict": "approved|approved-with-changes|rejected",
  "evidence": "caminho ou descrição da evidência da comparação"
}
```

Com o log vazio, `humanReviewStatus` permanece `"pending"` e os 33 DOCX **não podem ser removidos**. Ao concluir a revisão, atualizar `humanReviewStatus` e os campos `review.status` dos documentos em uma única alteração commitada pelo mantenedor.

## 6. Pendências explícitas

1. **Revisão técnica/visual independente:** concluída em 2026-12-21 pelo controlador. Revisão técnica final: pronto para merge no código, sem achados Critical/Important. Revisão visual: disposition `ship`, sem alterações materiais. Isso não cobre a revisão humana da conversão nem a homologação externa abaixo.
2. **Revisão humana da conversão (gate sobre os originais):** pendente; lista e slots na seção 5. Os originais permanecem arquivados até o veredito.
3. **Homologação externa em duas LLMs:** pendente e **não executada nesta task** (exige contas do mantenedor e uploads/conversas externas). Precisa ser refeita com os arquivos Markdown finais, seguindo o roteiro do `README.md` do módulo; nenhum resultado anterior em DOCX cobre o formato atual. A UI não anuncia estimativa de minutos nem compatibilidade homologada.
4. **Publicação em produção:** pendente; o fluxo está verificado em `develop` e no build local, sem deploy.
5. **Regras de apresentação física `[1.5.x]`/`[1.6.x]`:** cobertura parcial da tabela de adaptações (ver `pendingPhysicalPresentationRules` no manifesto); a revisão humana deve autorizar e completar antes de qualquer remoção dos originais.
