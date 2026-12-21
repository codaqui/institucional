<!-- AGENT-INDEX
purpose: Desenhar o onboarding local e o kit jurídico portátil do programa Escritores do Futuro.
audience: AI agents, maintainers, designers, revisores jurídicos
status: implementado e revisado em develop; homologação externa em duas LLMs pendente. ATENÇÃO: o kit neste desenho foi especificado em DOCX e, em 2026-12-21, foi substituído integralmente por Markdown (ver ../../specs/2026-12-18-escritores-do-futuro-markdown-design.md e o módulo vivo em ../../../docs/modules/escritores-do-futuro/README.md); os DOCX originais estão arquivados em escritores-do-futuro/migracao/docx-original/ aguardando revisão humana.
sections:
  - Intenção
  - Objetivos e limites
  - Contexto atual
  - Abordagens
  - Fluxo escolhido
  - Experiência e acessibilidade
  - Mapa e dados municipais
  - Modelo de dados e armazenamento
  - Kit portátil entre provedores de LLM
  - Documentos-fonte e build
  - Privacidade e segurança
  - Verificação
  - Decisões do desenho e trabalho do implementador
related-docs:
  - ../../../escritores-do-futuro/01_decreto_programa_escritores_do_futuro.md
  - ../../../escritores-do-futuro/02_anexo_I_rascunho_da_ideia.md
  - ../../../escritores-do-futuro/03_anexo_II_procedimentos_e_exigencias_legais.md
  - ../../specs/2026-12-18-escritores-do-futuro-markdown-design.md — migração do kit e dos anexos para Markdown (estado atual do formato)
  - ../../../PRODUCT.md
  - ../../../frontend/src/styles/tokens.css
agent-protocol:
  - Não implementar antes da aprovação explícita deste desenho.
  - Preservar a numeração e o conteúdo jurídico dos anexos; mudanças de redação jurídica exigem revisão humana.
-->

# Escritores do Futuro — onboarding e kit portátil

## Intenção

Democratizar a entrada no programa: qualquer pessoa deve conseguir transformar uma experiência ou problema conhecido em uma conceituação revisada e receber os documentos iniciais necessários para continuar a contextualização jurídica na LLM de sua escolha.

A experiência pública será apresentada como **ferramenta cívica de autoria de Matheus Barros, secretário de Planejamento da Prefeitura de Maringá, com apoio da Codaqui**. Não se apresentará como canal oficial do Município. O decreto permanece identificado como minuta, e as etapas externas ainda não implementadas conservam seus endereços atuais.

O site organiza a ideia e prepara a continuidade. Não executa uma LLM, não gera parecer jurídico e não substitui a revisão humana prevista nos anexos. O primeiro valor entregue é o kit completo de continuação, não o protocolo da proposta. A portabilidade significa liberdade entre provedores de LLM com os recursos de contexto, leitura e geração de arquivos exigidos pelos anexos.

## Objetivos e limites

### Objetivos

- Começar pela ideia, antes dos instrumentos jurídicos.
- Usar linguagem simples, uma etapa por vez e exemplos claramente identificados como exemplos.
- Permitir participação gratuita, sem login, cadastro, chave de API ou fornecedor de IA.
- Substituir Google My Maps por OpenStreetMap no mapa-base.
- Vincular a ideia a um ponto ou imóvel municipal sem confundir dados abertos do OSM com o cadastro oficial.
- Gerar um pacote ZIP com formatos abertos, DOCX editável, anexos aplicáveis e instruções neutras.
- Permitir salvar, retomar, revisar, importar novamente e apagar o rascunho local.
- Manter o fluxo posterior de Anexo II, Anexo III, revisão e protocolo compreensível e independente de fornecedor, sem alterar seus contratos de comandos, arquivos e entregas.

### Fora do escopo inicial

- Integração com Gemini ou qualquer outra LLM.
- Geração automática dos documentos jurídicos finais pelo site.
- Protocolo, assinatura gov.br, votação, painel público e administração de propostas.
- Criação ou inferência da base oficial de imóveis municipais.
- Revisão ou validação jurídica automática da proposta.
- Migração do conteúdo público para o backend ou exigência de conta Codaqui.

