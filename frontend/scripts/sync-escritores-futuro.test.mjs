import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import {
  cpSync,
  existsSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import Docxtemplater from "docxtemplater";
import { XMLParser } from "fast-xml-parser";
import PizZip from "pizzip";
import { afterEach, describe, expect, it, test } from "vitest";

import {
  buildAnexoIModel,
  compileAnexoITemplate,
} from "./lib/escritores-docx.mjs";
import { syncEscritoresFuturo } from "./sync-escritores-futuro.mjs";

const frontendDir = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const rootDir = resolve(frontendDir, "..");
const sourceDir = join(rootDir, "escritores-do-futuro");

const ANEXO_I = "02_anexo_I_rascunho_da_ideia.docx";
const ANEXO_II = "03_anexo_II_procedimentos_e_exigencias_legais.docx";
const REGRAS_COMUNS = "anexo_III_regras_comuns.docx";
const ANEXO_I_PATH = join(sourceDir, ANEXO_I);
const WEB_EDITION_NAMES = [
  "02_anexo_I_rascunho_da_ideia.docx",
  "03_anexo_II_procedimentos_e_exigencias_legais.docx",
  "anexo_III_regras_comuns.docx",
];
const MANDATORY_NAMES = [
  "anexo_III_regras_comuns.docx",
  "anexo_III_caderno_documentos_01_a_05_e_07.docx",
  "anexo_III_caderno_documento_06.docx",
];
const OSM_MAP_URL = "https://codaqui.dev/escritores-do-futuro/mapa/";
const MY_MAPS_URL =
  "https://www.google.com/maps/d/edit?mid=1ycDIvc9fiY_VxfOiQMfms3F8NHsOvz4&usp=sharing";

/** @type {string[]} */
const tempDirs = [];

function makeTempDir(prefix) {
  const dir = mkdtempSync(join(tmpdir(), prefix));
  tempDirs.push(dir);
  return dir;
}

afterEach(() => {
  while (tempDirs.length) rmSync(tempDirs.pop(), { recursive: true, force: true });
});

function sha256(input) {
  return createHash("sha256").update(input).digest("hex");
}

function publicDocumentPath(targetFrontendDir, name) {
  return join(targetFrontendDir, "public", "escritores-do-futuro", "anexos", name);
}

function templatePublicPath(targetFrontendDir) {
  return join(
    targetFrontendDir,
    "public",
    "escritores-do-futuro",
    "modelos",
    "anexo_I_modelo.docx",
  );
}

function toDocxBuffer(docxOrPath) {
  return typeof docxOrPath === "string" ? readFileSync(docxOrPath) : docxOrPath;
}

function readZipEntryText(docxOrPath, entry) {
  const zip = new PizZip(toDocxBuffer(docxOrPath));
  const file = zip.file(entry);
  return file ? file.asText() : "";
}

function countUniquePlaceholders(docxOrPath) {
  const xml = readZipEntryText(docxOrPath, "word/document.xml");
  const matches = xml.match(/\[\[q\d+\]\]/g) || [];
  return new Set(matches).size;
}

function hasPlaceholder(docxOrPath, questionNumber) {
  const xml = readZipEntryText(docxOrPath, "word/document.xml");
  return xml.includes(`[[q${questionNumber}]]`);
}

function containsGoogleMaps(docxOrPath) {
  const zip = new PizZip(toDocxBuffer(docxOrPath));
  for (const name of Object.keys(zip.files)) {
    if (name.endsWith("/") || (!name.endsWith(".xml") && !name.endsWith(".rels"))) continue;
    const content = zip.file(name).asText();
    if (/google\.com\/maps|mymaps\.google|maps\.google\.|mid=1ycDIvc9fiY_VxfOiQMfms3F8NHsOvz4/i.test(content)) {
      return true;
    }
  }
  return false;
}

function containsText(docxOrPath, text) {
  const escaped = text.replace(/&/g, "&amp;");
  const xml = readZipEntryText(docxOrPath, "word/document.xml");
  return xml.includes(text) || xml.includes(escaped);
}

function readAllDocumentText(docxOrPath) {
  const xml = readZipEntryText(docxOrPath, "word/document.xml");
  return xml
    .replace(/<w:tab\s*\/>/g, "\t")
    .replace(/<w:br\s*\/>/g, "\n")
    .replace(/<[^>]+>/g, "")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&amp;/g, "&");
}

