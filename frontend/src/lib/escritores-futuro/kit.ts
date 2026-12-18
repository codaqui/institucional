import PizZip from "pizzip";

import model from "../../data/escritores-futuro/anexo-i.generated.json";
import { selectKitDocuments } from "./catalog";
import { serializeDraft } from "./draft";
import { createFilledAnexoI } from "./docx";
import { buildConceptSummary, buildContinuationGuide } from "./guide";
import type {
  IdeaDraftV1,
  KitDocumentRef,
  LocationGeometry,
  LocationSource,
} from "./types";

export const ANEXO_I_TEMPLATE_PUBLIC_PATH =
  "/escritores-do-futuro/modelos/anexo_I_modelo.docx" as const;

const FIXED_ZIP_DATE = new Date("2000-01-01T00:00:00.000Z");
const SOURCE_CRS_WGS84 = "EPSG:4326" as const;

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
  template: Uint8Array;
  documents:
    | Readonly<Record<string, Uint8Array>>
    | ReadonlyMap<string, Uint8Array>;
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

export interface KitManifestFileEntry {
  path: string;
  name: string;
  role: string;
  kind: string;
  sha256: string;
  bytes: number;
  sourceSha256?: string;
  publicPath?: string;
  required?: boolean;
}

export interface KitManifest {
  schemaVersion: IdeaDraftV1["schemaVersion"];
  manifestVersion: 1;
  proposalId: string;
  sourceVersion: string;
  sourceSha256: string;
  hashAlgorithm: "SHA-256";
  hashScope: string;
  sequence: string[];
  files: KitManifestFileEntry[];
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
    throw new Error(errorMessage);
  }
  if (!response || response.ok === false) {
    throw new Error(errorMessage);
  }

  let buffer: ArrayBuffer | Uint8Array;
  try {
    buffer = await response.arrayBuffer();
  } catch {
    throw new Error(errorMessage);
  }
  const bytes =
    buffer instanceof Uint8Array ? new Uint8Array(buffer) : new Uint8Array(buffer);
  if (bytes.byteLength === 0) {
    throw new Error(errorMessage);
  }
  return bytes;
}

export async function loadKitAssets(
  documents: readonly KitDocumentRef[],
  fetcher?: KitAssetFetcher,
): Promise<KitAssets> {
  const effectiveFetcher = fetcher ?? defaultFetcher;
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

  const template = await fetchStaticBytes(
    ANEXO_I_TEMPLATE_PUBLIC_PATH,
    effectiveFetcher,
    "Não foi possível carregar o modelo público do Anexo I.",
  );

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

  const documentBytes: Record<string, Uint8Array> = {};
  for (const item of loadedDocuments) {
    documentBytes[item.name] = item.bytes;
  }

  return { template, documents: documentBytes };
}

function isMapLike(
  value: KitAssets["documents"],
): value is ReadonlyMap<string, Uint8Array> {
  return (
    typeof value === "object" &&
    value !== null &&
    typeof (value as ReadonlyMap<string, Uint8Array>).get === "function"
  );
}

function lookupDocumentBytes(
  collection: KitAssets["documents"],
  document: KitDocumentRef,
): Uint8Array | undefined {
  if (!collection) return undefined;
  const keys = [document.name, document.publicPath].filter(
    (key): key is string => typeof key === "string" && key.length > 0,
  );

  if (isMapLike(collection)) {
    for (const key of keys) {
      const found = collection.get(key);
      if (found instanceof Uint8Array && found.byteLength > 0) return found;
    }
    return undefined;
  }

  for (const key of keys) {
    if (!Object.prototype.hasOwnProperty.call(collection, key)) continue;
    const found = collection[key];
    if (found instanceof Uint8Array && found.byteLength > 0) return found;
  }
  return undefined;
}

function normalizePosition(value: unknown): Position2D {
  if (!Array.isArray(value) || value.length < 2) {
    throw new Error("Coordenada inválida para GeoJSON WGS 84 (RFC 7946).");
  }
  const longitude = value[0];
  const latitude = value[1];
  if (
    typeof longitude !== "number" ||
    typeof latitude !== "number" ||
    !Number.isFinite(longitude) ||
    !Number.isFinite(latitude) ||
    longitude < -180 ||
    longitude > 180 ||
    latitude < -90 ||
    latitude > 90
  ) {
    throw new Error("Coordenada fora do domínio WGS 84 (RFC 7946).");
  }
  return [longitude, latitude];
}

