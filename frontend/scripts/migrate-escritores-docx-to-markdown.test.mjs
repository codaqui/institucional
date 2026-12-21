import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { existsSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { dirname } from "node:path";
import { fileURLToPath } from "node:url";
import PizZip from "pizzip";
import { afterEach, describe, test } from "vitest";

import {
  MAP_GUIDANCE_PROFILES,
  OSM_MAP_URL,
} from "./lib/docx-to-markdown.mjs";
import { convertDocxBuffer } from "./lib/docx-to-markdown.mjs";
import { runMigration } from "./migrate-escritores-docx-to-markdown.mjs";

const scriptsDir = dirname(fileURLToPath(import.meta.url));
const frontendDir = resolve(scriptsDir, "..");
const rootDir = resolve(frontendDir, "..");
const sourceDir = join(rootDir, "escritores-do-futuro");
const docxOriginalDir = join(sourceDir, "migracao", "docx-original");

const ANEXO_I = "02_anexo_I_rascunho_da_ideia.docx";
const ANEXO_II = "03_anexo_II_procedimentos_e_exigencias_legais.docx";
const REGRAS_COMUNS = "anexo_III_regras_comuns.docx";
const DECRETO = "01_decreto_programa_escritores_do_futuro.docx";
const CADERNO_49 = "anexo_III_caderno_documento_49.docx";
const ALL_DOCX = readdirSync(docxOriginalDir).filter((name) => name.endsWith(".docx"));

const MY_MAPS_URL =
  "https://www.google.com/maps/d/edit?mid=1ycDIvc9fiY_VxfOiQMfms3F8NHsOvz4&usp=sharing";

/** @type {string[]} */
const tempDirs = [];

function makeTempDir(prefix) {
  const dir = mkdtempSync(join(tmpdir(), prefix));
  tempDirs.push(dir);
  return dir;
}

function sha256(input) {
  return createHash("sha256").update(input).digest("hex");
}

afterEach(() => {
  while (tempDirs.length) rmSync(tempDirs.pop(), { recursive: true, force: true });
});

function makeWorkspace() {
  const base = makeTempDir("edfu-migracao-");
  const markdownDir = join(base, "migracao", "markdown");
  const assetsDir = join(base, "migracao", "assets");
  return { base, markdownDir, assetsDir };
}

function convertFixture(documentName) {
  const { markdownDir, assetsDir } = makeWorkspace();
  const source = readFileSync(join(docxOriginalDir, documentName));
  return convertDocxBuffer(source, {
    documentName,
    assetsDir,
    markdownDir,
    qrDir: sourceDir,
  });
}

function questionNumbersAtLineStart(markdown) {
  return (markdown.match(/^\*{0,3}Pergunta (\d+)\./gm) || []).map((line) =>
    Number(line.match(/Pergunta (\d+)\./)[1]),
  );
}

function countExplicitQuestions(markdown) {
  return questionNumbersAtLineStart(markdown).length;
}

function explicitQuestionRanges(markdown) {
  const numbers = questionNumbersAtLineStart(markdown);
  numbers.sort((a, b) => a - b);
  const ranges = [];
  for (const n of numbers) {
    const last = ranges[ranges.length - 1];
    if (last && n === last[1] + 1) last[1] = n;
    else ranges.push([n, n]);
  }
  return ranges;
}

function countInstruments(markdown) {
  const pipeRows = markdown.match(/^\|\s*Pergunta \d+\./gm) || [];
  const htmlRows = markdown.match(/<td[^>]*>\s*Pergunta \d+\./g) || [];
  return pipeRows.length + htmlRows.length;
}

function findDisallowedHtml(markdown) {
  const allowed = new Set([
    "table",
    "thead",
    "tbody",
    "tr",
    "th",
    "td",
    "br",
    "colspan",
    "rowspan",
  ]);
  const tags = markdown.match(/<[^>]+>/g) || [];
  return tags.filter((tag) => {
    const raw = tag.startsWith("</") ? tag.slice(2) : tag.slice(1);
    const name = raw.match(/^[a-zA-Z][a-zA-Z0-9]*/)?.[0]?.toLowerCase();
    if (!name) return true; // comentários ou fechamentos malformados são proibidos
    if (tag.startsWith("</")) return !allowed.has(name);
    const attrs = raw.match(/[a-zA-Z-]+(?==)/g) || [];
    return !allowed.has(name) || attrs.some((attr) => !allowed.has(attr));
  });
}

// DOCX sintético com headings, ênfases, hyperlink, imagem e tabelas simples/complexas.
function buildComplexFixtureBuffer() {
  const rels = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
<Relationship Id="rIdMapa" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/hyperlink" Target="${MY_MAPS_URL}" TargetMode="External"/>
<Relationship Id="rIdImg" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" Target="media/image1.png"/>
</Relationships>`;
  const intro = MAP_GUIDANCE_PROFILES[0].introOld;
  const post = MAP_GUIDANCE_PROFILES[0].postOld;
  const document = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:document xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" xmlns:wp="http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:pic="http://schemas.openxmlformats.org/drawingml/2006/picture" xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>
<w:p><w:pPr><w:pStyle w:val="Normal"/><w:outlineLvl w:val="0"/></w:pPr><w:r><w:rPr><w:b/></w:rPr><w:t>Título do Documento</w:t></w:r></w:p>
<w:p><w:pPr><w:pStyle w:val="Normal"/></w:pPr><w:r><w:t>Texto com </w:t></w:r><w:r><w:rPr><w:b/></w:rPr><w:t>negrito</w:t></w:r><w:r><w:t> e </w:t></w:r><w:r><w:rPr><w:i/></w:rPr><w:t>itálico</w:t></w:r><w:r><w:t xml:space="preserve"> e pipe | aqui.</w:t></w:r></w:p>
<w:p><w:pPr><w:pStyle w:val="Normal"/></w:pPr><w:r><w:t></w:t></w:r></w:p>
<w:p><w:pPr><w:pStyle w:val="Normal"/></w:pPr><w:r><w:t xml:space="preserve">${intro}</w:t></w:r><w:hyperlink r:id="rIdMapa"><w:r><w:t xml:space="preserve">${MY_MAPS_URL}</w:t></w:r></w:hyperlink></w:p>
<w:p><w:pPr><w:pStyle w:val="Normal"/></w:pPr><w:r><w:t>${post}</w:t></w:r></w:p>
<w:p><w:pPr><w:pStyle w:val="Normal"/><w:jc w:val="center"/></w:pPr><w:r><w:drawing><wp:inline><wp:extent cx="100" cy="100"/><wp:docPr id="1" name="Picture 1" descr="Figura de teste"/><a:graphic><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/picture"><pic:pic><pic:nvPicPr><pic:cNvPr id="1" name="Picture 1" descr="Figura de teste"/></pic:nvPicPr><pic:blipFill><a:blip r:embed="rIdImg"/></pic:blipFill><pic:spPr/></pic:pic></a:graphicData></a:graphic></wp:inline></w:drawing></w:r></w:p>
<w:tbl><w:tblPr/><w:tblGrid><w:gridCol w:w="3000"/><w:gridCol w:w="3000"/></w:tblGrid>
<w:tr><w:trPr><w:tblHeader w:val="true"/></w:trPr><w:tc><w:tcPr/><w:p><w:r><w:t>Coluna A</w:t></w:r></w:p></w:tc><w:tc><w:tcPr/><w:p><w:r><w:t>Coluna B</w:t></w:r></w:p></w:tc></w:tr>
<w:tr><w:tc><w:tcPr/><w:p><w:r><w:t>valor a</w:t></w:r></w:p></w:tc><w:tc><w:tcPr/><w:p><w:r><w:t>valor com | pipe</w:t></w:r></w:p></w:tc></w:tr>
</w:tbl>
<w:tbl><w:tblPr/><w:tblGrid><w:gridCol w:w="2000"/><w:gridCol w:w="2000"/><w:gridCol w:w="2000"/></w:tblGrid>
<w:tr><w:tc><w:tcPr><w:gridSpan w:val="3"/></w:tcPr><w:p><w:r><w:t>Banner geral</w:t></w:r></w:p></w:tc></w:tr>
<w:tr><w:tc><w:tcPr><w:vMerge w:val="restart"/></w:tcPr><w:p><w:r><w:t>mesclado</w:t></w:r></w:p></w:tc><w:tc><w:tcPr/><w:p><w:r><w:t>linha1 col2</w:t></w:r></w:p></w:tc><w:tc><w:tcPr/><w:p><w:r><w:t>linha1 col3</w:t></w:r></w:p></w:tc></w:tr>
<w:tr><w:tc><w:tcPr><w:vMerge/></w:tcPr><w:p><w:r><w:t></w:t></w:r></w:p></w:tc><w:tc><w:tcPr/><w:p><w:r><w:t>linha2 col2</w:t></w:r></w:p></w:tc><w:tc><w:tcPr/><w:p><w:r><w:t>linha2 col3</w:t></w:r></w:p></w:tc></w:tr>
</w:tbl>
</w:body></w:document>`;
  const zip = new PizZip();
  zip.file("word/document.xml", document);
  zip.file("word/_rels/document.xml.rels", rels);
  zip.file("word/media/image1.png", Buffer.from("89504e470d0a1a0a0000000d4948445200000001000000010806000000", "hex"));
  return zip.generate({ type: "nodebuffer" });
}

describe("preservação do Anexo I", () => {
  test("preserva 112 perguntas explícitas, referências até 999 e 46 instrumentos", () => {
    const result = convertFixture(ANEXO_I);
    assert.equal(countExplicitQuestions(result.markdown), 112);
    assert.deepEqual(explicitQuestionRanges(result.markdown), [[1, 105], [993, 999]]);
    assert.equal(countInstruments(result.markdown), 46);
    assert.match(result.markdown, /\*{0,2}9\.?\*{0,2} Siga o passo a passo/);
    assert.equal(result.textComparison.unauthorizedDifferences, 0);
  });

  test("preserva os espaços de resposta originais e sem perguntas sintéticas", () => {
    const result = convertFixture(ANEXO_I);
    assert.match(result.markdown, /^_{10,}$/m);
    const numbers = questionNumbersAtLineStart(result.markdown);
    for (const n of numbers) {
      assert.ok(
        (n >= 1 && n <= 105) || (n >= 993 && n <= 999),
        `pergunta fora do intervalo explícito: ${n}`,
      );
    }
  });
});

describe("tabelas, HTML permitido e imagens", () => {
  test("preserva gridSpan/vMerge e imagens referenciadas", () => {
    const buffer = buildComplexFixtureBuffer();
    const { markdownDir, assetsDir } = makeWorkspace();
    const result = convertDocxBuffer(buffer, {
      documentName: "fixture_complexo.docx",
      assetsDir,
      markdownDir,
      qrDir: sourceDir,
    });
    assert.match(result.markdown, /<td[^>]*colspan="?3"?/);
    assert.match(result.markdown, /<td[^>]*rowspan="?2"?/);
    assert.equal(result.textComparison.unauthorizedDifferences, 0);
    assert.equal(
      result.assets.every((asset) => result.markdown.includes(asset.relativePath)),
      true,
    );
  });

  test("tabela simples vira pipe table com escape de pipe e cabeçalho", () => {
    const buffer = buildComplexFixtureBuffer();
    const { markdownDir, assetsDir } = makeWorkspace();
    const result = convertDocxBuffer(buffer, {
      documentName: "fixture_complexo.docx",
      assetsDir,
      markdownDir,
      qrDir: sourceDir,
    });
    assert.match(result.markdown, /^\| Coluna A \| Coluna B \|$/m);
    assert.match(result.markdown, /^\| --- \| --- \|$/m);
    assert.match(result.markdown, /valor com \\| pipe/);
  });

  test("rejeita qualquer HTML fora da allow-list em todos os documentos", () => {
    for (const name of ALL_DOCX) {
      const result = convertFixture(name);
      const disallowed = findDisallowedHtml(result.markdown);
      assert.deepEqual(disallowed, [], `${name}: ${disallowed.slice(0, 3).join(" ")}`);
    }
  });
});

describe("headings, ênfases, hyperlinks e estrutura", () => {
  test("preserva hierarquia de headings do Anexo I e de caderno", () => {
    const anexoI = convertFixture(ANEXO_I);
    const h1 = (anexoI.markdown.match(/^# [^#]/gm) || []).length;
    const h2 = (anexoI.markdown.match(/^## [^#]/gm) || []).length;
    assert.equal(h1, 53);
    assert.equal(h2, 12);
    const caderno = convertFixture(CADERNO_49);
    assert.equal((caderno.markdown.match(/^#{1,3} /gm) || []).length, 44);
  });

  test("mantêm ênfases e escapam pipes no texto corrido", () => {
    const buffer = buildComplexFixtureBuffer();
    const { markdownDir, assetsDir } = makeWorkspace();
    const result = convertDocxBuffer(buffer, {
      documentName: "fixture_complexo.docx",
      assetsDir,
      markdownDir,
      qrDir: sourceDir,
    });
    assert.match(result.markdown, /\*\*negrito\*\*/);
    assert.match(result.markdown, /\*itálico\*/);
    assert.match(result.markdown, /# Título do Documento/);
    assert.doesNotMatch(result.markdown, /\n\n\n/);
  });

  test("hyperlink do mapa aponta para a URL OSM nos anexos", () => {
    const result = convertFixture(ANEXO_II);
    assert.ok(result.markdown.includes(`[${OSM_MAP_URL}](${OSM_MAP_URL})`));
    assert.ok(!result.markdown.includes(MY_MAPS_URL));
  });

  test("quebras de página viram separador de seção ---", () => {
    const anexoII = convertFixture(ANEXO_II);
    assert.equal((anexoII.markdown.match(/^---$/gm) || []).length, 4);
    const decreto = convertFixture(DECRETO);
    assert.equal((decreto.markdown.match(/^---$/gm) || []).length, 2);
  });
});

describe("adaptações literais registradas", () => {
  test("decree mantém My Maps original e referencia QR existentes por hash", () => {
    const result = convertFixture(DECRETO);
    const escapedMyMaps = MY_MAPS_URL.replace(/&/g, "&amp;");
    assert.ok(result.markdown.includes(escapedMyMaps));
    assert.ok(result.assets.some((asset) => asset.fileName === "qr_5_mapa_dos_imoveis.png" && asset.reusedQr));
    assert.ok(result.markdown.includes("../assets/01_decreto_programa_escritores_do_futuro_image1.jpeg"));
    assert.equal(
      result.assets.every((asset) => result.markdown.includes(asset.relativePath)),
      true,
    );
    assert.equal(
      result.assets.filter((asset) => asset.reusedQr).length,
      6,
    );
    const osmAdaptation = result.adaptations.find((item) => item.rule === "osm-map-guidance");
    assert.equal(osmAdaptation.occurrences, 0);
  });

  test("anexos substituem extensões .docx, palavra docx e orientação de mapa", () => {
    const caderno = convertFixture(CADERNO_49);
    assert.doesNotMatch(caderno.markdown, /\.docx\b/);
    assert.doesNotMatch(caderno.markdown, /(^|[^.\w/])docx([^.\w]|$)/i);
    assert.ok(caderno.markdown.includes("anexo_III_caderno_documento_49.md"));
    assert.ok(!caderno.markdown.includes(MY_MAPS_URL));
    assert.equal(caderno.textComparison.unauthorizedDifferences, 0);
  });

  test("orientação OSM só nos anexos que trazem o link do mapa", () => {
    const regras = convertFixture(REGRAS_COMUNS);
    assert.ok(regras.markdown.includes(MAP_GUIDANCE_PROFILES[2].introNew.trim()));
    assert.ok(regras.markdown.includes(`[${OSM_MAP_URL}](${OSM_MAP_URL})`));
    assert.ok(!regras.markdown.includes(MY_MAPS_URL));
    const caderno = convertFixture(CADERNO_49);
    assert.equal(
      caderno.adaptations.find((item) => item.rule === "osm-map-guidance").occurrences,
      0,
    );
  });

  test("regras comuns aplicam as sentenças literais de apresentação", () => {
    const result = convertFixture(REGRAS_COMUNS);
    assert.match(result.markdown, /Um arquivo Markdown para cada documento/);
    assert.match(result.markdown, /Formatação: estrutura Markdown, com headings/);
    assert.match(result.markdown, /em tabela Markdown\./);
    assert.match(result.markdown, /Cada anexo começa com heading próprio/);
    assert.match(result.markdown, /vêm como itens de lista\./);
    assert.match(result.markdown, /Se você não puder gerar arquivo nenhum, escreva o texto na resposta/);
    assert.doesNotMatch(result.markdown, /(^|[^.\w/])docx([^.\w]|$)/i);
    assert.equal(result.assets.length, 3);
    assert.equal(result.textComparison.unauthorizedDifferences, 0);
  });

  test("instruções de nova página viram seção explícita", () => {
    const caderno = convertFixture(CADERNO_49);
    assert.match(caderno.markdown, /em seção própria, separada por heading e ---/);
    assert.doesNotMatch(caderno.markdown, /nova página/i);
  });

  test("Anexo I aplica a regra de formatação Markdown", () => {
    const result = convertFixture(ANEXO_I);
    assert.match(result.markdown, /Formatação\. .*use estrutura Markdown consistente/);
    assert.match(result.markdown, /anexo_III_regras_comuns\.md/);
    assert.equal(result.adaptations.length > 0, true);
  });
});

describe("migração completa e manifesto", () => {
  test("converte os 33 DOCX sem divergência não autorizada", () => {
    const { markdownDir, assetsDir } = makeWorkspace();
    const results = ALL_DOCX.map((name) => {
      const source = readFileSync(join(docxOriginalDir, name));
      return convertDocxBuffer(source, {
        documentName: name,
        assetsDir,
        markdownDir,
        qrDir: sourceDir,
      });
    });
    assert.equal(results.length, 33);
    for (const result of results) {
      assert.equal(
        result.textComparison.unauthorizedDifferences,
        0,
        `${result.documentName}: ${JSON.stringify(result.textComparison.divergences?.slice(0, 2))}`,
      );
    }
  });

  test("manifesto declara cobertura parcial das adaptações normativas pendentes", () => {
    const { base, markdownDir, assetsDir } = makeWorkspace();
    const manifestPath = join(base, "migracao", "document-manifest.json");
    runMigration({
      sourceDir: docxOriginalDir,
      markdownDir,
      assetsDir,
      manifestPath,
      qrDir: sourceDir,
    });
    const manifest = JSON.parse(readFileSync(manifestPath, "utf8"));
    assert.equal(manifest.humanReviewStatus, "pending");
    const disclosure = manifest.normativeAdaptationDisclosure;
    assert.ok(disclosure, "manifesto deve declarar as adaptações normativas pendentes");
    assert.match(disclosure.statement, /cobertura PARCIAL/i);
    assert.match(disclosure.statement, /revisão humana/i);
    assert.match(disclosure.statement, /antes da remoção dos DOCX originais/i);
    assert.equal(manifest.humanReviewStatus, "pending");
    assert.equal(Array.isArray(disclosure.pendingPhysicalPresentationRules), true);
    assert.ok(
      disclosure.pendingPhysicalPresentationRules.length > 0,
      "lista de regras pendentes não pode ser vazia",
    );
    // IDs individuais inequívocos de apresentação física retida.
    for (const id of ["[1.5.2]", "[1.5.4]", "[1.5.13]", "[1.6.2]", "[1.6.11]"]) {
      assert.ok(
        disclosure.pendingPhysicalPresentationRules.includes(id),
        `${id} deve constar como pendente`,
      );
    }
    // Cobertura verificada: toda regra [1.5.x]/[1.6.x] que ainda tem marcador
    // físico no Markdown gerado aparece na lista de pendentes.
    const regrasMarkdown = readFileSync(join(markdownDir, "anexo_III_regras_comuns.md"), "utf8");
    const PHYSICAL =
      /A4|margem|fonte|Arial|corpo|negrito|centraliz|cabeçalho|rodap[eé]|p[aá]gina|recuo|espa[çc]amento|paisagem|retrato|\bpg\./i;
    for (const block of regrasMarkdown.split(/\n\n+/)) {
      const match = block.match(/^\*{0,3}\[(1\.[56]\.\d+)\]\*{0,3}/);
      if (match && PHYSICAL.test(block)) {
        assert.ok(
          disclosure.pendingPhysicalPresentationRules.includes(`[${match[1]}]`),
          `[${match[1]}] tem marcador físico e deve estar no disclosure`,
        );
      }
    }
    // Regras já adaptadas pela tabela literal não podem ser listadas como pendentes.
    assert.ok(!disclosure.pendingPhysicalPresentationRules.includes("[1.5.12]"));
    assert.ok(!disclosure.pendingPhysicalPresentationRules.includes("[1.3.6]"));
  });

  test("manifesto registra a realocação literal de links com hashes de conversão inicial e canônicos distintos", () => {
    const { base, markdownDir, assetsDir } = makeWorkspace();
    const manifestPath = join(base, "migracao", "document-manifest.json");
    runMigration({
      sourceDir: docxOriginalDir,
      markdownDir,
      assetsDir,
      manifestPath,
      qrDir: sourceDir,
    });
    const manifest = JSON.parse(readFileSync(manifestPath, "utf8"));

    assert.equal(manifest.humanReviewStatus, "pending");
    const relocation = manifest.linkRelocation;
    assert.ok(relocation, "manifesto deve registrar a realocação literal de links");
    const fromRules = relocation.rules.map((rule) => rule.from);
    assert.ok(fromRules.includes("](../assets/"), "regra de assets extraídos registrada");
    assert.ok(fromRules.includes("](../../qr_"), "regra de QR codes do decreto registrada");
    assert.ok(
      relocation.rules.map((rule) => rule.to).includes("](./assets/"),
      "destino ./assets/ registrado",
    );

    const affected = new Set([
      "01_decreto_programa_escritores_do_futuro.md",
      "anexo_III_regras_comuns.md",
    ]);
    assert.equal(manifest.documents.length, 33);
    for (const doc of manifest.documents) {
      assert.match(doc.canonicalMarkdownSha256, /^[0-9a-f]{64}$/);
      if (affected.has(doc.markdownName)) {
        assert.notEqual(
          doc.canonicalMarkdownSha256,
          doc.markdownSha256,
          `${doc.markdownName}: hash canônico deve diferir da conversão inicial`,
        );
      } else {
        assert.equal(doc.canonicalMarkdownSha256, doc.markdownSha256);
      }
      // Hash do DOCX original preservado (registro histórico de migração).
      const docxBuffer = readFileSync(join(docxOriginalDir, doc.documentName));
      assert.equal(doc.sourceSha256, sha256(docxBuffer));
      // Os bytes canônicos atuais batem com o hash canônico registrado.
      const canonicalBuffer = readFileSync(join(sourceDir, doc.markdownName));
      assert.equal(
        sha256(canonicalBuffer),
        doc.canonicalMarkdownSha256,
        `${doc.markdownName} deve bater com o manifesto`,
      );
    }
  });

  test("runner gera 33 markdowns, assets e manifesto congelado com revisão pending", () => {
    const { base, markdownDir, assetsDir } = makeWorkspace();
    const manifestPath = join(base, "migracao", "document-manifest.json");
    const summary = runMigration({
      sourceDir: docxOriginalDir,
      markdownDir,
      assetsDir,
      manifestPath,
      qrDir: sourceDir,
    });
    assert.equal(summary.documents, 33);
    assert.equal(summary.unauthorizedDifferences, 0);
    const mdFiles = readdirSync(markdownDir).filter((name) => name.endsWith(".md"));
    assert.equal(mdFiles.length, 33);
    assert.ok(existsSync(manifestPath));
    const manifest = JSON.parse(readFileSync(manifestPath, "utf8"));
    assert.equal(manifest.humanReviewStatus, "pending");
    assert.equal(manifest.documents.length, 33);
    for (const doc of manifest.documents) {
      assert.ok(doc.sourceSha256 && doc.markdownSha256);
      assert.equal(doc.textComparison.unauthorizedDifferences, 0);
      assert.equal(doc.review.status, "pending");
    }
    const anexoIEntry = manifest.documents.find((doc) => doc.documentName === ANEXO_I);
    assert.equal(anexoIEntry.counts.questions, 112);
    assert.equal(anexoIEntry.counts.instruments, 46);
  });
});
