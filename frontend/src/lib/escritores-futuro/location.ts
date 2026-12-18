import type { LocationData } from "./types";

export type Wgs84Position = [number, number];

export type Wgs84Geometry =
  | { type: "Point"; coordinates: Wgs84Position }
  | { type: "Polygon"; coordinates: Wgs84Position[][] }
  | { type: "MultiPolygon"; coordinates: Wgs84Position[][][] };

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export function normalizeWgs84Position(value: unknown): Wgs84Position {
  if (!Array.isArray(value) || value.length < 2) {
    throw new Error("Coordenada inválida para GeoJSON WGS 84 (RFC 7946).");
  }
  const longitude = value[0];
  const latitude = value[1];
  if (
    typeof longitude !== "number" ||
    typeof latitude !== "number" ||
    !Number.isFinite(longitude) ||
    !Number.isFinite(latitude)
  ) {
    throw new Error("Coordenada inválida para GeoJSON WGS 84 (RFC 7946).");
  }
  if (longitude < -180 || longitude > 180 || latitude < -90 || latitude > 90) {
    throw new Error("Coordenada fora do domínio WGS 84 (RFC 7946).");
  }
  return [longitude, latitude];
}

export function isValidWgs84Point(value: unknown): value is Wgs84Position {
  if (!Array.isArray(value) || value.length !== 2) return false;
  try {
    normalizeWgs84Position(value);
    return true;
  } catch {
    return false;
  }
}

export function normalizeWgs84Ring(value: unknown): Wgs84Position[] {
  if (!Array.isArray(value) || value.length === 0) {
    throw new Error("Anel de polígono inválido para GeoJSON WGS 84.");
  }
  const positions = value.map(normalizeWgs84Position);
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

function normalizeLinearRings(value: unknown): Wgs84Position[][] {
  if (!Array.isArray(value) || value.length === 0) {
    throw new Error("Polígono inválido para GeoJSON WGS 84.");
  }
  return value.map(normalizeWgs84Ring);
}

export function normalizeWgs84Geometry(value: unknown): Wgs84Geometry {
  if (!isRecord(value) || typeof value.type !== "string") {
    throw new Error("Geometria inválida para GeoJSON WGS 84 (RFC 7946).");
  }
  if (value.type === "Point") {
    return { type: "Point", coordinates: normalizeWgs84Position(value.coordinates) };
  }
  if (value.type === "Polygon") {
    return {
      type: "Polygon",
      coordinates: normalizeLinearRings(value.coordinates),
    };
  }
  if (value.type === "MultiPolygon") {
    if (!Array.isArray(value.coordinates) || value.coordinates.length === 0) {
      throw new Error("MultiPolygon inválido para GeoJSON WGS 84.");
    }
    return {
      type: "MultiPolygon",
      coordinates: value.coordinates.map(normalizeLinearRings),
    };
  }
  throw new Error("Geometria inválida para GeoJSON WGS 84 (RFC 7946).");
}

export function isValidWgs84Geometry(value: unknown): boolean {
  try {
    normalizeWgs84Geometry(value);
    return true;
  } catch {
    return false;
  }
}

export function sanitizeLocationForStatus(location: LocationData): LocationData {
  if (location.status !== "unknown") return location;
  return {
    ...location,
    point: null,
    geometry: null,
    registration: "",
    propertyId: null,
    source: null,
    sourceUpdatedAt: null,
  };
}

function pushUniquePart(parts: string[], candidate: string): void {
  const trimmed = candidate.trim();
  if (!trimmed) return;
  const normalized = trimmed.replace(/\s+/g, " ").toLowerCase();
  if (parts.some((part) => part.replace(/\s+/g, " ").toLowerCase() === normalized)) return;
  parts.push(trimmed);
}

export function composeLocationQ75(rawLocation: LocationData): string {
  const location = sanitizeLocationForStatus(rawLocation);
  const text = location.text.trim();
  const address = location.address.trim();
  const neighborhood = location.neighborhood.trim();
  const reference = location.reference.trim();

  const parts: string[] = [];
  if (location.status === "unknown") {
    pushUniquePart(parts, "Ainda não sei o local");
  }

  if (text) pushUniquePart(parts, text);
  if (address && !text.includes(address)) pushUniquePart(parts, address);
  if (neighborhood) pushUniquePart(parts, `bairro ${neighborhood}`);
  if (reference && !text.includes(reference)) pushUniquePart(parts, `Referência: ${reference}`);

  if (location.status !== "unknown" && isValidWgs84Point(location.point)) {
    const [longitude, latitude] = location.point;
    const alreadyHasCoordinates =
      text.includes(String(longitude)) && text.includes(String(latitude));
    if (!alreadyHasCoordinates) {
      pushUniquePart(
        parts,
        `Coordenadas WGS 84: longitude ${longitude}, latitude ${latitude}`,
      );
    }
  }

  return parts.join(". ");
}
