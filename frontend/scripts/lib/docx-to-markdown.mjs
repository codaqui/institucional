// Conversor temporário DOCX -> Markdown para a migração do Escritores do Futuro.
// Usado uma única vez pelo runner de migração; não faz parte do fluxo permanente.
// Ver docs/superpowers/specs/2026-12-18-escritores-do-futuro-markdown-design.md.

import { createHash } from "node:crypto";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join, relative, resolve } from "node:path";
import PizZip from "pizzip";
import { XMLParser } from "fast-xml-parser";

import { MAP_GUIDANCE_PROFILES, OSM_MAP_URL } from "./escritores-markdown.mjs";

export { MAP_GUIDANCE_PROFILES, OSM_MAP_URL };

export const DECRETO_FILENAME = "01_decreto_programa_escritores_do_futuro.docx";

const MY_MAPS_URL_RAW =
  "https://www.google.com/maps/d/edit?mid=1ycDIvc9fiY_VxfOiQMfms3F8NHsOvz4&usp=sharing";
const PAGE_BREAK = " PAGE_BREAK ";

const NOVA_PAGINA_RE = /(\b[Ee]m) nova página/g;
const DOCX_EXTENSION_RE = /\.docx\b/gi;
const DOCX_WORD_RE = /\bdocx\b/gi;

// Tabela literal de adaptações normativas (old -> new). A revisão humana deve
// autorizar esta tabela antes da remoção dos DOCX originais.
export const SENTENCE_ADAPTATIONS = [
  {
    id: "anexo-i-formatacao-markdown",
    description: "Regra de apresentação física (ABNT/fonte/margens) do Anexo I passa a exigir estrutura Markdown.",
    old: "formate o texto segundo as normas da ABNT: fonte Arial, corpo 12, espaçamento de 1,5 entre linhas, margens de 3 centímetros à esquerda e no alto e de 2 centímetros à direita e embaixo, títulos em negrito.",
    new: "use estrutura Markdown consistente, com headings para títulos e seções, listas para enumerações e tabelas Markdown para quadros, sem exigência de fonte, corpo, espaçamento, margens ou negrito.",
  },
  {
    id: "regras-136-formatacao",
    description: "Regra [1.3.6]: página A4/fonte/margens/cabeçalho/rodapé deixam de ser exigidos; estrutura Markdown passa a ser o requisito.",
    old: "Formatação: página A4, fonte Arial, corpo 12, com as margens, o espaçamento, o cabeçalho, os títulos e o rodapé do grupo Modelo dos demais documentos finais do Município, regras [1.6.1] a [1.6.13], páginas numeradas e sem notas de rodapé.",
    new: "Formatação: estrutura Markdown, com headings para títulos e seções, listas consistentes e tabelas Markdown, sem exigência de página A4, fonte, corpo, margens, espaçamento, cabeçalho, rodapé, numeração de páginas ou notas de rodapé.",
  },
  {
    id: "regras-136-tabelas",
    description: "Regra [1.3.6]: tabelas dentro do arquivo, sem Arial 10 nem orientação de página.",
    old: "As tabelas ficam sempre dentro do arquivo docx, em tabela, em Arial corpo 10, com a página em orientação paisagem quando preciso.",
    new: "As tabelas ficam sempre dentro do arquivo docx, em tabela Markdown.",
  },
  {
    id: "regras-1512-anexo-heading",
    description: "Regra [1.5.12]: anexo começa com heading próprio em vez de nova página/negrito/corpo.",
    old: "Cada anexo começa em nova página, com a palavra ANEXO e o número em algarismos romanos, centralizados, em negrito e corpo 13, e, no parágrafo seguinte, o título do anexo em letras maiúsculas, centralizado, em negrito e corpo 13.",
    new: "Cada anexo começa com heading próprio, com a palavra ANEXO e o número em algarismos romanos seguidos do título do anexo em letras maiúsculas.",
  },
  {
    id: "regras-1512-numeracao",
    description: "Regra [1.5.12]: mantém a numeração decimal e remove espaçamento/margens.",
    old: "O texto do anexo usa espaçamento de 1,5 entre linhas, sem espaço entre parágrafos, e numeração decimal com ponto final, como 1., 1.1., 1.1.1. e 1.1.1.1., com o número em negrito na margem esquerda e o texto a 1,5 centímetro da margem.",
    new: "O texto do anexo usa numeração decimal com ponto final, como 1., 1.1., 1.1.1. e 1.1.1.1.",
  },
  {
    id: "regras-1512-titulos",
    description: "Regra [1.5.12]: títulos em maiúsculas, sem exigência de negrito.",
    old: "Os títulos do primeiro nível vêm em letras maiúsculas e em negrito.",
    new: "Os títulos do primeiro nível vêm em letras maiúsculas.",
  },
  {
    id: "regras-1512-incisos",
    description: "Regra [1.5.12]: incisos e alíneas como itens de lista, sem medidas de margem.",
    old: "Incisos e alíneas dentro do anexo começam a 1,6 centímetro da margem, sem negrito, com o texto do inciso a 2,6 centímetros.",
    new: "Incisos e alíneas dentro do anexo vêm como itens de lista.",
  },
  {
    id: "regras-1512-quadros",
    description: "Regra [1.5.12]: quadros como tabela Markdown, sem Arial corpo 10.",
    old: "Os quadros dos anexos, como o quadro dos resultados esperados das contratações, usam Arial corpo 10.",
    new: "Os quadros dos anexos, como o quadro dos resultados esperados das contratações, usam tabela Markdown.",
  },
  {
    id: "regras-291-passagem-sem-docx",
    description: "Regra [2.9.1]: remove a alternativa DOCX do arquivo de passagem; só resta TXT ou texto entre marcadores.",
    old: "Se você não puder gerar arquivo de texto, entregue-o em docx, com o mesmo nome; se não puder gerar arquivo nenhum, escreva o texto na resposta",
    new: "Se você não puder gerar arquivo nenhum, escreva o texto na resposta",
  },
];