function replaceDocxEntry(docxBuffer, entryName, transform) {
  const zip = new PizZip(docxBuffer);
  const entry = zip.file(entryName);
  assert.ok(entry, `entrada ${entryName} deve existir no DOCX`);
  zip.file(entryName, transform(entry.asText()), { date: entry.date });
  return zip.generate({ type: "nodebuffer", compression: "DEFLATE" });
}

function stripUnderscoreLinesAfter(xml, questionNumber) {
  const pRegex = /<w:p(?:\s[^>]*)?>[\s\S]*?<\/w:p>/g;
  const paragraphs = [];
  let match;
  while ((match = pRegex.exec(xml)) !== null) {
    paragraphs.push({ start: match.index, end: match.index + match[0].length, raw: match[0] });
  }
  const qIndex = paragraphs.findIndex(
    (p) =>
      p.raw.includes(`Pergunta ${questionNumber}`) ||
      (p.raw.includes("Pergunta") && p.raw.includes(`>${questionNumber}<`)),
  );
  assert.ok(qIndex >= 0, `Pergunta ${questionNumber} localizada na fixture`);
  let removeStart = paragraphs[qIndex].end;
  let removeEnd = removeStart;
  let cursor = paragraphs[qIndex].end;
  while (cursor < xml.length) {
    const next = paragraphs.find((p) => p.start === cursor);
    if (!next) break;
    const text = next.raw.replace(/<[^>]+>/g, "").trim();
    if (!/^_{5,}$/.test(text)) break;
    removeEnd = next.end;
    cursor = next.end;
  }
  assert.ok(removeEnd > removeStart, `espaços de resposta da pergunta ${questionNumber} removidos`);
  return xml.slice(0, removeStart) + xml.slice(removeEnd);
}

function makeSourceFixture(mutate) {
  const fixtureRoot = makeTempDir("escritores-fixture-");
  const fixtureSource = join(fixtureRoot, "escritores-do-futuro");
  cpSync(sourceDir, fixtureSource, { recursive: true });
  if (mutate) mutate(fixtureSource);
  return {
    rootDir: fixtureRoot,
    frontendDir: join(fixtureRoot, "frontend"),
  };
}

function syncWithFixtureSemMapa() {
  const fixture = makeSourceFixture((dir) => {
    const anexoIIPath = join(dir, "03_anexo_II_procedimentos_e_exigencias_legais.docx");
    const patchedWithoutTarget = replaceDocxEntry(
      readFileSync(anexoIIPath),
      "word/_rels/document.xml.rels",
      (rels) => rels.replaceAll(MY_MAPS_URL.replace(/&/g, "&amp;"), "https://example.com/outro-mapa"),
    );
    writeFileSync(anexoIIPath, patchedWithoutTarget);
  });
  return syncEscritoresFuturo(fixture);
}