### Condições de fracasso

- Exigir conhecimento jurídico antes de descrever o problema.
- Prender a continuação a um fornecedor ou modelo, ou esconder os requisitos de contexto, acesso a fontes e geração de arquivos já exigidos pelos anexos.
- Apresentar sugestões determinísticas como decisão ou parecer jurídico.
- Inventar imóveis, matrículas, ocupação, dados de impacto ou fundamentos legais.
- Publicar respostas ou enviar seu conteúdo para analytics, backend ou serviços de IA.
- Fazer do mapa interativo a única forma de informar o local.

## Contexto atual

A fonte do projeto está em `escritores-do-futuro/` e ainda não possui implementação no portal. O Anexo I contém 999 perguntas e organiza o trabalho em cinco passos. A ideia aparece nas perguntas 72–79, depois das perguntas 1–71 sobre instrumentos e obras. As perguntas 80–99 tratam de divulgação; 100–105, da jornada do programa proposto; 993–999, de contato e protocolo.

O fluxo documental exigia, na época deste desenho, transferir DOCX entre conversas, usar comandos `Iniciar` e `Continuar` e, em algumas instruções, uma janela de contexto de pelo menos um milhão de tokens. O mapa apontava para Google My Maps. O Anexo III já era dividido em regras comuns e cadernos, com três arquivos obrigatórios e cadernos adicionais vinculados aos instrumentos respondidos.

**Estado atual (2026-12-21):** os documentos circulam em Markdown (mesmo nome-base com extensão `.md`), o mapa aponta para `https://codaqui.dev/escritores-do-futuro/mapa/` e os comandos, a ordem das conversas e a entrega única permanecem — ver a spec de migração para Markdown e o módulo vivo. Os requisitos de janela de contexto, leitura integral e geração de arquivos não mudaram.

O decreto exige acesso universal, linguagem simples, formatos abertos, compatibilidade móvel, preservação de versões, proteção de dados e lista acessível dos imóveis. O mapa oficial deve conter dados municipais que não pertencem ao OSM: matrícula, serventia, cadastro imobiliário, classificação, uso, ocupação, restrições e atualização.

## Abordagens

### Escolhida: onboarding local e pacote aberto

Uma página pública Astro e uma ilha React conduzem a conceituação, o local, os instrumentos, a divulgação e a revisão. As respostas ficam no navegador. O download reúne os dados estruturados, o Anexo I preenchido e as edições web aplicáveis dos anexos.

Vantagens: ausência de custo por proposta, independência de fornecedor, privacidade por padrão e compatibilidade com LLMs locais ou remotas que atendam aos requisitos documentais. O principal trabalho técnico é transformar os DOCX em modelos confiáveis e montar o ZIP sem perder conteúdo ou rastreabilidade. A alternativa de fatiar o Anexo II e montar localmente respostas parciais foi descartada nesta etapa: exigiria um importador DOCX e uma revisão dos contratos atuais dos anexos.

### Assistente conectado e exportação

Um backend opcional chamaria uma LLM configurável para sugerir melhorias e instrumentos. Isso aumentaria a assistência, mas introduziria chaves, custos, limites, tratamento de dados e operação de provedores. Fica para uma expansão futura, usando o mesmo esquema JSON, sem alterar o kit local.

## Fluxo escolhido

A composição aprovada é **Capítulos da proposta**: navegação por capítulos à esquerda, trabalho atual no centro e visão do kit à direita. No mobile, a navegação vira um resumo de progresso e a visão do kit aparece depois da tarefa atual.

### 1. Boas-vindas

- Explicar: “Conte sua ideia. No final, você recebe os documentos para continuar na IA de sua escolha.”
- Mostrar as cinco etapas e a estimativa de tempo, medida durante homologação antes de publicar um número.
- Explicar armazenamento local, ausência de cadastro e proibição de dados pessoais nas respostas.
- Oferecer `Começar minha ideia`, `Retomar rascunho` quando houver dados e acesso às edições web dos anexos.
- Não criar um tour separado nem exigir que pessoas experientes repassem instruções já conhecidas.

