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
import { dirname, join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, describe, expect, it, test } from "vitest";

import {
  ANEXO_I_FILENAME,
  ANEXO_II_FILENAME,
  MANDATORY_ANEXO_III_FILES,
  OSM_MAP_URL,
  REGRAS_COMUNS_FILENAME,
  buildAnexoIModel,
  collectRelativeAssetRefs,
  compileAnexoITemplate,
} from "./lib/escritores-markdown.mjs";
import { syncEscritoresFuturo } from "./sync-escritores-futuro.mjs";

const frontendDir = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const rootDir = resolve(frontendDir, "..");
const sourceDir = join(rootDir, "escritores-do-futuro");
const archiveDir = join(sourceDir, "migracao", "docx-original");

const ANEXO_I_PATH = join(sourceDir, ANEXO_I_FILENAME);
const DECRETO_NAME = "01_decreto_programa_escritores_do_futuro.md";
const MY_MAPS_URL =
  "https://www.google.com/maps/d/edit?mid=1ycDIvc9fiY_VxfOiQMfms3F8NHsOvz4&usp=sharing";
const WEB_EDITION_NAMES = [ANEXO_I_FILENAME, ANEXO_II_FILENAME, REGRAS_COMUNS_FILENAME];

const MAP_GUIDANCE = {
  [ANEXO_I_FILENAME]: [
    "Antes de responder, consulte o mapa público no OpenStreetMap (mapa-base aberto) e, apenas quando publicados oficialmente nesta página, os dados cadastrais municipais de imóveis: ",
    "Use o mapa-base do OpenStreetMap para explorar o território e escolher onde a sua ideia pode acontecer. Dados municipais de matrícula, uso e ocupação só aparecem quando a base oficial estiver publicada; caso ainda não estejam, preencha manualmente endereço, bairro, ponto de referência ou coordenadas do local sem inventar matrícula.",
  ],
  [ANEXO_II_FILENAME]: [
    "Antes de responder, consulte o mapa público no OpenStreetMap (mapa-base aberto) e, apenas quando publicados oficialmente nesta página, os dados cadastrais municipais de imóveis: ",
    ". Use o mapa para apoiar a escolha do local da ideia e, quando a base municipal oficial estiver publicada, para consultar dados cadastrais publicados. Enquanto a base municipal não estiver publicada, informe manualmente endereço, bairro, ponto de referência ou coordenadas; não preencha matrícula sem fonte oficial.",
  ],
  [REGRAS_COMUNS_FILENAME]: [
    "Mapa público no OpenStreetMap (mapa-base aberto) e, apenas quando publicados oficialmente nesta página, dados cadastrais municipais de imóveis: ",
    ". Use-o para consultar contexto geográfico do OpenStreetMap e, somente quando a base municipal oficial estiver publicada, dados cadastrais de imóveis. Se a base ainda não estiver publicada, oriente preenchimento manual de endereço, bairro, referência ou coordenadas, sem presumir matrícula nem situação de cartório.",
  ],
};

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

function readCanonical(name) {
  return readFileSync(join(sourceDir, name));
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
    "anexo_I_modelo.md",
  );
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

function stripResponseLinesAfter(markdown, questionNumber) {
  const lines = markdown.split("\n");
  const qIndex = lines.findIndex((line) =>
    new RegExp(`^\\*\\*Pergunta ${questionNumber}\\. `).test(line),
  );
  assert.ok(qIndex >= 0, `Pergunta ${questionNumber} localizada na fixture`);
  let cursor = qIndex + 1;
  let removed = 0;
  while (cursor < lines.length && (lines[cursor] === "" || /^_{5,}$/.test(lines[cursor].trim()))) {
    if (/^_{5,}$/.test(lines[cursor].trim())) removed += 1;
    lines.splice(cursor, 1);
  }
  assert.ok(removed > 0, `espaços de resposta da pergunta ${questionNumber} removidos`);
  return lines.join("\n");
}

