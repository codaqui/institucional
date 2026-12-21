<!-- AGENT-INDEX
purpose: Substituir integralmente o fluxo DOCX do Escritores do Futuro por Markdown público e portátil.
audience: AI agents, maintainers, revisores jurídicos
status: desenho aprovado; migração executada em develop em 2026-12-21 (conversão, ativação do Markdown canônico, kit Markdown com fflate e remoção das dependências DOCX); verificação ponta a ponta em navegador, homologação externa em duas LLMs e a revisão humana dos originais arquivados permanecem pendentes
sections:
  - Intenção
  - Objetivos e limites
  - Abordagens
  - Formato canônico
  - Migração e preservação
  - Fluxo da LLM
  - Mudanças técnicas
  - Verificação
  - Decisões do implementador
related-docs:
  - 2026-12-18-escritores-do-futuro-onboarding-design.md
  - ../../../docs/modules/escritores-do-futuro/README.md
agent-protocol:
  - Não alterar o fluxo antes da aprovação deste desenho.
  - A conversão preserva o conteúdo jurídico e exige revisão humana.
-->

# Escritores do Futuro — Markdown integral

## Intenção

Substituir o fluxo DOCX por Markdown para tornar o projeto mais democrático, público, legível e fácil de versionar. A pessoa poderá ler, editar, baixar e enviar os documentos a uma LLM sem depender de Word, bibliotecas de DOCX ou conversores proprietários.

A mudança é de formato e das regras técnicas diretamente ligadas a ele. O onboarding, o mapa OSM, os instrumentos, a revisão humana e a identidade pública aprovados permanecem.

## Objetivos e limites

### Objetivos

- Migrar todos os 33 documentos-base de `escritores-do-futuro/*.docx` para Markdown canônico.
- Entregar Anexo I preenchido, Anexo II, regras comuns e cadernos como `.md`.
- Manter JSON para dados estruturados, GeoJSON para o local, TXT para passagens e ZIP para o pacote.
- Permitir leitura e edição em qualquer editor de texto e no navegador.
- Remover Docxtemplater, PizZip e fast-xml-parser do produto após a migração.
- Preservar a numeração, perguntas, títulos, tabelas, links, comandos e regras jurídicas.
- Manter a revisão humana obrigatória e a separação das conversas da LLM.

### Fora do escopo

- Alterar instrumentos, requisitos jurídicos ou conteúdo normativo.
- Mudar o layout, as etapas ou as regras de prontidão do onboarding.
- Integrar ou escolher uma LLM.
- Implementar protocolo, assinatura ou publicação municipal oficial.
- Fatiar os anexos ou prometer contexto menor apenas por usar Markdown.
- Criar exportação DOCX opcional.

### Condições de fracasso

- Perder ou reescrever conteúdo jurídico sem revisão.
- Manter instruções que exijam DOCX ou seus recursos.
- Apresentar Markdown como redução automática da janela de contexto necessária.
- Continuar baixando ou dependendo de DOCX no fluxo ativo.
- Expor dados pessoais ou alterar as proteções já verificadas.

## Abordagens

### Escolhida: Markdown integral

Os documentos canônicos passam a ser `.md`; o mesmo formato circula entre site, cidadão e LLM. O fluxo deixa de exigir geração de DOCX e passa a exigir arquivos Markdown de texto. É a opção mais simples de ler, auditar, versionar e reutilizar.

### Markdown canônico com DOCX opcional

Manteria compatibilidade com fluxos de impressão, mas conservaria dependências, testes e revisão de dois formatos. Foi rejeitada porque a decisão é retirar DOCX do fluxo.

### Somente kit em Markdown

Reduziria a migração inicial, mas manteria fontes DOCX e conversões contínuas. Foi rejeitada porque não elimina a dependência estrutural do formato.

## Formato canônico

### Organização

Cada DOCX terá um Markdown correspondente com o mesmo nome-base:

