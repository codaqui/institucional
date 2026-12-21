import { createHash } from "node:crypto";
import PizZip from "pizzip";
import { XMLBuilder, XMLParser, XMLValidator } from "fast-xml-parser";

export const OSM_MAP_URL = "https://codaqui.dev/escritores-do-futuro/mapa/";
export const ANEXO_I_FILENAME = "02_anexo_I_rascunho_da_ideia.docx";
export const ANEXO_II_FILENAME = "03_anexo_II_procedimentos_e_exigencias_legais.docx";
export const REGRAS_COMUNS_FILENAME = "anexo_III_regras_comuns.docx";
export const MANDATORY_ANEXO_III_FILES = [
  REGRAS_COMUNS_FILENAME,
  "anexo_III_caderno_documentos_01_a_05_e_07.docx",
  "anexo_III_caderno_documento_06.docx",
];

const MY_MAPS_URL_XML = "https://www.google.com/maps/d/edit?mid=1ycDIvc9fiY_VxfOiQMfms3F8NHsOvz4&amp;usp=sharing";
const MY_MAPS_URL_RAW = "https://www.google.com/maps/d/edit?mid=1ycDIvc9fiY_VxfOiQMfms3F8NHsOvz4&usp=sharing";
const TOTAL_QUESTIONS = 999;
const EXPECTED_INSTRUMENT_COUNT = 46;

const parser = new XMLParser({
  ignoreAttributes: false,
  preserveOrder: true,
  trimValues: false,
  parseTagValue: false,
});

const builder = new XMLBuilder({
  ignoreAttributes: false,
  preserveOrder: true,
  trimValues: false,
  format: false,
  suppressEmptyNode: true,
});

export function sha256Hex(buffer) {
  return createHash("sha256").update(buffer).digest("hex");
}

function toBuffer(source) {
  if (Buffer.isBuffer(source)) return source;
  if (source instanceof Uint8Array) return Buffer.from(source);
  throw new Error("DOCX inválido: a entrada deve ser um Buffer ou Uint8Array");
}

function tagName(node) {
  if (!node || typeof node !== "object") return undefined;
  return Object.keys(node).find((key) => key !== ":@" && key !== "#text");
}

function childElements(kids, tag) {
  if (!Array.isArray(kids)) return [];
  const out = [];
  for (const kid of kids) {
    if (!kid || typeof kid !== "object" || "#text" in kid) continue;
    if (tag) {
      if (Array.isArray(kid[tag])) out.push(kid);
    } else {
      const name = tagName(kid);
      if (name) out.push(kid);
    }
  }
  return out;
}

function textContent(nodeOrKids) {
  const kids = Array.isArray(nodeOrKids)
    ? nodeOrKids
    : nodeOrKids && tagName(nodeOrKids)
      ? nodeOrKids[tagName(nodeOrKids)]
      : [];
  if (!Array.isArray(kids)) return "";
  let out = "";
  for (const item of kids) {
    if (!item || typeof item !== "object") continue;
    if ("#text" in item) {
      out += String(item["#text"] ?? "");
      continue;
    }
    if (item["w:tab"]) {
      out += "\t";
      continue;
    }
    if (item["w:br"] || item["w:cr"]) {
      out += "\n";
      continue;
    }
    if (item["w:t"]) {
      out += textContent(item["w:t"]);
      continue;
    }
    const tag = tagName(item);
    if (!tag || tag.endsWith("Pr")) continue;
    out += textContent(item[tag]);
  }
  return out;
}

function assertValidXml(xml, label) {
  const result = XMLValidator.validate(xml);
  if (result !== true) {
    const detail = result && result.err ? result.err.msg : "XML malformado";
    throw new Error(`DOCX inválido em ${label}: ${detail}`);
  }
}

function loadDocx(source, label = "documento") {
  const buffer = toBuffer(source);
  if (buffer.length === 0) throw new Error(`DOCX inválido em ${label}: arquivo vazio`);
  let zip;
  try {
    zip = new PizZip(buffer);
  } catch (error) {
    throw new Error(`DOCX inválido em ${label}: ${error.message}`, { cause: error });
  }
  const docEntry = zip.file("word/document.xml");
  if (!docEntry) throw new Error(`DOCX inválido em ${label}: word/document.xml ausente`);
  const xml = docEntry.asText();
  assertValidXml(xml, label);

  let parsed;
  try {
    parsed = parser.parse(xml);
  } catch (error) {
    throw new Error(`DOCX inválido em ${label}: ${error.message}`, { cause: error });
  }
  const docNode = childElements(parsed, "w:document")[0];
  const bodyNode = docNode ? childElements(docNode["w:document"], "w:body")[0] : undefined;
  if (!bodyNode) throw new Error(`DOCX inválido em ${label}: corpo w:body ausente`);

  return { zip, docEntry, bodyNode, parsed };
}

