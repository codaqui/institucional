export const NOMINATIM_SEARCH_ENDPOINT = "https://nominatim.openstreetmap.org/search";
export const OSM_COPYRIGHT_URL = "https://www.openstreetmap.org/copyright";
export const OSM_RESULTS_LIMIT = 5;

export interface OsmSearchResult {
  placeId: string;
  displayName: string;
  point: [number, number];
  address: string;
  neighborhood: string;
}

export interface SearchAddressOptions {
  fetcher?: typeof fetch;
  endpoint?: string;
  signal?: AbortSignal;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function pickNonEmptyString(value: unknown): string {
  return typeof value === "string" && value.trim().length > 0 ? value.trim() : "";
}

function parseFiniteNumber(value: unknown): number | null {
  if (typeof value === "number") return Number.isFinite(value) ? value : null;
  if (typeof value === "string" && value.trim().length > 0) {
    const parsed = Number(value);
    return Number.isFinite(parsed) ? parsed : null;
  }
  return null;
}

function buildSearchUrl(rawEndpoint: string, trimmedQuery: string): URL {
  let url: URL;
  try {
    url = new URL(rawEndpoint);
  } catch {
    throw new Error("Endpoint de busca de endereços inválido.");
  }

  const isLocalHttp =
    url.protocol === "http:" && (url.hostname === "localhost" || url.hostname === "127.0.0.1");
  if (url.protocol !== "https:" && !isLocalHttp) {
    throw new Error("O endpoint de busca de endereços deve usar HTTPS.");
  }

  url.hash = "";
  url.search = "";
  url.searchParams.set("q", trimmedQuery);
  url.searchParams.set("format", "jsonv2");
  url.searchParams.set("countrycodes", "br");
  url.searchParams.set("addressdetails", "1");
  url.searchParams.set("limit", String(OSM_RESULTS_LIMIT));
  return url;
}

function normalizeResult(item: unknown): OsmSearchResult | null {
  if (!isRecord(item)) return null;

  const displayName = pickNonEmptyString(item.display_name);
  const lat = parseFiniteNumber(item.lat);
  const lon = parseFiniteNumber(item.lon);
  if (!displayName || lat === null || lon === null) return null;
  if (lat < -90 || lat > 90 || lon < -180 || lon > 180) return null;

  const addressDetails = isRecord(item.address) ? item.address : null;
  let address = displayName;
  let neighborhood = "";

  if (addressDetails) {
    const road =
      pickNonEmptyString(addressDetails.road) ||
      pickNonEmptyString(addressDetails.pedestrian) ||
      pickNonEmptyString(addressDetails.street) ||
      pickNonEmptyString(addressDetails.footway);
    const houseNumber = pickNonEmptyString(addressDetails.house_number);
    if (road) {
      address = houseNumber ? `${road}, ${houseNumber}` : road;
    }
    neighborhood =
      pickNonEmptyString(addressDetails.suburb) ||
      pickNonEmptyString(addressDetails.neighbourhood) ||
      pickNonEmptyString(addressDetails.quarter) ||
      pickNonEmptyString(addressDetails.city_district);
  }

  const placeId =
    typeof item.place_id === "string" || typeof item.place_id === "number"
      ? String(item.place_id)
      : `${lon},${lat}`;

  return {
    placeId,
    displayName,
    point: [lon, lat],
    address,
    neighborhood,
  };
}

export async function searchAddress(
  query: string,
  options: SearchAddressOptions = {},
): Promise<OsmSearchResult[]> {
  const trimmedQuery = query.trim();
  if (!trimmedQuery) return [];

  if (options.signal?.aborted) {
    throw new DOMException("A busca de endereço foi cancelada.", "AbortError");
  }

  const url = buildSearchUrl(options.endpoint ?? NOMINATIM_SEARCH_ENDPOINT, trimmedQuery);
  const fetcher = options.fetcher ?? globalThis.fetch.bind(globalThis);

  const response = await fetcher(url.toString(), {
    method: "GET",
    headers: { Accept: "application/json" },
    signal: options.signal ?? null,
  });

  if (!response || !response.ok) {
    throw new Error(`Falha na busca de endereços (status ${response?.status ?? "desconhecido"}).`);
  }

  let payload: unknown;
  try {
    payload = await response.json();
  } catch {
    throw new Error("Resposta inválida do serviço de busca de endereços.");
  }

  if (!Array.isArray(payload)) {
    throw new Error("Resposta inesperada do serviço de busca de endereços.");
  }

  const results: OsmSearchResult[] = [];
  for (const item of payload) {
    const normalized = normalizeResult(item);
    if (normalized) results.push(normalized);
  }
  return results;
}