describe("compileAnexoITemplate", () => {
  test("preserva a fonte, cria 105 placeholders e mantém 993–999 em branco", () => {
    const before = sha256(readFileSync(ANEXO_I_PATH));
    const template = compileAnexoITemplate(readFileSync(ANEXO_I_PATH));
    assert.equal(sha256(readFileSync(ANEXO_I_PATH)), before);
    assert.equal(countUniquePlaceholders(template), 105);
    assert.equal(hasPlaceholder(template, 993), false);
  });

  test("insere cada delimitador q1–q105 exatamente uma vez no primeiro espaço de resposta", () => {
    const source = readFileSync(ANEXO_I_PATH);
    const template = compileAnexoITemplate(source);
    const xml = readZipEntryText(template, "word/document.xml");
    const allTags = xml.match(/\[\[q\d+\]\]/g) || [];
    expect(allTags).toHaveLength(105);

    for (let n = 1; n <= 105; n++) {
      expect(allTags.filter((tag) => tag === `[[q${n}]]`)).toHaveLength(1);
    }
    for (let n = 993; n <= 999; n++) {
      expect(hasPlaceholder(template, n)).toBe(false);
      expect(readAllDocumentText(template)).toContain(`Pergunta ${n}.`);
    }

    const text = readAllDocumentText(template);
    expect(text).toContain("Pergunta 72. Dê um nome à sua ideia.");
    expect(text).toContain("Instruções para uma ferramenta");

    // Cada delimitador deve aparecer depois do enunciado correspondente e antes do próximo.
    const positions = [];
    for (let n = 1; n <= 105; n++) {
      const tagIndex = xml.indexOf(`[[q${n}]]`);
      expect(tagIndex).toBeGreaterThan(-1);
      positions.push(tagIndex);
    }
    expect(positions).toEqual([...positions].sort((a, b) => a - b));
  });

  test("é determinístico e compatível com Docxtemplater sem corromper XML, Unicode ou quebras", () => {
    const source = readFileSync(ANEXO_I_PATH);
    const sourceHashBefore = sha256(source);
    const first = compileAnexoITemplate(source);
    const second = compileAnexoITemplate(source);
    expect(sha256(source)).toBe(sourceHashBefore);
    expect(sha256(first)).toBe(sha256(second));

    const zip = new PizZip(first);
    const doc = new Docxtemplater(zip, {
      delimiters: { start: "[[", end: "]]" },
      linebreaks: true,
    });
    const data = {};
    for (let n = 1; n <= 105; n++) data[`q${n}`] = "";
    data.q73 = "Leitura & cultura <bairro>\nLinha 2 😀";
    doc.render(data);
    const rendered = doc.getZip().generate({ type: "nodebuffer", compression: "DEFLATE" });
    const text = readAllDocumentText(rendered);
    expect(text).toContain("Leitura & cultura <bairro>\nLinha 2 😀");
    expect(text).toContain("Pergunta 999.");
    expect(text).toContain("Instruções para uma ferramenta");
    expect(text).not.toContain("[[q");
  });

  test("preserva verbatim o texto decodificado de todos os parágrafos fora dos espaços de resposta", () => {
    const faithfulParser = new XMLParser({
      ignoreAttributes: false,
      preserveOrder: true,
      trimValues: false,
      parseTagValue: false,
    });

    function inlineText(nodes) {
      if (!Array.isArray(nodes)) return "";
      let out = "";
      for (const item of nodes) {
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
          out += inlineText(item["w:t"]);
          continue;
        }
        for (const [key, value] of Object.entries(item)) {
          if (key === ":@" || key.endsWith("Pr")) continue;
          out += inlineText(value);
        }
      }
      return out;
    }

    function paragraphTexts(docxBuffer) {
      const xml = readZipEntryText(docxBuffer, "word/document.xml");
      const parsed = faithfulParser.parse(xml);
      const texts = [];
      function visit(node) {
        if (!node || typeof node !== "object") return;
        if (Array.isArray(node)) {
          node.forEach(visit);
          return;
        }
        for (const [key, value] of Object.entries(node)) {
          if (key === ":@") continue;
          if (key === "w:p") {
            const list = Array.isArray(value) ? value : [value];
            texts.push(inlineText(list));
          }
          visit(value);
        }
      }
      visit(parsed);
      return texts;
    }

    const source = readFileSync(ANEXO_I_PATH);
    const sourceTexts = paragraphTexts(source);
    const replacedByNumber = new Map();
    sourceTexts.forEach((text, index) => {
      const match = text.trim().match(/^Pergunta\s+(\d+)\.\s*\S/);
      if (!match) return;
      const n = Number(match[1]);
      if (n < 1 || n > 105) return;
      const nextText = (sourceTexts[index + 1] ?? "").trim();
      if (/^_{5,}$/.test(nextText)) replacedByNumber.set(index + 1, n);
    });
    expect(replacedByNumber.size).toBe(105);

    const expectedCompiled = sourceTexts.map((text, index) =>
      replacedByNumber.has(index) ? `[[q${replacedByNumber.get(index)}]]` : text,
    );
    const sourceNonResponse = sourceTexts.filter((_, index) => !replacedByNumber.has(index));

    const template = compileAnexoITemplate(source);
    const compiledTexts = paragraphTexts(template);
    expect(compiledTexts).toHaveLength(sourceTexts.length);
    expect(compiledTexts.filter((_, index) => !replacedByNumber.has(index))).toEqual(sourceNonResponse);
    expect(compiledTexts).toEqual(expectedCompiled);

    const zip = new PizZip(template);
    const doc = new Docxtemplater(zip, {
      delimiters: { start: "[[", end: "]]" },
      linebreaks: true,
    });
    const data = {};
    for (let n = 1; n <= 105; n++) data[`q${n}`] = `Resposta única ${n} & <bairro> 😀`;
    doc.render(data);
    const rendered = doc.getZip().generate({ type: "nodebuffer", compression: "DEFLATE" });
    const renderedTexts = paragraphTexts(rendered);
    expect(renderedTexts).toHaveLength(sourceTexts.length);
    expect(renderedTexts.filter((_, index) => !replacedByNumber.has(index))).toEqual(sourceNonResponse);

    const text9 = "9. Siga o passo a passo logo antes da pergunta 998 para assinar sua resposta.";
    expect(sourceNonResponse).toContain(text9);
    expect(compiledTexts).toContain(text9);
    expect(renderedTexts).toContain(text9);
    const prefix2 = "2. Arquivo do Anexo III recebido junto";
    expect(sourceNonResponse.some((t) => t.startsWith(prefix2))).toBe(true);
    expect(compiledTexts.some((t) => t.startsWith(prefix2))).toBe(true);
    expect(renderedTexts.some((t) => t.startsWith(prefix2))).toBe(true);
  });

  test("falha em DOCX inválido ou pergunta sem espaço de resposta", () => {
    expect(() => compileAnexoITemplate(Buffer.from("não é zip"))).toThrow(/DOCX/i);
    const withoutSpace = replaceDocxEntry(
      readFileSync(ANEXO_I_PATH),
      "word/document.xml",
      (xml) => stripUnderscoreLinesAfter(xml, 73),
    );
    expect(() => compileAnexoITemplate(withoutSpace)).toThrow(/resposta/i);
  });
});

