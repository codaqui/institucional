import { zipSync } from "fflate";

import model from "../../data/escritores-futuro/anexo-i.generated.json";
import { selectKitDocuments } from "./catalog";
import { serializeDraft } from "./draft";
import { createFilledAnexoIMarkdown } from "./anexo-markdown";
import { buildConceptSummary, buildContinuationGuide } from "./guide";
import {
  normalizeWgs84Geometry,
  normalizeWgs84Position,
  sanitizeLocationForStatus,
} from "./location";
import type {
  IdeaDraftV1,
  KitDocumentRef,
  KitManifest,
  KitManifestFileEntry,
  LocationSource,
} from "./types";

export const ANEXO_I_TEMPLATE_PUBLIC_PATH =
  "/escritores-do-futuro/modelos/anexo_I_modelo.md" as const;

const FIXED_ZIP_DATE = new Date("2000-01-01T00:00:00.000Z");
const SOURCE_CRS_WGS84 = "EPSG:4326" as const;
const ASSET_REF_PATTERN = /^\.\/assets\/[^/]+$/;

const KIND_LABELS: Record<KitDocumentRef["kind"], string> = {
  "anexo-i": "Anexo I",
  "anexo-ii": "Anexo II",
  "regras-comuns": "Anexo III — regras comuns",
  caderno: "Anexo III — caderno",
};

type CanonicalDocument = (typeof model.documents)[number];

const CANONICAL_DOCUMENTS_BY_NAME: ReadonlyMap<string, CanonicalDocument> = new Map(
  model.documents.map((document) => [document.name, document]),
);

export interface KitAssets {
  templateMarkdown: string;
  documents: ReadonlyMap<string, Uint8Array>;
  assets: ReadonlyMap<string, Uint8Array>;
}

export interface KitAssetResponseLike {
  ok?: boolean;
  status?: number;
  arrayBuffer(): Promise<ArrayBuffer | Uint8Array>;
}

export type KitAssetFetcher = (
  url: string,
  init?: RequestInit,
) => Promise<KitAssetResponseLike>;

export type Position2D = [number, number];

export type LocationGeoJsonGeometry =
  | { type: "Point"; coordinates: Position2D }
  | { type: "Polygon"; coordinates: Position2D[][] }
  | { type: "MultiPolygon"; coordinates: Position2D[][][] };

export interface LocationGeoJsonFeature {
  type: "Feature";
  id?: string;
  geometry: LocationGeoJsonGeometry;
  properties: Record<string, string | number | boolean>;
}

export interface LocationGeoJsonFeatureCollection {
  type: "FeatureCollection";
  features: LocationGeoJsonFeature[];
  status: IdeaDraftV1["location"]["status"];
  source: LocationSource | null;
  sourceCrs: typeof SOURCE_CRS_WGS84;
  sourceUpdatedAt: string | null;
  updatedAt: string | null;
}

export class KitAssetLoadError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "KitAssetLoadError";
  }
}

const defaultFetcher: KitAssetFetcher = (url, init) => globalThis.fetch(url, init);

async function fetchStaticBytes(
  url: string,
  fetcher: KitAssetFetcher,
  errorMessage: string,
): Promise<Uint8Array> {
  let response: KitAssetResponseLike;
  try {
    response = await fetcher(url, { method: "GET" });
  } catch {
    throw new KitAssetLoadError(errorMessage);
  }
  if (!response || response.ok === false) {
    throw new KitAssetLoadError(errorMessage);
  }

  let buffer: ArrayBuffer | Uint8Array;
  try {
    buffer = await response.arrayBuffer();
  } catch {
    throw new KitAssetLoadError(errorMessage);
  }
  const bytes = new Uint8Array(buffer);
  if (bytes.byteLength === 0) {
    throw new KitAssetLoadError(errorMessage);
  }
  return bytes;
}