function placeholderLines(markdown) {
  return markdown
    .split("\n")
    .map((line) => line.trim())
    .filter((line) => /^\[\[q\d+\]\]$/.test(line));
}

function countPlaceholders(markdown) {
  return new Set(placeholderLines(markdown)).size;
}

function hasPlaceholder(markdown, questionNumber) {
  return markdown.includes(`[[q${questionNumber}]]`);
}

function allReferencedAssetsExist(targetFrontendDir, documents) {
  const publicRoot = join(targetFrontendDir, "public");
  for (const doc of documents) {
    for (const ref of doc.assetPaths) {
      const url = new URL(ref, `https://codaqui.dev${doc.publicPath}`);
      const resolved = join(publicRoot, url.pathname);
      if (!existsSync(resolved)) return false;
    }
  }
  return true;
}

describe("compileAnexoITemplate", () => {
  test("preserva a fonte, cria 105 placeholders e mantém 993–999 em branco", () => {
    const before = sha256(readCanonical(ANEXO_I_FILENAME));
    const source = readFileSync(ANEXO_I_PATH, "utf8");
    const underscoreLinesBefore = (source.match(/^_{5,}$/gm) || []).length;

    const template = compileAnexoITemplate(source);

    assert.equal(sha256(readCanonical(ANEXO_I_FILENAME)), before);
    assert.equal(countPlaceholders(template), 105);
    assert.equal(hasPlaceholder(template, 993), false);
    assert.equal(hasPlaceholder(template, 999), false);
    assert.match(template, /Pergunta 999\. Você colocou esta página/);
    assert.match(template, /\n\*{0,2}Pergunta 72\. Dê um nome à sua ideia\./);
    assert.equal((template.match(/^_{5,}$/gm) || []).length, underscoreLinesBefore - 105);
  });

  test("insere cada delimitador q1–q105 exatamente uma vez no primeiro espaço de resposta", () => {
    const source = readFileSync(ANEXO_I_PATH, "utf8");
    const template = compileAnexoITemplate(source);
    const allTags = placeholderLines(template);
    expect(allTags).toHaveLength(105);

    for (let n = 1; n <= 105; n++) {
      expect(allTags.filter((tag) => tag === `[[q${n}]]`)).toHaveLength(1);
    }
    for (let n = 993; n <= 999; n++) {
      expect(hasPlaceholder(template, n)).toBe(false);
      expect(template).toContain(`Pergunta ${n}.`);
    }

    expect(template).toContain("Pergunta 72. Dê um nome à sua ideia.");
    expect(template).toContain("Instruções para uma ferramenta");

    // Cada delimitador deve aparecer depois do enunciado correspondente e antes do próximo.
    const positions = [];
    for (let n = 1; n <= 105; n++) {
      const tagIndex = template.indexOf(`[[q${n}]]`);
      expect(tagIndex).toBeGreaterThan(-1);
      const questionIndex = template.indexOf(`Pergunta ${n}.`);
      expect(tagIndex).toBeGreaterThan(questionIndex);
      positions.push(tagIndex);
    }
    expect(positions).toEqual([...positions].sort((a, b) => a - b));
  });

  test("é determinístico e só substitui o primeiro espaço de resposta de cada pergunta", () => {
    const source = readFileSync(ANEXO_I_PATH, "utf8");
    const first = compileAnexoITemplate(source);
    const second = compileAnexoITemplate(source);
    expect(first).toBe(second);

    const sourceLines = source.split("\n");
    const templateLines = first.split("\n");
    expect(templateLines).toHaveLength(sourceLines.length);

    const changed = [];
    for (let index = 0; index < sourceLines.length; index++) {
      if (sourceLines[index] !== templateLines[index]) changed.push(index);
    }
    expect(changed).toHaveLength(105);
    const replacedTags = changed.map((index) => templateLines[index]);
    expect(new Set(replacedTags).size).toBe(105);
    for (const index of changed) {
      expect(templateLines[index]).toMatch(/^\[\[q\d+\]\]$/);
      expect(sourceLines[index]).toMatch(/^_{5,}$/);
    }

    expect(first).toContain(
      "**9.** Siga o passo a passo logo antes da pergunta 998 para assinar sua resposta.",
    );
    expect(first).toContain("**2. Arquivo do** Anexo III recebido junto");
    expect(first).not.toContain("[[q993]]");
  });

  test("falha em Markdown inválido ou pergunta sem espaço de resposta", () => {
    expect(() => compileAnexoITemplate("não é o Anexo I")).toThrow(/Anexo I|Pergunta/i);
    expect(() => compileAnexoITemplate(Buffer.from("docx"))).toThrow(/Markdown/i);

    const withoutSpace = stripResponseLinesAfter(readFileSync(ANEXO_I_PATH, "utf8"), 73);
    expect(() => compileAnexoITemplate(withoutSpace)).toThrow(/resposta/i);
  });
});