function paragraphTextOfNode(pNode) {
  return textContent(pNode["w:p"]).replace(/\s+/g, " ").trim();
}

function extractBodyQuestions(bodyNode) {
  const kids = bodyNode["w:body"];
  const map = new Map();
  let currentStep = null;

  for (let i = 0; i < kids.length; i++) {
    const node = kids[i];
    if (!node || !Array.isArray(node["w:p"])) continue;
    const text = paragraphTextOfNode(node);
    if (!text) continue;

    const stepMatch = text.match(/^Passo\s+(\d+)\.\s/);
    if (stepMatch) currentStep = Number(stepMatch[1]);

    const qMatch = text.match(/^Pergunta\s+(\d+)\.\s*([\s\S]+)$/);
    if (!qMatch) continue;
    const number = Number(qMatch[1]);
    if (map.has(number)) {
      throw new Error(`Pergunta ${number} duplicada no corpo do Anexo I`);
    }

    const responseLines = [];
    for (let j = i + 1; j < kids.length; j++) {
      const next = kids[j];
      if (!next || !Array.isArray(next["w:p"])) break;
      const nextText = textContent(next["w:p"]).trim();
      if (!/^_{5,}$/.test(nextText)) break;
      responseLines.push({ bodyIndex: j });
    }

    map.set(number, {
      number,
      prompt: qMatch[2].trim(),
      text,
      step: currentStep,
      bodyIndex: i,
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
      if (questionMap.get(n).responseLines.length === 0) {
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

function cellText(tcNode) {
  return childElements(tcNode["w:tc"], "w:p")
    .map((p) => textContent(p["w:p"]))
    .join(" ")
    .replace(/\s+/g, " ")
    .trim();
}

function findInstrumentBlockMetadata(bodyKids, questionIndex, questionNumber) {
  let title = "";
  let purpose = "";
  let participants = "";
  let anexoIIRef = "";

  for (let j = questionIndex - 1; j >= 0; j--) {
    const node = bodyKids[j];
    if (!node || !Array.isArray(node["w:p"])) continue;
    const text = paragraphTextOfNode(node);
    if (!text) continue;
    if (/^Pergunta\s+\d+\./.test(text)) break;

    if (!anexoIIRef && text.startsWith("Onde fica no Anexo II:")) {
      anexoIIRef = text.replace(/^Onde fica no Anexo II:\s*/, "").trim();
    }
    if (!purpose && text.startsWith("Para que serve:")) {
      purpose = text.replace(/^Para que serve:\s*/, "").trim();
    }
    if (!participants && text.startsWith("Quem pode participar:")) {
      participants = text.replace(/^Quem pode participar:\s*/, "").trim();
    }
    if (!title) {
      const headingMatch = text.match(/^(.*?)\s*\(pergunta\s+(\d+)\)\s*$/);
      if (headingMatch && Number(headingMatch[2]) === questionNumber) {
        title = headingMatch[1].trim();
      }
    }
  }

  return { title, purpose, participants, anexoIIRef };
}

function extractInstruments(bodyNode, questionMap) {
  const bodyKids = bodyNode["w:body"];
  const tables = childElements(bodyKids, "w:tbl");
  let targetTable = null;

  for (const tableNode of tables) {
    const rows = childElements(tableNode["w:tbl"], "w:tr");
    const firstRowCells = rows[0] ? childElements(rows[0]["w:tr"], "w:tc").map(cellText) : [];
    if (firstRowCells.some((cell) => cell.includes("Baixe este caderno"))) {
      targetTable = tableNode;
      break;
    }
  }

  if (!targetTable) {
    throw new Error("Tabela de cadernos ('Baixe este caderno') não encontrada no Anexo I");
  }

  const trNodes = childElements(targetTable["w:tbl"], "w:tr");
  const dataRows = [];
  for (const tr of trNodes) {
    const cells = childElements(tr["w:tr"], "w:tc").map(cellText);
    if (cells.length === 3 && /^Pergunta\s+\d+\./.test(cells[0])) dataRows.push(cells);
  }

  if (dataRows.length !== EXPECTED_INSTRUMENT_COUNT) {
    throw new Error(
      `Esperado ${EXPECTED_INSTRUMENT_COUNT} instrumentos na tabela de cadernos, encontrado(s) ${dataRows.length}`,
    );
  }

  const instruments = [];
  const seenQuestions = new Set();

  for (const cells of dataRows) {
    const questionNumber = Number(cells[0].match(/^Pergunta\s+(\d+)\./)[1]);
    if (seenQuestions.has(questionNumber)) {
      throw new Error(`Instrumento duplicado para a pergunta ${questionNumber}`);
    }
    seenQuestions.add(questionNumber);

    const q = questionMap.get(questionNumber);
    if (!q || questionNumber < 1 || questionNumber > 105) {
      throw new Error(`Pergunta ${questionNumber} do instrumento fora do intervalo do Passo 1`);
    }

    const title = cells[0].replace(/^Pergunta\s+\d+\.\s*/, "").trim();
    const cadernoMatch = cells[2].match(/\(([^()]+\.docx)\)/);
    const caderno = cadernoMatch ? cadernoMatch[1] : "";
    if (!/^anexo_III_caderno[a-z0-9_]*\.docx$/.test(caderno)) {
      throw new Error(`Caderno inválido na linha da pergunta ${questionNumber}: ${cells[2]}`);
    }

    const meta = findInstrumentBlockMetadata(bodyKids, q.bodyIndex, questionNumber);
    if (!title || !meta.title || meta.title !== title || !meta.purpose || !meta.participants || !meta.anexoIIRef) {
      throw new Error(`Bloco de descrição incompleto ou divergente para o instrumento da pergunta ${questionNumber}`);
    }

    const documentNumberMatch = cells[1].match(/(\d+)/);
    instruments.push({
      id: `q${questionNumber}`,
      questionNumber,
      title,
      prompt: q.prompt,
      caderno,
      cadernoLabel: cells[2].replace(/\s*\([^()]+\.docx\)\s*$/, "").trim(),
      document: cells[1],
      documentNumber: documentNumberMatch ? Number(documentNumberMatch[1]) : null,
      purpose: meta.purpose,
      participants: meta.participants,
      anexoIIRef: meta.anexoIIRef,
    });
  }

  const ids = new Set(instruments.map((item) => item.id));
  if (ids.size !== EXPECTED_INSTRUMENT_COUNT) {
    throw new Error("IDs de instrumentos duplicados no Anexo I");
  }

  return instruments;
}

export function compileAnexoITemplate(source) {
  const { zip, docEntry, bodyNode, parsed } = loadDocx(source, ANEXO_I_FILENAME);
  const bodyKids = bodyNode["w:body"];
  const questionMap = extractBodyQuestions(bodyNode);
  assertAnexoIQuestions(questionMap);

  for (let n = 1; n <= 105; n++) {
    const q = questionMap.get(n);
    const targetNode = bodyKids[q.responseLines[0].bodyIndex];
    const pKids = targetNode["w:p"];
    const pPrList = childElements(pKids, "w:pPr");
    const firstRun = childElements(pKids, "w:r")[0];
    const rPrNode = firstRun ? childElements(firstRun["w:r"], "w:rPr")[0] : null;

    const runChildren = [];
    if (rPrNode) runChildren.push({ "w:rPr": rPrNode["w:rPr"] });
    runChildren.push({ "w:t": [{ "#text": `[[q${n}]]` }] });

    targetNode["w:p"] = [...pPrList, { "w:r": runChildren }];
  }

  const outXml = builder.build(parsed);
  const tags = outXml.match(/\[\[q\d+\]\]/g) || [];
  const uniqueTags = new Set(tags);
  if (tags.length !== 105 || uniqueTags.size !== 105 || outXml.includes("[[q993]]")) {
    throw new Error(`Compilação do Anexo I incompleta: ${uniqueTags.size} placeholders únicos em ${tags.length}`);
  }

  zip.file("word/document.xml", outXml, { date: docEntry.date });
  return zip.generate({ type: "nodebuffer", compression: "DEFLATE" });
}

export function buildAnexoIModel(source) {
  const { bodyNode } = loadDocx(source, ANEXO_I_FILENAME);
  const questionMap = extractBodyQuestions(bodyNode);
  assertAnexoIQuestions(questionMap, { requireResponseSpaces: true });
  const instruments = extractInstruments(bodyNode, questionMap);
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
        responseLines: q.responseLines.length,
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
    sourceSha256: sha256Hex(toBuffer(source)),
    questions,
    instruments,
  };
}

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

function escapeXmlText(value) {
  return value.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

function escapeRegExp(value) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function countOccurrences(haystack, needle) {
  return haystack.split(needle).length - 1;
}

function replaceSingleTextRun(xml, oldInner, newInner, label) {
  const escapedOld = escapeXmlText(oldInner);
  const pattern = new RegExp(`(<w:t\\b[^>]*>)${escapeRegExp(escapedOld)}(</w:t>)`, "g");
  const matches = xml.match(pattern) || [];
  if (matches.length !== 1) {
    throw new Error(
      `Patch de orientação de mapa inválido em ${label}: trecho literal esperado aparece ${matches.length} vezes`,
    );
  }
  return xml.replace(pattern, (_match, openTag, closeTag) =>
    `${openTag}${escapeXmlText(newInner)}${closeTag}`,
  );
}

function patchMapGuidanceText(docXml, label) {
  const matchingProfiles = MAP_GUIDANCE_PROFILES.filter(
    (profile) =>
      countOccurrences(docXml, profile.postOld) === 1 &&
      countOccurrences(docXml, profile.introOld) === 1 &&
      MAP_GUIDANCE_PROFILES.filter((other) => countOccurrences(docXml, other.postOld) > 0).length === 1,
  );
  if (matchingProfiles.length !== 1) {
    throw new Error(
      `Patch de orientação de mapa não encontrado ou ambíguo em ${label}: texto de orientação esperado ausente`,
    );
  }
  const profile = matchingProfiles[0];
  let next = replaceSingleTextRun(docXml, profile.introOld, profile.introNew, label);
  next = replaceSingleTextRun(next, profile.postOld, profile.postNew, label);

  const hyperlinkTextPattern = new RegExp(
    `(<w:t\\b[^>]*>)${escapeRegExp(MY_MAPS_URL_XML)}(</w:t>)`,
    "g",
  );
  const hyperlinkTextMatches = next.match(hyperlinkTextPattern) || [];
  if (hyperlinkTextMatches.length !== 1) {
    throw new Error(
      `Patch de mapa inválido em ${label}: texto do hyperlink do My Maps ausente ou duplicado`,
    );
  }
  next = next.replace(
    hyperlinkTextPattern,
    (_match, openTag, closeTag) => `${openTag}${OSM_MAP_URL}${closeTag}`,
  );
  return next;
}

export function createWebEdition(source, label = "documento") {
  const { zip, docEntry } = loadDocx(source, label);
  const relsEntry = zip.file("word/_rels/document.xml.rels");
  if (!relsEntry) {
    throw new Error(`DOCX inválido em ${label}: word/_rels/document.xml.rels ausente`);
  }

  let docXml = docEntry.asText();
  let relsXml = relsEntry.asText();
  assertValidXml(relsXml, `${label} (rels)`);

  const hasDocMap = docXml.includes(MY_MAPS_URL_XML) || docXml.includes(MY_MAPS_URL_RAW);
  const hasRelsMap = relsXml.includes(MY_MAPS_URL_XML) || relsXml.includes(MY_MAPS_URL_RAW);
  if (!hasDocMap || !hasRelsMap) {
    throw new Error(
      `Patch de mapa não encontrado em ${label}: link do My Maps ausente em word/document.xml ou word/_rels/document.xml.rels`,
    );
  }

  docXml = patchMapGuidanceText(docXml, label);
  docXml = docXml.split(MY_MAPS_URL_XML).join(OSM_MAP_URL).split(MY_MAPS_URL_RAW).join(OSM_MAP_URL);
  relsXml = relsXml.split(MY_MAPS_URL_XML).join(OSM_MAP_URL).split(MY_MAPS_URL_RAW).join(OSM_MAP_URL);

  if (/google\.com\/maps|mymaps/i.test(docXml) || /google\.com\/maps|mymaps/i.test(relsXml)) {
    throw new Error(`Patch de mapa incompleto em ${label}: restou URL de My Maps`);
  }
  if (
    docXml.includes("registrados em cartório, com a matrícula") ||
    docXml.includes("matrícula do imóvel") ||
    docXml.includes("Use-o para conferir a matrícula")
  ) {
    throw new Error(`Patch de mapa incompleto em ${label}: restou orientação antiga de mapa`);
  }

  assertValidXml(docXml, label);
  assertValidXml(relsXml, `${label} (rels)`);

  zip.file("word/document.xml", docXml, { date: docEntry.date });
  zip.file("word/_rels/document.xml.rels", relsXml, { date: relsEntry.date });
  return zip.generate({ type: "nodebuffer", compression: "DEFLATE" });
}