describe("buildAnexoIModel", () => {
  it("extrai 999 perguntas no mapa, 46 instrumentos com cadernos e o hash da fonte", () => {
    const source = readFileSync(ANEXO_I_PATH);
    const model = buildAnexoIModel(source);

    expect(Object.keys(model.questions)).toHaveLength(999);
    expect(model.questions[1].number).toBe(1);
    expect(model.questions[72].prompt).toContain("Dê um nome");
    expect(model.questions[73].prompt).toContain("Que problema");
    expect(model.questions[993].prompt.length).toBeGreaterThan(0);
    expect(model.questions[999].prompt).toContain("PDF");
    expect(model.questions[106].inAnexoI).toBe(false);
    expect(model.questions[992].inAnexoI).toBe(false);

    expect(model.instruments).toHaveLength(46);
    expect(new Set(model.instruments.map((item) => item.id)).size).toBe(46);
    expect(new Set(model.instruments.map((item) => item.questionNumber)).size).toBe(46);
    for (const item of model.instruments) {
      expect(typeof item.id).toBe("string");
      expect(item.id.length).toBeGreaterThan(0);
      expect(Number.isInteger(item.questionNumber)).toBe(true);
      expect(item.title.length).toBeGreaterThan(0);
      expect(item.prompt.length).toBeGreaterThan(0);
      expect(item.caderno).toMatch(/^anexo_III_caderno.*\.docx$/);
      expect(existsSync(join(sourceDir, item.caderno))).toBe(true);
    }

    const subvencao = model.instruments.find((item) => item.questionNumber === 7);
    expect(subvencao.title).toBe("Subvenção econômica");
    expect(subvencao.caderno).toBe("anexo_III_caderno_documentos_14_a_17.docx");
    expect(model.sourceSha256).toBe(sha256(source));
    expect("documents" in model).toBe(false);
    expect("sourceVersion" in model).toBe(false);
  });

  it("rejeita DOCX sem uma das perguntas obrigatórias do Anexo I", () => {
    const broken = replaceDocxEntry(readFileSync(ANEXO_I_PATH), "word/document.xml", (xml) => {
      const pRegex = /<w:p(?:\s[^>]*)?>[\s\S]*?<\/w:p>/g;
      return xml.replace(pRegex, (p) =>
        p.includes(">Pergunta 999") || (p.includes("Pergunta") && p.includes(">999<")) ? "" : p,
      );
    });
    expect(() => buildAnexoIModel(broken)).toThrow(/999|Pergunta/i);
  });
});