```text
escritores-do-futuro/
  01_decreto_programa_escritores_do_futuro.md
  02_anexo_I_rascunho_da_ideia.md
  03_anexo_II_procedimentos_e_exigencias_legais.md
  anexo_III_regras_comuns.md
  anexo_III_caderno_*.md
  qr_*.png
  document-manifest.json
```

Os PNGs QR permanecem inalterados como materiais da minuta. Nenhum DOCX permanecerá no fluxo canônico ou publicado.

### Regras editoriais Markdown

- Um heading por linha, com hierarquia equivalente ao documento original.
- Parágrafos separados por linha em branco e sem quebras rígidas artificiais.
- Listas numeradas preservam os números escritos no documento, inclusive instruções com pontos como `9.`.
- Tabelas usam Markdown com cabeçalho e ordem de colunas preservados; células multilinha usam `<br>` quando necessário.
- Hyperlinks mantêm texto e destino; o mapa aponta para `https://codaqui.dev/escritores-do-futuro/mapa/`.
- Texto literal de comandos, nomes de arquivos e identificadores usa code spans somente quando isso não altera sua leitura pela LLM.
- Respostas do Anexo I usam os espaços originais ou marcadores inequívocos associados à pergunta; não se usa busca global de underscores.
- O conteúdo do cidadão é escapado como texto Markdown quando necessário, sem virar HTML executável ou desaparecer em delimitadores.

## Migração e preservação

Como Pandoc e LibreOffice não estão instalados, a conversão inicial será feita por um script temporário Node usando o parser XML já presente. O script lê estilos, headings, listas, tabelas, parágrafos e hyperlinks e gera os Markdowns. Esse script não entra no fluxo permanente depois da migração.

A migração produz `document-manifest.json` com, para cada documento:

- nome original e nome Markdown;
- SHA-256 do DOCX de origem e do Markdown;
- contagens de parágrafos, headings, tabelas, links e perguntas;
- resultado da comparação textual normalizada.

A comparação ignora apenas diferenças de formatação e as substituições documentadas de formato/mapa. Toda divergência textual não autorizada bloqueia a conclusão da migração. Uma revisão humana deve comparar ao menos o decreto, Anexo I, Anexo II, regras comuns e uma amostra de cada forma de caderno agrupado; o manifesto registra o que foi revisado, sem declarar revisão não realizada.

Após aprovação da conversão, os DOCX-base são removidos do repositório como parte da substituição e os Markdowns passam a ser a única fonte editável.

## Fluxo da LLM

### Formatos

- Anexo I preenchido: `anexo_I_preenchido.md`.
- Anexo II: `03_anexo_II_procedimentos_e_exigencias_legais.md` e, após preenchimento, Markdown revisado pelo cidadão.
- Regras comuns e cadernos: nomes originais com extensão `.md`.
- Relatório de preenchimento: `relatorio_do_preenchimento.md`.
- Documentos jurídicos finais: Markdown dentro dos ZIPs definidos pelas regras adaptadas.
- Passagens: `arquivo_de_passagem_01.txt` e seguintes, fora dos ZIPs, com o mesmo contrato textual.
- Backup e mapa: `ideia.json` e `local.geojson` permanecem.

### Regras adaptadas

As referências a DOCX nos anexos são substituídas por Markdown de forma explícita e revisada. Regras de formatação exclusivas de DOCX, como fonte, margens e ABNT visual, passam a exigir estrutura Markdown, headings e listas consistentes. A entrega única, a revisão humana, a ordem dos conjuntos e a leitura integral permanecem.

A primeira conversa continua recebendo somente Anexo I e Anexo II, agora em Markdown, sem comando escrito. A abertura do Anexo III usa os quatro arquivos equivalentes em Markdown e `Iniciar`; as demais conversas usam `Continuar` e a passagem TXT mais recente.

A exigência atual de contexto, consulta de fontes oficiais e capacidade de gerar arquivos permanece visível. Markdown elimina a necessidade de ler ou produzir DOCX, mas não altera automaticamente a quantidade de texto ou o requisito de contexto.