### 2. Conceituação

Perguntar primeiro, nesta ordem:

1. problema, pessoas afetadas e duração conhecida — origem: pergunta 73;
2. público e prioridade de atendimento — origem: 74;
3. solução e funcionamento passo a passo — origem: 76;
4. mudança esperada e tempo percebido — origem: 77;
5. benefício para a cidade — origem: 78;
6. pessoas e organizações que podem ajudar — origem: 79;
7. nome da ideia — origem: 72.

O nome vem depois do problema e da solução para reduzir o bloqueio inicial. Cada pergunta tem exemplo curto, orientação de privacidade e possibilidade de voltar sem perder dados. A pergunta 75 é respondida na etapa de local.

### 3. Onde acontece

- Buscar endereço por ação explícita, sem consulta a cada tecla.
- Navegar pelo OpenStreetMap e marcar um ponto.
- Quando houver camada municipal, selecionar um imóvel e revisar seus dados oficiais e data de atualização.
- Oferecer lista pesquisável equivalente ao mapa, download do GeoJSON e campos manuais de endereço, bairro, referência e coordenadas.
- Permitir “ainda não sei o local” e registrar essa incerteza, sem impedir a continuação.
- Responder a pergunta 75 combinando a descrição do cidadão com a referência geográfica escolhida.

### 4. Como pode acontecer

- Antes da lista, coletar tipos de ação e de participantes por checkboxes estruturados: pesquisa, formação, serviço, cultura, voluntariado, obra, aquisição e demais categorias derivadas do Anexo I; pessoas físicas, empresas, OSCs, instituições científicas, artistas, voluntários e demais participantes admitidos.
- Não usar inferência por palavras-chave sobre texto livre. Os destaques vêm somente da tabela determinística entre essas escolhas e as regras dos 46 instrumentos do Anexo I.
- Traduzir os instrumentos para cartões com “o que permite”, “quem participa” e “o que preciso descrever”.
- Rotular destaques como “pode se aplicar; confirme com a orientação jurídica”, nunca como recomendação concluída.
- Exigir ao menos um instrumento para o kit completo, mantendo a regra atual.
- Cada instrumento confirmado abre sua pergunta original e exige texto próprio descrevendo a atividade desejada. A resposta é inserida no espaço da pergunta correspondente; confirmação sem atividade não vale como instrumento respondido.
- Perguntar explicitamente se a ideia envolve obra. Quando afirmativo, apresentar as perguntas 30–53 em campos próprios; respostas ainda não conhecidas entram em `openQuestions` e permanecem em branco.
- Apresentar a pergunta 71, sobre regra comum a todos os editais, a qualquer proposta, em bloco próprio e opcional.
- Preencher somente os instrumentos confirmados. Instrumentos ignorados ficam em branco no Anexo I.
- Mostrar os cadernos que cada escolha adiciona ao pacote antes da confirmação.

### 5. Como contar à cidade

- Reunir as perguntas 80–99 em pequenos grupos: públicos, mensagem, dúvidas, números e peças de divulgação.
- Indicar por que cada resposta será usada no programa proposto.
- Manter 100–105 opcionais em “jornada do site do programa proposto”.
- Não solicitar dados pessoais nem contato neste onboarding; 993–999 pertencem ao protocolo posterior.

### 6. Revisão e download

- Apresentar a conceituação completa, local, instrumentos, divulgação e campos não respondidos.
- Permitir editar qualquer capítulo e retornar à revisão.
- Exigir as perguntas 72–79, ao menos um instrumento com atividade descrita e as perguntas 80–99 para liberar o ZIP. A localização pode ser “ainda não sei”; 100–105 e 71 são opcionais. Os campos de obra são revisáveis e seus vazios viram `openQuestions`.
- Antes do kit completo, permitir baixar apenas o rascunho JSON. Não oferecer um ZIP parcial apresentado como pronto para a LLM.
- Mostrar a lista exata de arquivos e o tamanho estimado do ZIP antes de gerar.
- Gerar e baixar localmente o kit completo.
- Explicar a primeira conversa na LLM, a revisão obrigatória do Anexo II e os próximos conjuntos, sem links ou instruções exclusivas de fornecedor.
- Oferecer download separado do rascunho JSON e ação explícita `Apagar rascunho deste navegador`.