export const ADAPTATION_TABLE = [
  ...SENTENCE_ADAPTATIONS.map((rule) => ({
    id: rule.id,
    description: rule.description,
    old: rule.old,
    new: rule.new,
  })),
  {
    id: "osm-map-guidance",
    description:
      "Orientação de mapa My Maps -> OpenStreetMap (três perfis literais) e URL do link para https://codaqui.dev/escritores-do-futuro/mapa/. Não se aplica ao decreto, que preserva o endereço original.",
    old: MY_MAPS_URL_RAW,
    new: OSM_MAP_URL,
  },
  {
    id: "nova-pagina-secao",
    description: "Instrução física 'em nova página' vira seção explícita separada por heading e ---.",
    old: "em nova página",
    new: "em seção própria, separada por heading e ---",
  },
  {
    id: "docx-extension-to-md",
    description: "Referências a arquivos .docx passam a apontar para o mesmo nome com extensão .md.",
    old: "*.docx",
    new: "*.md",
  },
  {
    id: "docx-word-to-markdown",
    description: "Referências à palavra docx como formato passam a dizer Markdown.",
    old: "docx",
    new: "Markdown",
  },
];

// Detector de cobertura parcial: regras normativas [1.5.x]/[1.6.x] do Anexo III
// (regras comuns) que ainda retêm marcadores de apresentação física. A tabela
// literal de adaptações não as cobre; a revisão humana precisa autorizar e
// completar a adaptação antes da remoção dos DOCX originais.
export const PHYSICAL_PRESENTATION_RULE_RE =
  /A4|margem|fonte|Arial|corpo|negrito|centraliz|cabeçalho|rodap[eé]|p[aá]gina|recuo|espa[çc]amento|paisagem|retrato|\bpg\./i;

export function detectPendingPhysicalPresentationRules(markdown) {
  const pending = new Set();
  for (const block of markdown.split(/\n\n+/)) {
    const match = block.match(/^\*{0,3}\[(1\.[56]\.\d+)\]\*{0,3}/);
    if (match && PHYSICAL_PRESENTATION_RULE_RE.test(block)) {
      pending.add(`[${match[1]}]`);
    }
  }
  return [...pending].sort((a, b) => a.localeCompare(b, "pt-BR", { numeric: true }));
}

const parser = new XMLParser({
  ignoreAttributes: false,
  preserveOrder: true,
  trimValues: false,
  parseTagValue: false,
});

function sha256Hex(buffer) {
  return createHash("sha256").update(buffer).digest("hex");
}

function attrOf(node, attr) {
  if (!node || typeof node !== "object" || Array.isArray(node)) return undefined;
  return node[":@"]?.[`@_${attr}`];
}

function childElements(kids, tag) {
  if (!Array.isArray(kids)) return [];
  const out = [];
  for (const kid of kids) {
    if (!kid || typeof kid !== "object" || "#text" in kid) continue;
    if (tag) {
      if (Array.isArray(kid[tag])) out.push(kid);
    } else {
      const name = Object.keys(kid).find((key) => key !== ":@" && key !== "#text");
      if (name) out.push(kid);
    }
  }
  return out;
}

function tagOf(node) {
  if (!node || typeof node !== "object" || Array.isArray(node)) return undefined;
  return Object.keys(node).find((key) => key !== ":@" && key !== "#text");
}

function firstChild(node, tag) {
  if (!node) return undefined;
  const kids = Array.isArray(node) ? node : node[tagOf(node)];
  return childElements(kids, tag)[0];
}

function textContent(nodeOrKids) {
  const kids = Array.isArray(nodeOrKids)
    ? nodeOrKids
    : nodeOrKids && tagOf(nodeOrKids)
      ? nodeOrKids[tagOf(nodeOrKids)]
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
      out += " ";
      continue;
    }
    if (item["w:br"] || item["w:cr"]) {
      out += "\n";
      continue;
    }
    const tag = tagOf(item);
    if (!tag || tag.endsWith("Pr")) continue;
    out += textContent(item[tag]);
  }
  return out;
}