function normalizeRing(value: unknown): Position2D[] {
  if (!Array.isArray(value) || value.length === 0) {
    throw new Error("Anel de polígono inválido para GeoJSON WGS 84.");
  }
  const positions = value.map(normalizePosition);
  const first = positions[0];
  const last = positions[positions.length - 1];
  if (first[0] !== last[0] || first[1] !== last[1]) {
    positions.push([first[0], first[1]]);
  }
  const distinct = new Set(positions.slice(0, -1).map(([x, y]) => `${x},${y}`));
  if (positions.length < 4 || distinct.size < 3) {
    throw new Error("Anel de polígono inválido para GeoJSON WGS 84: vértices insuficientes.");
  }
  return positions;
}

function normalizeLinearRings(value: unknown): Position2D[][] {
  if (!Array.isArray(value) || value.length === 0) {
    throw new Error("Polígono inválido para GeoJSON WGS 84.");
  }
  return value.map(normalizeRing);
}

function normalizeGeometry(geometry: LocationGeometry): LocationGeoJsonGeometry {
  if (geometry.type === "Point") {
    return { type: "Point", coordinates: normalizePosition(geometry.coordinates) };
  }
  if (geometry.type === "Polygon") {
    return {
      type: "Polygon",
      coordinates: normalizeLinearRings(geometry.coordinates),
    };
  }
  if (geometry.type === "MultiPolygon") {
    if (!Array.isArray(geometry.coordinates) || geometry.coordinates.length === 0) {
      throw new Error("MultiPolygon inválido para GeoJSON WGS 84.");
    }
    return {
      type: "MultiPolygon",
      coordinates: geometry.coordinates.map(normalizeLinearRings),
    };
  }
  throw new Error("Geometria inválida para GeoJSON WGS 84 (RFC 7946).");
}

function nonBlank(value: unknown): value is string {
  return typeof value === "string" && value.trim().length > 0;
}

