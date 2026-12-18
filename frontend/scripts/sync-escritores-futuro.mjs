import { existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import {
  ANEXO_I_FILENAME,
  ANEXO_II_FILENAME,
  MANDATORY_ANEXO_III_FILES,
  REGRAS_COMUNS_FILENAME,
  buildAnexoIModel,
  compileAnexoITemplate,
  createWebEdition,
  sha256Hex,
} from "./lib/escritores-docx.mjs";
import {
  prepareMunicipalDataset,
  writeMunicipalDatasetOutputs,
} from "./lib/municipal-geojson.mjs";

const DEFAULT_ROOT_DIR = resolve(import.meta.dirname, "..", "..");

function compareByName(a, b) {
  return a.name < b.name ? -1 : a.name > b.name ? 1 : 0;
}

/**
 * @param {{ rootDir?: string, frontendDir?: string, municipalPropertyMap?: import("../src/lib/escritores-futuro/geojson.ts").MunicipalPropertyMap }} [options]
 */
export function syncEscritoresFuturo({
  rootDir = DEFAULT_ROOT_DIR,
  frontendDir = resolve(rootDir, "frontend"),
  municipalPropertyMap = undefined,
} = {}) {
  const sourceDir = join(rootDir, "escritores-do-futuro");

  const readSource = (name) => {
    const filePath = join(sourceDir, name);
    if (!existsSync(filePath)) {
      throw new Error(`Documento-fonte ausente: ${name}`);
    }
    return readFileSync(filePath);
  };

  const sourceBuffers = new Map();
  const rememberSource = (name, buffer) => {
    sourceBuffers.set(name, buffer);
    return buffer;
  };

  const anexoISource = rememberSource(ANEXO_I_FILENAME, readSource(ANEXO_I_FILENAME));
  const anexoIISource = rememberSource(ANEXO_II_FILENAME, readSource(ANEXO_II_FILENAME));
  const regrasSource = rememberSource(REGRAS_COMUNS_FILENAME, readSource(REGRAS_COMUNS_FILENAME));

  const webEditions = new Map([
    [ANEXO_I_FILENAME, createWebEdition(anexoISource, ANEXO_I_FILENAME)],
    [ANEXO_II_FILENAME, createWebEdition(anexoIISource, ANEXO_II_FILENAME)],
    [REGRAS_COMUNS_FILENAME, createWebEdition(regrasSource, REGRAS_COMUNS_FILENAME)],
  ]);

  const modeloBuffer = createWebEdition(compileAnexoITemplate(anexoISource), ANEXO_I_FILENAME);
  const model = buildAnexoIModel(anexoISource);

  for (const item of model.instruments) {
    if (!existsSync(join(sourceDir, item.caderno))) {
      throw new Error(`Caderno referenciado pelo instrumento da pergunta ${item.questionNumber} ausente: ${item.caderno}`);
    }
  }

  const cadernoNames = readdirSync(sourceDir)
    .filter((name) => /^anexo_III_caderno[a-z0-9_]*\.docx$/.test(name))
    .sort();

  for (const mandatoryName of MANDATORY_ANEXO_III_FILES) {
    readSource(mandatoryName);
  }

  for (const name of cadernoNames) {
    rememberSource(name, readSource(name));
  }

  const publicBuffers = new Map();
  const documents = [];
  const publicEntries = [
    [ANEXO_I_FILENAME, "anexo-i"],
    [ANEXO_II_FILENAME, "anexo-ii"],
    [REGRAS_COMUNS_FILENAME, "regras-comuns"],
    ...cadernoNames.map((name) => [name, "caderno"]),
  ];

  for (const [name, kind] of publicEntries) {
    const buffer = webEditions.get(name) ?? sourceBuffers.get(name);
    publicBuffers.set(name, buffer);
    const publicUrl = `/escritores-do-futuro/anexos/${name}`;
    documents.push({
      name,
      path: publicUrl,
      publicPath: publicUrl,
      sourceSha256: sha256Hex(sourceBuffers.get(name)),
      sha256: sha256Hex(buffer),
      kind,
      required: MANDATORY_ANEXO_III_FILES.includes(name),
    });
  }
  documents.sort(compareByName);

  const sourceVersion = sha256Hex(
    documents.map((doc) => `${doc.name}:${doc.sourceSha256}`).join("\n"),
  );

  const fullModel = {
    ...model,
    documents,
    sourceVersion,
  };

  const municipalPrepared = prepareMunicipalDataset({
    rootDir,
    propertyMap: municipalPropertyMap,
  });

  const anexosDir = join(frontendDir, "public", "escritores-do-futuro", "anexos");
  const modelosDir = join(frontendDir, "public", "escritores-do-futuro", "modelos");
  const modelPath = join(frontendDir, "src", "data", "escritores-futuro", "anexo-i.generated.json");

  rmSync(anexosDir, { recursive: true, force: true });
  mkdirSync(anexosDir, { recursive: true });
  for (const [name, buffer] of publicBuffers) {
    writeFileSync(join(anexosDir, name), buffer);
  }

  mkdirSync(modelosDir, { recursive: true });
  writeFileSync(join(modelosDir, "anexo_I_modelo.docx"), modeloBuffer);

  mkdirSync(dirname(modelPath), { recursive: true });
  writeFileSync(modelPath, `${JSON.stringify(fullModel, null, 2)}\n`);

  const municipalPaths = writeMunicipalDatasetOutputs(municipalPrepared, { frontendDir });

  for (const [name, originalBuffer] of sourceBuffers) {
    if (sha256Hex(readFileSync(join(sourceDir, name))) !== sha256Hex(originalBuffer)) {
      throw new Error(`Fonte canônica alterada durante o sync: ${name}`);
    }
  }

  return {
    modelPath,
    documentCount: documents.length,
    ...municipalPaths,
    municipalFeatureCount: municipalPrepared.dataset.features.length,
  };
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const result = syncEscritoresFuturo({
    rootDir: DEFAULT_ROOT_DIR,
    frontendDir: resolve(DEFAULT_ROOT_DIR, "frontend"),
  });
  console.log(
    `sync-escritores-futuro: ${result.documentCount} documentos em anexos/, modelo em ${result.modelPath} e ${result.municipalFeatureCount} imóveis municipais em ${result.municipalGeojsonPath}`,
  );
}
