import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import proj4 from "proj4";

import { sha256Hex } from "./escritores-markdown.mjs";
import {
  createEmptyMunicipalDataset,
  normalizeMunicipalDataset,
  parseSourceCrs,
  toPublicMunicipalGeoJson,
} from "../../src/lib/escritores-futuro/geojson.ts";

export { toPublicMunicipalGeoJson } from "../../src/lib/escritores-futuro/geojson.ts";

proj4.defs(
  "EPSG:4674",
  "+proj=longlat +ellps=GRS80 +towgs84=0,0,0,0,0,0,0 +units=degrees +no_defs",
);
proj4.defs(
  "EPSG:31982",
  "+proj=utm +zone=22 +south +ellps=GRS80 +towgs84=0,0,0,0,0,0,0 +units=m +no_defs",
);

export const MUNICIPAL_GEOJSON_RELATIVE_PATH =
  "escritores-do-futuro/dados/imoveis-municipais.geojson";
export const MUNICIPAL_GEOJSON_PUBLIC_URL =
  "/escritores-do-futuro/dados/imoveis-municipais.geojson";
export const MAX_MUNICIPAL_GEOJSON_BYTES = 50 * 1024 * 1024;

const DEFAULT_ROOT_DIR = resolve(import.meta.dirname, "..", "..", "..");
const DEFAULT_FRONTEND_DIR = resolve(DEFAULT_ROOT_DIR, "frontend");