A navegação lateral permite abrir boas-vindas, capítulos anteriores e capítulos já visitados. O avanço para capítulos novos usa `Salvar e continuar` e valida a etapa atual. Da revisão, qualquer capítulo pode ser aberto para edição mesmo que o conteúdo ainda esteja incompleto.

## Experiência e acessibilidade

- Modo da superfície: **Operate**. A composição deve favorecer leitura, escrita, revisão e recuperação de rascunho.
- Identidade: tokens existentes em `frontend/src/styles/tokens.css`, navegação em ameixa, estados em verde e controles nativos estilizados pelo tema do portal.
- A página usa o `PublicLayout` da Codaqui e identifica a autoria e o apoio no bloco de abertura. Dentro desse chrome público, o cabeçalho da ferramenta tem 72 px e a área de trabalho segue `.impeccable/mocks/decision/capitulos.html`.
- Desktop: navegação de capítulos, área principal e resumo do kit.
- Mobile: uma coluna, resumo de progresso acessível, campos de pelo menos 16 px e alvos de toque de pelo menos 48 px.
- Usar `form`, `label`, `fieldset`, `legend`, `textarea`, `input`, `button` e listas ordenadas reais.
- Exibir progresso com texto e `aria-current="step"`; remover etapas inativas da árvore de acessibilidade.
- Mover foco ao heading da nova etapa e anunciar salvamento e erros em regiões vivas moderadas.
- Validar no envio da etapa ou saída do campo; não mostrar erros a cada tecla. Focar o primeiro erro.
- Não usar placeholder como label, ícones sem nome acessível ou cor como único indicador.
- Suportar teclado, leitores de tela, zoom, dois temas do portal e `prefers-reduced-motion`.
- Sem JavaScript, a página pública continua oferecendo explicação, edições web dos anexos e alternativa manual; o gerador local depende de JavaScript.

## Mapa e dados municipais

### Responsabilidades

- **OpenStreetMap:** mapa-base, contexto geográfico e busca de endereço.
- **Base municipal:** matrícula, perímetro, serventia, uso, ocupação, restrições, responsável e atualização.
- **Cidadão:** escolha e confirmação do local ou registro de local ainda desconhecido.

### Implementação

- Usar camada de tiles OSM com atribuição visível `© OpenStreetMap contributors` e link para a atribuição.
- Adicionar biblioteca de mapa compatível com o frontend; o manifesto atual não contém Leaflet ou equivalente.
- Centralizar o mapa na configuração territorial de Maringá, sem coordenadas imobiliárias inventadas.
- Busca por Nominatim ou endpoint OSM configurável, com no máximo uma requisição por segundo, sem autocomplete, timeout e fallback manual. O endpoint público não deve ser tratado como capacidade ilimitada.
- A base oficial será opcional em `escritores-do-futuro/dados/imoveis-municipais.geojson` e sincronizada para os arquivos públicos no build. Não haverá busca de URL externa em runtime nem dependência de CORS municipal.
- O mapeamento entre as chaves reais da base e o modelo interno será configurável até que uma amostra oficial anonimizada esteja disponível. O build falha quando uma base declarada como oficial não atende ao esquema.
- A ingestão usa uma allow-list com todos os campos públicos do art. 6º, § 7º: localização, matrícula, serventia, endereço, inscrição imobiliária, áreas, classificação, restrições, responsável, uso, ocupação, instrumento e vigência, ocupante pessoa jurídica, certidão pública quando segura e atualização. Todos os demais atributos são descartados. Ocupante pessoa física, CPF e dados pessoais de certidões nunca entram no modelo.
- A data da última atualização geral acompanha o conjunto de dados e aparece no mapa e na lista.
- GeoJSON público e exportado segue RFC 7946, com geometria WGS 84. Quando a origem usar SIRGAS 2000 geográfico ou projetado, a conversão ocorre no build; `sourceCrs` e os identificadores municipais permanecem como metadados. Não se adiciona um membro `crs` não padronizado ao GeoJSON exportado.
- Enquanto a base não existir, mostrar “Dados oficiais de imóveis ainda não publicados” e permitir ponto manual. Não preencher o vazio com dados de demonstração no produto.
- `/escritores-do-futuro/mapa/` é rota pública obrigatória, com mapa completo, lista pesquisável equivalente e download do GeoJSON. A etapa 3 reutiliza esses dados e componentes; não substitui a página pública.