function assetKeyFromRef(ref: string): string {
  return ref.replace(/^\.\//, "");
}

function assetPublicPathFor(documentPublicPath: string, ref: string): string {
  const base = documentPublicPath.slice(0, documentPublicPath.lastIndexOf("/") + 1);
  return new URL(ref, `https://static.local${base}`).pathname;
}

function resolveCanonicalDocuments(
  documents: readonly KitDocumentRef[],
): CanonicalDocument[] {
  const uniqueCanonical: CanonicalDocument[] = [];
  const seen = new Set<string>();
  for (const document of documents ?? []) {
    const name = document?.name;
    if (typeof name !== "string" || seen.has(name)) continue;
    seen.add(name);
    const canonical = CANONICAL_DOCUMENTS_BY_NAME.get(name);
    if (!canonical) {
      throw new Error(
        "Um ou mais anexos solicitados não pertencem ao catálogo oficial do manifesto.",
      );
    }
    if (canonical.kind === "anexo-i") {
      throw new Error(
        "O Anexo I do pacote é preenchido localmente e não deve ser baixado como caderno em anexos.",
      );
    }
    uniqueCanonical.push(canonical);
  }
  return uniqueCanonical;
}

function collectAssetRefs(
  documents: readonly CanonicalDocument[],
): Map<string, { key: string; publicPath: string }> {
  const assetRefs = new Map<string, { key: string; publicPath: string }>();
  for (const canonical of documents) {
    for (const ref of canonical.assetPaths ?? []) {
      if (!ASSET_REF_PATTERN.test(ref)) continue;
      const key = assetKeyFromRef(ref);
      if (assetRefs.has(key)) continue;
      assetRefs.set(key, {
        key,
        publicPath: assetPublicPathFor(canonical.publicPath, ref),
      });
    }
  }
  return assetRefs;
}

export async function loadKitAssets(
  documents: readonly KitDocumentRef[],
  fetcher?: KitAssetFetcher,
): Promise<KitAssets> {
  const effectiveFetcher = fetcher ?? defaultFetcher;
  const uniqueCanonical = resolveCanonicalDocuments(documents);

  const templateBytes = await fetchStaticBytes(
    ANEXO_I_TEMPLATE_PUBLIC_PATH,
    effectiveFetcher,
    "Não foi possível carregar o modelo público do Anexo I.",
  );
  const templateMarkdown = new TextDecoder().decode(templateBytes);

  const loadedDocuments = await Promise.all(
    uniqueCanonical.map(async (canonical) => ({
      name: canonical.name,
      bytes: await fetchStaticBytes(
        canonical.publicPath,
        effectiveFetcher,
        "Não foi possível carregar um dos anexos públicos do manifesto.",
      ),
    })),
  );

  const documentBytes = new Map<string, Uint8Array>();
  for (const item of loadedDocuments) {
    documentBytes.set(item.name, item.bytes);
  }

  const assetRefs = collectAssetRefs(uniqueCanonical);

  const loadedAssets = await Promise.all(
    [...assetRefs.values()].map(async (asset) => ({
      key: asset.key,
      bytes: await fetchStaticBytes(
        asset.publicPath,
        effectiveFetcher,
        "Não foi possível carregar uma das imagens públicas referenciadas pelos anexos do manifesto.",
      ),
    })),
  );

  const assetBytes = new Map<string, Uint8Array>();
  for (const item of loadedAssets) {
    assetBytes.set(item.key, item.bytes);
  }

  return { templateMarkdown, documents: documentBytes, assets: assetBytes };
}

function lookupDocumentBytes(
  collection: KitAssets["documents"],
  document: KitDocumentRef,
): Uint8Array | undefined {
  if (!collection) return undefined;
  const keys = [document.name, document.publicPath].filter(
    (key): key is string => typeof key === "string" && key.length > 0,
  );
  for (const key of keys) {
    const found = collection.get(key);
    if (found instanceof Uint8Array && found.byteLength > 0) return found;
  }
  return undefined;
}

function nonBlank(value: unknown): value is string {
  return typeof value === "string" && value.trim().length > 0;
}

function createLocationFeatureProperties(
  location: ReturnType<typeof sanitizeLocationForStatus>,
  geometry: LocationGeoJsonGeometry,
): Record<string, string | number | boolean> {
  const properties: Record<string, string | number | boolean> = {
    status: location.status,
    localizacaoPorPonto: geometry.type === "Point",
  };
  if (nonBlank(location.text)) properties.text = location.text;
  if (nonBlank(location.address)) properties.endereco = location.address;
  if (nonBlank(location.neighborhood)) {
    properties.bairro = location.neighborhood;
    properties.neighborhood = location.neighborhood;
  }
  if (nonBlank(location.reference)) properties.reference = location.reference;
  if (nonBlank(location.registration)) {
    properties.matricula = location.registration;
    properties.registration = location.registration;
  }
  if (nonBlank(location.propertyId)) properties.propertyId = location.propertyId;
  if (location.source !== null && location.source !== undefined) {
    properties.source = location.source;
  }
  if (nonBlank(location.sourceUpdatedAt)) {
    properties.sourceUpdatedAt = location.sourceUpdatedAt;
  }
  return properties;
}

export function buildLocationGeoJson(
  draft: IdeaDraftV1,
): LocationGeoJsonFeatureCollection {
  const location = sanitizeLocationForStatus(draft.location);
  let geometry: LocationGeoJsonGeometry | null = null;

  if (location.geometry) {
    geometry = normalizeWgs84Geometry(location.geometry) as LocationGeoJsonGeometry;
  } else if (location.point !== null && location.point !== undefined) {
    geometry = {
      type: "Point",
      coordinates: normalizeWgs84Position(location.point),
    };
  }

  const features: LocationGeoJsonFeature[] = [];
  if (geometry !== null) {
    const properties = createLocationFeatureProperties(location, geometry);

    const feature: LocationGeoJsonFeature = { type: "Feature", geometry, properties };
    if (nonBlank(location.propertyId)) feature.id = location.propertyId;
    features.push(feature);
  }

  const sourceUpdatedAt = nonBlank(location.sourceUpdatedAt)
    ? location.sourceUpdatedAt
    : null;

  return {
    type: "FeatureCollection",
    features,
    status: location.status,
    source: location.source ?? null,
    sourceCrs: SOURCE_CRS_WGS84,
    sourceUpdatedAt,
    updatedAt: sourceUpdatedAt,
  };
}

function slugifyIdeaName(value: string): string {
  return value
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-/, "")
    .replace(/-$/, "")
    .slice(0, 48);
}

