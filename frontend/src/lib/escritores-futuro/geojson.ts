export const SUPPORTED_MUNICIPAL_CRS = ["EPSG:4326", "EPSG:4674", "EPSG:31982"] as const;

export type SupportedMunicipalCrs = (typeof SUPPORTED_MUNICIPAL_CRS)[number];

export type Position2D = [number, number];

export interface MunicipalPointGeometry {
  type: "Point";
  coordinates: Position2D;
}

export interface MunicipalPolygonGeometry {
  type: "Polygon";
  coordinates: Position2D[][];
}

export interface MunicipalMultiPolygonGeometry {
  type: "MultiPolygon";
  coordinates: Position2D[][][];
}

export type MunicipalGeometry =
  | MunicipalPointGeometry
  | MunicipalPolygonGeometry
  | MunicipalMultiPolygonGeometry;

export interface MunicipalProperties {
  matricula?: string | number;
  serventia?: string;
  certidaoUrl?: string;
  endereco?: string;
  inscricaoImobiliaria?: string | number;
  areaTerreno?: number;
  areaConstruida?: number;
  classificacao?: string;
  restricoes?: string[];
  orgaoResponsavel?: string;
  usoAtual?: string;
  situacaoOcupacao?: string;
  instrumentoOcupacao?: string;
  vigencia?: string;
  ocupantePessoaJuridica?: string;
  atualizadoEm?: string;
  localizacaoPorPonto?: boolean;
}

export type MunicipalPropertyKey = keyof MunicipalProperties;

export type MunicipalPropertyMap = Partial<
  Record<MunicipalPropertyKey, string | readonly string[]>
>;

export interface MunicipalFeature {
  type: "Feature";
  id: string;
  geometry: MunicipalGeometry;
  properties: MunicipalProperties;
}

export type MunicipalDatasetStatus = "published" | "unpublished";

export const UNPUBLISHED_DATA_NOTICE =
  "Dados oficiais de imóveis ainda não publicados";
export const PUBLISHED_DATA_NOTICE =
  "Dados oficiais de imóveis publicados a partir da base municipal";

export interface MunicipalDataset {
  type: "FeatureCollection";
  features: MunicipalFeature[];
  updatedAt: string | null;
  sourceCrs: SupportedMunicipalCrs;
  sourceSha256: string | null;
  status: MunicipalDatasetStatus;
  notice: string;
}

export interface PublicMunicipalGeoJson {
  type: "FeatureCollection";
  features: MunicipalFeature[];
  updatedAt: string | null;
  sourceCrs: SupportedMunicipalCrs;
  sourceSha256: string | null;
  status: MunicipalDatasetStatus;
  notice: string;
}

export interface NormalizeMunicipalOptions {
  propertyMap?: MunicipalPropertyMap;
  updatedAt?: string | null;
  sourceCrs?: string;
  sourceSha256?: string | null;
  status?: MunicipalDatasetStatus;
  notice?: string | null;
}

export const MUNICIPAL_PROPERTY_ALLOWLIST: readonly MunicipalPropertyKey[] = [
  "matricula",
  "serventia",
  "certidaoUrl",
  "endereco",
  "inscricaoImobiliaria",
  "areaTerreno",
  "areaConstruida",
  "classificacao",
  "restricoes",
  "orgaoResponsavel",
  "usoAtual",
  "situacaoOcupacao",
  "instrumentoOcupacao",
  "vigencia",
  "ocupantePessoaJuridica",
  "atualizadoEm",
  "localizacaoPorPonto",
];

const MAX_PROPERTY_STRING_LENGTH = 4000;