function isRecord(value) {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function reprojectPosition(position, sourceCrs) {
  if (!Array.isArray(position) || position.length < 2) {
    throw new Error("coordenada inválida no GeoJSON de origem: posição incompleta");
  }
  const [x, y] = position;
  if (
    typeof x !== "number" ||
    typeof y !== "number" ||
    !Number.isFinite(x) ||
    !Number.isFinite(y)
  ) {
    throw new Error("coordenada inválida no GeoJSON de origem: valores devem ser finitos");
  }

  let lng = x;
  let lat = y;
  if (sourceCrs !== "EPSG:4326") {
    try {
      [lng, lat] = proj4(sourceCrs, "EPSG:4326", [x, y]);
    } catch (error) {
      throw new Error(
        `Falha na reprojeção Proj4 de coordenada (${x}, ${y}) a partir de ${sourceCrs}: ${error.message}`,
        { cause: error },
      );
    }
  }

  if (
    typeof lng !== "number" ||
    typeof lat !== "number" ||
    !Number.isFinite(lng) ||
    !Number.isFinite(lat) ||
    lng < -180 ||
    lng > 180 ||
    lat < -90 ||
    lat > 90
  ) {
    throw new Error(
      `coordenada fora do domínio WGS 84 após conversão de ${sourceCrs}: (${lng}, ${lat})`,
    );
  }

  return [lng, lat];
}

export function reprojectGeometryToWgs84(geometry, sourceCrs) {
  const crs = parseSourceCrs(sourceCrs);
  if (!isRecord(geometry) || typeof geometry.type !== "string") {
    throw new Error("Geometria GeoJSON inválida ou coordenada ausente");
  }

  if (geometry.type === "Point") {
    return { type: "Point", coordinates: reprojectPosition(geometry.coordinates, crs) };
  }

  if (geometry.type === "Polygon") {
    if (!Array.isArray(geometry.coordinates)) {
      throw new Error("Polígono sem anéis de coordenadas");
    }
    return {
      type: "Polygon",
      coordinates: geometry.coordinates.map((ring) => {
        if (!Array.isArray(ring)) {
          throw new Error("Anel de coordenadas do polígono inválido");
        }
        return ring.map((position) => reprojectPosition(position, crs));
      }),
    };
  }

  if (geometry.type === "MultiPolygon") {
    if (!Array.isArray(geometry.coordinates)) {
      throw new Error("MultiPolygon sem polígonos de coordenadas");
    }
    return {
      type: "MultiPolygon",
      coordinates: geometry.coordinates.map((polygon) => {
        if (!Array.isArray(polygon)) {
          throw new Error("Polígono de MultiPolygon inválido: anéis de coordenadas ausentes");
        }
        return polygon.map((ring) => {
          if (!Array.isArray(ring)) {
            throw new Error("Anel de coordenadas do MultiPolygon inválido");
          }
          return ring.map((position) => reprojectPosition(position, crs));
        });
      }),
    };
  }

  throw new Error(
    `Geometria GeoJSON não suportada: ${geometry.type} (use Point, Polygon ou MultiPolygon)`,
  );
}

/**
 * @param {string | Uint8Array} rawInput
 * @param {{ propertyMap?: import("../../src/lib/escritores-futuro/geojson.ts").MunicipalPropertyMap, updatedAt?: string | null }} [options]
 */
export function processMunicipalGeoJson(
  rawInput,
  { propertyMap = undefined, updatedAt = undefined } = {},
) {
  const buffer =
    typeof rawInput === "string"
      ? Buffer.from(rawInput, "utf8")
      : Buffer.isBuffer(rawInput)
        ? rawInput
        : rawInput instanceof Uint8Array
          ? Buffer.from(rawInput)
          : null;

  if (!buffer) {
    throw new Error("GeoJSON inválido: entrada deve ser string ou Buffer/Uint8Array");
  }
  if (buffer.byteLength === 0) {
    throw new Error("GeoJSON inválido: arquivo vazio");
  }
  if (buffer.byteLength > MAX_MUNICIPAL_GEOJSON_BYTES) {
    throw new Error(
      `GeoJSON excede o limite de tamanho de ${MAX_MUNICIPAL_GEOJSON_BYTES} bytes`,
    );
  }

  let parsed;
  try {
    parsed = JSON.parse(buffer.toString("utf8"));
  } catch (error) {
    throw new Error(`GeoJSON inválido: JSON malformado (${error.message})`, {
      cause: error,
    });
  }

  if (!isRecord(parsed)) {
    throw new Error("GeoJSON inválido: raiz deve ser um objeto FeatureCollection");
  }

  const sourceCrs = parseSourceCrs(
    parsed.crs !== undefined && parsed.crs !== null ? parsed.crs : parsed.sourceCrs,
    "EPSG:4326",
  );

  let rawFeatures;
  if (parsed.type === "Feature") {
    rawFeatures = [parsed];
  } else if (parsed.type === "FeatureCollection" || parsed.type === undefined) {
    if (!Array.isArray(parsed.features)) {
      throw new Error("GeoJSON FeatureCollection inválido: membro features ausente ou não é array");
    }
    rawFeatures = parsed.features;
  } else {
    throw new Error(`Tipo GeoJSON não suportado: ${String(parsed.type)}`);
  }

  const reprojectedFeatures = rawFeatures.map((feature) => {
    if (!isRecord(feature) || feature.type !== "Feature") {
      throw new Error("GeoJSON inválido: cada item de features deve ser Feature");
    }
    return {
      type: "Feature",
      ...(feature.id !== undefined ? { id: feature.id } : {}),
      geometry: reprojectGeometryToWgs84(feature.geometry, sourceCrs),
      properties: isRecord(feature.properties) ? feature.properties : {},
    };
  });

  const wgs84Collection = {
    type: "FeatureCollection",
    features: reprojectedFeatures,
    ...(typeof parsed.updatedAt === "string" ? { updatedAt: parsed.updatedAt } : {}),
  };

  return normalizeMunicipalDataset(wgs84Collection, {
    sourceCrs,
    sourceSha256: sha256Hex(buffer),
    propertyMap,
    ...(updatedAt !== undefined ? { updatedAt } : {}),
  });
}

/**
 * @param {{ rootDir?: string, inputPath?: string, propertyMap?: import("../../src/lib/escritores-futuro/geojson.ts").MunicipalPropertyMap }} [options]
 */
export function prepareMunicipalDataset({
  rootDir = DEFAULT_ROOT_DIR,
  inputPath = undefined,
  propertyMap = undefined,
} = {}) {
  const resolvedInputPath =
    inputPath ?? join(rootDir, "escritores-do-futuro", "dados", "imoveis-municipais.geojson");

  if (!existsSync(resolvedInputPath)) {
    const dataset = createEmptyMunicipalDataset();
    return {
      dataset,
      hasOfficialSource: false,
      inputPath: resolvedInputPath,
      generatedJson: `${JSON.stringify(dataset, null, 2)}\n`,
      publicGeojson: `${JSON.stringify(toPublicMunicipalGeoJson(dataset), null, 2)}\n`,
    };
  }

  const rawBuffer = readFileSync(resolvedInputPath);
  const dataset = processMunicipalGeoJson(rawBuffer, { propertyMap });
  return {
    dataset,
    hasOfficialSource: true,
    inputPath: resolvedInputPath,
    generatedJson: `${JSON.stringify(dataset, null, 2)}\n`,
    publicGeojson: `${JSON.stringify(toPublicMunicipalGeoJson(dataset), null, 2)}\n`,
  };
}

/**
 * @param {{ generatedJson: string, publicGeojson: string }} prepared
 * @param {{ frontendDir?: string }} [options]
 */
export function writeMunicipalDatasetOutputs(
  prepared,
  { frontendDir = DEFAULT_FRONTEND_DIR } = {},
) {
  const datasetPath = join(
    frontendDir,
    "src",
    "data",
    "escritores-futuro",
    "imoveis-municipais.generated.json",
  );
  const publicGeojsonPath = join(
    frontendDir,
    "public",
    "escritores-do-futuro",
    "dados",
    "imoveis-municipais.geojson",
  );

  mkdirSync(dirname(datasetPath), { recursive: true });
  writeFileSync(datasetPath, prepared.generatedJson);

  mkdirSync(dirname(publicGeojsonPath), { recursive: true });
  writeFileSync(publicGeojsonPath, prepared.publicGeojson);

  return {
    municipalDatasetPath: datasetPath,
    municipalGeojsonPath: publicGeojsonPath,
  };
}