function validDatePrefix(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const prefix = value.slice(0, 10);
  return /^\d{4}-\d{2}-\d{2}$/.test(prefix) ? prefix : null;
}

export function suggestKitFilename(draft: IdeaDraftV1): string {
  const slug = slugifyIdeaName(draft.concept?.q72 ?? "") || "ideia";
  const datePart =
    validDatePrefix(draft.updatedAt) ?? validDatePrefix(draft.createdAt) ?? "rascunho";
  return `escritores-do-futuro-${slug}-${datePart}.zip`;
}

async function sha256Hex(bytes: Uint8Array): Promise<string> {
  const digest = await globalThis.crypto.subtle.digest("SHA-256", bytes);
  const view = new Uint8Array(digest);
  let hex = "";
  for (const byte of view) {
    hex += byte.toString(16).padStart(2, "0");
  }
  return hex;
}

function documentRole(document: KitDocumentRef): string {
  if (document.kind === "anexo-ii") {
    return "Anexo II em edição web: anexar na primeira conversa junto com anexo_I_preenchido.md, sem comando";
  }
  if (document.kind === "regras-comuns") {
    return "Regras comuns do Anexo III: anexar nas conversas de montagem (Iniciar e Continuar), nunca na Etapa 1";
  }
  const cadernoBase = document.name.replace(/\.md$/, "");
  if (cadernoBase === "anexo_III_caderno_documentos_01_a_05_e_07") {
    return "Caderno obrigatório dos Documentos 1 a 5 e 7: anexar com Iniciar na abertura do Anexo III";
  }
  if (cadernoBase === "anexo_III_caderno_documento_06") {
    return "Caderno do Documento 6: primeiro conjunto das conversas seguintes indicado pelo arquivo de passagem";
  }
  return "Caderno de instrumento selecionado: anexar somente nas conversas em que o arquivo de passagem indicar";
}

function resolveKitAnnexBytes(
  documents: readonly KitDocumentRef[],
  collection: KitAssets["documents"],
): Map<string, Uint8Array> {
  const resolved = new Map<string, Uint8Array>();
  for (const document of documents) {
    const bytes = lookupDocumentBytes(collection, document);
    if (!bytes) {
      throw new Error(
        `Anexo ausente nos arquivos locais carregados do kit: ${document.name}`,
      );
    }
    resolved.set(document.name, bytes);
  }
  return resolved;
}

