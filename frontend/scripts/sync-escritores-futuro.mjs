import { existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import {
  ANEXO_I_FILENAME,
  ANEXO_II_FILENAME,
  CADERNO_NAME_RE,
  DECRETO_FILENAME,
  MANDATORY_ANEXO_III_FILES,
  MAP_GUIDANCE_LEGACY_SNIPPETS,
  MAP_GUIDANCE_PROFILES,
  OSM_MAP_URL,
  REGRAS_COMUNS_FILENAME,
  buildAnexoIModel,
  collectRelativeAssetRefs,
  compileAnexoITemplate,
  sha256Hex,
} from "./lib/escritores-markdown.mjs";
import {
  prepareMunicipalDataset,
  writeMunicipalDatasetOutputs,
} from "./lib/municipal-geojson.mjs";

const DEFAULT_ROOT_DIR = resolve(import.meta.dirname, "..", "..");

const PUBLIC_BASE = "escritores-do-futuro";
const MY_MAPS_PATTERNS = [/google\.com\/maps/i, /mymaps/i, /mid=1ycDIvc9fiY_VxfOiQMfms3F8NHsOvz4/i];
const ASSET_REF_PREFIX = "./";
const ASSET_CANONICAL_PREFIX = "assets/";

function compareByName(a, b) {
  return a.name.localeCompare(b.name);
}

function documentKind(name, webEditionNames) {
  if (!webEditionNames.has(name)) return "caderno";
  if (name === ANEXO_I_FILENAME) return "anexo-i";
  if (name === ANEXO_II_FILENAME) return "anexo-ii";
  return "regras-comuns";
}

function countOccurrences(haystack, needle) {
  return haystack.split(needle).length - 1;
}

function assertNoMyMaps(content, label) {
  for (const pattern of MY_MAPS_PATTERNS) {
    if (pattern.test(content)) {
      throw new Error(`My Maps não permitido em ${label}: restou URL de Google Maps no anexo ativo`);
    }
  }
}

function assertMapGuidance(content, label) {
  const matchingProfiles = MAP_GUIDANCE_PROFILES.filter(
    (profile) =>
      countOccurrences(content, profile.introNew) === 1 &&
      countOccurrences(content, profile.postNew) === 1,
  );
  if (matchingProfiles.length !== 1) {
    throw new Error(
      `Orientação de mapa ausente ou ambígua em ${label}: texto de orientação esperado não encontrado`,
    );
  }
  if (!content.includes(OSM_MAP_URL)) {
    throw new Error(`Link do mapa público ausente em ${label}: ${OSM_MAP_URL}`);
  }
  for (const snippet of MAP_GUIDANCE_LEGACY_SNIPPETS) {
    if (content.includes(snippet)) {
      throw new Error(`Orientação antiga de mapa em ${label}: restou trecho "${snippet}"`);
    }
  }
}

function readCanonicalSources(sourceDir, rootEntries) {
  const activeDocx = rootEntries
    .filter((name) => name.toLowerCase().endsWith(".docx"))
    .sort();
  if (activeDocx.length > 0) {
    throw new Error(
      `DOCX ativo na fonte canônica (${activeDocx.join(", ")}): arquive os originais em ` +
        `escritores-do-futuro/migracao/docx-original/ e edite os Markdown canônicos.`,
    );
  }
  if (!existsSync(join(sourceDir, DECRETO_FILENAME))) {
    throw new Error(`Documento-fonte ausente: ${DECRETO_FILENAME}`);
  }

  const readSource = (name) => {
    const filePath = join(sourceDir, name);
    if (!existsSync(filePath)) {
      throw new Error(`Documento-fonte ausente: ${name}`);
    }
    const content = readFileSync(filePath, "utf8");
    if (content.length === 0) {
      throw new Error(`Documento-fonte vazio: ${name}`);
    }
    return content;
  };

  const cadernoNames = rootEntries.filter((name) => CADERNO_NAME_RE.test(name)).sort();
  const sourceContents = new Map();
  const rememberSource = (name, content) => {
    sourceContents.set(name, content);
    return content;
  };

  const anexoISource = rememberSource(ANEXO_I_FILENAME, readSource(ANEXO_I_FILENAME));
  rememberSource(ANEXO_II_FILENAME, readSource(ANEXO_II_FILENAME));
  rememberSource(REGRAS_COMUNS_FILENAME, readSource(REGRAS_COMUNS_FILENAME));
  for (const mandatoryName of MANDATORY_ANEXO_III_FILES) {
    rememberSource(mandatoryName, readSource(mandatoryName));
  }
  for (const name of cadernoNames) {
    rememberSource(name, readSource(name));
  }

  return { sourceContents, anexoISource, cadernoNames };
}

function validateCanonicalDocuments(
  sourceDir,
  activeNames,
  webEditionNames,
  sourceContents,
) {
  const assetPathsByDocument = new Map();
  const canonicalAssetPaths = new Map();
  for (const name of activeNames) {
    const content = sourceContents.get(name);
    assertNoMyMaps(content, name);
    if (webEditionNames.has(name)) {
      assertMapGuidance(content, name);
    }

    const assetPaths = collectRelativeAssetRefs(content);
    for (const ref of assetPaths) {
      if (!ref.startsWith(`${ASSET_REF_PREFIX}${ASSET_CANONICAL_PREFIX}`)) {
        throw new Error(
          `Referência de asset inválida em ${name}: ${ref} (use ${ASSET_REF_PREFIX}${ASSET_CANONICAL_PREFIX}<arquivo>)`,
        );
      }
      const canonicalRelative = ref.slice(ASSET_REF_PREFIX.length);
      if (!/^assets\/[^/]+$/.test(canonicalRelative)) {
        throw new Error(`Referência de asset inválida em ${name}: ${ref}`);
      }
      // Resolve na raiz canônica: ./assets/<arquivo> a partir de escritores-do-futuro/.
      const canonicalPath = resolve(join(sourceDir, ref));
      if (!existsSync(canonicalPath)) {
        throw new Error(`Asset ausente em ${name}: ${ref}`);
      }
      canonicalAssetPaths.set(canonicalRelative, canonicalPath);
    }
    assetPathsByDocument.set(name, assetPaths);
  }
  return { assetPathsByDocument, canonicalAssetPaths };
}

function writePublicDocuments({
  frontendDir,
  activeNames,
  sourceContents,
  canonicalAssetPaths,
  modeloMarkdown,
  fullModel,
}) {
  const publicEscritoresDir = join(frontendDir, "public", PUBLIC_BASE);
  const anexosDir = join(publicEscritoresDir, "anexos");
  // Mantém os links ./assets/ dos anexos no mesmo layout usado pelo ZIP.
  const assetsDir = join(anexosDir, "assets");
  const legacyAssetsDir = join(publicEscritoresDir, "assets");
  const modelosDir = join(publicEscritoresDir, "modelos");
  const modelPath = join(frontendDir, "src", "data", "escritores-futuro", "anexo-i.generated.json");

  mkdirSync(anexosDir, { recursive: true });
  for (const entry of readdirSync(anexosDir)) {
    if (entry.endsWith(".md")) rmSync(join(anexosDir, entry));
  }
  for (const name of activeNames) {
    writeFileSync(join(anexosDir, name), sourceContents.get(name), "utf8");
  }

  rmSync(assetsDir, { recursive: true, force: true });
  mkdirSync(assetsDir, { recursive: true });
  for (const [canonicalRelative, canonicalPath] of [...canonicalAssetPaths.entries()].sort(
    ([left], [right]) => left.localeCompare(right),
  )) {
    writeFileSync(join(assetsDir, canonicalRelative.replace(/^assets\//, "")), readFileSync(canonicalPath));
  }
  // Limpa o layout público anterior, com assets na raiz de escritores-do-futuro/.
  rmSync(legacyAssetsDir, { recursive: true, force: true });

  mkdirSync(modelosDir, { recursive: true });
  writeFileSync(join(modelosDir, "anexo_I_modelo.md"), modeloMarkdown, "utf8");

  mkdirSync(dirname(modelPath), { recursive: true });
  writeFileSync(modelPath, `${JSON.stringify(fullModel, null, 2)}\n`);
  return modelPath;
}

/**
 * Sincroniza os Markdowns canônicos do Escritores do Futuro para o frontend.
 * O sync apenas valida e copia bytes: patches de mapa e adaptações normativas
 * já estão gravados nos arquivos-fonte (document-manifest.json).
 *
 * @param {{ rootDir?: string, frontendDir?: string, municipalPropertyMap?: import("../src/lib/escritores-futuro/geojson.ts").MunicipalPropertyMap }} [options]
 */
export function syncEscritoresFuturo({
  rootDir = DEFAULT_ROOT_DIR,
  frontendDir = resolve(rootDir, "frontend"),
  municipalPropertyMap = undefined,
} = {}) {
  const sourceDir = join(rootDir, "escritores-do-futuro");

  const rootEntries = readdirSync(sourceDir);
  const { sourceContents, anexoISource, cadernoNames } = readCanonicalSources(
    sourceDir,
    rootEntries,
  );

  // Modelo estrutural do Anexo I: falha antes de qualquer escrita.
  const model = buildAnexoIModel(anexoISource);
  const modeloMarkdown = compileAnexoITemplate(anexoISource);

  for (const item of model.instruments) {
    if (!existsSync(join(sourceDir, item.caderno))) {
      throw new Error(`Caderno referenciado pelo instrumento da pergunta ${item.questionNumber} ausente: ${item.caderno}`);
    }
  }

  const activeNames = [ANEXO_I_FILENAME, ANEXO_II_FILENAME, REGRAS_COMUNS_FILENAME, ...cadernoNames];
  const webEditionNames = new Set([ANEXO_I_FILENAME, ANEXO_II_FILENAME, REGRAS_COMUNS_FILENAME]);

  // Validação por documento ativo: My Maps, orientação OSM e assets relativos.
  const { assetPathsByDocument, canonicalAssetPaths } = validateCanonicalDocuments(
    sourceDir,
    activeNames,
    webEditionNames,
    sourceContents,
  );

  // Catálogo de documentos: cópia byte a byte da fonte canônica.
  const documents = activeNames.map((name) => {
    const buffer = Buffer.from(sourceContents.get(name), "utf8");
    const hash = sha256Hex(buffer);
    const kind = documentKind(name, webEditionNames);
    return {
      name,
      path: `/escritores-do-futuro/anexos/${name}`,
      publicPath: `/escritores-do-futuro/anexos/${name}`,
      sourceSha256: hash,
      sha256: hash,
      bytes: buffer.byteLength,
      assetPaths: assetPathsByDocument.get(name),
      kind,
      required: MANDATORY_ANEXO_III_FILES.includes(name),
    };
  });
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

  // Gravação: tudo validado acima; nenhuma saída parcial em caso de falha.
  const modelPath = writePublicDocuments({
    frontendDir,
    activeNames,
    sourceContents,
    canonicalAssetPaths,
    modeloMarkdown,
    fullModel,
  });

  const municipalPaths = writeMunicipalDatasetOutputs(municipalPrepared, { frontendDir });

  for (const [name, content] of sourceContents) {
    if (sha256Hex(readFileSync(join(sourceDir, name))) !== sha256Hex(Buffer.from(content, "utf8"))) {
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
    `sync-escritores-futuro: ${result.documentCount} documentos Markdown em anexos/, modelo em ${result.modelPath} e ${result.municipalFeatureCount} imóveis municipais em ${result.municipalGeojsonPath}`,
  );
}