describe("buildAnexoIModel", () => {
  it("extrai 999 perguntas no mapa, 46 instrumentos com cadernos .md e o hash da fonte", () => {
    const source = readFileSync(ANEXO_I_PATH, "utf8");
    const model = buildAnexoIModel(source);

    expect(Object.keys(model.questions)).toHaveLength(999);
    expect(model.questions[1].number).toBe(1);
    expect(model.questions[72].prompt).toContain("Dê um nome");
    expect(model.questions[73].prompt).toContain("Que problema");
    expect(model.questions[993].prompt.length).toBeGreaterThan(0);
    expect(model.questions[999].prompt).toContain("PDF");
    expect(model.questions[105].step).toBe(3);
    expect(model.questions[993].step).toBe(4);
    expect(model.questions[106].inAnexoI).toBe(false);
    expect(model.questions[992].inAnexoI).toBe(false);

    expect(model.instruments).toHaveLength(46);
    expect(new Set(model.instruments.map((item) => item.id)).size).toBe(46);
    expect(new Set(model.instruments.map((item) => item.questionNumber)).size).toBe(46);
    expect(new Set(model.instruments.map((item) => item.caderno)).size).toBe(27);
    for (const item of model.instruments) {
      expect(typeof item.id).toBe("string");
      expect(item.id.length).toBeGreaterThan(0);
      expect(Number.isInteger(item.questionNumber)).toBe(true);
      expect(item.title.length).toBeGreaterThan(0);
      expect(item.prompt.length).toBeGreaterThan(0);
      expect(item.caderno).toMatch(/^anexo_III_caderno.*\.md$/);
      expect(item.caderno).not.toMatch(/\.docx$/);
      expect(existsSync(join(sourceDir, item.caderno))).toBe(true);
    }

    const subvencao = model.instruments.find((item) => item.questionNumber === 7);
    expect(subvencao.title).toBe("Subvenção econômica");
    expect(subvencao.caderno).toBe("anexo_III_caderno_documentos_14_a_17.md");
    expect(model.sourceSha256).toBe(sha256(source));
    expect("documents" in model).toBe(false);
    expect("sourceVersion" in model).toBe(false);
  });

  it("rejeita Markdown sem uma das perguntas obrigatórias do Anexo I", () => {
    const broken = readFileSync(ANEXO_I_PATH, "utf8")
      .split("\n")
      .filter((line) => !line.startsWith("**Pergunta 999."))
      .join("\n");
    expect(() => buildAnexoIModel(broken)).toThrow(/999|Pergunta/i);
  });
});