function resolveKitAssetBytes(
  documents: readonly KitDocumentRef[],
  collection: KitAssets["assets"],
): Map<string, Uint8Array> {
  const resolved = new Map<string, Uint8Array>();
  for (const document of documents) {
    const canonical = CANONICAL_DOCUMENTS_BY_NAME.get(document.name);
    for (const ref of canonical?.assetPaths ?? []) {
      if (!ASSET_REF_PATTERN.test(ref)) continue;
      const key = assetKeyFromRef(ref);
      if (resolved.has(key)) continue;
      const bytes = collection?.get(key);
      if (!bytes || bytes.byteLength === 0) {
        throw new Error(
          `Imagem ausente nos arquivos locais carregados do kit: ${key}`,
        );
      }
      resolved.set(key, bytes);
    }
  }
  return resolved;
}

function buildKitSequence(documents: readonly KitDocumentRef[]): string[] {
  const anexoIIName =
    documents.find((doc) => doc.kind === "anexo-ii")?.name ??
    "03_anexo_II_procedimentos_e_exigencias_legais.md";
  const regrasComunsName =
    documents.find((doc) => doc.kind === "regras-comuns")?.name ??
    "anexo_III_regras_comuns.md";
  const cadernoObrigatorioName =
    documents.find((doc) => doc.name === "anexo_III_caderno_documentos_01_a_05_e_07.md")
      ?.name ?? "anexo_III_caderno_documentos_01_a_05_e_07.md";

  return [
    "Leitura humana e conferência: leia LEIA-PRIMEIRO.md (não anexar) e conceituacao.md (consulta que não substitui o Anexo I); confira manifest.json, local.geojson e guarde ideia.json para backup/retomada.",
    `1. Primeira conversa (Anexo II): anexe somente anexo_I_preenchido.md e anexos/${anexoIIName}, sem Anexo III, sem LEIA-PRIMEIRO.md e sem comando escrito; entrega única do Anexo II completo e do relatório do preenchimento (se a plataforma interromper antes do fim, escreva Continuar na mesma conversa).`,
    "2. Revisão humana obrigatória: confira todas as respostas do Anexo II, Dados assumidos, Pontos de atenção e Decisões pendentes no relatório do preenchimento e corrija o Markdown do Anexo II antes de qualquer montagem.",
    `3. Início do Anexo III (nova conversa): anexe anexo_I_preenchido.md, o Anexo II revisado, anexos/${regrasComunsName} e anexos/${cadernoObrigatorioName}, e digite exatamente Iniciar (exige janela de contexto de pelo menos um milhão de tokens, leitura integral, fontes oficiais e geração de Markdown/ZIP).`,
    "4. Primeira conversa do Anexo III: revise opcionalmente projeto de lei e decreto anexando as correções com Continuar ou digite apenas Continuar para os Documentos seguintes do caderno obrigatório; guarde os ZIPs e o arquivo_de_passagem_01.txt entregue pela IA.",
    `5. Próximos conjuntos (uma nova conversa por conjunto/Documento): anexe Anexo I, Anexo II revisado, anexos/${regrasComunsName}, o arquivo de passagem mais recente e o caderno indicado na primeira linha (em anexos/), e digite Continuar.`,
    "6. Retomada e passagem: os arquivos arquivo_de_passagem_01.txt, arquivo_de_passagem_02.txt e seguintes (arquivo_de_passagem_XX.txt) são gerados pela LLM, ficam fora dos ZIPs e seguem primeira linha e dez seções das regras comuns; não há passagem inicial JSON no pacote.",
  ];
}