function escapeText(value) {
  return value.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

function escapeMarkdownText(value) {
  return escapeText(value).replace(/\*/g, "\\*");
}

function escapeAlt(value) {
  return value.replace(/[[\]()]/g, "").trim();
}

const ASTERISK_STASH = "\u0000";

function stashEscapedAsterisks(value) {
  return value.replace(/\\\*/g, ASTERISK_STASH);
}

function restoreEscapedAsterisks(value) {
  return value.split(ASTERISK_STASH).join("*");
}

// ---------------------------------------------------------------------------
// Adaptações literais de texto
// ---------------------------------------------------------------------------

function escapeRegExp(value) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function literalRule(id, oldValue, newValue) {
  return {
    id,
    find: new RegExp(escapeRegExp(oldValue), "g"),
    replace: newValue,
    displayOld: oldValue,
    displayNew: newValue,
  };
}

function buildRules(context) {
  const rules = SENTENCE_ADAPTATIONS.map((rule) => literalRule(rule.id, rule.old, rule.new));
  if (context.decree) return rules;
  if (context.profile) {
    rules.push(literalRule("osm-map-guidance", context.profile.introOld, context.profile.introNew));
    rules.push(literalRule("osm-map-guidance", context.profile.postOld, context.profile.postNew));
  }
  rules.push(literalRule("osm-map-guidance", MY_MAPS_URL_RAW, OSM_MAP_URL));
  rules.push({
    id: "nova-pagina-secao",
    find: NOVA_PAGINA_RE,
    replace: (match) => `${match[1]} seção própria, separada por heading e ---`,
    displayOld: "em nova página",
    displayNew: "em seção própria, separada por heading e ---",
  });
  rules.push({
    id: "docx-extension-to-md",
    find: DOCX_EXTENSION_RE,
    replace: ".md",
    displayOld: "*.docx",
    displayNew: "*.md",
  });
  rules.push({
    id: "docx-word-to-markdown",
    find: DOCX_WORD_RE,
    replace: "Markdown",
    displayOld: "docx",
    displayNew: "Markdown",
  });
  return rules;
}

function joinedLength(parts) {
  return parts.reduce((acc, part) => acc + part.text.length, 0);
}

function replaceRange(parts, start, end, replacement) {
  const out = [];
  let pos = 0;
  let inserted = false;
  for (const part of parts) {
    const pStart = pos;
    const pEnd = pos + part.text.length;
    pos = pEnd;
    if (pEnd < start || pStart > end || pStart === end) {
      out.push(part);
      continue;
    }
    const oStart = Math.max(pStart, start);
    const oEnd = Math.min(pEnd, end);
    if (pStart < oStart) out.push({ ...part, text: part.text.slice(0, oStart - pStart) });
    if (!inserted && oStart === start && oEnd > oStart) {
      out.push({ text: replacement, seg: part.seg });
      inserted = true;
    }
    if (oEnd < pEnd) out.push({ ...part, text: part.text.slice(oEnd - pStart) });
  }
  return out;
}

function applyParts(parts, rules) {
  const applied = [];
  for (const rule of rules) {
    const joined = parts.map((p) => p.text).join("");
    const matches = [...joined.matchAll(rule.find)];
    if (matches.length === 0) continue;
    for (let k = matches.length - 1; k >= 0; k--) {
      const match = matches[k];
      const replacement =
        typeof rule.replace === "function" ? rule.replace(match) : rule.replace;
      parts = replaceRange(parts, match.index, match.index + match[0].length, replacement);
    }
    const record = applied.find((entry) => entry.rule === rule.id);
    if (record) {
      record.occurrences += matches.length;
    } else {
      applied.push({ rule: rule.id, old: rule.displayOld, new: rule.displayNew, occurrences: matches.length });
    }
  }
  return { parts, applied };
}

// Aplica as adaptações literais aos segmentos (texto e links), no lugar.
// Imagens são ignoradas (sem texto). Retorna o texto adaptado em conjunto.
function adaptSegmentsInPlace(segments, context) {
  const parts = segments
    .map((seg, idx) => ({ text: seg.text, seg: idx }))
    .filter((part) => segments[part.seg].kind !== "image");
  const { parts: adaptedParts, applied } = applyParts(parts, context.rules);

  const bySegment = new Map();
  for (const part of adaptedParts) {
    const list = bySegment.get(part.seg) ?? [];
    list.push(part.text);
    bySegment.set(part.seg, list);
  }
  for (const [idx, texts] of bySegment) {
    segments[idx].text = texts.join("");
  }
  if (!context.decree) {
    let urlSwaps = 0;
    for (const seg of segments) {
      if (seg.kind === "link" && seg.url && seg.url.includes(MY_MAPS_URL_RAW)) {
        seg.url = seg.url.split(MY_MAPS_URL_RAW).join(OSM_MAP_URL);
        urlSwaps++;
      }
    }
    if (urlSwaps > 0) {
      const record = applied.find((entry) => entry.rule === "osm-map-guidance");
      if (record) record.occurrences += urlSwaps;
      else
        applied.push({
          rule: "osm-map-guidance",
          old: MY_MAPS_URL_RAW,
          new: OSM_MAP_URL,
          occurrences: urlSwaps,
        });
    }
  }
  return { text: segments.filter((s) => s.kind !== "image").map((s) => s.text).join(""), applied };
}

function selectMapProfile(rawCorpusText) {
  const candidates = MAP_GUIDANCE_PROFILES.filter(
    (profile) => rawCorpusText.includes(profile.introOld) && rawCorpusText.includes(profile.postOld),
  );
  if (candidates.length === 0) return null;
  if (candidates.length > 1) {
    throw new Error("Orientação de mapa ambígua: mais de um perfil literal encontrado");
  }
  return candidates[0];
}

// ---------------------------------------------------------------------------
// Segmentos inline
// ---------------------------------------------------------------------------

function isTruthyOn(node) {
  const val = attrOf(node, "w:val");
  return val !== "false" && val !== "0";
}

function parseRunFormatting(rPrKids) {
  const bNode = rPrKids.find((n) => n["w:b"]);
  const iNode = rPrKids.find((n) => n["w:i"]);
  return {
    bold: bNode ? isTruthyOn(bNode) : false,
    italic: iNode ? isTruthyOn(iNode) : false,
  };
}

function loadRels(zip) {
  const rels = new Map();
  const entry = zip.file("word/_rels/document.xml.rels");
  if (!entry) return rels;
  const parsed = parser.parse(entry.asText());
  const root = parsed.find((n) => n.Relationships);
  for (const rel of root?.Relationships ?? []) {
    const id = attrOf(rel, "Id");
    const target = attrOf(rel, "Target");
    const type = attrOf(rel, "Type") ?? "";
    if (id && target) rels.set(id, { target, isHyperlink: type.endsWith("/hyperlink") });
  }
  return rels;
}

function findDrawingInfo(runKids) {
  const drawing = runKids.find((n) => n["w:drawing"]);
  if (!drawing) return null;
  const container = drawing["w:drawing"];
  const inline = firstChild(container, "wp:inline") ?? firstChild(container, "wp:anchor");
  if (!inline) return null;
  const inner = inline[tagOf(inline)];
  const docPr = childElements(inner, "wp:docPr")[0];
  let embedId = null;
  const walk = (kids) => {
    for (const item of Array.isArray(kids) ? kids : []) {
      if (!item || typeof item !== "object") continue;
      if (item["a:blip"]) {
        embedId = attrOf(item, "r:embed") ?? embedId;
        continue;
      }
      const tag = tagOf(item);
      if (tag && embedId === null) walk(item[tag]);
    }
  };
  walk(inner);
  if (!embedId) return null;
  return {
    embedId,
    name: attrOf(docPr, "name") ?? "",
    descr: attrOf(docPr, "descr") ?? "",
  };
}

function collectRunText(runKids) {
  let value = "";
  for (const item of runKids) {
    if (!item || typeof item !== "object") continue;
    if (item["w:t"]) {
      value += textContent(item["w:t"]);
      continue;
    }
    if (item["w:tab"]) {
      value += " ";
      continue;
    }
    if (item["w:br"] || item["w:cr"]) {
      value += attrOf(item, "w:type") === "page" ? PAGE_BREAK : "\n";
    }
  }
  return value;
}

/**
 * @param {Array} runNodes nós w:r (ou w:hyperlink no modo de extração de texto).
 * @param {Map} rels
 * @param {string | null} linkUrlOverride quando definido, todo texto vira segmento de link.
 */
function buildSegmentsFromRuns(runNodes, rels, linkUrlOverride = null) {
  const segments = [];
  for (const run of runNodes) {
    const runKids = run["w:r"] ?? run["w:hyperlink"] ?? [];
    const rPrKids = runKids.find((n) => n["w:rPr"])?.["w:rPr"] ?? [];
    const { bold, italic } = parseRunFormatting(rPrKids);

    if (linkUrlOverride) {
      const value = collectRunText(runKids);
      if (value) segments.push({ kind: "link", text: value, bold, italic, url: linkUrlOverride });
      continue;
    }

    const drawing = findDrawingInfo(runKids);
    if (drawing?.embedId) {
      segments.push({
        kind: "image",
        text: "",
        bold: false,
        italic: false,
        embedId: drawing.embedId,
        imageName: drawing.name,
        imageDescr: drawing.descr,
      });
      continue;
    }

    const value = collectRunText(runKids);
    if (value) segments.push({ kind: "text", text: value, bold, italic });
  }
  return segments;
}

function collectParagraphSegments(pKids, rels) {
  const segments = [];
  for (const node of pKids) {
    if (node["w:hyperlink"]) {
      const linkKids = node["w:hyperlink"];
      const relId = attrOf(node, "r:id");
      const rel = relId ? rels.get(relId) : null;
      const url = rel?.isHyperlink ? rel.target : null;
      const nested = childElements(linkKids, "w:r");
      segments.push(...buildSegmentsFromRuns(nested, rels, url));
      continue;
    }
    if (node["w:r"]) {
      segments.push(...buildSegmentsFromRuns([node], rels, null));
    }
  }
  return segments;
}

function paragraphRawText(segments) {
  return segments
    .filter((seg) => seg.kind !== "image")
    .map((seg) => (seg.text === PAGE_BREAK ? "\n" : seg.text))
    .join("");
}

function splitSegmentsAtPageBreaks(segments) {
  const chunks = [[]];
  for (const seg of segments) {
    if (seg.text === PAGE_BREAK && !seg.bold && !seg.italic) {
      chunks.push([]);
      continue;
    }
    chunks[chunks.length - 1].push(seg);
  }
  return chunks;
}

// ---------------------------------------------------------------------------
// Blocos
// ---------------------------------------------------------------------------

function buildParagraphBlocks(pNode, rels, docContext) {
  const pKids = pNode["w:p"];
  const pPrKids = pKids.find((n) => n["w:pPr"])?.["w:pPr"] ?? [];
  const outlineNode = pPrKids.find((n) => n["w:outlineLvl"]);
  const jcNode = pPrKids.find((n) => n["w:jc"]);
  const centered = attrOf(jcNode, "w:val") === "center";

  const segments = collectParagraphSegments(pKids, rels);
  const chunks = splitSegmentsAtPageBreaks(segments);
  const blocks = [];
  chunks.forEach((chunk, index) => {
    if (index > 0) blocks.push({ kind: "separator" });
    const { text, applied } = adaptSegmentsInPlace(chunk, docContext);
    for (const entry of applied) docContext.recordAdaptation(entry);

    const textSegments = chunk.filter((seg) => seg.kind !== "image");
    const hasText = text.replace(/\s+/g, "").length > 0;
    const hasImage = chunk.some((seg) => seg.kind === "image");

    let headingLevel = null;
    if (hasText) {
      if (outlineNode) {
        headingLevel = Math.min(6, Number(attrOf(outlineNode, "w:val") ?? 0) + 1);
      } else if (docContext.decreeHeadings) {
        const allBold =
          textSegments.length > 0 &&
          textSegments.every((seg) => seg.kind === "link" || seg.bold || !seg.text.trim());
        if (allBold && centered) {
          headingLevel = /^(CAP[ÍI]TULO|SE[ÇC][ÃA]O)\b/.test(text.trim()) ? 2 : 1;
        }
      }
    }

    if (!hasText && !hasImage) {
      blocks.push({ kind: "empty" });
      return;
    }
    blocks.push({ kind: "paragraph", text, segments: chunk, headingLevel });
  });
  return blocks;
}

function buildTableBlock(tblNode, rels, docContext) {
  const tblKids = tblNode["w:tbl"];
  const gridNode = firstChild(tblKids, "w:tblGrid");
  const gridCols = gridNode ? childElements(gridNode["w:tblGrid"], "w:gridCol").length : 0;
  const rows = [];
  let complex = false;

  for (const tr of childElements(tblKids, "w:tr")) {
    const trPrKids = tr["w:tr"].find((n) => n["w:trPr"])?.["w:trPr"] ?? [];
    const header = trPrKids.some((n) => n["w:tblHeader"] && isTruthyOn(n));
    const cells = [];
    for (const tc of childElements(tr["w:tr"], "w:tc")) {
      const tcPrKids = tc["w:tc"].find((n) => n["w:tcPr"])?.["w:tcPr"] ?? [];
      const gridSpanNode = tcPrKids.find((n) => n["w:gridSpan"]);
      const vMergeNode = tcPrKids.find((n) => n["w:vMerge"]);
      const colspan = gridSpanNode ? Math.max(1, Number(attrOf(gridSpanNode, "w:val") ?? 1)) : 1;
      const vMerge = vMergeNode ? (attrOf(vMergeNode, "w:val") ?? "continue") : null;
      if (colspan > 1 || vMerge) complex = true;

      const paragraphs = [];
      for (const p of childElements(tc["w:tc"], "w:p")) {
        const segments = collectParagraphSegments(p["w:p"], rels);
        const { text, applied } = adaptSegmentsInPlace(segments, docContext);
        for (const entry of applied) docContext.recordAdaptation(entry);
        paragraphs.push({ text, segments });
      }
      cells.push({ colspan, vMerge, paragraphs });
    }
    rows.push({ header, cells });
  }

  const columnCount = Math.max(
    gridCols,
    ...rows.map((row) => row.cells.reduce((acc, cell) => acc + cell.colspan, 0)),
    1,
  );

  const spans = rows.map((row) => {
    let col = 0;
    const list = row.cells.map((cell) => {
      const span = { start: col, end: col + cell.colspan - 1 };
      col += cell.colspan;
      return span;
    });
    return list;
  });

  rows.forEach((row, r) => {
    row.cells.forEach((cell, ci) => {
      if (cell.vMerge !== "restart") return;
      let length = 1;
      for (let k = r + 1; k < rows.length; k++) {
        const idx = spans[k].findIndex((s) => s.start === spans[r][ci].start && s.end === spans[r][ci].end);
        if (idx === -1 || rows[k].cells[idx].vMerge !== "continue") break;
        length += 1;
      }
      cell.rowspan = length;
    });
  });

  return { kind: "table", rows, columnCount, complex };
}

// ---------------------------------------------------------------------------
// Emissão Markdown
// ---------------------------------------------------------------------------

function mergeAdjacentSegments(segments) {
  const merged = [];
  for (const seg of segments) {
    const last = merged[merged.length - 1];
    if (
      last &&
      seg.kind === last.kind &&
      seg.bold === last.bold &&
      seg.italic === last.italic &&
      (seg.kind !== "link" || seg.url === last.url)
    ) {
      last.text += seg.text;
      continue;
    }
    merged.push({ ...seg });
  }
  return merged;
}

function emitInline(segments, { stripEmphasis = false, escapeAsterisks = true } = {}) {
  let out = "";
  for (const seg of mergeAdjacentSegments(segments)) {
    if (seg.kind === "image") {
      if (!seg.asset) continue;
      const alt = escapeAlt(seg.imageDescr || seg.imageName || seg.asset.fileName);
      out += `![${alt}](${seg.asset.relativePath})`;
      continue;
    }
    const escapeValue = escapeAsterisks ? escapeMarkdownText : escapeText;
    if (seg.kind === "link" && seg.url) {
      const url = seg.url.replace(/\s/g, "%20").replace(/\(/g, "%28").replace(/\)/g, "%29");
      out += `[${escapeValue(seg.text)}](${url})`;
      continue;
    }
    if (stripEmphasis || (!seg.bold && !seg.italic)) {
      out += escapeValue(seg.text);
      continue;
    }
    const match = seg.text.match(/^(\s*)([\s\S]*?)(\s*)$/);
    if (!match[2] || match[2].includes("*")) {
      out += escapeValue(seg.text);
      continue;
    }
    const core = escapeValue(match[2]);
    let wrapped = core;
    if (seg.bold && seg.italic) wrapped = `***${core}***`;
    else if (seg.bold) wrapped = `**${core}**`;
    else if (seg.italic) wrapped = `*${core}*`;
    out += match[1] + wrapped + match[3];
  }
  return out;
}

function cellContent(cell, { html = false } = {}) {
  return cell.paragraphs
    .map((p) =>
      emitInline(p.segments, { stripEmphasis: html, escapeAsterisks: !html }).replace(/\n+/g, " "),
    )
    .join(html ? "<br>" : "<br>");
}

function emitTable(block) {
  const { rows, columnCount, complex } = block;
  if (!complex) {
    const headerIndex = rows.findIndex((row) => row.header);
    const effectiveHeader = headerIndex >= 0 ? headerIndex : 0;
    const formatRow = (row) => {
      const cells = [];
      let col = 0;
      for (const cell of row.cells) {
        while (cells.length < col) cells.push("");
        cells.push(cellContent(cell).replace(/\|/g, "\\|"));
        col += cell.colspan;
      }
      while (cells.length < columnCount) cells.push("");
      return `| ${cells.join(" | ")} |`;
    };
    const separator = `| ${Array.from({ length: columnCount }, () => "---").join(" | ")} |`;
    return [
      formatRow(rows[effectiveHeader]),
      separator,
      ...rows.filter((_, i) => i !== effectiveHeader).map(formatRow),
    ].join("\n");
  }

  const lines = ["<table>"];
  const theadRows = rows.filter((row) => row.header);
  const tbodyRows = rows.filter((row) => !row.header);
  const emitRow = (row, asHeader) => {
    const parts = [];
    for (const cell of row.cells) {
      if (cell.vMerge === "continue") continue;
      const attrs = [];
      if (cell.colspan > 1) attrs.push(`colspan="${cell.colspan}"`);
      if (cell.rowspan > 1) attrs.push(`rowspan="${cell.rowspan}"`);
      const tag = asHeader ? "th" : "td";
      parts.push(
        `<${tag}${attrs.length ? " " + attrs.join(" ") : ""}>${cellContent(cell, { html: true })}</${tag}>`,
      );
    }
    return `<tr>${parts.join("")}</tr>`;
  };
  if (theadRows.length) {
    lines.push("<thead>");
    for (const row of theadRows) lines.push(emitRow(row, true));
    lines.push("</thead>");
  }
  lines.push("<tbody>");
  for (const row of tbodyRows) lines.push(emitRow(row, false));
  lines.push("</tbody>");
  lines.push("</table>");
  return lines.join("\n");
}

function emitBlocks(blocks) {
  const lines = [];
  let pendingBlank = false;
  const pushBlock = (text) => {
    if (pendingBlank && lines.length > 0) lines.push("");
    pendingBlank = false;
    lines.push(text);
  };
  for (const block of blocks) {
    if (block.kind === "empty") {
      pendingBlank = true;
      continue;
    }
    if (block.kind === "separator") {
      pushBlock("---");
      pendingBlank = true;
      continue;
    }
    if (block.kind === "table") {
      pushBlock(emitTable(block));
      pendingBlank = true;
      continue;
    }
    if (block.kind === "paragraph") {
      const inline = emitInline(block.segments, { stripEmphasis: block.headingLevel !== null });
      pushBlock(block.headingLevel !== null ? `${"#".repeat(block.headingLevel)} ${inline}`.trim() : inline);
      pendingBlank = true;
    }
  }
  while (lines.length > 0 && lines[lines.length - 1] === "") lines.pop();
  return lines.join("\n").replace(/[ \t]+$/gm, "") + "\n";
}

// ---------------------------------------------------------------------------
// Comparação textual normalizada
// ---------------------------------------------------------------------------

function markdownToPlainText(markdown) {
  let s = markdown;
  s = s.replace(/!\[[^\]]*\]\([^)]*\)/g, " ");
  s = s.replace(/\[([^\]]*)\]\([^)]*\)/g, "$1");
  s = s.replace(/<br\s*\/?\s*>/gi, " ");
  s = s.replace(/<\/(td|th)>/gi, " | ");
  s = s.replace(/<[^>]+>/g, " ");
  s = s.replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">");
  s = stashEscapedAsterisks(s);
  s = s.replace(/\*\*\*([^*]+)\*\*\*/g, "$1");
  s = s.replace(/\*\*([^*]+)\*\*/g, "$1");
  s = s.replace(/\*([^*\n]+)\*/g, "$1");
  s = restoreEscapedAsterisks(s);
  s = s.replace(/^#{1,6}\s+/gm, "");
  s = s.replace(/^\s*\|/gm, " ");
  s = s.replace(/\|\s*$/gm, " ");
  s = s.replace(/\\\|/g, "|");
  s = s.replace(/\|/g, " ");
  return s;
}