const PROPERTY_ALIASES: Record<MunicipalPropertyKey, readonly string[]> = {
  matricula: ["numerodamatricula", "nmatricula", "matriculaimovel"],
  serventia: ["serventiaderegistrodeimoveis", "cartorio", "registrodeimoveis"],
  certidaoUrl: ["urlcertidao", "linkcertidao", "certidaopublicaurl"],
  endereco: ["logradouro", "enderecoimovel"],
  inscricaoImobiliaria: ["inscricao", "inscricaoimovel", "cadastroimobiliario"],
  areaTerreno: ["areaterrenom2", "areadoterreno"],
  areaConstruida: ["areaconstruidam2", "areadaconstruida"],
  classificacao: ["classificacaobem", "classificacaoimovel"],
  restricoes: ["restricoesconhecidas"],
  orgaoResponsavel: [
    "responsavel",
    "orgaoouentidaderesponsavel",
    "entidaderesponsavel",
  ],
  usoAtual: ["uso", "usodoimovel"],
  situacaoOcupacao: ["situacaodeocupacao", "ocupacao"],
  instrumentoOcupacao: ["instrumento", "instrumentodeocupacao"],
  vigencia: [],
  ocupantePessoaJuridica: ["ocupantepj"],
  atualizadoEm: ["dataatualizacao", "ultimaatualizacao", "dataultimaatualizacao"],
  localizacaoPorPonto: [],
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function normalizeLookupKey(rawKey: string): string {
  return rawKey
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]/g, "");
}

const CANONICAL_LOOKUP: ReadonlyMap<string, MunicipalPropertyKey> = (() => {
  const map = new Map<string, MunicipalPropertyKey>();
  for (const key of MUNICIPAL_PROPERTY_ALLOWLIST) {
    map.set(normalizeLookupKey(key), key);
    for (const alias of PROPERTY_ALIASES[key]) {
      const normalizedAlias = normalizeLookupKey(alias);
      if (!map.has(normalizedAlias)) map.set(normalizedAlias, key);
    }
  }
  return map;
})();

function extractCrsString(value: unknown): string | null {
  if (typeof value === "string") return value.trim();
  if (typeof value === "number" && Number.isInteger(value) && value > 0) {
    return `EPSG:${value}`;
  }
  if (!isRecord(value)) return null;
  const props = isRecord(value.properties) ? value.properties : undefined;
  for (const candidate of [props?.name, value.name, value.href, value.crs]) {
    if (typeof candidate === "string" && candidate.trim()) return candidate.trim();
  }
  if (typeof value.code === "number" && Number.isInteger(value.code) && value.code > 0) {
    return `EPSG:${value.code}`;
  }
  if (typeof value.code === "string" && value.code.trim()) return value.code.trim();
  return null;
}

export function parseSourceCrs(
  crsValue: unknown,
  fallback: SupportedMunicipalCrs = "EPSG:4326",
): SupportedMunicipalCrs {
  if (crsValue === undefined || crsValue === null) return fallback;

  const raw = extractCrsString(crsValue);
  if (!raw) {
    throw new Error("CRS de origem inválido: informe EPSG:4326, EPSG:4674 ou EPSG:31982");
  }

  let canonical: string | null = null;
  const trimmed = raw.trim();

  const patterns = [
    /^epsg:(\d+)$/i,
    /^urn:ogc:def:crs:epsg:[^:]*:(\d+)$/i,
    /\/def\/crs\/epsg\/[^/]*\/(\d+)$/i,
    /epsg\.xml#(\d+)$/i,
    /^(\d+)$/,
  ];
  for (const pattern of patterns) {
    const match = pattern.exec(trimmed);
    if (match) {
      canonical = `EPSG:${match[1]}`;
      break;
    }
  }

  if (canonical && (SUPPORTED_MUNICIPAL_CRS as readonly string[]).includes(canonical)) {
    return canonical as SupportedMunicipalCrs;
  }

  throw new Error(
    `CRS de origem não suportado: "${raw}"; aceitos somente EPSG:4326, EPSG:4674 e EPSG:31982`,
  );
}

export function createEmptyMunicipalDataset(): MunicipalDataset {
  return {
    type: "FeatureCollection",
    features: [],
    updatedAt: null,
    sourceCrs: "EPSG:4326",
    sourceSha256: null,
    status: "unpublished",
    notice: UNPUBLISHED_DATA_NOTICE,
  };
}

export function toPublicMunicipalGeoJson(
  dataset: MunicipalDataset,
): PublicMunicipalGeoJson {
  return {
    type: "FeatureCollection",
    features: dataset.features,
    updatedAt: dataset.updatedAt,
    sourceCrs: dataset.sourceCrs,
    sourceSha256: dataset.sourceSha256,
    status: dataset.status,
    notice: dataset.notice,
  };
}