export async function buildKit(
  draft: IdeaDraftV1,
  assets: KitAssets,
): Promise<Uint8Array> {
  if (
    !assets ||
    typeof assets.templateMarkdown !== "string" ||
    assets.templateMarkdown.length === 0
  ) {
    throw new Error("Modelo do Anexo I ausente nos arquivos locais carregados do kit.");
  }

  const documents = selectKitDocuments(draft.execution);

  const resolvedAnnexBytes = resolveKitAnnexBytes(documents, assets.documents);
  const resolvedAssetBytes = resolveKitAssetBytes(documents, assets.assets);

  const encoder = new TextEncoder();
  const locationGeoJson = buildLocationGeoJson(draft);
  const filledAnexoI = encoder.encode(
    createFilledAnexoIMarkdown(assets.templateMarkdown, draft),
  );

  const canonicalDraft: IdeaDraftV1 = {
    ...draft,
    openQuestions: Array.isArray(draft.openQuestions) ? draft.openQuestions : [],
    files: documents,
  };

  const guideBytes = encoder.encode(
    buildContinuationGuide(canonicalDraft, documents),
  );
  const conceptBytes = encoder.encode(buildConceptSummary(canonicalDraft));
  const ideaJsonBytes = encoder.encode(serializeDraft(canonicalDraft));
  const geoJsonBytes = encoder.encode(
    JSON.stringify(locationGeoJson, null, 2),
  );

  const sequence = buildKitSequence(documents);

  const rootGeneratedEntries: Array<{
    name: string;
    bytes: Uint8Array;
    role: string;
    sourceSha256?: string;
  }> = [
    {
      name: "LEIA-PRIMEIRO.md",
      bytes: guideBytes,
      role: "Guia humano de continuação com ordem de leitura, arquivos por conversa e comandos literais (ler, não anexar às conversas)",
    },
    {
      name: "conceituacao.md",
      bytes: conceptBytes,
      role: "Texto legível de consulta da ideia, público, local, resultado, parceiros, instrumentos e pontos em aberto (não substitui o Anexo I)",
    },
    {
      name: "ideia.json",
      bytes: ideaJsonBytes,
      role: "Fonte estruturada completa do rascunho IdeaDraftV1 com files canônicos, para backup e interoperabilidade",
    },
    {
      name: "anexo_I_preenchido.md",
      bytes: filledAnexoI,
      role: "Anexo I preenchido na ordem oficial, com instruções incorporadas para a LLM e perguntas 993–999 em branco",
      sourceSha256: model.sourceSha256,
    },
    {
      name: "local.geojson",
      bytes: geoJsonBytes,
      role: "Seleção geográfica WGS 84 conforme RFC 7946, com atributos públicos permitidos, fonte, sourceCrs e data de atualização",
    },
  ];

  const manifestFiles: KitManifestFileEntry[] = [];

  for (const entry of rootGeneratedEntries) {
    manifestFiles.push({
      path: entry.name,
      name: entry.name,
      role: entry.role,
      kind: "generated",
      sha256: await sha256Hex(entry.bytes),
      bytes: entry.bytes.byteLength,
      ...(entry.sourceSha256 ? { sourceSha256: entry.sourceSha256 } : {}),
    });
  }

  for (const document of documents) {
    const bytes = resolvedAnnexBytes.get(document.name)!;
    manifestFiles.push({
      path: `anexos/${document.name}`,
      name: document.name,
      role: documentRole(document),
      kind: KIND_LABELS[document.kind] ?? document.kind,
      sha256: await sha256Hex(bytes),
      bytes: bytes.byteLength,
      sourceSha256: document.sourceSha256,
      publicPath: document.publicPath,
      required: document.required,
    });
  }

  for (const [key, bytes] of resolvedAssetBytes) {
    manifestFiles.push({
      path: `anexos/${key}`,
      name: key,
      role: "Imagem referenciada pelos anexos em Markdown (caminho relativo ./assets/ preservado)",
      kind: "asset",
      sha256: await sha256Hex(bytes),
      bytes: bytes.byteLength,
    });
  }

  const manifest: KitManifest = {
    schemaVersion: canonicalDraft.schemaVersion,
    manifestVersion: 2,
    proposalId: canonicalDraft.proposalId,
    sourceVersion: canonicalDraft.sourceVersion,
    sourceSha256: model.sourceSha256,
    hashAlgorithm: "SHA-256",
    hashScope:
      "Cada item de files informa sha256 (hash SHA-256 dos bytes entregues no ZIP) e bytes (tamanho descompactado). O próprio manifest.json não consta em files porque um arquivo não pode conter o seu próprio hash; ele consta na sequência de uso.",
    sequence,
    files: manifestFiles,
  };

  const manifestBytes = encoder.encode(JSON.stringify(manifest, null, 2));

  const zipEntries: Record<string, [Uint8Array, { mtime: Date }]> = {};
  const putEntry = (name: string, bytes: Uint8Array) => {
    zipEntries[name] = [bytes, { mtime: FIXED_ZIP_DATE }];
  };

  for (const entry of rootGeneratedEntries) {
    putEntry(entry.name, entry.bytes);
  }
  putEntry("manifest.json", manifestBytes);
  for (const document of documents) {
    putEntry(`anexos/${document.name}`, resolvedAnnexBytes.get(document.name)!);
  }
  for (const [key, bytes] of resolvedAssetBytes) {
    putEntry(`anexos/${key}`, bytes);
  }

  return zipSync(zipEntries, { level: 6 });
}