function normalizeTokens(text) {
  return text
    .split(/\s+/)
    .map((token) => token.trim())
    .filter((token) => token && /[\p{L}\p{N}_]/u.test(token));
}

function countDivergences(docxTokens, markdownTokens) {
  let i = 0;
  let j = 0;
  let count = 0;
  const samples = [];
  const WINDOW = 60;
  while (i < docxTokens.length && j < markdownTokens.length) {
    if (docxTokens[i] === markdownTokens[j]) {
      i++;
      j++;
      continue;
    }
    count++;
    if (samples.length < 10) {
      samples.push({
        docx: docxTokens.slice(i, i + 8).join(" "),
        markdown: markdownTokens.slice(j, j + 8).join(" "),
      });
    }
    let moved = false;
    for (let d = 1; d <= WINDOW; d++) {
      if (i + d < docxTokens.length && docxTokens[i + d] === markdownTokens[j]) {
        i += d;
        moved = true;
        break;
      }
      if (j + d < markdownTokens.length && docxTokens[i] === markdownTokens[j + d]) {
        j += d;
        moved = true;
        break;
      }
    }
    if (!moved) {
      i++;
      j++;
    }
  }
  count += docxTokens.length - i + (markdownTokens.length - j);
  return { count, samples };
}

// ---------------------------------------------------------------------------
// API pública
// ---------------------------------------------------------------------------