function normalizePosition(value: unknown): Position2D {
  if (!Array.isArray(value) || value.length < 2) {
    throw new TypeError("coordenada inválida: posição deve ter longitude e latitude");
  }
  const lng = value[0];
  const lat = value[1];
  if (
    typeof lng !== "number" ||
    typeof lat !== "number" ||
    !Number.isFinite(lng) ||
    !Number.isFinite(lat)
  ) {
    throw new TypeError("coordenada inválida: longitude e latitude devem ser números finitos");
  }
  if (lng < -180 || lng > 180 || lat < -90 || lat > 90) {
    throw new Error(
      `coordenada fora do domínio WGS 84: longitude ${lng}, latitude ${lat}`,
    );
  }
  return [lng, lat];
}

function normalizeRing(value: unknown): Position2D[] {
  if (!Array.isArray(value) || value.length === 0) {
    throw new Error("Anel de coordenadas do polígono vazio ou inválido");
  }
  const positions = value.map(normalizePosition);
  const first = positions[0];
  const last = positions.at(-1)!;
  if (first[0] !== last[0] || first[1] !== last[1]) {
    positions.push([first[0], first[1]]);
  }
  const distinct = new Set(positions.slice(0, -1).map(([x, y]) => `${x},${y}`));
  if (positions.length < 4 || distinct.size < 3) {
    throw new Error("Anel de coordenadas inválido: exige ao menos três vértices distintos");
  }
  return positions;
}

function normalizePolygonCoordinates(value: unknown): Position2D[][] {
  if (!Array.isArray(value) || value.length === 0) {
    throw new Error("Polígono sem anéis de coordenadas");
  }
  return value.map(normalizeRing);
}

function normalizeGeometry(value: unknown): MunicipalGeometry {
  if (!isRecord(value) || typeof value.type !== "string") {
    throw new Error("Geometria GeoJSON inválida: tipo ou coordenada ausente");
  }
  if (value.type === "Point") {
    return { type: "Point", coordinates: normalizePosition(value.coordinates) };
  }
  if (value.type === "Polygon") {
    return {
      type: "Polygon",
      coordinates: normalizePolygonCoordinates(value.coordinates),
    };
  }
  if (value.type === "MultiPolygon") {
    if (!Array.isArray(value.coordinates) || value.coordinates.length === 0) {
      throw new Error("MultiPolygon sem polígonos de coordenadas");
    }
    return {
      type: "MultiPolygon",
      coordinates: value.coordinates.map(normalizePolygonCoordinates),
    };
  }
  throw new Error(
    `Geometria GeoJSON não suportada para imóvel municipal: ${value.type} (use Point, Polygon ou MultiPolygon)`,
  );
}

function cleanString(value: unknown): string | undefined {
  if (typeof value !== "string") return undefined;
  const trimmed = value.trim();
  if (!trimmed) return undefined;
  if (trimmed.length > MAX_PROPERTY_STRING_LENGTH) {
    throw new Error(
      `Propriedade municipal excede o tamanho máximo de ${MAX_PROPERTY_STRING_LENGTH} caracteres`,
    );
  }
  return trimmed;
}

function cleanRegistration(value: unknown): string | number | undefined {
  if (typeof value === "number" && Number.isFinite(value)) return value;
  return cleanString(value);
}

function cleanArea(value: unknown): number | undefined {
  if (typeof value === "number") {
    return Number.isFinite(value) && value >= 0 ? value : undefined;
  }
  if (typeof value === "string") {
    const trimmed = value.trim();
    if (!/^\d+([.,]\d+)?$/.test(trimmed)) return undefined;
    const parsed = Number(trimmed.replace(",", "."));
    return Number.isFinite(parsed) && parsed >= 0 ? parsed : undefined;
  }
  return undefined;
}

function cleanRestrictions(value: unknown): string[] | undefined {
  const source = Array.isArray(value) ? value : [value];
  const items: string[] = [];
  for (const item of source) {
    const text = cleanString(item);
    if (text) items.push(text);
  }
  return items.length > 0 ? items : undefined;
}

function isSafeCertidaoUrl(value: unknown): string | undefined {
  const text = cleanString(value);
  if (!text) return undefined;
  try {
    const url = new URL(text);
    if (url.protocol !== "https:") return undefined;
    if (url.username || url.password) return undefined;
    if (!url.hostname || url.hostname === "localhost" || !url.hostname.includes(".")) {
      return undefined;
    }
    return text;
  } catch {
    return undefined;
  }
}

const PROPERTY_VALUE_NOT_FOUND = Symbol("property-not-found");