describe("syncEscritoresFuturo", () => {
  it("copia Markdown sem reescrever, publica assets e mantém originais arquivados", () => {
    const beforeHashes = new Map(
      readdirSync(sourceDir, { withFileTypes: true })
        .filter((entry) => entry.isFile())
        .map((entry) => [entry.name, sha256(readFileSync(join(sourceDir, entry.name)))]),
    );
    const tempFrontend = makeTempDir("escritores-public-");
    const result = syncEscritoresFuturo({ rootDir, frontendDir: tempFrontend });

    expect(result.documentCount).toBe(32);

    const model = JSON.parse(readFileSync(result.modelPath, "utf8"));
    expect(model.documents).toHaveLength(32);

    const names = model.documents.map((doc) => doc.name);
    expect(new Set(names).size).toBe(32);
    for (const name of names) {
      expect(name).toMatch(/\.md$/);
      expect(name).not.toMatch(/\.docx$/);
    }

    // Decreto canônico fica fora do catálogo e fora do público.
    expect(names).not.toContain(DECRETO_NAME);
    expect(existsSync(publicDocumentPath(tempFrontend, DECRETO_NAME))).toBe(false);

    // Originais DOCX arquivados, fora do público e fora da raiz canônica.
    const archived = readdirSync(archiveDir).filter((name) => name.endsWith(".docx"));
    expect(archived).toHaveLength(33);
    expect(readdirSync(sourceDir).filter((name) => name.endsWith(".docx"))).toEqual([]);
    expect(existsSync(join(sourceDir, DECRETO_NAME))).toBe(true);

    for (const doc of model.documents) {
      const canonical = readCanonical(doc.name);
      const published = readFileSync(publicDocumentPath(tempFrontend, doc.name));
      expect(doc.path).toBe(`/escritores-do-futuro/anexos/${doc.name}`);
      expect(publicDocumentPath(tempFrontend, doc.name)).toBe(join(tempFrontend, "public", doc.path));
      assert.ok(published.equals(canonical), `${doc.name} deve ser cópia byte a byte da fonte`);
      expect(doc.sourceSha256).toBe(sha256(canonical));
      expect(doc.sha256).toBe(doc.sourceSha256);
      expect(doc.bytes).toBe(canonical.byteLength);
      expect(Array.isArray(doc.assetPaths)).toBe(true);
      expect(existsSync(result.modelPath)).toBe(true);
    }

    // Todos os assets relativos resolvem na raiz canônica e na URL pública
    // (publicação em anexos/assets/), com cópia pública byte a byte.
    expect(allReferencedAssetsExist(tempFrontend, model.documents)).toBe(true);
    for (const doc of model.documents) {
      for (const ref of doc.assetPaths) {
        expect(ref).toMatch(/^\.\/assets\//);
        const canonicalAsset = join(sourceDir, ref);
        assert.equal(existsSync(canonicalAsset), true, `asset canônico existe: ${ref}`);
        const url = new URL(ref, `https://codaqui.dev${doc.publicPath}`);
        expect(url.pathname).toBe(`/escritores-do-futuro/anexos/${ref.slice(2)}`);
        const published = readFileSync(join(tempFrontend, "public", url.pathname));
        assert.ok(
          published.equals(readFileSync(canonicalAsset)),
          `asset ${ref} deve ser cópia byte a byte`,
        );
      }
    }

    // Modelo público com somente q1–q105, derivado do Anexo I canônico.
    const modeloPath = templatePublicPath(tempFrontend);
    assert.equal(existsSync(modeloPath), true);
    const modelo = readFileSync(modeloPath, "utf8");
    const expectedModelo = compileAnexoITemplate(readFileSync(ANEXO_I_PATH, "utf8"));
    expect(modelo).toBe(expectedModelo);
    expect(countPlaceholders(modelo)).toBe(105);
    expect(hasPlaceholder(modelo, 993)).toBe(false);
    expect(modelo).toContain(OSM_MAP_URL);
    expect(modelo).not.toMatch(/google\.com\/maps|mymaps/i);

    // Orientação OSM literal nos três documentos de edição web, My Maps em nenhum ativo.
    for (const name of WEB_EDITION_NAMES) {
      const published = readFileSync(publicDocumentPath(tempFrontend, name), "utf8");
      const guidance = MAP_GUIDANCE[name];
      expect(published, `${name} deve conter a URL OSM`).toContain(OSM_MAP_URL);
      for (const sentence of guidance) {
        expect(published, `${name} deve conter orientação literal`).toContain(sentence);
      }
      expect(published).not.toContain("registrados em cartório, com a matrícula");
      expect(published).not.toContain("matrícula do imóvel");
      expect(published).not.toContain("Use-o para conferir a matrícula");
    }
    for (const doc of model.documents) {
      const published = readFileSync(publicDocumentPath(tempFrontend, doc.name), "utf8");
      expect(published, `${doc.name} não deve conter My Maps`).not.toMatch(
        /google\.com\/maps|mymaps/i,
      );
      expect(published).not.toContain(MY_MAPS_URL);
    }

    for (const [name, hash] of beforeHashes) {
      expect(sha256(readFileSync(join(sourceDir, name)))).toBe(hash);
    }
  });

  it("resolve todas as imagens na raiz canônica e nos anexos públicos, com assets em ambos", () => {
    const tempFrontend = makeTempDir("escritores-assets-");
    const result = syncEscritoresFuturo({ rootDir, frontendDir: tempFrontend });
    const model = JSON.parse(readFileSync(result.modelPath, "utf8"));

    const publishedAssets = new Set();
    for (const doc of model.documents) {
      const canonicalMarkdown = readFileSync(join(sourceDir, doc.name), "utf8");
      const refs = collectRelativeAssetRefs(canonicalMarkdown);
      expect(new Set(refs), `${doc.name}: assetPaths deve listar todos os assets relativos`).toEqual(
        new Set(doc.assetPaths),
      );

      // Toda imagem Markdown do documento é relativa e está coberta por assetPaths.
      const images = canonicalMarkdown.match(/!\[[^\]]*\]\(([^)]+)\)/g) || [];
      for (const image of images) {
        const target = image.match(/\(([^)]+)\)/)?.[1] ?? "";
        expect(target, `${doc.name}: imagens devem usar links relativos`).toMatch(/^\.\/assets\//);
        expect(refs, `${doc.name}: imagem ${target} deve constar em assetPaths`).toContain(target);
      }

      for (const ref of refs) {
        // Resolve na raiz canônica (./assets/ a partir de escritores-do-futuro/).
        const canonicalAsset = join(sourceDir, ref);
        assert.equal(existsSync(canonicalAsset), true, `asset canônico existe: ${ref}`);
        // Resolve na URL pública a partir do documento publicado em anexos/.
        const url = new URL(ref, `https://codaqui.dev${doc.publicPath}`);
        expect(url.pathname.startsWith("/escritores-do-futuro/anexos/assets/")).toBe(true);
        const publicAsset = join(tempFrontend, "public", url.pathname);
        assert.equal(existsSync(publicAsset), true, `asset público existe: ${url.pathname}`);
        assert.ok(
          readFileSync(publicAsset).equals(readFileSync(canonicalAsset)),
          `asset público byte a byte com o canônico: ${ref}`,
        );
        publishedAssets.add(ref);
      }
    }
    expect(publishedAssets.size).toBeGreaterThan(0);

    // Decreto canônico: imagens e QRs da minuta resolvem na raiz canônica
    // (./assets/… e ./qr_*.png), sem publicação.
    const decreeMarkdown = readFileSync(join(sourceDir, DECRETO_NAME), "utf8");
    const decreeRefs = collectRelativeAssetRefs(decreeMarkdown);
    expect(decreeRefs.length).toBeGreaterThan(0);
    const decreeImages = decreeMarkdown.match(/!\[[^\]]*\]\(([^)]+)\)/g) || [];
    expect(new Set(decreeImages.map((image) => image.match(/\(([^)]+)\)/)?.[1] ?? ""))).toEqual(
      new Set(decreeRefs),
    );
    for (const ref of decreeRefs) {
      expect(ref).toMatch(/^\.\/(assets\/|qr_)/);
      assert.equal(
        existsSync(join(sourceDir, ref)),
        true,
        `asset do decreto existe na raiz canônica: ${ref}`,
      );
    }
    expect(existsSync(publicDocumentPath(tempFrontend, DECRETO_NAME))).toBe(false);
  });

  it("mantém nomes originais, três documentos obrigatórios, 29 cadernos e o decreto fora do catálogo", () => {
    const tempFrontend = makeTempDir("escritores-manifest-");
    const { modelPath, documentCount } = syncEscritoresFuturo({ rootDir, frontendDir: tempFrontend });
    const model = JSON.parse(readFileSync(modelPath, "utf8"));

    expect(Object.keys(model.questions)).toHaveLength(999);
    expect(model.instruments).toHaveLength(46);
    expect(model.documents).toHaveLength(documentCount);
    expect(documentCount).toBe(32);
    expect(model.sourceSha256).toBe(sha256(readCanonical(ANEXO_I_FILENAME)));
    expect(model.sourceVersion).toMatch(/^[0-9a-f]{64}$/);

    const required = model.documents.filter((doc) => doc.required);
    expect(required.map((doc) => doc.name).sort()).toEqual([...MANDATORY_ANEXO_III_FILES].sort());

    const cadernoNamesOnDisk = readdirSync(sourceDir).filter((name) =>
      /^anexo_III_caderno.*\.md$/.test(name),
    );
    expect(cadernoNamesOnDisk).toHaveLength(29);
    const anexosDir = join(tempFrontend, "public", "escritores-do-futuro", "anexos");
    const generatedNames = readdirSync(anexosDir).filter((name) => name.endsWith(".md")).sort();
    expect(generatedNames).toEqual([...WEB_EDITION_NAMES, ...cadernoNamesOnDisk].sort());

    const byKind = model.documents.reduce((acc, doc) => {
      acc[doc.kind] = (acc[doc.kind] ?? 0) + 1;
      return acc;
    }, {});
    expect(byKind).toEqual({ "anexo-i": 1, "anexo-ii": 1, "regras-comuns": 1, caderno: 29 });

    const modelo = readFileSync(templatePublicPath(tempFrontend), "utf8");
    expect(modelo).toContain(
      "**9.** Siga o passo a passo logo antes da pergunta 998 para assinar sua resposta.",
    );
    expect(modelo).toContain("**2. Arquivo do** Anexo III recebido junto");
  });

  it("é idempotente e recalcula sourceVersion agregada quando um caderno muda", () => {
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
      const target = join(dir, "anexo_III_caderno_documento_10.md");
      writeFileSync(target, `${readFileSync(target, "utf8")}\n`, "utf8");
    });
    const fixtureResult = syncEscritoresFuturo(fixture);
    const fixtureModel = JSON.parse(readFileSync(fixtureResult.modelPath, "utf8"));
    expect(fixtureModel.sourceVersion).not.toBe(firstModel.sourceVersion);
    expect(fixtureModel.sourceSha256).toBe(firstModel.sourceSha256);
    expect(fixtureResult.documentCount).toBe(32);
  });

  test("falha com DOCX ativo, My Maps ou link de asset ausente", () => {
    const docxAtivo = makeSourceFixture((dir) => {
      cpSync(
        join(archiveDir, "anexo_III_caderno_documento_52.docx"),
        join(dir, "anexo_III_caderno_documento_52.docx"),
      );
    });
    assert.throws(() => syncEscritoresFuturo(docxAtivo), /DOCX/i);
    expect(existsSync(join(docxAtivo.frontendDir, "public", "escritores-do-futuro", "anexos"))).toBe(
      false,
    );

    const comMyMaps = makeSourceFixture((dir) => {
      const target = join(dir, "anexo_III_caderno_documento_11.md");
      writeFileSync(target, `${readFileSync(target, "utf8")}\n${MY_MAPS_URL}\n`, "utf8");
    });
    assert.throws(() => syncEscritoresFuturo(comMyMaps), /My Maps|maps\.google/i);

    const assetAusente = makeSourceFixture((dir) => {
      rmSync(join(dir, "assets", "anexo_III_regras_comuns_image2.png"));
    });
    assert.throws(() => syncEscritoresFuturo(assetAusente), /asset/i);

    const linkQuebrado = makeSourceFixture((dir) => {
      const target = join(dir, REGRAS_COMUNS_FILENAME);
      writeFileSync(
        target,
        readFileSync(target, "utf8").replaceAll(
          "anexo_III_regras_comuns_image2.png",
          "anexo_III_regras_comuns_image_inexistente.png",
        ),
        "utf8",
      );
    });
    assert.throws(() => syncEscritoresFuturo(linkQuebrado), /asset/i);
    expect(
      existsSync(join(linkQuebrado.frontendDir, "public", "escritores-do-futuro", "anexos")),
    ).toBe(false);
  });

  test("falha em drift de orientação, pergunta sem resposta, caderno ausente ou Anexo I inválido", () => {
    const guidanceDriftByFile = {
      [ANEXO_I_FILENAME]: [
        ["Use o mapa-base do OpenStreetMap para explorar o território", "Use o mapa-base do OpenStreetMap para explorar a região"],
      ],
      [ANEXO_II_FILENAME]: [
        [". Use o mapa para apoiar a escolha do local da ideia", ". Use o mapa para escolher o local da ideia"],
      ],
      [REGRAS_COMUNS_FILENAME]: [
        ["Mapa público no OpenStreetMap (mapa-base aberto)", "Mapa público no OpenStreetMap (mapa aberto)"],
      ],
    };
    for (const name of WEB_EDITION_NAMES) {
      for (const [from, to] of guidanceDriftByFile[name] ?? []) {
        const driftFixture = makeSourceFixture((dir) => {
          const file = join(dir, name);
          const content = readFileSync(file, "utf8");
          assert.ok(content.includes(from), `fixture contém trecho de origem ${from}`);
          writeFileSync(file, content.replaceAll(from, to), "utf8");
        });
        assert.throws(
          () => syncEscritoresFuturo(driftFixture),
          /orienta|mapa/i,
          `deve falhar em source drift de orientação (${from}) em ${name}`,
        );
        assert.equal(
          existsSync(join(driftFixture.frontendDir, "public", "escritores-do-futuro", "anexos")),
          false,
          "não gera anexos parciais quando texto de orientação mudou",
        );
      }
    }

    const semResposta = makeSourceFixture((dir) => {
      const anexoIPath = join(dir, ANEXO_I_FILENAME);
      writeFileSync(
        anexoIPath,
        stripResponseLinesAfter(readFileSync(anexoIPath, "utf8"), 75),
        "utf8",
      );
    });
    assert.throws(() => syncEscritoresFuturo(semResposta), /resposta/i);

    const missingCaderno = makeSourceFixture((dir) => {
      rmSync(join(dir, "anexo_III_caderno_documento_31.md"));
    });
    assert.throws(() => syncEscritoresFuturo(missingCaderno), /caderno|ausente/i);

    const anexoIInvalido = makeSourceFixture((dir) => {
      writeFileSync(join(dir, ANEXO_I_FILENAME), Buffer.from("corrompido"));
    });
    assert.throws(() => syncEscritoresFuturo(anexoIInvalido), /Anexo I|Markdown|Pergunta|UTF-8/i);

    for (const fixture of [semResposta, missingCaderno, anexoIInvalido]) {
      expect(existsSync(join(fixture.frontendDir, "public", "escritores-do-futuro", "anexos"))).toBe(
        false,
      );
    }
  });

  it("está integrado ao sync:content (predev/prebuild) do frontend", () => {
    const pkg = JSON.parse(readFileSync(join(frontendDir, "package.json"), "utf8"));
    expect(pkg.scripts["sync:content"].endsWith("node scripts/sync-escritores-futuro.mjs")).toBe(true);
    expect(pkg.scripts.predev).toContain("sync:content");
    expect(pkg.scripts.prebuild).toContain("sync:content");
  });
});