## Modelo de dados e armazenamento

Criar um esquema versionado `escritores-do-futuro/ideia-v1`, independente de fornecedor:

- `schemaVersion`, `proposalId` local, `createdAt`, `updatedAt` e `sourceVersion`;
- `concept`: campos das perguntas 72–79, preservando os números de origem;
- `location`: texto, incerteza, ponto, geometria municipal selecionada, matrícula e fonte;
- `execution`: `actionTags`, `participantTags`, `hasWorks`, respostas 1–71, instrumentos confirmados e justificativa da escolha;
- `communication`: respostas 80–105;
- `openQuestions`: dados ausentes ou decisões adiadas;
- `files`: manifesto dos anexos selecionados e seus hashes.

`proposalId` é um UUID local, não número de protocolo. Nenhum campo de contato entra nesse esquema inicial.

O rascunho usa armazenamento local versionado, com migração explícita ou descarte informado quando a versão for incompatível. O navegador guarda apenas respostas e referências; os DOCX permanecem nos arquivos estáticos. A exportação JSON permite backup e retomada. O site nunca apaga o rascunho automaticamente após o download.

## Kit portátil entre provedores de LLM

> **Estado atual (2026-12-21):** o formato de entrega deste kit mudou de DOCX para Markdown. O Anexo I preenchido é `anexo_I_preenchido.md`, os anexos entram como `anexos/<nome-original>.md` e o ZIP usa `fflate`. A lista abaixo preserva o desenho original (DOCX) como registro histórico; para o contrato vigente, com os mesmos nomes em `.md`, consulte a spec de migração para Markdown e o módulo vivo.

Nome sugerido: `escritores-do-futuro-<slug>-<data>.zip`.

```text
LEIA-PRIMEIRO.md
conceituacao.md
ideia.json
anexo_I_preenchido.docx
local.geojson
manifest.json
anexos/
  03_anexo_II_procedimentos_e_exigencias_legais.docx
  anexo_III_regras_comuns.docx
  anexo_III_caderno_documentos_01_a_05_e_07.docx
  anexo_III_caderno_documento_06.docx
  <cadernos-aplicaveis-com-nomes-originais>.docx
```

### Conteúdo e contratos

- `LEIA-PRIMEIRO.md`: guia do cidadão, ordem de leitura, arquivos e comandos literais por conversa. É instrução humana e não deve ser anexado às conversas, pois não integra as regras formais dos anexos.
- `conceituacao.md`: texto legível da ideia, público, local, resultado, parceiros e pontos em aberto; cópia de consulta, sem substituir o Anexo I.
- `ideia.json`: fonte estruturada completa, sem credenciais ou PII intencional; backup e interoperabilidade futura.
- `anexo_I_preenchido.docx`: documento completo, incluindo introdução, instruções incorporadas para a LLM, seções, títulos, enunciados, numeração e perguntas 993–999 em branco. As respostas são inseridas em seus espaços; a ordem visual nova do onboarding não altera a ordem oficial.
- `local.geojson`: seleção geográfica WGS 84, atributos oficiais permitidos, fonte, CRS de origem e data de atualização.
- `manifest.json`: versão do esquema, papel de cada arquivo, hash SHA-256 da entrega, hash da fonte e sequência de uso.
- `anexos/`: edições web dos documentos, com nomes originais, selecionadas pela tabela oficial de instrumentos e cadernos. Nenhum DOCX é alterado durante o download.

