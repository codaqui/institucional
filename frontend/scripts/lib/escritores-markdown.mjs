// Biblioteca permanente do fluxo Markdown do Escritores do Futuro.
// Substitui o antigo lib/escritores-docx.mjs: o sync apenas valida e copia
// os Markdowns canônicos; patches de mapa e adaptações normativas já vêm
// gravados nos arquivos-fonte (ver escritores-do-futuro/document-manifest.json).

import { createHash } from "node:crypto";

export const OSM_MAP_URL = "https://codaqui.dev/escritores-do-futuro/mapa/";

export const DECRETO_FILENAME = "01_decreto_programa_escritores_do_futuro.md";
export const ANEXO_I_FILENAME = "02_anexo_I_rascunho_da_ideia.md";
export const ANEXO_II_FILENAME = "03_anexo_II_procedimentos_e_exigencias_legais.md";
export const REGRAS_COMUNS_FILENAME = "anexo_III_regras_comuns.md";
export const MANDATORY_ANEXO_III_FILES = [
  REGRAS_COMUNS_FILENAME,
  "anexo_III_caderno_documentos_01_a_05_e_07.md",
  "anexo_III_caderno_documento_06.md",
];

export const CADERNO_NAME_RE = /^anexo_III_caderno[a-z0-9_]*\.md$/;
export const RELATIVE_ASSET_REF_RE = /\]\(\.\/([^)\s]+)\)/g;

const TOTAL_QUESTIONS = 999;
const EXPECTED_INSTRUMENT_COUNT = 46;

const QUESTION_LINE_RE = /^Pergunta\s+(\d+)\.\s*(\S.*)$/;
const STEP_LINE_RE = /^Passo\s+(\d+)\.\s/;
const RESPONSE_LINE_RE = /^_{5,}\s*$/;
const INSTRUMENT_ROW_RE = /^\|.*\|/;
const TITLE_HEADING_RE = /^(.*\S)\s*\(pergunta\s+(\d+)\)\s*$/;

export const MAP_GUIDANCE_INTRO_CONSULTE_OLD =
  "Antes de responder, consulte o mapa georreferenciado de todos os imóveis do Município registrados em cartório, com a matrícula, o uso atual e quem ocupa cada um, atualizado antes de cada ciclo: ";
export const MAP_GUIDANCE_INTRO_REGRAS_OLD =
  "Mapa georreferenciado de todos os imóveis do Município registrados em cartório, com a matrícula, o uso atual e quem ocupa cada um, atualizado antes de cada ciclo: ";
export const MAP_GUIDANCE_POST_ANEXO_I_OLD =
  "Use-o para escolher onde a sua ideia pode acontecer e para informar, na proposta, a matrícula do imóvel.";
export const MAP_GUIDANCE_POST_ANEXO_II_OLD =
  ". Ele ajuda a escolher onde a sua ideia pode acontecer e a informar, na proposta, a matrícula do imóvel.";
export const MAP_GUIDANCE_POST_REGRAS_OLD =
  ". Use-o para conferir a matrícula e a situação de qualquer imóvel público citado na proposta.";

export const MAP_GUIDANCE_INTRO_CONSULTE_NEW =
  "Antes de responder, consulte o mapa público no OpenStreetMap (mapa-base aberto) e, apenas quando publicados oficialmente nesta página, os dados cadastrais municipais de imóveis: ";
export const MAP_GUIDANCE_POST_ANEXO_I_NEW =
  "Use o mapa-base do OpenStreetMap para explorar o território e escolher onde a sua ideia pode acontecer. Dados municipais de matrícula, uso e ocupação só aparecem quando a base oficial estiver publicada; caso ainda não estejam, preencha manualmente endereço, bairro, ponto de referência ou coordenadas do local sem inventar matrícula.";
export const MAP_GUIDANCE_POST_ANEXO_II_NEW =
  ". Use o mapa para apoiar a escolha do local da ideia e, quando a base municipal oficial estiver publicada, para consultar dados cadastrais publicados. Enquanto a base municipal não estiver publicada, informe manualmente endereço, bairro, ponto de referência ou coordenadas; não preencha matrícula sem fonte oficial.";
export const MAP_GUIDANCE_INTRO_REGRAS_NEW =
  "Mapa público no OpenStreetMap (mapa-base aberto) e, apenas quando publicados oficialmente nesta página, dados cadastrais municipais de imóveis: ";
