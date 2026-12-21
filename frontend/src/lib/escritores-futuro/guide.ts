import model from "../../data/escritores-futuro/anexo-i.generated.json";
import { instrumentCatalog } from "./catalog";
import { actionTagLabels, instrumentRules, participantTagLabels } from "./instrument-rules";
import { getOpenQuestions } from "./readiness";
import { sanitizeLocationForStatus } from "./location";
import type {
  CommunicationData,
  IdeaDraftV1,
  KitDocumentRef,
  LocationSource,
} from "./types";

const ANEXO_II_BASE_NAME = "03_anexo_II_procedimentos_e_exigencias_legais";
const REGRAS_COMUNS_BASE_NAME = "anexo_III_regras_comuns";
const CADERNO_OBRIGATORIO_BASE_NAME = "anexo_III_caderno_documentos_01_a_05_e_07";
const CADERNO_06_BASE_NAME = "anexo_III_caderno_documento_06";

const SAFE_ANNEX_NAME = /^(?!\.)(?!.*\.\.)[a-zA-Z0-9][a-zA-Z0-9_.-]*\.md$/;

function annexBaseName(name: string): string {
  return name.replace(/\.md$/, "");
}

function findAnnexByBaseName(
  documents: readonly KitDocumentRef[],
  baseName: string,
): KitDocumentRef | undefined {
  return documents.find((doc) => annexBaseName(doc.name) === baseName);
}

const QUESTION_PROMPT_BY_NUMBER: ReadonlyMap<number, string> = new Map(
  Object.values(model.questions)
    .filter((question) => question.inAnexoI)
    .map((question) => [question.number, question.prompt]),
);

const DOCUMENT_NUMBERS_BY_CADERNO: ReadonlyMap<string, readonly number[]> = (() => {
  const map = new Map<string, Set<number>>();
  for (const instrument of model.instruments) {
    if (!instrument.caderno || instrument.documentNumber === null) continue;
    if (!map.has(instrument.caderno)) map.set(instrument.caderno, new Set<number>());
    map.get(instrument.caderno)?.add(instrument.documentNumber);
  }
  const result = new Map<string, readonly number[]>();
  for (const [caderno, numbers] of map) {
    result.set(caderno, [...numbers].sort((a, b) => a - b));
  }
  return result;
})();

const LOCATION_SOURCE_LABEL: Record<LocationSource, string> = {
  manual: "Informado manualmente pelo cidadão",
  osm: "Ponto selecionado com referência do OpenStreetMap",
  municipal: "Imóvel selecionado na camada da base municipal",
};

function uniqueSafeDocuments(documents: readonly KitDocumentRef[]): KitDocumentRef[] {
  const seen = new Set<string>();
  const result: KitDocumentRef[] = [];
  for (const document of documents ?? []) {
    if (!document || typeof document.name !== "string") continue;
    if (document.kind !== "anexo-ii" && document.kind !== "regras-comuns" && document.kind !== "caderno") {
      continue;
    }
    if (!SAFE_ANNEX_NAME.test(document.name)) continue;
    if (seen.has(document.name)) continue;
    seen.add(document.name);
    result.push(document);
  }
  return result;
}

function formatNumberList(numbers: readonly number[]): string {
  if (numbers.length === 0) return "";
  if (numbers.length === 1) return String(numbers[0]);
  return `${numbers.slice(0, -1).join(", ")} e ${numbers.at(-1)}`;
}

function describeDocument(document: KitDocumentRef): string {
  if (document.kind === "anexo-ii") {
    return "Anexo II — Descrição dos Procedimentos e Exigências Legais (edição web). Anexe na Etapa 1, sem o Anexo III";
  }
  if (document.kind === "regras-comuns") {
    return "Anexo III — arquivo das regras comuns da montagem. Não anexe na Etapa 1; anexe a partir da conversa de Iniciar";
  }
  if (annexBaseName(document.name) === CADERNO_OBRIGATORIO_BASE_NAME) {
    return "Anexo III — caderno dos documentos obrigatórios (Documentos 1, 2, 3, 4, 5 e 7). Não anexe na Etapa 1; anexe na abertura com Iniciar";
  }
  if (annexBaseName(document.name) === CADERNO_06_BASE_NAME) {
    return "Anexo III — caderno do Documento 6. É o primeiro conjunto das conversas seguintes, indicado pelo arquivo de passagem";
  }
  const numbers = DOCUMENT_NUMBERS_BY_CADERNO.get(document.name) ?? [];
  if (numbers.length > 1) {
    return `Anexo III — caderno agrupado com os Documentos ${formatNumberList(numbers)}. Cada Documento é um conjunto montado em conversa própria, usando o mesmo caderno`;
  }
  if (numbers.length === 1) {
    return `Anexo III — caderno do Documento ${numbers[0]} (instrumento confirmado). Anexe na conversa indicada pelo arquivo de passagem`;
  }
  return "Anexo III — caderno de instrumento. Anexe na conversa indicada pelo arquivo de passagem";
}