describe("contrato público Markdown", () => {
  const generatedModelPath = join(frontendDir, "src", "data", "escritores-futuro", "anexo-i.generated.json");
  const publicPagePath = join(frontendDir, "src", "pages", "escritores-do-futuro", "index.astro");

  it("publica somente links Markdown e mantém fallback sem JS", () => {
    const model = JSON.parse(readFileSync(generatedModelPath, "utf8"));
    const staticDocumentLinks = model.documents.map((doc) => doc.publicPath);

    expect(staticDocumentLinks).toHaveLength(32);
    expect(staticDocumentLinks.every((href) => href.endsWith(".md"))).toBe(true);
    expect(staticDocumentLinks.some((href) => href.endsWith(".docx"))).toBe(false);

    // O fallback sem JavaScript da página é HTML estático renderizado a partir
    // desses mesmos links (nenhuma URL .docx pode aparecer na superfície).
    const page = readFileSync(publicPagePath, "utf8");
    expect(page).toContain("document.publicPath");
    expect(page).not.toMatch(/\.docx/i);
    expect(page).toContain('href="/escritores-do-futuro/mapa/"');
  });

  it("mantém originais arquivados e revisão humana pendente", () => {
    const archivedOriginals = readdirSync(archiveDir).filter((name) => name.endsWith(".docx"));
    expect(archivedOriginals).toHaveLength(33);

    // Registro histórico congelado da migração: a revisão humana nunca é
    // declarada concluída sem nome, data e evidência reais.
    const manifest = JSON.parse(readFileSync(join(sourceDir, "document-manifest.json"), "utf8"));
    expect(manifest.humanReviewStatus).toBe("pending");
    expect(manifest.review.log).toEqual([]);
  });

  it("não tem imports nem dependências de DOCX/XML no código permanente", () => {
    const pkg = JSON.parse(readFileSync(join(frontendDir, "package.json"), "utf8"));
    for (const name of ["docxtemplater", "pizzip", "fast-xml-parser"]) {
      expect(pkg.dependencies ?? {}, `dependência ${name} removida`).not.toHaveProperty(name);
      expect(pkg.devDependencies ?? {}, `devDependência ${name} removida`).not.toHaveProperty(name);
    }
    expect(pkg.dependencies).toHaveProperty("fflate");

    // Busca estrutural em src/ e scripts/: o código permanente não importa nem
    // instancia bibliotecas de DOCX/XML (o registro histórico de migração em
    // escritores-do-futuro/ pode mencionar DOCX e fica fora desta varredura).
    const importRe = new RegExp(
      String.raw`(?:import[\s\S]{0,200}?from\s*|import\s*\(\s*|require\(\s*)["'](?:docxtemplater|pizzip|fast-xml-parser)["']`,
    );
    const constructorRe = /\bnew\s+(?:PizZip|XMLParser|Docxtemplater)\s*\(/;
    const offenders = [];
    const scanDir = (dir) => {
      for (const entry of readdirSync(dir, { withFileTypes: true })) {
        const fullPath = join(dir, entry.name);
        if (entry.isDirectory()) {
          scanDir(fullPath);
          continue;
        }
        if (!/\.(?:mjs|ts|tsx|astro)$/.test(entry.name)) continue;
        const content = readFileSync(fullPath, "utf8");
        if (importRe.test(content) || constructorRe.test(content)) {
          offenders.push(relative(frontendDir, fullPath));
        }
      }
    };
    scanDir(join(frontendDir, "src"));
    scanDir(join(frontendDir, "scripts"));
    expect(offenders).toEqual([]);
  });
});