### Sequência exigida pelos documentos

1. **Preenchimento do Anexo II:** anexar somente `anexo_I_preenchido.docx` e a edição web de `03_anexo_II_procedimentos_e_exigencias_legais.docx`, sem arquivo do Anexo III, sem `LEIA-PRIMEIRO.md`, sem JSON de passagem e sem comando escrito. As instruções incorporadas ao Anexo I mandam iniciar imediatamente.
2. **Revisão humana:** o cidadão baixa o Anexo II completo e o relatório de preenchimento, confere todas as respostas, dados assumidos e pontos de atenção e corrige o DOCX antes de qualquer montagem.
3. **Início do Anexo III:** em nova conversa, anexar o Anexo I, o Anexo II revisado, `anexo_III_regras_comuns.docx` e `anexo_III_caderno_documentos_01_a_05_e_07.docx`; digitar exatamente `Iniciar`.
4. **Continuação:** usar `Continuar` e os cadernos indicados. Cada conjunto corresponde ao Documento definido pelas regras comuns, não a um caderno inteiro quando o caderno contém vários Documentos.
5. **Retomada:** utilizar os arquivos `arquivo_de_passagem_01.txt`, `_02.txt` e seguintes gerados pela LLM, fora dos ZIPs, com a primeira linha e as dez seções exigidas pelas regras comuns. O kit inicial não inventa uma passagem JSON nem substitui esse contrato.

O guia não reduz nem elimina os requisitos atuais de leitura integral, entrega única do Anexo II, consulta de fontes oficiais e geração de DOCX/ZIP. A compatibilidade é entre provedores capazes de cumprir esses requisitos. Quando uma LLM não produzir os arquivos exigidos, o cidadão deve usar uma ferramenta com esse recurso ou preencher os documentos manualmente; conversão automática de saídas parciais fica fora desta etapa.

A LLM deve preservar as decisões do cidadão, marcar dados assumidos, abrir e conferir fontes oficiais e registrar pontos de atenção. O site não apresenta a saída da LLM como juridicamente validada.

## Documentos-fonte e build

- `escritores-do-futuro/` permanece a fonte canônica e byte-idêntica dos documentos-base — hoje em Markdown; os DOCX originais estão arquivados em `migracao/docx-original/` aguardando revisão humana. O decreto não será alterado: é uma minuta e seus endereços e QR Codes oficiais dependem de processo próprio.
- Um script de sincronização cria **edições web derivadas** dos Anexos I, II e das regras comuns do Anexo III. As únicas substituições procedurais desta etapa são os links de Google My Maps por `https://codaqui.dev/escritores-do-futuro/mapa/`, com texto de orientação correspondente. As demais instruções, inclusive comandos e entrega única, permanecem intactas.
- Cada patch usa correspondência literal e falha o build quando a fonte muda. O manifesto guarda `sourceSha256` e `sha256`, deixando claro qual documento é fonte e qual é a edição web entregue. Não há alteração de DOCX durante o download.
- Um modelo estruturado completo do Anexo I alimenta perguntas, exemplos, mapeamento de campos e geração do DOCX preenchido, incluindo introdução, instruções para LLM e Passos 4–5 em branco.
- A tabela de instrumentos/cadernos é derivada da seção `Quais cadernos do Anexo III baixar`; arquivos agrupados são incluídos uma única vez e conservam seus nomes originais.
- O build valida presença dos arquivos, unicidade dos IDs, intervalos de perguntas, integridade do mapa de cadernos e versão dos documentos.
- O DOCX preenchido é gerado a partir do modelo estruturado. A implementação deve adicionar bibliotecas mantidas para DOCX e ZIP, pois o frontend atual não possui essas capacidades.
- As rotas públicas são `/escritores-do-futuro/` e `/escritores-do-futuro/mapa/`. Os links atuais de formulário, planilha e pasta externa permanecem apenas nas instruções externas já existentes, sem criar rotas municipais fictícias.

## Privacidade e segurança