export function buildContinuationGuide(
  draft: IdeaDraftV1,
  documents: KitDocumentRef[],
): string {
  const docs = uniqueSafeDocuments(documents);
  const anexoIIName =
    findAnnexByBaseName(docs, ANEXO_II_BASE_NAME)?.name ?? `${ANEXO_II_BASE_NAME}.md`;
  const regrasComunsName =
    findAnnexByBaseName(docs, REGRAS_COMUNS_BASE_NAME)?.name ?? `${REGRAS_COMUNS_BASE_NAME}.md`;
  const cadernoObrigatorioName =
    findAnnexByBaseName(docs, CADERNO_OBRIGATORIO_BASE_NAME)?.name ??
    `${CADERNO_OBRIGATORIO_BASE_NAME}.md`;
  const caderno06Ref = findAnnexByBaseName(docs, CADERNO_06_BASE_NAME);
  const ideaName = draft.concept?.q72?.trim() || "Sem título definido";

  const documentLines = docs.map(
    (document) => `- \`anexos/${document.name}\` — ${describeDocument(document)}.`,
  );

  const stage5Caderno06Sentence = caderno06Ref
    ? `O primeiro conjunto depois da primeira conversa de montagem é o Documento 6, do caderno \`${caderno06Ref.name}\` (está em \`anexos/\`); depois seguem os Documentos indicados pelo arquivo de passagem, na ordem das regras comuns.`
    : "Os conjuntos seguintes são montados na ordem indicada na primeira linha do arquivo de passagem, conforme o Quadro dos Documentos e dos cadernos das regras comuns.";

  return [
    "# LEIA-PRIMEIRO — Guia humano de continuação do Escritores do Futuro",
    "",
    `Ideia: ${ideaName}`,
    "",
    "Este guia é uma instrução humana para você, cidadão, e não integra as regras formais dos anexos. **Não anexe este guia (`LEIA-PRIMEIRO.md`) às conversas** e **não envie o pacote ZIP inteiro** como substituto da sequência abaixo. Extraia o ZIP no seu computador e, em cada conversa, anexe individualmente somente os arquivos indicados.",
    "",
    "O site preparou este pacote localmente no seu navegador: nenhuma resposta foi enviada a servidores do portal nem a fornecedores de IA. O resultado produzido pela IA é uma minuta de trabalho, sem validação jurídica automática, sem valor de parecer jurídico nem de ato administrativo; ele não substitui a revisão humana nem a análise dos órgãos técnicos e jurídicos do Município.",
    "",
    "## Ordem de leitura e papel de cada arquivo",
    "",
    "Leia na seguinte ordem antes de abrir qualquer conversa:",
    "",
    "1. Este `LEIA-PRIMEIRO.md` — sequência das conversas, anexos de cada conversa e comandos literais.",
    "2. `conceituacao.md` — cópia legível da sua ideia, público, local, resultado esperado, parceiros, instrumentos e pontos em aberto. É só uma cópia de consulta e não substitui o Anexo I.",
    "3. `anexo_I_preenchido.md` — o Anexo I oficial completo na ordem original: introdução, orientações, instruções para a ferramenta de IA, títulos, enunciados e numeração, suas respostas nos espaços das perguntas 1 a 105, o link do mapa OpenStreetMap e as perguntas 993 a 999 em branco (contato e protocolo ficam para o formulário do site, no fim).",
    "4. `ideia.json` — rascunho estruturado completo (`escritores-do-futuro/ideia-v1`) com `files` atualizado pela seleção canônica de instrumentos. Serve para backup e para retomar ou importar no site depois; não é anexo das conversas.",
    "5. `local.geojson` — seleção geográfica em WGS 84 segundo a RFC 7946 (coordenadas longitude, latitude, sem membro `crs` não padronizado), com fonte, `sourceCrs` e data de atualização. É registro de rastreabilidade: o endereço e o local em texto já constam no Anexo I.",
    "6. `manifest.json` — versão do esquema, papel de cada arquivo, sequência de uso (`sequence`) e hashes SHA-256 da entrega (`sha256`, calculado sobre os bytes efetivamente entregues no ZIP) e da fonte (`sourceSha256`) dos documentos. Por não poder conter o próprio hash, o `manifest.json` lista em `files` todos os demais arquivos do pacote.",
    "7. Pasta `anexos/` — edições web dos anexos selecionados, em Markdown e com os nomes originais. Nenhum desses arquivos foi alterado na montagem do pacote. O Anexo I em branco não é repetido em `anexos/` porque a sua versão preenchida já está na raiz (`anexo_I_preenchido.md`).",
    "",
    "Se precisar mudar uma resposta depois de gerar o pacote, o caminho recomendado é voltar ao capítulo correspondente no site (seu rascunho local continua salvo no navegador após o download), salvar e gerar um novo kit completo. Guardar o `ideia.json` também permite retomar a ideia em outro navegador.",
    "",
    "## Arquivos da pasta `anexos/` neste pacote",
    "",
    "Os arquivos abaixo são únicos (cadernos compartilhados por vários instrumentos entram uma só vez) e mantêm os nomes originais:",
    "",
    ...documentLines,
    "",
    "## Etapa 1 — Primeira conversa: preenchimento do Anexo II sem comando",
    "",
    "1. Abra uma conversa nova na ferramenta de IA de sua escolha que consiga ler anexos em Markdown e gerar arquivos para download.",
    `2. Anexe somente estes dois arquivos, retirados do ZIP já extraído: \`anexo_I_preenchido.md\` e \`${anexoIIName}\` (a edição web do Anexo II, que está dentro da subpasta \`anexos/\` no caminho \`anexos/${anexoIIName}\`). Não anexe o ZIP inteiro no lugar desses dois arquivos.`,
    "3. Envie os dois anexos sem comando escrito: não escreva nenhuma mensagem de comando na abertura. As instruções incorporadas no fim do `anexo_I_preenchido.md` mandam a ferramenta iniciar imediatamente, sem esperar pedido seu, e preencher o Anexo II nas seções que se aplicam à sua ideia.",
    "4. Não anexe nenhum arquivo do Anexo III (não anexe o arquivo das regras comuns nem qualquer caderno), não anexe este guia (`LEIA-PRIMEIRO.md`), não anexe `conceituacao.md` e não anexe `ideia.json` ou qualquer arquivo JSON de passagem. Nenhum JSON de passagem faz parte deste fluxo.",
    "5. Exceção prevista no próprio Anexo I — interrupção pela plataforma: se a ferramenta parar antes de terminar o Anexo II sem ter entregue os arquivos finais, escreva a palavra Continuar nessa mesma conversa para retomar do mesmo ponto, sem abrir outra conversa. Não comece uma conversa nova no meio do preenchimento.",
    "6. A entrega final do Anexo II é uma entrega única: a ferramenta deve entregar dois arquivos Markdown (.md), o Anexo II completo (perguntas 106 a 992 preenchidas nas seções que se aplicam, sem apagar nem reescrever textos oficiais) e o relatório do preenchimento em arquivo separado, sem dividir o resultado em lotes e sem entregar arquivo parcial como resultado final. Baixe os dois arquivos para o seu computador.",
    "",
    "## Etapa 2 — Revisão humana obrigatória do Anexo II",
    "",
    "Confira o Anexo II completo e o relatório do preenchimento antes de qualquer montagem.",
    "",
    "Esta revisão humana é obrigatória para a qualidade da proposta e acontece entre a primeira conversa e a montagem do Anexo III:",
    "",
    "- Leia todas as respostas do Anexo II (perguntas 106 a 992) e compare com a sua ideia e com o `conceituacao.md`. Verifique especialmente se as seções dos instrumentos que você não escolheu ficaram em branco e se os textos que você escreveu foram preservados com suas palavras onde exigido.",
    "- No relatório do preenchimento (arquivo Markdown separado), confira o quadro e a lista **Decisões pendentes** (incluindo os 46 instrumentos marcados como usa ou não usa), a **Ficha única de dados**, **Dados assumidos** (estimativas, quantidades, prazos e valores que a ferramenta adotou por falta de informação) e **Pontos de atenção** (ajustes ou conflitos com a legislação e alternativas de instrumento).",
    "- Mude diretamente no arquivo Markdown do Anexo II o que não corresponder à sua ideia, escrevendo nos campos `Resposta` e mantendo intactos enunciados, títulos, bases legais e textos oficiais. Ajuste valores e escolhas também para ficarem coerentes com a Ficha única de dados.",
    "- Salve o arquivo corrigido no seu computador como o seu Anexo II revisado (por exemplo, com um nome local de sua preferência como `anexo_II_revisado.md`). Guarde também o relatório do preenchimento para consulta. Não siga para o Anexo III sem esse Anexo II revisado salvo.",
    "",
    "## Etapa 3 — Nova conversa: início do Anexo III com Iniciar",
    "",
    "1. Abra uma **nova conversa** (não reutilize a conversa que preencheu o Anexo II). Para o Anexo III, os próprios documentos exigem uma ferramenta com janela de contexto de, pelo menos, um milhão de tokens, leitura integral dos arquivos anexados, consulta a fontes oficiais e geração de arquivos Markdown e ZIP.",
    "2. Anexe exatamente estes quatro arquivos nesta abertura:",
    `   - \`anexo_I_preenchido.md\` (o Anexo I preenchido);`,
    "   - o arquivo Markdown do Anexo II revisado por você na Etapa 2;",
    `   - \`${regrasComunsName}\` (arquivo das regras comuns do Anexo III, na subpasta \`anexos/\` do ZIP: \`anexos/${regrasComunsName}\`);`,
    `   - \`${cadernoObrigatorioName}\` (o caderno dos documentos obrigatórios, na subpasta \`anexos/\` do ZIP: \`anexos/${cadernoObrigatorioName}\`).`,
    "3. Não anexe nesta abertura outros cadernos (nem o caderno do Documento 6 e nem os cadernos de instrumentos), não anexe `LEIA-PRIMEIRO.md` e não anexe arquivo de passagem antigo.",
    "4. Digite exatamente `Iniciar` (sem aspas e sem outro texto) e envie. Sem o comando escrito `Iniciar` a montagem do Anexo III não começa; e se faltar o caderno dos documentos obrigatórios a ferramenta responderá apenas pedindo esse caderno.",
    "5. A ferramenta mostra a lista numerada dos conjuntos de documentos que serão montados e monta primeiro o projeto de lei do programa proposto (`documento_01_projeto_de_lei_do_programa.md`) e o decreto regulamentador (`documento_02_decreto_regulamentador.md`).",
    "",
    "## Etapa 4 — Revisão da lei e do decreto e Continuar na primeira conversa do Anexo III",
    "",
    "- Quando a ferramenta entregar juntos `documento_01_projeto_de_lei_do_programa.md` e `documento_02_decreto_regulamentador.md`, leia com atenção a lei e o decreto, especialmente obrigações de publicação de editais, resultados esperados, tetos, prazos e critérios de pontuação e escolha dos instrumentos. Confira se descrevem de fato a sua ideia antes de seguir.",
    "- Essa é a única revisão prevista da lei e do decreto e ela só pode ser feita nesta primeira conversa de montagem, antes da entrega do primeiro arquivo de passagem:",
    "  - Se quiser corrigir algo, altere os próprios arquivos (sem apagar os espaços `_______________` que só o Município pode preencher, como número e data de leis, decretos e processos) e anexe as versões alteradas junto com o comando `Continuar`, ainda nesta conversa.",
    "  - Se não houver nada a alterar, digite apenas `Continuar`.",
    "- A cada `Continuar` nessa primeira conversa, a ferramenta monta o Documento seguinte do caderno dos documentos obrigatórios (Documentos 3, 4, 5 e 7). Cada resposta termina com a linha de parada (que começa por `Parei`) e o pedido `Digite Continuar`.",
    "- Ao fim desta primeira conversa de montagem, a ferramenta entrega um arquivo `.zip` com os documentos montados nela e o primeiro arquivo de passagem, `arquivo_de_passagem_01.txt`, dizendo o que anexar em seguida. Guarde esse `.zip` e esse `.txt` no seu computador. Depois da entrega do arquivo de passagem, não comece outro conjunto nessa conversa: abra uma nova conversa para o próximo conjunto.",
    "",
    "## Etapa 5 — Próximos conjuntos: nova conversa com Continuar e arquivo de passagem",
    "",
    stage5Caderno06Sentence,
    "",
    "Para cada conjunto seguinte:",
    "",
    "1. Abra uma **nova conversa** na mesma ferramenta (ou em outra que atenda aos mesmos requisitos de contexto, leitura, fontes e geração de arquivos).",
    "2. Anexe os arquivos abaixo:",
    "   - `anexo_I_preenchido.md` (Anexo I preenchido);",
    "   - o arquivo Markdown do Anexo II revisado por você (o mesmo da Etapa 3);",
    `   - \`${regrasComunsName}\` (regras comuns do Anexo III, de \`anexos/${regrasComunsName}\`);`,
    "   - o arquivo de passagem mais recente recebido da IA (`arquivo_de_passagem_01.txt` para o primeiro conjunto seguinte, `arquivo_de_passagem_02.txt` para o seguinte e assim por diante; se mais de um for anexado, as regras usam o de número mais alto);",
    "   - o caderno indicado na primeira linha desse arquivo de passagem (confira o nome exato do arquivo em `anexos/`; quando vários conjuntos estão num mesmo caderno agrupado, você anexará o mesmo caderno em conversas diferentes).",
    "3. Digite exatamente `Continuar` na abertura da conversa. Não digite `Iniciar` para continuar: `Iniciar` sempre começa uma montagem do início e **ignora** o arquivo de passagem anexado.",
    "4. Se a ferramenta responder apenas com `Anexe ...` pedindo um caderno ou o arquivo de passagem (regras `[0.4]` e `[0.5]` das regras comuns), confira o nome exato na lista de `anexos/` deste guia, anexe o arquivo pedido e digite `Continuar` de novo.",
    "5. Cada conjunto corresponde a um Documento definido pelas regras comuns, não a um caderno inteiro quando o caderno contém vários Documentos. Por exemplo, um caderno que reúne os Documentos 8 e 9 será usado em uma conversa para o Documento 8 e em outra conversa separada para o Documento 9, sempre conforme a primeira linha do arquivo de passagem. Depois da primeira conversa de montagem, cada conversa monta um só conjunto.",
    "6. Se a ferramenta parar no meio de um conjunto ou terminar a resposta pedindo continuação, digite `Continuar` para retomar do ponto indicado na linha de parada, sem refazer o que já foi escrito. Se a plataforma avisar limite de contexto no meio de um Documento, o próprio Anexo III prevê entrega das partes concluídas e retomada do item indicado na conversa seguinte — siga as instruções da ferramenta e guarde todos os arquivos.",
    "7. Ao fim de cada conversa, guarde o novo `.zip` entregue e o novo arquivo de passagem. Guarde **todos** os arquivos `.zip` e **todos** os arquivos de passagem em ordem; não apague versões anteriores.",
    "",
    "## Etapa 6 — Arquivos de passagem gerados pela IA, sempre fora dos ZIPs",
    "",
    "Os arquivos de passagem são produzidos pela ferramenta de IA ao longo da montagem e ficam fora dos arquivos ZIP (não entram em nenhum ZIP, não são documentos finais, não vão para a pasta pública de protocolo e não são protocolados). O kit inicial não contém arquivo de passagem pronto e não inventa passagem em JSON nem em outro formato.",
    "",
    "Contrato literal dos arquivos de passagem conforme as regras comuns (regras `[2.9.1]` a `[2.9.8]`):",
    "",
    "- Nomes e formato: arquivo de texto simples, sem formatação, chamado `arquivo_de_passagem_01.txt` na primeira conversa, `arquivo_de_passagem_02.txt` na segunda e assim por diante — `arquivo_de_passagem_XX.txt`, sempre com o número seguinte ao do arquivo recebido (versões refeitas de um conjunto podem receber `versao_2`, `versao_3` no fim do nome, mantendo o mesmo número). A passagem é sempre `.txt`, sem alternativa de formato. Se a ferramenta não puder gerar arquivo, as regras mandam escrever o conteúdo na resposta entre as linhas `INÍCIO DO ARQUIVO DE PASSAGEM` e `FIM DO ARQUIVO DE PASSAGEM` para você copiar e salvar manualmente num arquivo de texto com o nome correspondente.",
    "- Primeira linha: diz o próximo conjunto, o caderno a anexar e o item em que retomar. Formato oficial de exemplo (os números e nomes mudam conforme o seu caso): `Próximo conjunto: Documento 24, credenciamento de empresas. Caderno: caderno do Documento 24, arquivo anexo_III_caderno_documento_24.md. Retomar no item [D24.1].` Quando não houver próximo conjunto, a primeira linha é exatamente `Próximo conjunto: nenhum`.",
    "- As dez seções: logo depois da primeira linha, cada parte aparece sob o seu título exato em letras maiúsculas, nesta ordem:",
    "  1. `I. CONJUNTOS` — lista numerada de todos os conjuntos aplicáveis, na ordem da montagem, com Documento, caderno, arquivo e situação (concluído, próximo ou a montar).",
    "  2. `II. DECISÕES` — decisões estruturantes adotadas, em uma linha cada, com o Documento a que se aplicam.",
    "  3. `III. FICHA ÚNICA DE DADOS` — dados únicos da proposta (nome do programa, objeto, público, frentes, instrumentos, quantidades, valores, prazos, locais, unidades responsáveis e dotações).",
    "  4. `IV. QUADRO DE CONTRATAÇÕES` — uma linha por ação descrita por você.",
    "  5. `V. FONTES JÁ CONSULTADAS` — fontes de preço e legislação abertas, com endereço eletrônico, data de consulta, mês de referência e dado obtido.",
    "  6. `VI. LACUNAS` — dados que ficaram com espaço `______________` e se repetem em mais de um Documento, com a redação usada.",
    "  7. `VII. REMISSÕES ENTRE DOCUMENTOS` — número e nome completo de partes, anexos, cláusulas ou quadros já montados que outro Documento precisa citar.",
    "  8. `VIII. ACRÉSCIMOS AO ANEXO DE CRITÉRIOS DO DECRETO` — lista prevista nas regras ou a palavra `nenhum`.",
    "  9. `IX. TEXTO DA LEI` — texto integral do projeto de lei conferido, sem mensagem do Prefeito, exposição de motivos e estimativa de impacto.",
    "  10. `X. TEXTO DO DECRETO` — texto integral do decreto regulamentador conferido, da epígrafe ao último anexo de critérios.",
    "- O último arquivo de passagem tem primeira linha `Próximo conjunto: nenhum` e traz logo depois o título `MONTAGEM CONCLUÍDA`, com a lista de conferência de todos os arquivos `.zip` da montagem e o que há em cada um, a ordem de protocolo e os próximos passos. Ao recebê-lo e digitá-lo conforme pedido, confirme com a ferramenta se a montagem está concluída.",
    "",
    "## Refazer um conjunto ou corrigir a lei e o decreto depois da primeira conversa",
    "",
    "- Para refazer um conjunto já entregue: abra nova conversa, anexe os Anexos I e II preenchidos, o arquivo das regras comuns (`anexo_III_regras_comuns.md`), o arquivo de passagem que indica esse conjunto como o próximo e o caderno dele, e digite `Continuar`.",
    "- Para corrigir o projeto de lei ou o decreto depois que a primeira conversa de montagem já terminou: a lei e o decreto só mudam em nova montagem. Abra nova conversa, anexe os Anexos I e II preenchidos, `anexo_III_regras_comuns.md`, o caderno dos documentos obrigatórios (`anexo_III_caderno_documentos_01_a_05_e_07.md`) e a lei e o decreto com as suas correções, e digite `Iniciar`. Os conjuntos seguintes serão montados de novo a partir dessas versões, sem nova etapa de revisão de lei e decreto.",
    "",
    "## Requisitos da ferramenta de IA e limites deste pacote",
    "",
    "A portabilidade deste kit é entre provedores de IA capazes de cumprir os requisitos atuais dos próprios anexos, sem reduzi-los:",
    "",
    "- Leitura integral dos documentos anexados: Anexo I completo e Anexo II inteiro (887 perguntas, de 106 a 992) na etapa do Anexo II, e Anexos I e II, regras comuns, caderno do conjunto e arquivo de passagem na montagem.",
    "- Janela de contexto adequada: para o Anexo III, os documentos oficiais exigem expressamente janela de contexto de, pelo menos, um milhão de tokens. Este guia não promete suporte a modelos sem recursos necessários nem com janela menor que a exigida pelos anexos.",
    "- Consulta a fontes oficiais: a ferramenta deve abrir e conferir fontes oficiais de legislação e referências de valor e registrar endereço eletrônico, data de consulta e dado obtido.",
    "- Entrega única do Anexo II: o Anexo II completo em um arquivo Markdown (.md) e o relatório do preenchimento em outro arquivo Markdown (.md), só depois de concluir todas as seções aplicáveis, sem lotes e sem arquivo parcial final.",
    "- Geração e entrega de arquivos para download: arquivos `.md`, `.zip` e `.txt` nos momentos previstos pelos anexos.",
    "",
    "Este site não executa IA, não preenche o Anexo II na nuvem e não monta o Anexo III. Também não faz conversão automática de saídas parciais em documentos finais completos nem transforma texto solto da conversa em Markdown/ZIP pronto.",
    "",
    "Se uma ferramenta não produzir os arquivos exigidos ou parar de cumprir as instruções dos anexos, você tem dois caminhos previstos: usar uma ferramenta que tenha esses recursos e recomeçar/retomar conforme a etapa correspondente, ou preencher os documentos manualmente nos modelos oficiais (o Anexo II pode ser escrito por você diretamente nos campos `Resposta`; quando uma ferramenta só entrega texto na tela dentro das alternativas dos próprios anexos, copiar e colar nos arquivos Markdown corretos exige esse trabalho manual e revisão por você, não uma conversão automática do portal).",
    "",
    "Ao longo das conversas, a ferramenta deve preservar as suas decisões, marcar dados assumidos no relatório do preenchimento (nunca como notas dentro dos documentos finais), abrir e conferir fontes oficiais e registrar pontos de atenção. Ainda assim, confira tudo com revisão humana.",
    "",
    "## Privacidade, pasta pública e protocolo depois da montagem",
    "",
    "- Não inclua dados pessoais seus ou de terceiros nas respostas, nos anexos ou nas mensagens à IA. Suas respostas só saem deste computador para a ferramenta de IA que você escolher, no momento em que você anexa os arquivos.",
    "- Quando a montagem terminar (primeira linha `Próximo conjunto: nenhum` e `MONTAGEM CONCLUÍDA` no último arquivo de passagem), siga as etapas 7 a 9 de **Da ideia à lei, em nove etapas**, no início do próprio `anexo_I_preenchido.md`: reúna os Anexos I e II preenchidos e os documentos finais extraídos de todos os ZIPs numa pasta online aberta para leitura por qualquer pessoa, sem cadastro (os arquivos de passagem ficam de fora, pois não são protocolados); preencha o formulário oficial de protocolo no site do Programa com as respostas do Anexo I e cole o link dessa pasta na pergunta 998.",
    "- Contato nas perguntas 993 a 997 é opcional e só deve ser preenchido no formulário oficial se você quiser torná-lo público: tudo o que for escrito ali fica publicamente visível. Salve a última página de protocolo em PDF (Ctrl+P / imprimir, Salvar como PDF) e assine com sua conta gov.br conforme o passo a passo oficial do Anexo I e os endereços já indicados nos próprios documentos oficiais, colocando o PDF assinado na mesma pasta pública antes do envio. Este kit não cria nem substitui endereços oficiais municipais.",
    "",
    "Fazer o download deste pacote não apaga nem substitui o rascunho salvo neste navegador. Guarde também o `ideia.json` se quiser retomar a ideia no futuro.",
  ].join("\n");
}