## Mudanças técnicas

### Fonte e sync

- Substituir `frontend/scripts/lib/escritores-docx.mjs` por um módulo Markdown focado em validação, patches de mapa e modelo de respostas.
- `sync-escritores-futuro.mjs` copia os `.md` canônicos para `frontend/public/escritores-do-futuro/anexos/` e valida nomes, links, perguntas, instrumentos e cadernos.
- Gerar `anexo_I_modelo.md` e o modelo JSON a partir do Markdown canônico.
- Remover os DOCX e o modelo DOCX gerados anteriormente.
- Incluir `bytes` no catálogo de documentos, eliminando a tabela manual de tamanhos da revisão.

### Onboarding e kit

- `createFilledAnexoIMarkdown(template: string, draft: IdeaDraftV1): string` substitui a geração DOCX.
- O preenchimento usa o estado entre perguntas e o primeiro espaço de resposta correto, preservando todas as outras linhas byte por byte fora das respostas.
- `buildKit` continua gerando bytes determinísticos e o manifesto SHA-256, agora com `anexo_I_preenchido.md` e anexos `.md`.
- O ZIP usa `fflate`; PizZip sai junto com a migração.
- A revisão e o resumo do kit exibem `Markdown editável`, nomes `.md` e tamanhos do catálogo atual.
- A página pública e o fallback sem JavaScript oferecem links `.md` e explicação equivalente.
- A homologação externa anterior em DOCX fica superseded e precisa ser refeita para o formato final quando o mantenedor tiver acesso aos provedores.

### Dependências

Remover `docxtemplater`, `pizzip` e `fast-xml-parser` e adicionar `fflate` para o ZIP. `proj4`, Leaflet e demais dependências do mapa permanecem. O parser XML pode ser usado somente durante a conversão inicial e não permanece no manifesto final.

### Documentação

Atualizar `AGENTS.md`, `DEVELOPMENT.md`, `PRODUCT.md`, o módulo vivo, a especificação original e o contrato de superfície. Comandos de evidência e contagens antigas de testes não devem ser apresentados como atuais após a migração.

## Decisões derivadas da revisão

### Regras normativas e apresentação

IDs como `[1.5.2]`, títulos, grupos e referências cruzadas permanecem inalterados. Somente instruções de apresentação física são adaptadas: página A4, fonte, margens, cores, cabeçalho/rodapé e números de página deixam de ser exigidos; cada peça passa a ter heading próprio e metadados no início; `nova página` vira separação explícita de seção por heading e `---`; listas e tabelas mantêm sua função. A substituição usa uma tabela literal de regras, sem reescrita livre pelo conversor. A revisão humana precisa autorizar essa tabela antes da remoção dos originais.

### Tabelas complexas

Pipe tables são usados somente quando há um cabeçalho simples e nenhuma mescla. Tabelas com `gridSpan`, `vMerge`, cabeçalhos múltiplos ou banners usam HTML dentro do Markdown, limitado a `table`, `thead`, `tbody`, `tr`, `th`, `td`, `colspan`, `rowspan` e `br`. Células de continuação preservam a mescla por atributos, sem repetir ou inventar texto. Regras que exigem células mescladas continuam atendidas. O site não renderiza HTML de respostas do cidadão; essa permissão vale para os documentos canônicos e as tabelas geradas pelas regras.

### Fonte, patches e hashes

A migração grava os links OSM, a orientação correspondente e as adaptações de formato diretamente nos Markdowns canônicos. O sync apenas copia e valida; não reaplica patches. `sourceSha256` e `sha256` do fluxo ativo passam a representar os bytes Markdown canônicos/entregues. O hash DOCX original existe somente no registro histórico de migração. `anexo_I_modelo.md` é derivado do Anexo I canônico já adaptado.

### Leitura no navegador