export const MAP_GUIDANCE_POST_REGRAS_NEW =
  ". Use-o para consultar contexto geográfico do OpenStreetMap e, somente quando a base municipal oficial estiver publicada, dados cadastrais de imóveis. Se a base ainda não estiver publicada, oriente preenchimento manual de endereço, bairro, referência ou coordenadas, sem presumir matrícula nem situação de cartório.";

export const MAP_GUIDANCE_PROFILES = [
  {
    introOld: MAP_GUIDANCE_INTRO_CONSULTE_OLD,
    introNew: MAP_GUIDANCE_INTRO_CONSULTE_NEW,
    postOld: MAP_GUIDANCE_POST_ANEXO_I_OLD,
    postNew: MAP_GUIDANCE_POST_ANEXO_I_NEW,
  },
  {
    introOld: MAP_GUIDANCE_INTRO_CONSULTE_OLD,
    introNew: MAP_GUIDANCE_INTRO_CONSULTE_NEW,
    postOld: MAP_GUIDANCE_POST_ANEXO_II_OLD,
    postNew: MAP_GUIDANCE_POST_ANEXO_II_NEW,
  },
  {
    introOld: MAP_GUIDANCE_INTRO_REGRAS_OLD,
    introNew: MAP_GUIDANCE_INTRO_REGRAS_NEW,
    postOld: MAP_GUIDANCE_POST_REGRAS_OLD,
    postNew: MAP_GUIDANCE_POST_REGRAS_NEW,
  },
];

export const MAP_GUIDANCE_LEGACY_SNIPPETS = [
  "registrados em cartório, com a matrícula",
  "matrícula do imóvel",
  "Use-o para conferir a matrícula",
];

export function sha256Hex(buffer) {
  return createHash("sha256").update(buffer).digest("hex");
}

function toMarkdownString(source) {
  if (typeof source !== "string") {
    throw new TypeError("Markdown inválido: a entrada deve ser uma string UTF-8 do documento canônico");
  }
  return source;
}

function unescapeEntities(text) {
  return text
    .replaceAll("&lt;", "<")
    .replaceAll("&gt;", ">")
    .replaceAll("&quot;", '"')
    .replaceAll("&#39;", "'")
    .replaceAll("&apos;", "'")
    .replaceAll("&amp;", "&");
}

/**
 * Converte uma linha Markdown canônica em texto plano equivalente ao que o
 * modelo antigo extraía do DOCX: remove marcadores de heading e ênfase,
 * desfaz escapes literais e entidades HTML, e colapsa espaços.
 */