function displayAnswer(value: unknown, fallback: string): string {
  return typeof value === "string" && value.trim().length > 0 ? value : fallback;
}

function appendLocationSummary(
  lines: string[],
  location: IdeaDraftV1["location"],
): void {
  const locationFields: Array<[string, string]> = [
    ["Descrição do local", location.text],
    ["Endereço", location.address],
    ["Bairro", location.neighborhood],
    ["Ponto de referência", location.reference],
    ["Matrícula ou inscrição informada", location.registration],
  ];
  for (const [label, value] of locationFields) {
    if (typeof value === "string" && value.trim()) {
      lines.push(`- ${label}: ${value}`);
    }
  }
  if (location.point) {
    lines.push(
      `- Coordenadas geográficas em WGS 84 (longitude, latitude): ${location.point[0]}, ${location.point[1]}`,
    );
  }
  if (location.propertyId !== null && location.propertyId !== undefined) {
    lines.push(`- Identificação do imóvel na base municipal: ${location.propertyId}`);
  }
  if (location.geometry && location.geometry.type !== "Point") {
    lines.push(`- Geometria municipal selecionada: ${location.geometry.type} (detalhes completos em \`local.geojson\`)`);
  }
  if (location.source) {
    lines.push(`- Fonte geográfica: ${LOCATION_SOURCE_LABEL[location.source] ?? location.source}`);
  }
  lines.push(
    `- Data de atualização da fonte geográfica: ${location.sourceUpdatedAt || "não informada"}`,
  );
}