Leitura e edição significam preencher e revisar respostas no onboarding atual e abrir/baixar o texto Markdown. Não haverá editor de Markdown, importação de Markdown ou nova tela de documentos. Navegadores podem apresentar o conteúdo como texto; os links continuam oferecendo download.

### Passagens

A passagem operacional é sempre `.txt`. Se a LLM não conseguir gerar arquivo, entrega o texto entre os marcadores já previstos e o cidadão salva como `.txt`; a alternativa DOCX é removida. Nomes de cadernos/documentos citados dentro da passagem mudam para `.md`, enquanto comandos, rótulos, pontuação, dez seções e `MONTAGEM CONCLUÍDA` permanecem.

### Decreto e My Maps

O decreto convertido permanece apenas no acervo canônico, fora do catálogo de anexos e do kit, como hoje. Seu texto e QR Codes da minuta preservam o endereço My Maps original. A verificação de ausência de My Maps vale somente para os anexos ativos e o kit, não para o registro histórico do decreto.

### Imagens

A migração extrai brasão e figuras incorporados para `escritores-do-futuro/assets/` e referencia os QR PNG existentes por caminhos relativos `./assets/` e `./qr_*.png` na fonte canônica. O sync publica os assets referenciados em `anexos/assets/`, mantendo links válidos na fonte, no site e no ZIP. O manifesto separa o hash da conversão inicial do hash canônico após essa adaptação literal de caminhos. Referências e regras de revisão visual permanecem associadas às imagens, sem depender de links externos. O decreto canônico referencia seus assets, mas continua fora do kit.

### Ciclo da conversão

A comparação DOCX→Markdown é um gate único executado antes da remoção das dependências XML. O script e seus testes temporários são retirados depois; `document-manifest.json` fica congelado como registro histórico e não é regenerado pelo sync. A suíte permanente testa somente Markdown, JSON, GeoJSON e ZIP.

### Revisão humana e remoção

O fluxo ativo pode ser migrado e testado com os originais preservados em área de migração, fora do catálogo público. A exclusão dos DOCX originais aguarda a revisão do mantenedor. A revisão cobre decreto, Anexos I e II, regras comuns, a tabela de adaptações normativas e cada um dos 11 cadernos multi-Document, incluindo suas tabelas mescladas. O registro recebe nome/qualidade do revisor, data, arquivos/seções comparados e veredito; nenhum campo é preenchido como aprovado sem essa revisão.

## Verificação

- Teste de conversão compara texto, headings, tabelas, links, perguntas e ordem de conteúdo.
- Testes do sync confirmam 999 perguntas, 46 instrumentos, 105 respostas possíveis, nomes originais e ausência de DOCX/My Maps.
- O Anexo I Markdown preenchido preserva todas as linhas não relacionadas às respostas e mantém Unicode, quebras, `&`, `<...>` e conteúdo semelhante a markup como texto seguro.
- Testes cobrem q75 conhecido/desconhecido, obras, instrumentos desmarcados e 993–999 em branco.
- O ZIP abre com ferramenta padrão; JSON, GeoJSON e manifesto mantêm seus contratos.
- Não restam dependências ou referências ativas a DOCX fora do histórico e do manifesto de migração.
- `npm run check`, `npm run test`, `npm run build` e `make astro-verify` passam.
- O fluxo real é refeito em Chrome, desktop/mobile, dois temas, offline e sem JavaScript.
- A revisão visual independente confirma que a mudança de rótulos e links não quebrou a superfície aprovada.
- A homologação em duas LLMs permanece pendente até execução real pelo mantenedor com os arquivos Markdown finais.

## Decisões do implementador

O implementador pode escolher a decomposição interna do conversor e do preenchedor Markdown, desde que preserve os contratos acima. Pode ajustar a sintaxe dos espaços de resposta para impedir ambiguidades, desde que pergunta, ordem e associação sejam verificáveis. Não pode alterar conteúdo normativo, remover revisão humana ou reintroduzir DOCX sem nova decisão.