export function buildLocationGeoJson(
  draft: IdeaDraftV1,
): LocationGeoJsonFeatureCollection {
  const location = draft.location;
  let geometry: LocationGeoJsonGeometry | null = null;

  if (location.geometry) {
    geometry = normalizeGeometry(location.geometry);
  } else if (location.point !== null && location.point !== undefined) {
    geometry = {
      type: "Point",
      coordinates: normalizePosition(location.point),
    };
  }

  const features: LocationGeoJsonFeature[] = [];
  if (geometry !== null) {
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
    .replace(/^-+|-+$/g, "")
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
  for (let index = 0; index < view.length; index += 1) {
    hex += view[index].toString(16).padStart(2, "0");
  }
  return hex;
}

function documentRole(document: KitDocumentRef): string {
  if (document.kind === "anexo-ii") {
    return "Anexo II em edição web: anexar na primeira conversa junto com anexo_I_preenchido.docx, sem comando";
  }
  if (document.kind === "regras-comuns") {
    return "Regras comuns do Anexo III: anexar nas conversas de montagem (Iniciar e Continuar), nunca na Etapa 1";
  }
  if (document.name === "anexo_III_caderno_documentos_01_a_05_e_07.docx") {
    return "Caderno obrigatório dos Documentos 1 a 5 e 7: anexar com Iniciar na abertura do Anexo III";
  }
  if (document.name === "anexo_III_caderno_documento_06.docx") {
    return "Caderno do Documento 6: primeiro conjunto das conversas seguintes indicado pelo arquivo de passagem";
  }
  return "Caderno de instrumento selecionado: anexar somente nas conversas em que o arquivo de passagem indicar";
}

export async function buildKit(
  draft: IdeaDraftV1,
  assets: KitAssets,
): Promise<Uint8Array> {
  if (!assets || !(assets.template instanceof Uint8Array) || assets.template.byteLength === 0) {
    throw new Error("Modelo do Anexo I ausente nos arquivos locais carregados do kit.");
  }

  const documents = selectKitDocuments(draft.execution);

  const resolvedAnnexBytes = new Map<string, Uint8Array>();
  for (const document of documents) {
    const bytes = lookupDocumentBytes(assets.documents, document);
    if (!bytes) {
      throw new Error(
        `Anexo ausente nos arquivos locais carregados do kit: ${document.name}`,
      );
    }
    resolvedAnnexBytes.set(document.name, bytes);
  }

  const encoder = new TextEncoder();
  const locationGeoJson = buildLocationGeoJson(draft);
  const filledAnexoI = createFilledAnexoI(assets.template, draft);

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

  const anexoIIName =
    documents.find((doc) => doc.kind === "anexo-ii")?.name ??
    "03_anexo_II_procedimentos_e_exigencias_legais.docx";
  const regrasComunsName =
    documents.find((doc) => doc.kind === "regras-comuns")?.name ??
    "anexo_III_regras_comuns.docx";
  const cadernoObrigatorioName =
    documents.find(
      (doc) => doc.name === "anexo_III_caderno_documentos_01_a_05_e_07.docx",
    )?.name ?? "anexo_III_caderno_documentos_01_a_05_e_07.docx";

  const sequence = [
    "Leitura humana e conferência: leia LEIA-PRIMEIRO.md (não anexar) e conceituacao.md (consulta que não substitui o Anexo I); confira manifest.json, local.geojson e guarde ideia.json para backup/retomada.",
    `1. Primeira conversa (Anexo II): anexe somente anexo_I_preenchido.docx e anexos/${anexoIIName}, sem Anexo III, sem LEIA-PRIMEIRO.md e sem comando escrito; entrega única do Anexo II completo e do relatório do preenchimento (se a plataforma interromper antes do fim, escreva Continuar na mesma conversa).`,
    "2. Revisão humana obrigatória: confira todas as respostas do Anexo II, Dados assumidos, Pontos de atenção e Decisões pendentes no relatório do preenchimento e corrija o DOCX do Anexo II antes de qualquer montagem.",
    `3. Início do Anexo III (nova conversa): anexe anexo_I_preenchido.docx, o Anexo II revisado, anexos/${regrasComunsName} e anexos/${cadernoObrigatorioName}, e digite exatamente Iniciar (exige janela de contexto de pelo menos um milhão de tokens, leitura integral, fontes oficiais e geração de DOCX/ZIP).`,
    "4. Primeira conversa do Anexo III: revise opcionalmente projeto de lei e decreto anexando as correções com Continuar ou digite apenas Continuar para os Documentos seguintes do caderno obrigatório; guarde os ZIPs e o arquivo_de_passagem_01.txt entregue pela IA.",
    `5. Próximos conjuntos (uma nova conversa por conjunto/Documento): anexe Anexo I, Anexo II revisado, anexos/${regrasComunsName}, o arquivo de passagem mais recente e o caderno indicado na primeira linha (em anexos/), e digite Continuar.`,
    "6. Retomada e passagem: os arquivos arquivo_de_passagem_01.txt, arquivo_de_passagem_02.txt e seguintes (arquivo_de_passagem_XX.txt) são gerados pela LLM, ficam fora dos ZIPs e seguem primeira linha e dez seções das regras comuns; não há passagem inicial JSON no pacote.",
  ];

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
      name: "anexo_I_preenchido.docx",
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

  const manifest: KitManifest = {
    schemaVersion: canonicalDraft.schemaVersion,
    manifestVersion: 1,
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

  const zip = new PizZip();

  for (const entry of rootGeneratedEntries) {
    zip.file(entry.name, entry.bytes, {
      date: FIXED_ZIP_DATE,
      createFolders: false,
      compression: "DEFLATE",
    });
  }

  zip.file("manifest.json", manifestBytes, {
    date: FIXED_ZIP_DATE,
    createFolders: false,
    compression: "DEFLATE",
  });

  for (const document of documents) {
    const path = `anexos/${document.name}`;
    zip.file(path, resolvedAnnexBytes.get(document.name)!, {
      date: FIXED_ZIP_DATE,
      createFolders: false,
      compression: "DEFLATE",
    });
  }

  return zip.generate({
    type: "uint8array",
    compression: "DEFLATE",
    platform: "DOS",
  });
}