function appendInstrumentSummary(
  lines: string[],
  execution: IdeaDraftV1["execution"],
  answers: Record<string, string>,
): void {
  const actionTags = Array.isArray(execution?.actionTags) ? execution.actionTags : [];
  const participantTags = Array.isArray(execution?.participantTags)
    ? execution.participantTags
    : [];
  lines.push(
    `- Tipos de ação marcados: ${actionTags.length > 0 ? actionTags.map((tag) => actionTagLabels[tag] ?? tag).join(", ") : "Nenhum marcado"}`,
    `- Participantes e perfis envolvidos: ${participantTags.length > 0 ? participantTags.map((tag) => participantTagLabels[tag] ?? tag).join(", ") : "Nenhum marcado"}`,
    `- Envolve construção ou reforma (obra): ${execution?.hasWorks === true ? "Sim" : "Não"}`,
    "",
  );

  const selectedIds = new Set(
    Array.isArray(execution?.selectedInstruments) ? execution.selectedInstruments : [],
  );
  const selectedRules = instrumentRules
    .filter((rule) => selectedIds.has(rule.instrumentId))
    .sort((a, b) => a.questionNumber - b.questionNumber);

  if (selectedRules.length === 0) {
    lines.push(
      "Nenhum instrumento confirmado neste rascunho. Instrumentos não confirmados ficam em branco no Anexo I.",
      "",
    );
  } else {
    lines.push(
      "Instrumentos confirmados (somente estes recebem resposta de instrumento no Anexo I; os demais ficam em branco):",
      "",
    );
    for (const rule of selectedRules) {
      const definition = instrumentCatalog.find(
        (item) => item.instrumentId === rule.instrumentId,
      );
      const title = definition?.title ?? `Instrumento da pergunta ${rule.questionNumber}`;
      const cadernoText = definition
        ? `${definition.cadernoLabel} (${definition.caderno})`
        : "caderno correspondente";
      lines.push(
        `### Pergunta ${rule.questionNumber} — ${title}`,
        "",
        displayAnswer(answers[String(rule.questionNumber)], "(Atividade ainda não descrita)"),
        "",
        `Caderno correspondente: ${cadernoText}.`,
        "",
      );
    }
  }

  lines.push(
    "### Pergunta 71 — Regra comum a todos os editais (opcional)",
    "",
    displayAnswer(answers["71"], "Não preenchida (opcional)."),
    "",
    "### Obras (perguntas 30 a 53)",
    "",
  );
}