function loadQrIndex(qrDir) {
  const index = new Map();
  if (!qrDir || !existsSync(qrDir)) return index;
  for (const name of readdirSync(qrDir)) {
    if (!/^qr_.*\.png$/i.test(name)) continue;
    const bytes = readFileSync(join(qrDir, name));
    index.set(sha256Hex(bytes), name);
  }
  return index;
}

/**
 * Converte um DOCX em Markdown canônico.
 *
 * @param {Buffer} source bytes do DOCX.
 * @param {{ documentName: string, assetsDir: string, markdownDir?: string, qrDir?: string }} options
 *   assetsDir: diretório de destino dos assets extraídos (gravado pelo runner).
 *   markdownDir: usado para calcular os caminhos relativos dos assets.
 *   qrDir: diretório com os qr_*.png existentes, para reutilização por hash.
 */
export function convertDocxBuffer(source, options) {
  const { documentName, assetsDir } = options;
  const markdownDir = options.markdownDir ?? join(assetsDir, "..", "markdown");
  const qrDir = options.qrDir ?? resolve(assetsDir, "..", "..");
  const buffer = Buffer.isBuffer(source) ? source : Buffer.from(source);
  const zip = new PizZip(buffer);
  const docXml = zip.file("word/document.xml")?.asText();
  if (!docXml) throw new Error(`DOCX inválido em ${documentName}: word/document.xml ausente`);
  const parsed = parser.parse(docXml);
  const docNode = parsed.find((n) => n["w:document"]);
  const bodyNode = docNode?.["w:document"].find((n) => n["w:body"]);
  if (!bodyNode) throw new Error(`DOCX inválido em ${documentName}: w:body ausente`);
  const rels = loadRels(zip);
  const qrIndex = loadQrIndex(qrDir);
  const docBase = documentName.replace(/\.docx$/i, "");
  const decree = documentName === DECRETO_FILENAME;
  const bodyKids = bodyNode["w:body"];
  const hasOutline = /<w:outlineLvl\b/.test(docXml);

  const adaptationMap = new Map();
  const docContext = {
    decree,
    profile: null,
    decreeHeadings: !hasOutline,
    rules: [],
    recordAdaptation(entry) {
      const current = adaptationMap.get(entry.rule);
      if (current) {
        current.occurrences += entry.occurrences;
      } else {
        adaptationMap.set(entry.rule, { ...entry });
      }
    },
  };
  docContext.profile = decree ? null : selectMapProfile(textContent(bodyKids));
  docContext.rules = buildRules(docContext);

  const blocks = [];
  for (const node of bodyKids) {
    if (node["w:p"]) {
      blocks.push(...buildParagraphBlocks(node, rels, docContext));
    } else if (node["w:tbl"]) {
      blocks.push(buildTableBlock(node, rels, docContext));
    }
  }

  // Resolver imagens: reutilizar QR existente por hash ou extrair para assets.
  const assets = [];
  for (const block of blocks) {
    const segments =
      block.kind === "table"
        ? block.rows.flatMap((row) => row.cells.flatMap((cell) => cell.paragraphs.flatMap((p) => p.segments)))
        : (block.segments ?? []);
    for (const seg of segments) {
      if (seg.kind !== "image" || seg.asset) continue;
      const rel = rels.get(seg.embedId);
      const mediaName = rel ? rel.target.split("/").pop() : `${seg.embedId}.bin`;
      const entry =
        zip.file(rel?.target ?? "") ??
        zip.file(`word/media/${mediaName}`);
      if (!entry) continue;
      const bytes = entry.asNodeBuffer();
      const hash = sha256Hex(bytes);
      const qrName = qrIndex.get(hash);
      if (qrName) {
        seg.asset = {
          fileName: qrName,
          relativePath: relative(markdownDir, join(qrDir, qrName)).split("\\").join("/"),
          sha256: hash,
          reusedQr: true,
        };
      } else {
        const fileName = `${docBase}_${mediaName}`;
        seg.asset = {
          fileName,
          relativePath: relative(markdownDir, join(assetsDir, fileName)).split("\\").join("/"),
          sourceMediaName: mediaName,
          sha256: hash,
          bytes,
          reusedQr: false,
        };
      }
      assets.push(seg.asset);
    }
  }

  const markdown = emitBlocks(blocks);

  // Texto plano do DOCX (modelo bruto + adaptações) para comparação independente.
  const docxPlainUnits = [];
  for (const node of bodyKids) {
    if (node["w:p"]) {
      const segments = collectParagraphSegments(node["w:p"], rels);
      for (const chunk of splitSegmentsAtPageBreaks(segments)) {
        if (!paragraphRawText(chunk).trim()) continue;
        docxPlainUnits.push(adaptSegmentsInPlace(chunk, docContext).text);
      }
    } else if (node["w:tbl"]) {
      for (const tr of childElements(node["w:tbl"], "w:tr")) {
        for (const tc of childElements(tr["w:tr"], "w:tc")) {
          const cellTexts = [];
          for (const p of childElements(tc["w:tc"], "w:p")) {
            const segments = collectParagraphSegments(p["w:p"], rels);
            if (!paragraphRawText(segments).trim()) continue;
            cellTexts.push(adaptSegmentsInPlace(segments, docContext).text);
          }
          if (cellTexts.length) {
            docxPlainUnits.push(cellTexts.join(" "));
          }
        }
      }
    }
  }
  const docxTokens = normalizeTokens(docxPlainUnits.join("\n"));
  const markdownTokens = normalizeTokens(markdownToPlainText(markdown));
  const comparison = countDivergences(docxTokens, markdownTokens);

  const counts = {
    paragraphs: blocks.filter((b) => b.kind === "paragraph" && b.headingLevel === null && b.text.trim())
      .length,
    headings: blocks.filter((b) => b.kind === "paragraph" && b.headingLevel !== null).length,
    tables: blocks.filter((b) => b.kind === "table").length,
    pipeTables: blocks.filter((b) => b.kind === "table" && !b.complex).length,
    htmlTables: blocks.filter((b) => b.kind === "table" && b.complex).length,
    links: (markdown.match(/(?<!!)\[[^\]]*\]\([^)]*\)/g) || []).length,
    images: assets.length,
    questions: blocks.filter(
      (b) => b.kind === "paragraph" && /^Pergunta \d+\./.test(b.text.trim()),
    ).length,
    instruments: 0,
    pageBreaks: blocks.filter((b) => b.kind === "separator").length,
  };
  for (const block of blocks) {
    if (block.kind !== "table") continue;
    for (const row of block.rows) {
      const firstCell = row.cells[0]?.paragraphs.map((p) => p.text).join(" ").trim() ?? "";
      if (/^Pergunta \d+\./.test(firstCell)) counts.instruments++;
    }
  }

  const adaptations = [...adaptationMap.values()].sort((a, b) => a.rule.localeCompare(b.rule));
  if (!adaptations.some((entry) => entry.rule === "osm-map-guidance")) {
    adaptations.unshift({
      rule: "osm-map-guidance",
      old: MY_MAPS_URL_RAW,
      new: OSM_MAP_URL,
      occurrences: 0,
    });
  }

  return {
    documentName,
    markdownName: `${docBase}.md`,
    markdown,
    assets,
    counts,
    textComparison: {
      unauthorizedDifferences: comparison.count,
      divergenceSamples: comparison.samples,
    },
    adaptations,
  };
}