- Não enviar respostas ao backend, analytics ou LLM.
- Busca de endereço envia somente o texto que o cidadão decidir pesquisar; explicar isso antes da consulta.
- Exibir aviso sobre computadores compartilhados e oferecer exclusão local imediata.
- Não registrar conteúdo das respostas em logs, URLs ou erros.
- Renderizar respostas como texto, nunca como HTML.
- Validar arquivos GeoJSON e JSON importados por tipo, tamanho, esquema e limites antes de processar.
- Baixar apenas arquivos estáticos conhecidos do manifesto, sem URL arbitrária fornecida pelo usuário.
- A lista pública de imóveis não pode expor ocupantes pessoas físicas ou dados pessoais de certidões.

## Verificação

### Testes automatizados

- Reduzir e validar o estado de cada etapa, incluindo voltar, editar, retomar e apagar.
- Validar esquema, migração de rascunho e importação inválida.
- Verificar seleção de instrumentos, obras e inclusão única dos cadernos agrupados.
- Gerar um kit com respostas reais de teste e abrir o DOCX para conferir todas as seções, perguntas e respostas.
- Conferir JSON, Markdown, GeoJSON, hashes, tamanho e ordem dos arquivos no ZIP.
- Testar local desconhecido, busca sem resultado, timeout, mapa indisponível e base municipal ausente.
- Testar conteúdo longo, caracteres Unicode e tentativa de HTML nas respostas.
- Rodar `cd frontend && npm run check`, `npm run test` e `npm run build`.
- Rodar `npm run test:scripts` se forem criados ou alterados scripts na raiz.

### Verificação da experiência

- Percorrer o fluxo completo em desktop e mobile, com mouse e somente teclado.
- Confirmar foco, headings, anúncios, contraste, zoom, dois temas e movimento reduzido.
- Usar leitor de tela na lista de imóveis e na revisão.
- Extrair o ZIP e testar duas LLMs de fornecedores diferentes com os recursos exigidos: a primeira conversa deve iniciar o Anexo II sem comando e sem Anexo III; após a revisão, a segunda deve aceitar `Iniciar` com os quatro arquivos previstos. Não se testa o upload do ZIP inteiro como substituto dessa sequência.
- Conferir que os nomes dos cadernos e o formato `arquivo_de_passagem_XX.txt` correspondem literalmente às regras comuns.
- Validar com revisão humana que o Anexo I preserva o conteúdo oficial e que os patches se limitam ao mapa e não alteram requisitos jurídicos.
- Capturar e revisar a superfície seguindo o contrato visual aprovado.

## Decisões do desenho e trabalho do implementador

Decisões já tomadas:

- abordagem local, sem LLM integrada;
- ferramenta cívica de autoria de Matheus Barros, com apoio da Codaqui, sem apresentação como canal oficial municipal;
- kit completo de continuação, com liberdade entre provedores e preservação dos requisitos documentais atuais;
- composição Capítulos da proposta, em código, dentro do `PublicLayout` da Codaqui;
- ideia antes dos instrumentos, com atividade textual obrigatória em cada instrumento selecionado;
- destaques determinísticos por tags estruturadas de ação e participantes, sem inferência por palavras-chave;
- OpenStreetMap como mapa-base, GeoJSON municipal como camada oficial e rota pública própria para o mapa;
- ausência de dados oficiais tratada explicitamente, com marcação manual;
- formatos Markdown, JSON, GeoJSON, DOCX e ZIP, com nomes originais dos anexos e passagens TXT geradas pela LLM;
- documentos-base preservados e edições web derivadas, com patches literais e hashes;
- perguntas 72–79 e 80–99 obrigatórias para o ZIP; rascunho JSON disponível antes da conclusão;
- contato e protocolo fora do onboarding inicial.

O implementador pode escolher as bibliotecas específicas de mapa, DOCX e ZIP, a decomposição dos componentes e a organização interna dos modelos, desde que preserve os contratos deste desenho e as convenções do monorepo. Qualquer alteração de requisito jurídico, publicação de dados municipais ou coleta de PII exige nova decisão humana.