function appendWorksSummary(
  lines: string[],
  execution: IdeaDraftV1["execution"],
  answers: Record<string, string>,
): void {
  if (execution?.hasWorks !== true) {
    lines.push(
      "A ideia foi marcada como sem obra; as perguntas 30 a 53 ficam em branco no Anexo I, mesmo que tenham texto antigo guardado no rascunho.",
    );
    return;
  }

  const answeredWorks: string[] = [];
  for (let number = 30; number <= 53; number += 1) {
    const value = answers[String(number)];
    if (typeof value === "string" && value.trim().length > 0) {
      answeredWorks.push(`- Pergunta ${number} (obra): ${value}`);
    }
  }
  if (answeredWorks.length > 0) {
    lines.push(...answeredWorks);
  } else {
    lines.push("Nenhuma das perguntas de 30 a 53 foi respondida ainda.");
  }
  lines.push(
    "",
    "As perguntas de 30 a 53 ainda sem resposta estão listadas em Pontos em aberto e ficam em branco no Anexo I.",
  );
}

function appendCommunicationSummary(
  lines: string[],
  communication: IdeaDraftV1["communication"],
): void {
  for (let number = 80; number <= 105; number += 1) {
    const prompt = QUESTION_PROMPT_BY_NUMBER.get(number) ?? `Pergunta ${number}`;
    const value = communication?.[`q${number}` as keyof CommunicationData];
    const isOptional = number >= 100;
    lines.push(
      `### Pergunta ${number} — ${prompt}`,
      "",
      displayAnswer(
        value,
        isOptional ? "Não preenchida (opcional)." : "(Ainda não respondida)",
      ),
      "",
    );
  }
}