function readCustomProperty(
  rawProps: Record<string, unknown>,
  custom: string | readonly string[] | undefined,
): unknown | typeof PROPERTY_VALUE_NOT_FOUND {
  if (!custom) return PROPERTY_VALUE_NOT_FOUND;
  const customKeys = typeof custom === "string" ? [custom] : custom;
  for (const sourceKey of customKeys) {
    if (!Object.hasOwn(rawProps, sourceKey)) continue;
    const value = rawProps[sourceKey];
    if (value !== undefined && value !== null) return value;
  }
  return PROPERTY_VALUE_NOT_FOUND;
}

function readCanonicalProperty(
  rawProps: Record<string, unknown>,
  rawKeys: string[],
  canonicalKey: MunicipalPropertyKey,
): unknown | typeof PROPERTY_VALUE_NOT_FOUND {
  for (const rawKey of rawKeys) {
    if (CANONICAL_LOOKUP.get(normalizeLookupKey(rawKey)) !== canonicalKey) continue;
    const candidate = rawProps[rawKey];
    if (candidate !== undefined && candidate !== null) return candidate;
  }
  return PROPERTY_VALUE_NOT_FOUND;
}

function cleanPropertyValue(
  canonicalKey: MunicipalPropertyKey,
  rawValue: unknown,
): unknown {
  switch (canonicalKey) {
    case "matricula":
    case "inscricaoImobiliaria":
      return cleanRegistration(rawValue);
    case "areaTerreno":
    case "areaConstruida":
      return cleanArea(rawValue);
    case "restricoes":
      return cleanRestrictions(rawValue);
    case "certidaoUrl":
      return isSafeCertidaoUrl(rawValue);
    default:
      return cleanString(rawValue);
  }
}

function normalizeProperties(
  rawProps: Record<string, unknown>,
  geometry: MunicipalGeometry,
  propertyMap?: MunicipalPropertyMap,
): MunicipalProperties {
  const result: MunicipalProperties = {};
  const rawKeys = Object.keys(rawProps);

  for (const canonicalKey of MUNICIPAL_PROPERTY_ALLOWLIST) {
    if (canonicalKey === "localizacaoPorPonto") continue;

    const customValue = readCustomProperty(rawProps, propertyMap?.[canonicalKey]);
    const rawValue = customValue !== PROPERTY_VALUE_NOT_FOUND
      ? customValue
      : readCanonicalProperty(rawProps, rawKeys, canonicalKey);
    if (rawValue === PROPERTY_VALUE_NOT_FOUND) continue;

    const cleaned = cleanPropertyValue(canonicalKey, rawValue);
    if (cleaned !== undefined) {
      (result as Record<string, unknown>)[canonicalKey] = cleaned;
    }
  }

  result.localizacaoPorPonto = geometry.type === "Point";
  return result;
}

function explicitFeatureId(value: unknown): string | null {
  if (typeof value === "string") {
    const trimmed = value.trim();
    return trimmed || null;
  }
  if (typeof value === "number" && Number.isFinite(value)) return String(value);
  return null;
}

function resolveUpdatedAt(
  container: Record<string, unknown>,
  features: MunicipalFeature[],
  options?: NormalizeMunicipalOptions,
): string | null {
  if (options?.updatedAt !== undefined) {
    return typeof options.updatedAt === "string" && options.updatedAt.trim()
      ? options.updatedAt.trim()
      : null;
  }
  const raw = container.updatedAt;
  if (typeof raw === "string" && raw.trim()) return raw.trim();
  if (raw instanceof Date && !Number.isNaN(raw.getTime())) return raw.toISOString();

  const dates = features
    .map((feature) => feature.properties.atualizadoEm)
    .filter((value): value is string => typeof value === "string" && value.length > 0)
    .sort((left, right) => left.localeCompare(right));
  return dates.length > 0 ? dates.at(-1)! : null;
}