export function markdownPlainText(line) {
  return unescapeEntities(
    line
      .replace(/^#{1,6}\s+/, "")
      .replaceAll("**", "")
      .replace(/\\([\\*|[\]])/g, "$1")
      .replace(/<br\s*\/?>/gi, " "),
  )
    .replace(/\s+/g, " ")
    .trim();
}

function splitTableRow(line) {
  const trimmed = line.trim().replace(/^\|/, "").replace(/\|\s*$/, "");
  return trimmed.split(/(?<!\\)\|/).map((cell) => markdownPlainText(cell));
}

function countResponseLines(lines, questionLineIndex) {
  let responseLines = 0;
  for (let index = questionLineIndex + 1; index < lines.length; index++) {
    const line = lines[index];
    if (line.trim() === "") continue;
    if (!RESPONSE_LINE_RE.test(line)) break;
    responseLines += 1;
  }
  return responseLines;
}

function extractBodyQuestions(lines) {
  const map = new Map();
  let currentStep = null;

  for (let i = 0; i < lines.length; i++) {
    const plain = markdownPlainText(lines[i]);
    if (!plain) continue;

    const stepMatch = plain.match(STEP_LINE_RE);
    if (stepMatch) currentStep = Number(stepMatch[1]);

    const qMatch = plain.match(QUESTION_LINE_RE);
    if (!qMatch) continue;
    const number = Number(qMatch[1]);
    if (map.has(number)) {
      throw new Error(`Pergunta ${number} duplicada no corpo do Anexo I`);
    }

    const responseLines = countResponseLines(lines, i);

    map.set(number, {
      number,
      prompt: qMatch[2].trim(),
      text: plain,
      step: currentStep,
      lineIndex: i,
      responseLines,
    });
  }

  return map;
}

function expectedAnexoIQuestionNumbers() {
  const numbers = [];
  for (let n = 1; n <= 105; n++) numbers.push(n);
  for (let n = 993; n <= 999; n++) numbers.push(n);
  return numbers;
}

function assertAnexoIQuestions(questionMap, { requireResponseSpaces = true } = {}) {
  for (const n of expectedAnexoIQuestionNumbers()) {
    if (!questionMap.has(n)) throw new Error(`Pergunta ${n} ausente no Anexo I`);
  }
  if (requireResponseSpaces) {
    for (let n = 1; n <= 105; n++) {
      if (questionMap.get(n).responseLines === 0) {
        throw new Error(`Espaço de resposta não encontrado para a pergunta ${n}`);
      }
    }
  }
}

function groupForQuestion(number, hasCaderno) {
  if (hasCaderno) return "instruments";
  if (number >= 30 && number <= 53) return "works";
  if (number === 71) return "common-rule";
  if (number >= 72 && number <= 79) return "concept";
  if (number >= 80 && number <= 99) return "communication";
  if (number >= 100 && number <= 105) return "journey";
  if (number >= 993 && number <= 997) return "contact";
  if (number >= 998 && number <= 999) return "protocol";
  return "anexo-ii";
}

function updateInstrumentBlockMetadata(metadata, plain, questionNumber) {
  if (!metadata.anexoIIRef && plain.startsWith("Onde fica no Anexo II:")) {
    metadata.anexoIIRef = plain.replace(/^Onde fica no Anexo II:\s*/, "").trim();
  }
  if (!metadata.purpose && plain.startsWith("Para que serve:")) {
    metadata.purpose = plain.replace(/^Para que serve:\s*/, "").trim();
  }
  if (!metadata.participants && plain.startsWith("Quem pode participar:")) {
    metadata.participants = plain.replace(/^Quem pode participar:\s*/, "").trim();
  }
  if (metadata.title) return metadata;
  const headingMatch = plain.match(TITLE_HEADING_RE);
  if (headingMatch && Number(headingMatch[2]) === questionNumber) {
    metadata.title = headingMatch[1].trim();
  }
  return metadata;
}

function findInstrumentBlockMetadata(lines, questionLineIndex, questionNumber) {
  let metadata = { title: "", purpose: "", participants: "", anexoIIRef: "" };

  for (let index = questionLineIndex - 1; index >= 0; index--) {
    const plain = markdownPlainText(lines[index]);
    if (!plain) continue;
    if (/^Pergunta\s+\d+\./.test(plain)) break;
    metadata = updateInstrumentBlockMetadata(metadata, plain, questionNumber);
  }

  return metadata;
}

function collectInstrumentDataRows(lines) {
  const dataRows = [];
  for (const line of lines) {
    if (!INSTRUMENT_ROW_RE.test(line)) continue;
    const cells = splitTableRow(line);
    if (cells.length === 3 && /^Pergunta\s+\d+\./.test(cells[0])) {
      dataRows.push(cells);
    }
  }
  if (dataRows.length !== EXPECTED_INSTRUMENT_COUNT) {
    throw new Error(
      `Esperado ${EXPECTED_INSTRUMENT_COUNT} instrumentos na tabela de cadernos, encontrado(s) ${dataRows.length}`,
    );
  }
  return dataRows;
}

function buildInstrumentFromRow(cells, lines, questionMap, seenQuestions) {
  const questionNumber = Number(cells[0].match(/^Pergunta\s+(\d+)\./)[1]);
  if (seenQuestions.has(questionNumber)) {
    throw new Error(`Instrumento duplicado para a pergunta ${questionNumber}`);
  }
  seenQuestions.add(questionNumber);

  const question = questionMap.get(questionNumber);
  if (!question || questionNumber < 1 || questionNumber > 105) {
    throw new Error(`Pergunta ${questionNumber} do instrumento fora do intervalo do Passo 1`);
  }

  const title = cells[0].replace(/^Pergunta\s+\d+\.\s*/, "").trim();
  const cadernoMatch = cells[2].match(/\(([^()]+\.md)\)/);
  const caderno = cadernoMatch ? cadernoMatch[1] : "";
  if (!CADERNO_NAME_RE.test(caderno)) {
    throw new Error(`Caderno inválido na linha da pergunta ${questionNumber}: ${cells[2]}`);
  }

  const meta = findInstrumentBlockMetadata(lines, question.lineIndex, questionNumber);
  if (!title || !meta.title || meta.title !== title || !meta.purpose || !meta.participants || !meta.anexoIIRef) {
    throw new Error(`Bloco de descrição incompleto ou divergente para o instrumento da pergunta ${questionNumber}`);
  }

  const documentNumberMatch = cells[1].match(/(\d+)/);
  return {
    id: `q${questionNumber}`,
    questionNumber,
    title,
    prompt: question.prompt,
    caderno,
    cadernoLabel: cells[2].replace(cadernoMatch[0], "").trim(),
    document: cells[1],
    documentNumber: documentNumberMatch ? Number(documentNumberMatch[1]) : null,
    purpose: meta.purpose,
    participants: meta.participants,
    anexoIIRef: meta.anexoIIRef,
  };
}

function extractInstruments(lines, questionMap) {
  const dataRows = collectInstrumentDataRows(lines);
  const seenQuestions = new Set();
  const instruments = dataRows.map((cells) =>
    buildInstrumentFromRow(cells, lines, questionMap, seenQuestions),
  );

  const ids = new Set(instruments.map((item) => item.id));
  if (ids.size !== EXPECTED_INSTRUMENT_COUNT) {
    throw new Error("IDs de instrumentos duplicados no Anexo I");
  }

  return instruments;
}

/**
 * Coleta as referências relativas de assets (`./assets/...` ou `./qr_...`) de um
 * Markdown canônico, na ordem em que aparecem e sem duplicatas.
 *
 * @param {string} markdown
 * @returns {string[]}
 */
export function collectRelativeAssetRefs(markdown) {
  const refs = [];
  const seen = new Set();
  for (const match of markdown.matchAll(RELATIVE_ASSET_REF_RE)) {
    const ref = `./${match[1]}`;
    if (seen.has(ref)) continue;
    seen.add(ref);
    refs.push(ref);
  }
  return refs;
}

/**
 * Compila o modelo do Anexo I a partir do Markdown canônico: substitui a
 * primeira linha de espaço de resposta de cada pergunta 1–105 pelo
 * delimitador `[[qN]]`, preservando todo o restante byte a byte.
 *
 * @param {string} source Markdown canônico do Anexo I.
 * @returns {string} Markdown do modelo com 105 placeholders.
 */
export function compileAnexoITemplate(source) {
  const text = toMarkdownString(source);
  const lines = text.split("\n");
  const questionMap = extractBodyQuestions(lines);
  assertAnexoIQuestions(questionMap);

  for (let n = 1; n <= 105; n++) {
    const question = questionMap.get(n);
    for (let j = question.lineIndex + 1; j < lines.length; j++) {
      if (lines[j].trim() === "") continue;
      if (RESPONSE_LINE_RE.test(lines[j])) {
        lines[j] = `[[q${n}]]`;
      }
      break;
    }
  }

  const template = lines.join("\n");
  const tags = template.match(/\[\[q\d+\]\]/g) || [];
  const uniqueTags = new Set(tags);
  if (tags.length !== 105 || uniqueTags.size !== 105 || template.includes("[[q993]]")) {
    throw new Error(`Compilação do Anexo I incompleta: ${uniqueTags.size} placeholders únicos em ${tags.length}`);
  }

  return template;
}

/**
 * Constrói o modelo estruturado do Anexo I a partir do Markdown canônico:
 * 999 perguntas no mapa (112 explícitas no Anexo I) e 46 instrumentos com
 * cadernos `.md`.
 *
 * @param {string} source Markdown canônico do Anexo I.
 */
export function buildAnexoIModel(source) {
  const text = toMarkdownString(source);
  const lines = text.split("\n");
  const questionMap = extractBodyQuestions(lines);
  assertAnexoIQuestions(questionMap, { requireResponseSpaces: true });
  const instruments = extractInstruments(lines, questionMap);
  const instrumentByQuestion = new Map(instruments.map((item) => [item.questionNumber, item]));

  const questions = {};
  for (let n = 1; n <= TOTAL_QUESTIONS; n++) {
    const q = questionMap.get(n);
    if (q) {
      const instrument = instrumentByQuestion.get(n);
      const caderno = instrument ? instrument.caderno : null;
      const required = (n >= 72 && n <= 79) || (n >= 80 && n <= 99);
      questions[n] = {
        number: n,
        prompt: q.prompt,
        text: q.text,
        annex: "anexo-i",
        inAnexoI: true,
        step: q.step,
        group: groupForQuestion(n, Boolean(caderno)),
        required,
        optional: !required,
        caderno,
        responseLines: q.responseLines,
      };
    } else {
      questions[n] = {
        number: n,
        prompt: "",
        text: "",
        annex: "anexo-ii",
        inAnexoI: false,
        step: null,
        group: "anexo-ii",
        required: null,
        optional: null,
        caderno: null,
        responseLines: null,
      };
    }
  }

  return {
    sourceFile: ANEXO_I_FILENAME,
    sourceSha256: sha256Hex(Buffer.from(text, "utf8")),
    questions,
    instruments,
  };
}