function appendOpenQuestionsSummary(lines: string[], draft: IdeaDraftV1): void {
  const worksOpen = getOpenQuestions(draft);
  const otherOpen = (Array.isArray(draft.openQuestions) ? draft.openQuestions : []).filter(
    (item) => !(item.questionNumber >= 30 && item.questionNumber <= 53),
  );
  const mergedOpen = [...worksOpen, ...otherOpen];
  const seenOpen = new Set<string>();
  const uniqueOpen = mergedOpen.filter((item) => {
    const key = `${item.questionNumber}:${item.message}`;
    if (seenOpen.has(key)) return false;
    seenOpen.add(key);
    return true;
  });

  lines.push("## Pontos em aberto", "");
  if (uniqueOpen.length === 0) {
    lines.push("Nenhum ponto em aberto registrado neste rascunho.");
    return;
  }
  for (const item of uniqueOpen) {
    lines.push(`- Pergunta ${item.questionNumber}: ${item.message}`);
  }
}

export function buildConceptSummary(draft: IdeaDraftV1): string {
  const concept = draft.concept;
  const communication = draft.communication;
  const location = sanitizeLocationForStatus(draft.location);
  const execution = draft.execution;
  const answers = execution?.answers ?? {};
  const name = concept?.q72?.trim() || "Ideia sem título preenchido";

  const lines: string[] = [
    `# Conceituação da ideia — ${name}`,
    "",
    "Cópia de consulta para leitura humana, gerada localmente. Não substitui o Anexo I preenchido (`anexo_I_preenchido.md`), que é o documento oficial do kit, nem o Anexo II que será preenchido depois.",
    "",
    `- Esquema do rascunho: \`${draft.schemaVersion}\``,
    `- Identificador local do rascunho (\`proposalId\`, não é número de protocolo): \`${draft.proposalId}\``,
    `- Versão dos documentos de origem (\`sourceVersion\`): \`${draft.sourceVersion}\``,
    "",
    "## Ideia e público",
    "",
    "### Pergunta 72 — Nome da ideia",
    "",
    displayAnswer(concept?.q72, "(Ainda não respondida)"),
    "",
    "### Pergunta 73 — O problema, as pessoas afetadas e há quanto tempo acontece",
    "",
    displayAnswer(concept?.q73, "(Ainda não respondida)"),
    "",
    "### Pergunta 74 — Público e prioridade de atendimento",
    "",
    displayAnswer(concept?.q74, "(Ainda não respondida)"),
    "",
    "## Local",
    "",
    "### Pergunta 75 — Onde a ideia acontece",
    "",
    location.status === "unknown"
      ? displayAnswer(concept?.q75, "Ainda não sei o local")
      : displayAnswer(concept?.q75, "Local ainda não respondido."),
    "",
    `- Situação do local: ${location.status === "unknown" ? "Ainda não sei o local" : "Local informado"}`,
  ];

  appendLocationSummary(lines, location);

  lines.push(
    "",
    "## Solução e resultado",
    "",
    "### Pergunta 76 — Solução e funcionamento passo a passo",
    "",
    displayAnswer(concept?.q76, "(Ainda não respondida)"),
    "",
    "### Pergunta 77 — Mudança esperada e em quanto tempo (resultado esperado)",
    "",
    displayAnswer(concept?.q77, "(Ainda não respondida)"),
    "",
    "### Pergunta 78 — Benefício para a cidade",
    "",
    displayAnswer(concept?.q78, "(Ainda não respondida)"),
    "",
    "## Parceiros e apoio",
    "",
    "### Pergunta 79 — Pessoas e organizações que podem ajudar (parceiros)",
    "",
    displayAnswer(concept?.q79, "(Ainda não respondida)"),
    "",
    "## Instrumentos e execução",
    "",
  );

  appendInstrumentSummary(lines, execution, answers);

  appendWorksSummary(lines, execution, answers);

  lines.push(
    "",
    "## Como contar à cidade (divulgação e jornada do site do programa proposto)",
    "",
  );

  appendCommunicationSummary(lines, communication);

  appendOpenQuestionsSummary(lines, draft);

  return `${lines.join("\n")}\n`;
}