function readMunicipalInput(input: unknown): {
  container: Record<string, unknown>;
  rawFeatures: unknown[];
} {
  if (Array.isArray(input)) return { container: {}, rawFeatures: input };
  if (!isRecord(input)) {
    throw new TypeError("GeoJSON inválido: entrada deve ser FeatureCollection, Feature ou array de features");
  }

  if (input.type === "Feature") {
    return { container: input, rawFeatures: [input] };
  }
  if (input.type !== "FeatureCollection" && input.type !== undefined) {
    const type = typeof input.type === "string" ? input.type : "não informado";
    throw new TypeError(`Tipo GeoJSON não suportado para dataset municipal: ${type}`);
  }
  if (!Array.isArray(input.features)) {
    throw new TypeError("GeoJSON FeatureCollection inválido: membro features ausente ou não é array");
  }
  return { container: input, rawFeatures: input.features };
}

function reserveExplicitFeatureIds(rawFeatures: unknown[]): {
  usedIds: Set<string>;
  explicitIds: Array<string | null>;
} {
  const usedIds = new Set<string>();
  const explicitIds = new Array<string | null>(rawFeatures.length);
  for (let index = 0; index < rawFeatures.length; index += 1) {
    const rawFeature = rawFeatures[index];
    if (!isRecord(rawFeature) || rawFeature.type !== "Feature") {
      throw new TypeError("GeoJSON inválido: cada item de features deve ser um objeto Feature");
    }
    const id = explicitFeatureId(rawFeature.id);
    if (id !== null) {
      if (usedIds.has(id)) {
        throw new Error(`ID de imóvel duplicado no GeoJSON: ${id}`);
      }
      usedIds.add(id);
    }
    explicitIds[index] = id;
  }
  return { usedIds, explicitIds };
}

function allocateFeatureId(
  explicitId: string | null,
  index: number,
  usedIds: Set<string>,
): string {
  if (explicitId) return explicitId;
  let candidateNumber = index + 1;
  let candidate = `imovel-${candidateNumber}`;
  while (usedIds.has(candidate)) {
    candidateNumber += 1;
    candidate = `imovel-${candidateNumber}`;
  }
  usedIds.add(candidate);
  return candidate;
}

function resolveSourceSha256(
  container: Record<string, unknown>,
  options?: NormalizeMunicipalOptions,
): string | null {
  if (options && Object.hasOwn(options, "sourceSha256")) {
    return options.sourceSha256 ?? null;
  }
  const sourceSha256 = container.sourceSha256;
  return typeof sourceSha256 === "string" && sourceSha256.trim()
    ? sourceSha256.trim()
    : null;
}

function resolveDatasetStatus(
  container: Record<string, unknown>,
  options?: NormalizeMunicipalOptions,
): MunicipalDatasetStatus {
  if (options?.status !== undefined) return options.status;
  return container.status === "published" || container.status === "unpublished"
    ? container.status
    : "published";
}

function resolveNotice(
  container: Record<string, unknown>,
  status: MunicipalDatasetStatus,
  options?: NormalizeMunicipalOptions,
): string {
  const rawNotice = options?.notice ?? container.notice;
  if (typeof rawNotice === "string" && rawNotice.trim()) return rawNotice.trim();
  return status === "unpublished"
    ? UNPUBLISHED_DATA_NOTICE
    : PUBLISHED_DATA_NOTICE;
}

export function normalizeMunicipalDataset(
  input: unknown,
  options?: NormalizeMunicipalOptions,
): MunicipalDataset {
  const { container, rawFeatures } = readMunicipalInput(input);
  const inputCrs = parseSourceCrs(
    container.crs ?? container.sourceCrs,
    "EPSG:4326",
  );
  const sourceCrs = options?.sourceCrs !== undefined
    ? parseSourceCrs(options.sourceCrs)
    : inputCrs;

  const { usedIds, explicitIds } = reserveExplicitFeatureIds(rawFeatures);
  const features: MunicipalFeature[] = rawFeatures.map((rawFeature, index) => {
    const featureObj = rawFeature as Record<string, unknown>;
    const geometry = normalizeGeometry(featureObj.geometry);
    const properties = normalizeProperties(
      isRecord(featureObj.properties) ? featureObj.properties : {},
      geometry,
      options?.propertyMap,
    );
    const id = allocateFeatureId(explicitIds[index] ?? null, index, usedIds);
    return { type: "Feature", id, geometry, properties };
  });
  const status = resolveDatasetStatus(container, options);

  return {
    type: "FeatureCollection",
    features,
    updatedAt: resolveUpdatedAt(container, features, options),
    sourceCrs,
    sourceSha256: resolveSourceSha256(container, options),
    status,
    notice: resolveNotice(container, status, options),
  };
}