describe("syncEscritoresFuturo", () => {
  it("edições web substituem My Maps inclusive no relacionamento do hyperlink e a orientação textual (I1)", () => {
    const beforeHashes = new Map(
      readdirSync(sourceDir, { withFileTypes: true })
        .filter((entry) => entry.isFile())
        .map((entry) => [entry.name, sha256(readFileSync(join(sourceDir, entry.name)))]),
    );
    const tempFrontend = makeTempDir("escritores-public-");
    const result = syncEscritoresFuturo({ rootDir, frontendDir: tempFrontend });

    const introConsulte =
      "Antes de responder, consulte o mapa público no OpenStreetMap (mapa-base aberto) e, apenas quando publicados oficialmente nesta página, os dados cadastrais municipais de imóveis: ";
    const postAnexoI =
      "Use o mapa-base do OpenStreetMap para explorar o território e escolher onde a sua ideia pode acontecer. Dados municipais de matrícula, uso e ocupação só aparecem quando a base oficial estiver publicada; caso ainda não estejam, preencha manualmente endereço, bairro, ponto de referência ou coordenadas do local sem inventar matrícula.";
    const postAnexoII =
      ". Use o mapa para apoiar a escolha do local da ideia e, quando a base municipal oficial estiver publicada, para consultar dados cadastrais publicados. Enquanto a base municipal não estiver publicada, informe manualmente endereço, bairro, ponto de referência ou coordenadas; não preencha matrícula sem fonte oficial.";
    const introRegras =
      "Mapa público no OpenStreetMap (mapa-base aberto) e, apenas quando publicados oficialmente nesta página, dados cadastrais municipais de imóveis: ";
    const postRegras =
      ". Use-o para consultar contexto geográfico do OpenStreetMap e, somente quando a base municipal oficial estiver publicada, dados cadastrais de imóveis. Se a base ainda não estiver publicada, oriente preenchimento manual de endereço, bairro, referência ou coordenadas, sem presumir matrícula nem situação de cartório.";

    const expectedGuidance = new Map([
      [ANEXO_I, [introConsulte, postAnexoI]],
      [ANEXO_II, [introConsulte, postAnexoII]],
      [REGRAS_COMUNS, [introRegras, postRegras]],
    ]);

    for (const name of [ANEXO_I, ANEXO_II, REGRAS_COMUNS]) {
      const output = publicDocumentPath(tempFrontend, name);
      assert.equal(existsSync(output), true);
      assert.equal(containsGoogleMaps(output), false);
      assert.equal(containsText(output, OSM_MAP_URL), true);
      const rels = readZipEntryText(output, "word/_rels/document.xml.rels");
      expect(rels).toContain(`Target="${OSM_MAP_URL}"`);
      expect(rels).not.toMatch(/google\.com\/maps/i);

      const xml = readZipEntryText(output, "word/document.xml");
      expect(xml).toContain(`<w:t xml:space="preserve">${OSM_MAP_URL}</w:t>`);
      const text = readAllDocumentText(output);
      for (const expected of expectedGuidance.get(name) ?? []) {
        expect(text, `${name} deve conter orientação literal`).toContain(expected);
        expect(containsText(output, expected), `${name} run literal`).toBe(true);
      }
      expect(text).not.toContain("registrados em cartório, com a matrícula");
      expect(text).not.toContain("matrícula do imóvel");
      expect(text).not.toContain("Use-o para conferir a matrícula");
    }

    const modeloPath = templatePublicPath(tempFrontend);
    const modeloText = readAllDocumentText(modeloPath);
    expect(modeloText).toContain(introConsulte);
    expect(modeloText).toContain(postAnexoI);
    expect(modeloText).not.toContain("registrados em cartório, com a matrícula");
    expect(modeloText).not.toContain("matrícula do imóvel");
    expect(readZipEntryText(modeloPath, "word/document.xml")).toContain(
      `<w:t xml:space="preserve">${OSM_MAP_URL}</w:t>`,
    );

    for (const [name, hash] of beforeHashes) {
      expect(sha256(readFileSync(join(sourceDir, name)))).toBe(hash);
    }

    expect(result.documentCount).toBeGreaterThan(0);
    expect(existsSync(result.modelPath)).toBe(true);
    expect(result.modelPath).toBe(
      join(tempFrontend, "src", "data", "escritores-futuro", "anexo-i.generated.json"),
    );
  });

  it("mantém nomes originais, três documentos obrigatórios, cadernos intactos e hashes fiéis", () => {
    const tempFrontend = makeTempDir("escritores-manifest-");
    const { modelPath, documentCount } = syncEscritoresFuturo({ rootDir, frontendDir: tempFrontend });
    const model = JSON.parse(readFileSync(modelPath, "utf8"));

    expect(Object.keys(model.questions)).toHaveLength(999);
    expect(model.instruments).toHaveLength(46);
    expect(model.documents).toHaveLength(documentCount);
    expect(model.sourceSha256).toBe(sha256(readFileSync(ANEXO_I_PATH)));
    expect(model.sourceVersion).toMatch(/^[0-9a-f]{64}$/);

    const required = model.documents.filter((doc) => doc.required);
    expect(required.map((doc) => doc.name).sort()).toEqual([...MANDATORY_NAMES].sort());

    const cadernoNamesOnDisk = readdirSync(sourceDir).filter((name) =>
      /^anexo_III_caderno.*\.docx$/.test(name),
    );
    expect(cadernoNamesOnDisk.length).toBe(29);
    const anexosDir = join(tempFrontend, "public", "escritores-do-futuro", "anexos");
    const generatedNames = readdirSync(anexosDir).sort();
    expect(generatedNames).toEqual(
      [...WEB_EDITION_NAMES, ...cadernoNamesOnDisk].sort(),
    );

    for (const doc of model.documents) {
      const publicPath = publicDocumentPath(tempFrontend, doc.name);
      const sourcePath = join(sourceDir, doc.name);
      expect(doc.path).toBe(`/escritores-do-futuro/anexos/${doc.name}`);
      expect(publicPath).toBe(join(tempFrontend, "public", doc.path));
      expect(doc.sourceSha256).toBe(sha256(readFileSync(sourcePath)));
      expect(doc.sha256).toBe(sha256(readFileSync(publicPath)));
      if (doc.kind === "caderno") {
        expect(readFileSync(publicPath).equals(readFileSync(sourcePath))).toBe(true);
      }
    }

    const modeloPath = templatePublicPath(tempFrontend);
    expect(existsSync(modeloPath)).toBe(true);
    const modelo = readFileSync(modeloPath);
    expect(countUniquePlaceholders(modelo)).toBe(105);
    expect(hasPlaceholder(modelo, 993)).toBe(false);
    expect(containsGoogleMaps(modelo)).toBe(false);
    expect(containsText(modelo, OSM_MAP_URL)).toBe(true);
    expect(readAllDocumentText(modelo)).toContain(
      "9. Siga o passo a passo logo antes da pergunta 998 para assinar sua resposta.",
    );
    expect(readAllDocumentText(modelo)).toContain("2. Arquivo do Anexo III recebido junto");
  });

  it("é idempotente e calcula sourceVersion agregada das fontes", () => {
    const tempFrontend = makeTempDir("escritores-idempotent-");
    const first = syncEscritoresFuturo({ rootDir, frontendDir: tempFrontend });
    const firstJson = readFileSync(first.modelPath, "utf8");
    const firstModel = JSON.parse(firstJson);
    const firstDocHashes = firstModel.documents.map((doc) =>
      sha256(readFileSync(publicDocumentPath(tempFrontend, doc.name))),
    );

    const second = syncEscritoresFuturo({ rootDir, frontendDir: tempFrontend });
    expect(readFileSync(second.modelPath, "utf8")).toBe(firstJson);
    expect(
      firstModel.documents.map((doc) =>
        sha256(readFileSync(publicDocumentPath(tempFrontend, doc.name))),
      ),
    ).toEqual(firstDocHashes);
    expect(second.documentCount).toBe(first.documentCount);

    const fixture = makeSourceFixture((dir) => {
      const target = join(dir, "anexo_III_caderno_documento_10.docx");
      const updated = replaceDocxEntry(
        readFileSync(target),
        "docProps/core.xml",
        (xml) => xml.replace("<", "<!-- versão alterada --><"),
      );
      writeFileSync(target, updated);
    });
    const fixtureResult = syncEscritoresFuturo(fixture);
    const fixtureModel = JSON.parse(readFileSync(fixtureResult.modelPath, "utf8"));
    expect(fixtureModel.sourceVersion).not.toBe(firstModel.sourceVersion);
    expect(fixtureModel.sourceSha256).toBe(firstModel.sourceSha256);
  });

  test("patch ausente, DOCX inválido ou pergunta sem espaço interrompe o build", () => {
    assert.throws(() => syncWithFixtureSemMapa(), /patch|mapa|resposta/i);

    const badZip = makeSourceFixture((dir) => {
      writeFileSync(join(dir, "03_anexo_II_procedimentos_e_exigencias_legais.docx"), Buffer.from("corrompido"));
    });
    assert.throws(() => syncEscritoresFuturo(badZip), /patch|mapa|resposta|DOCX|inválid/i);

    const noSpace = makeSourceFixture((dir) => {
      const anexoIPath = join(dir, "02_anexo_I_rascunho_da_ideia.docx");
      writeFileSync(
        anexoIPath,
        replaceDocxEntry(readFileSync(anexoIPath), "word/document.xml", (xml) =>
          stripUnderscoreLinesAfter(xml, 75),
        ),
      );
    });
    assert.throws(() => syncEscritoresFuturo(noSpace), /patch|mapa|resposta/i);

    const missingCaderno = makeSourceFixture((dir) => {
      rmSync(join(dir, "anexo_III_caderno_documento_31.docx"));
    });
    assert.throws(() => syncEscritoresFuturo(missingCaderno), /caderno|ausente/i);

    for (const name of WEB_EDITION_NAMES) {
      const missingRelsPatch = makeSourceFixture((dir) => {
        const file = join(dir, name);
        writeFileSync(
          file,
          replaceDocxEntry(readFileSync(file), "word/_rels/document.xml.rels", (rels) =>
            rels.replace(/https:\/\/www\.google\.com\/maps\/d\/edit\?[^"]+/, OSM_MAP_URL),
          ),
        );
      });
      assert.throws(
        () => syncEscritoresFuturo(missingRelsPatch),
        /patch|mapa|resposta/i,
        `deve falhar quando o patch de mapa falta no rels de ${name}`,
      );
    }

    const guidanceDriftByFile = {
      [ANEXO_I]: [
        ["registrados em cartório, com a matrícula", "registrados no cartório, com a matrícula"],
        ["Use-o para escolher onde a sua ideia", "Use-o para localizar onde a sua ideia"],
      ],
      [ANEXO_II]: [
        ["registrados em cartório, com a matrícula", "registrados no cartório, com a matrícula"],
        ["Ele ajuda a escolher onde a sua ideia", "Ele serve para escolher onde a sua ideia"],
      ],
      [REGRAS_COMUNS]: [
        ["Mapa georreferenciado de todos os imóveis", "Mapa completo de todos os imóveis"],
        ["Use-o para conferir a matrícula", "Use-o para ver a matrícula"],
      ],
    };
    for (const name of WEB_EDITION_NAMES) {
      for (const [from, to] of guidanceDriftByFile[name] ?? []) {
        const driftFixture = makeSourceFixture((dir) => {
          const file = join(dir, name);
          writeFileSync(
            file,
            replaceDocxEntry(readFileSync(file), "word/document.xml", (xml) => {
              assert.ok(xml.includes(from), `fixture contém trecho de origem ${from}`);
              return xml.replace(from, to);
            }),
          );
        });
        assert.throws(
          () => syncEscritoresFuturo(driftFixture),
          /patch|mapa|orienta/i,
          `deve falhar em source drift de orientação (${from}) em ${name}`,
        );
        assert.equal(
          existsSync(join(driftFixture.frontendDir, "public", "escritores-do-futuro", "anexos")),
          false,
          "não gera anexos parciais quando texto de orientação mudou",
        );
      }
    }
  });

  it("falha sem deixar saídas parciais quando a fonte está inválida", () => {
    const fixture = makeSourceFixture((dir) => {
      const target = join(dir, REGRAS_COMUNS);
      writeFileSync(target, Buffer.from("arquivo quebrado"));
    });
    expect(() => syncEscritoresFuturo(fixture)).toThrow();
    expect(existsSync(join(fixture.frontendDir, "public", "escritores-do-futuro", "anexos"))).toBe(false);
    expect(existsSync(templatePublicPath(fixture.frontendDir))).toBe(false);
  });

  it("está integrado ao sync:content (predev/prebuild) do frontend", () => {
    const pkg = JSON.parse(readFileSync(join(frontendDir, "package.json"), "utf8"));
    expect(pkg.scripts["sync:content"].endsWith("node scripts/sync-escritores-futuro.mjs")).toBe(true);
    expect(pkg.scripts.predev).toContain("sync:content");
    expect(pkg.scripts.prebuild).toContain("sync:content");
  });
});
