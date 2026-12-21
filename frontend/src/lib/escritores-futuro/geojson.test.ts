import { createHash } from "node:crypto";
import {
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import proj4 from "proj4";
import { afterEach, describe, expect, it } from "vitest";

import {
  MUNICIPAL_PROPERTY_ALLOWLIST,
  createEmptyMunicipalDataset,
  normalizeMunicipalDataset,
  parseSourceCrs,
} from "./geojson";
import type { MunicipalGeometry } from "./geojson";
import {
  MUNICIPAL_GEOJSON_PUBLIC_URL,
  processMunicipalGeoJson,
  prepareMunicipalDataset,
  reprojectGeometryToWgs84,
} from "../../../scripts/lib/municipal-geojson.mjs";
import { syncEscritoresFuturo } from "../../../scripts/sync-escritores-futuro.mjs";

const frontendDir = resolve(dirname(fileURLToPath(import.meta.url)), "..", "..", "..");
const rootDir = resolve(frontendDir, "..");
const canonicalSourceDir = join(rootDir, "escritores-do-futuro");

const tempDirs: string[] = [];

function makeTempDir(prefix: string): string {
  const dir = mkdtempSync(join(tmpdir(), prefix));
  tempDirs.push(dir);
  return dir;
}

afterEach(() => {
  while (tempDirs.length > 0) {
    rmSync(tempDirs.pop() as string, { recursive: true, force: true });
  }
});

function sha256Hex(data: string | Uint8Array): string {
  return createHash("sha256").update(data).digest("hex");
}

function pointFeature(
  coordinates: unknown = [-51.9386, -23.4253],
  properties: Record<string, unknown> = { matricula: "12345" },
  id?: string | number,
): Record<string, unknown> {
  return {
    type: "Feature",
    ...(id !== undefined ? { id } : {}),
    geometry: { type: "Point", coordinates },
    properties,
  };
}

function featureCollection(
  features: Record<string, unknown>[],
  extra: Record<string, unknown> = {},
): Record<string, unknown> {
  return { type: "FeatureCollection", features, ...extra };
}

function normalizeComCrs(crs: unknown, feature: Record<string, unknown>, empty = false) {
  return normalizeMunicipalDataset(
    featureCollection(empty ? [] : [feature], { crs: { type: "name", properties: { name: crs } } }),
  );
}

function allPositions(geometry: MunicipalGeometry): number[][] {
  if (geometry.type === "Point") return [geometry.coordinates];
  if (geometry.type === "Polygon") return geometry.coordinates.flat();
  return geometry.coordinates.flat(2);
}

function expectWgs84Domain(geometry: MunicipalGeometry) {
  for (const position of allPositions(geometry)) {
    expect(position).toHaveLength(2);
    expect(Number.isFinite(position[0])).toBe(true);
    expect(Number.isFinite(position[1])).toBe(true);
    expect(position[0]).toBeGreaterThanOrEqual(-180);
    expect(position[0]).toBeLessThanOrEqual(180);
    expect(position[1]).toBeGreaterThanOrEqual(-90);
    expect(position[1]).toBeLessThanOrEqual(90);
  }
}

function expectRingClosed(ring: [number, number][]) {
  expect(ring.length).toBeGreaterThanOrEqual(4);
  expect(ring[0]).toEqual(ring[ring.length - 1]);
}

describe("normalizeMunicipalDataset — allow-list do art. 6º, § 7º e PII", () => {
  const featureComCpfEOcupantePf = featureCollection([
    pointFeature(
      [-51.9386, -23.4253],
      {
        matricula: "45678",
        endereco: "Avenida XV de Novembro, 100",
        serventia: "1ª Serventia de Registro de Imóveis",
        usoAtual: "Uso institucional",
        ocupantePessoaJuridica: "Associação Cultural Exemplo",
        cpf: "123.456.789-09",
        cpf_cadastro: "98765432100",
        "Ocupante Pessoa Física": "Maria Aparecida da Silva",
        ocupantePessoaFisica: "José da Silva Sauro",
        certidao: "Certidão com dados pessoais de Maria e CPF 123.456.789-09",
        copiaMatricula: "Cópia integral contendo PII de proprietário",
        dadosOcupante: { nome: "Fulano", cpf: "111.222.333-44" },
        atributoInternoQualquer: "não publicar",
      },
      "feat-pii",
    ),
  ]);

  it("elimina atributos fora da allow-list e nunca expõe ocupante PF", () => {
    const result = normalizeMunicipalDataset(featureComCpfEOcupantePf);
    expect(result.features[0].properties).not.toHaveProperty("cpf");
    expect(result.features[0].properties).not.toHaveProperty("ocupantePessoaFisica");
    expect(result.features[0].properties).not.toHaveProperty("cpf_cadastro");
    expect(result.features[0].properties).not.toHaveProperty("Ocupante Pessoa Física");
    expect(result.features[0].properties).not.toHaveProperty("certidao");
    expect(result.features[0].properties).not.toHaveProperty("copiaMatricula");
    expect(result.features[0].properties).not.toHaveProperty("dadosOcupante");
    expect(result.features[0].properties).not.toHaveProperty("atributoInternoQualquer");

    const properties = result.features[0].properties;
    expect(properties.matricula).toBe("45678");
    expect(properties.endereco).toBe("Avenida XV de Novembro, 100");
    expect(properties.ocupantePessoaJuridica).toBe("Associação Cultural Exemplo");
    for (const key of Object.keys(properties)) {
      expect(MUNICIPAL_PROPERTY_ALLOWLIST).toContain(key);
    }

    const serialized = JSON.stringify(result);
    expect(serialized).not.toContain("123.456.789-09");
    expect(serialized).not.toContain("98765432100");
    expect(serialized).not.toContain("111.222.333-44");
    expect(serialized).not.toContain("Maria Aparecida");
    expect(serialized).not.toContain("José da Silva");
  });

  it("preserva todos os campos públicos canônicos do art. 6º, § 7º", () => {
    const properties = {
      matricula: "000123",
      serventia: "2º Registro de Imóveis de Maringá",
      certidaoUrl: "https://registroimobiliario.example.org/publica/certidao-123.pdf",
      endereco: "Rua dos Pioneiros, 500",
      inscricaoImobiliaria: "00.123.456-7",
      areaTerreno: 1200.5,
      areaConstruida: 480,
      classificacao: "uso especial",
      restricoes: ["Área institucional de loteamento", "APP"],
      orgaoResponsavel: "Secretaria de Planejamento",
      usoAtual: "Equipamento cultural",
      situacaoOcupacao: "Ocupado por terceiro",
      instrumentoOcupacao: "Permissão de uso",
      vigencia: "2026-01-01 a 2031-01-01",
      ocupantePessoaJuridica: "Instituto de Cultura Regional",
      atualizadoEm: "2026-12-01",
      localizacaoPorPonto: true,
    };
    const result = normalizeMunicipalDataset(
      featureCollection([pointFeature([-51.94, -23.42], properties)]),
    );
    expect(result.features[0].properties).toEqual({ ...properties, localizacaoPorPonto: true });
    expect(result.features[0].id).toMatch(/^imovel-\d+$/);
  });

  it("mantém certidão pública somente como URL HTTPS segura e descarta esquemas perigosos", () => {
    const result = normalizeMunicipalDataset(
      featureCollection([
        pointFeature([-51.94, -23.42], {
          matricula: "1",
          certidaoUrl: "javascript:alert(document.cookie)",
          cpf: "000.000.000-00",
        }),
        pointFeature([-51.94, -23.42], {
          matricula: "2",
          certidaoUrl: "https://user:senha@example.org/certidao.pdf",
        }),
        pointFeature([-51.94, -23.42], {
          matricula: "3",
          certidaoUrl: "https://example.org/publica/certidao-3.pdf",
        }),
      ]),
    );
    expect(result.features[0].properties).not.toHaveProperty("certidaoUrl");
    expect(result.features[1].properties).not.toHaveProperty("certidaoUrl");
    expect(result.features[2].properties.certidaoUrl).toBe(
      "https://example.org/publica/certidao-3.pdf",
    );
  });

  it("aceita mapeamento configurável de chaves reais e aliases com acento/underscore", () => {
    const mapped = normalizeMunicipalDataset(
      featureCollection([
        pointFeature(
          [-51.94, -23.42],
          { MATRICULA_PROP: "77889", AREA_TERRENO_M2: "1500,5", AREA_TERRENO: 900 },
          "custom-1",
        ),
      ]),
      {
        propertyMap: {
          matricula: "MATRICULA_PROP",
          areaTerreno: "AREA_TERRENO_M2",
        },
      },
    );
    expect(mapped.features[0].id).toBe("custom-1");
    expect(mapped.features[0].properties.matricula).toBe("77889");
    expect(mapped.features[0].properties.areaTerreno).toBe(1500.5);
    expect(mapped.features[0].properties).not.toHaveProperty("MATRICULA_PROP");
    expect(mapped.features[0].properties).not.toHaveProperty("AREA_TERRENO_M2");

    const aliases = normalizeMunicipalDataset(
      featureCollection([
        pointFeature([-51.94, -23.42], {
          "matrícula": "3344",
          "inscrição imobiliária": "5566",
          "ocupante pessoa jurídica": "Fundação Exemplo",
          "ocupante_pessoa_fisica": "Nunca Publicar",
        }),
      ]),
    );
    expect(aliases.features[0].properties).toMatchObject({
      matricula: "3344",
      inscricaoImobiliaria: "5566",
      ocupantePessoaJuridica: "Fundação Exemplo",
    });
    expect(JSON.stringify(aliases)).not.toContain("Nunca Publicar");
  });

  it("omite áreas negativas ou não numéricas e valores de tipo inadequado", () => {
    const result = normalizeMunicipalDataset(
      featureCollection([
        pointFeature([-51.94, -23.42], {
          matricula: "55",
          areaTerreno: -100,
          areaConstruida: "não sei",
          endereco: { texto: "objeto não vira string" },
          serventia: 12345,
        }),
      ]),
    );
    const props = result.features[0].properties;
    expect(props).not.toHaveProperty("areaTerreno");
    expect(props).not.toHaveProperty("areaConstruida");
    expect(props).not.toHaveProperty("endereco");
    expect(props).not.toHaveProperty("serventia");
    expect(props.matricula).toBe("55");
  });

  it("indica localizacaoPorPonto a partir da geometria (art. 6º, § 7º, I)", () => {
    const result = normalizeMunicipalDataset(
      featureCollection([
        pointFeature([-51.94, -23.42]),
        {
          type: "Feature",
          geometry: {
            type: "Polygon",
            coordinates: [
              [
                [-51.95, -23.43],
                [-51.94, -23.43],
                [-51.94, -23.42],
                [-51.95, -23.42],
              ],
            ],
          },
          properties: { matricula: "P1" },
        },
      ]),
    );
    expect(result.features[0].properties.localizacaoPorPonto).toBe(true);
    expect(result.features[1].properties.localizacaoPorPonto).toBe(false);
  });
});

describe("normalizeMunicipalDataset — CRS, geometria e domínio de coordenadas", () => {
  const feature = pointFeature([-51.9386, -23.4253]);

  it("rejeita CRS desconhecido e coordenadas fora do domínio", () => {
    expect(() => normalizeComCrs("EPSG:9999", feature)).toThrow(/CRS|coordenada/i);
    expect(() => normalizeComCrs("EPSG:3857", feature)).toThrow(/CRS/i);
    expect(() => normalizeComCrs("urn:ogc:def:crs:EPSG::31983", feature)).toThrow(/CRS/i);
    expect(() => normalizeComCrs("EPSG:9999", feature, true)).toThrow(/CRS/i);

    for (const coords of [
      [181, -23.4],
      [-181, -23.4],
      [-51.9, 91],
      [-51.9, -90.5],
      [Number.NaN, -23.4],
      [-51.9, Number.POSITIVE_INFINITY],
      [404111.88, 7409086.12],
    ]) {
      expect(() =>
        normalizeMunicipalDataset(featureCollection([pointFeature(coords)])),
      ).toThrow(/coordenada/i);
    }
  });

  it("rejeita sourceCrs desconhecido informado em options ou input.sourceCrs", () => {
    expect(() =>
      normalizeMunicipalDataset(featureCollection([feature]), { sourceCrs: "EPSG:3857" }),
    ).toThrow(/CRS/i);
    expect(() =>
      normalizeMunicipalDataset(featureCollection([feature], { sourceCrs: "EPSG:32622" })),
    ).toThrow(/CRS/i);
  });

  it("parseSourceCrs aceita EPSG:4326, EPSG:4674 e EPSG:31982 em formatos URN/URL/nome", () => {
    expect(parseSourceCrs("EPSG:4326")).toBe("EPSG:4326");
    expect(parseSourceCrs("urn:ogc:def:crs:EPSG::4674")).toBe("EPSG:4674");
    expect(parseSourceCrs("http://www.opengis.net/def/crs/EPSG/0/31982")).toBe("EPSG:31982");
    expect(
      parseSourceCrs({ type: "name", properties: { name: "urn:ogc:def:crs:EPSG:6.6:31982" } }),
    ).toBe("EPSG:31982");
    expect(parseSourceCrs(undefined)).toBe("EPSG:4326");
    expect(() => parseSourceCrs("CRS84")).toThrow(/CRS/i);
    expect(() => parseSourceCrs("OGC:CRS84")).toThrow(/CRS/i);
    expect(() => parseSourceCrs("EPSG:32722")).toThrow(/CRS/i);
    expect(() =>
      processMunicipalGeoJson(JSON.stringify(featureCollection([], { crs: "CRS84" }))),
    ).toThrow(/CRS/i);
  });

  it("aceita Point, Polygon (fecha anel aberto) e MultiPolygon e rejeita geometrias fora do contrato", () => {
    const openRing = [
      [-51.95, -23.43],
      [-51.94, -23.43],
      [-51.94, -23.42],
      [-51.95, -23.42],
    ];
    const result = normalizeMunicipalDataset(
      featureCollection([
        pointFeature([-51.9386, -23.4253], { matricula: "P" }),
        {
          type: "Feature",
          geometry: { type: "Polygon", coordinates: [openRing] },
          properties: { matricula: "POLY" },
        },
        {
          type: "Feature",
          geometry: { type: "MultiPolygon", coordinates: [[openRing]] },
          properties: { matricula: "MPOLY" },
        },
      ]),
    );
    expect(result.type).toBe("FeatureCollection");
    expect(result.features).toHaveLength(3);
    for (const f of result.features) expectWgs84Domain(f.geometry);
    const poly = result.features[1].geometry;
    if (poly.type !== "Polygon") throw new Error("esperava Polygon");
    expectRingClosed(poly.coordinates[0]);
    const multi = result.features[2].geometry;
    if (multi.type !== "MultiPolygon") throw new Error("esperava MultiPolygon");
    expectRingClosed(multi.coordinates[0][0]);

    const invalidGeometries: unknown[] = [
      { type: "LineString", coordinates: [[-51.9, -23.4], [-51.8, -23.4]] },
      { type: "GeometryCollection", geometries: [] },
      { type: "Point", coordinates: [-51.9] },
      { type: "Polygon", coordinates: [] },
      {
        type: "Polygon",
        coordinates: [
          [
            [-51.95, -23.43],
            [-51.94, -23.43],
            [-51.95, -23.43],
          ],
        ],
      },
      null,
    ];
    for (const geometry of invalidGeometries) {
      expect(() =>
        normalizeMunicipalDataset(
          featureCollection([
            { type: "Feature", geometry, properties: { matricula: "X" } },
          ]),
        ),
      ).toThrow(/coordenada|geometria/i);
    }
  });

  it("aceita Feature único ou coleção, normaliza IDs e rejeita IDs explícitos duplicados", () => {
    const single = normalizeMunicipalDataset(
      pointFeature([-51.94, -23.42], { matricula: "77" }, 77),
    );
    expect(single.type).toBe("FeatureCollection");
    expect(single.features).toHaveLength(1);
    expect(single.features[0].id).toBe("77");

    const noIds = normalizeMunicipalDataset(
      featureCollection([
        pointFeature([-51.94, -23.42], { matricula: "ABC" }),
        pointFeature([-51.95, -23.41], { matricula: "ABC" }),
        pointFeature([-51.95, -23.41], {}),
      ]),
    );
    const ids = noIds.features.map((f) => f.id);
    expect(new Set(ids).size).toBe(3);
    for (const id of ids) expect(id.length).toBeGreaterThan(0);

    expect(() =>
      normalizeMunicipalDataset(
        featureCollection([
          pointFeature([-51.94, -23.42], {}, "dup"),
          pointFeature([-51.95, -23.41], {}, "dup"),
        ]),
      ),
    ).toThrow(/duplicad|ID/i);

    expect(() => normalizeMunicipalDataset({ type: "FeatureCollection" })).toThrow(/GeoJSON|features/i);
    expect(() => normalizeMunicipalDataset(null)).toThrow(/GeoJSON/i);
  });

  it("carrega data geral updatedAt explícita ou derivada do máximo atualizadoEm e metadados", () => {
    const explicit = normalizeMunicipalDataset(
      featureCollection([feature], { updatedAt: "2026-12-10", sourceSha256: "a".repeat(64) }),
    );
    expect(explicit.updatedAt).toBe("2026-12-10");
    expect(explicit.sourceCrs).toBe("EPSG:4326");
    expect(explicit.sourceSha256).toBe("a".repeat(64));

    const derived = normalizeMunicipalDataset(
      featureCollection([
        pointFeature([-51.94, -23.42], { atualizadoEm: "2026-11-20" }),
        pointFeature([-51.95, -23.41], { atualizadoEm: "2026-12-05" }),
      ]),
    );
    expect(derived.updatedAt).toBe("2026-12-05");

    const empty = createEmptyMunicipalDataset();
    expect(empty).toEqual({
      type: "FeatureCollection",
      features: [],
      updatedAt: null,
      sourceCrs: "EPSG:4326",
      sourceSha256: null,
      status: "unpublished",
      notice: "Dados oficiais de imóveis ainda não publicados",
    });
  });
});

describe("municipal-geojson.mjs — ingestão no build e reprojeção Proj4", () => {
  const MARINGA_WGS84: [number, number] = [-51.9386, -23.4253];
  // Ponto conhecido em Maringá (UTM 22S / SIRGAS 2000, EPSG:31982).
  const MARINGA_31982: [number, number] = [404111.88032905856, 7409086.121181418];

  it("converte EPSG:31982 → EPSG:4326 com tolerância numérica e preserva metadados e allow-list", () => {
    const sourceCrsDef = "+proj=utm +zone=22 +south +ellps=GRS80 +towgs84=0,0,0,0,0,0,0 +units=m +no_defs";
    const wgsRing: [number, number][] = [
      [-51.942, -23.428],
      [-51.937, -23.428],
      [-51.937, -23.422],
      [-51.942, -23.422],
      [-51.942, -23.428],
    ];
    const ring31982 = wgsRing.map(
      ([lng, lat]) => proj4("EPSG:4326", sourceCrsDef, [lng, lat]) as [number, number],
    );

    const raw = featureCollection(
      [
        pointFeature(
          MARINGA_31982,
          {
            matricula: "31982-A",
            endereco: "Centro",
            cpf: "999.888.777-66",
            ocupantePessoaFisica: "Pessoa Física Teste",
          },
          "utm-point",
        ),
        {
          type: "Feature",
          id: "utm-poly",
          geometry: { type: "Polygon", coordinates: [ring31982] },
          properties: { matricula: "31982-B", areaTerreno: 1000 },
        },
      ],
      {
        crs: { type: "name", properties: { name: "urn:ogc:def:crs:EPSG::31982" } },
        updatedAt: "2026-12-11",
      },
    );
    const rawText = JSON.stringify(raw);
    const dataset = processMunicipalGeoJson(rawText);

    expect(dataset.type).toBe("FeatureCollection");
    expect(dataset.sourceCrs).toBe("EPSG:31982");
    expect(dataset.sourceSha256).toBe(sha256Hex(rawText));
    expect(dataset.updatedAt).toBe("2026-12-11");
    expect(dataset.features).toHaveLength(2);

    const pointGeom = dataset.features[0].geometry;
    if (pointGeom.type !== "Point") throw new Error("esperava Point");
    expect(Math.abs(pointGeom.coordinates[0] - MARINGA_WGS84[0])).toBeLessThan(1e-6);
    expect(Math.abs(pointGeom.coordinates[1] - MARINGA_WGS84[1])).toBeLessThan(1e-6);

    const polyGeom = dataset.features[1].geometry;
    if (polyGeom.type !== "Polygon") throw new Error("esperava Polygon");
    expectRingClosed(polyGeom.coordinates[0]);
    polyGeom.coordinates[0].forEach(([lng, lat], index) => {
      expect(Math.abs(lng - wgsRing[index][0])).toBeLessThan(1e-6);
      expect(Math.abs(lat - wgsRing[index][1])).toBeLessThan(1e-6);
    });
    for (const f of dataset.features) expectWgs84Domain(f.geometry);
    expect(dataset.features[0].properties).not.toHaveProperty("cpf");
    expect(JSON.stringify(dataset)).not.toContain("999.888.777-66");
    expect(JSON.stringify(dataset)).not.toContain("Pessoa Física Teste");
  });

  it("converte Polygon e MultiPolygon com holes de EPSG:31982 para WGS 84", () => {
    const toUtm = (p: number[]) => proj4("EPSG:4326", "EPSG:31982", p);
    const exterior = [
      [-51.95, -23.43],
      [-51.93, -23.43],
      [-51.93, -23.41],
      [-51.95, -23.41],
      [-51.95, -23.43],
    ].map(toUtm);
    const hole = [
      [-51.945, -23.425],
      [-51.935, -23.425],
      [-51.935, -23.415],
      [-51.945, -23.415],
      [-51.945, -23.425],
    ].map(toUtm);
    const raw = featureCollection(
      [
        {
          type: "Feature",
          id: "poly-hole",
          geometry: { type: "MultiPolygon", coordinates: [[exterior, hole]] },
          properties: { matricula: "MP-1" },
        },
      ],
      { sourceCrs: "EPSG:31982" },
    );
    const dataset = processMunicipalGeoJson(JSON.stringify(raw));
    expect(dataset.sourceCrs).toBe("EPSG:31982");
    const geom = dataset.features[0].geometry;
    if (geom.type !== "MultiPolygon") throw new Error("esperava MultiPolygon");
    expect(geom.coordinates[0]).toHaveLength(2);
    expectRingClosed(geom.coordinates[0][0]);
    expectRingClosed(geom.coordinates[0][1]);
    expect(geom.coordinates[0][0][0][0]).toBeCloseTo(-51.95, 6);
    expect(geom.coordinates[0][0][0][1]).toBeCloseTo(-23.43, 6);
    expect(geom.coordinates[0][1][0][0]).toBeCloseTo(-51.945, 6);
    expectWgs84Domain(geom);
  });

  it("aceita EPSG:4674 (SIRGAS 2000 geográfico) e EPSG:4326 e mantém WGS 84 no GeoJSON público sem crs", () => {
    const raw4674 = featureCollection(
      [pointFeature([-51.9386, -23.4253], { matricula: "4674-1" })],
      { crs: "urn:ogc:def:crs:EPSG::4674", updatedAt: "2026-12-12" },
    );
    const ds4674 = processMunicipalGeoJson(JSON.stringify(raw4674));
    expect(ds4674.sourceCrs).toBe("EPSG:4674");
    const geom = ds4674.features[0].geometry as Extract<MunicipalGeometry, { type: "Point" }>;
    expect(geom.coordinates[0]).toBeCloseTo(-51.9386, 7);
    expect(geom.coordinates[1]).toBeCloseTo(-23.4253, 7);

    const tempDir = makeTempDir("municipal-input-");
    const inputPath = join(tempDir, "imoveis-municipais.geojson");
    writeFileSync(inputPath, JSON.stringify(raw4674));
    const prepared = prepareMunicipalDataset({ inputPath });
    expect(prepared.hasOfficialSource).toBe(true);
    expect(prepared.inputPath).toBe(inputPath);
    const publicGeo = JSON.parse(prepared.publicGeojson);
    expect(publicGeo.type).toBe("FeatureCollection");
    expect("crs" in publicGeo).toBe(false);
    expect(publicGeo.features).toHaveLength(1);
    expect(publicGeo.features[0].properties).not.toHaveProperty("sourceCrs");
    expect(publicGeo.updatedAt).toBe("2026-12-12");
    expect(publicGeo.sourceCrs).toBe("EPSG:4674");
    expect(publicGeo.sourceSha256).toBe(sha256Hex(JSON.stringify(raw4674)));
    expect(publicGeo.status).toBe("published");
    expect(typeof publicGeo.notice).toBe("string");
    expect(JSON.parse(prepared.generatedJson)).toEqual(prepared.dataset);
    expect(MUNICIPAL_GEOJSON_PUBLIC_URL).toBe(
      "/escritores-do-futuro/dados/imoveis-municipais.geojson",
    );
  });

  it("aborta em CRS desconhecido no build, JSON inválido, tamanho excessivo ou coordenada fora do domínio", () => {
    for (const crsName of ["EPSG:3857", "EPSG:9999", "EPSG:32622"]) {
      const raw = featureCollection([pointFeature([0, 0])], { crs: crsName });
      expect(() => processMunicipalGeoJson(JSON.stringify(raw))).toThrow(/CRS/i);
      const emptyWithBadCrs = featureCollection([], { crs: crsName });
      expect(() => processMunicipalGeoJson(JSON.stringify(emptyWithBadCrs))).toThrow(/CRS/i);
    }
    expect(() => processMunicipalGeoJson("{not json")).toThrow(/GeoJSON|JSON/i);
    expect(() =>
      processMunicipalGeoJson(
        JSON.stringify(featureCollection([pointFeature([60000000, 7409086])], { crs: "EPSG:31982" })),
      ),
    ).toThrow(/coordenada/i);
    expect(() =>
      processMunicipalGeoJson(
        JSON.stringify(
          featureCollection(
            [
              {
                type: "Feature",
                geometry: { type: "Point", coordinates: [404111.88, 7409086.12] },
                properties: {},
              },
            ],
            { crs: "EPSG:4326" },
          ),
        ),
      ),
    ).toThrow(/coordenada/i);
  });

  it("usa TypeError para entradas e geometrias com tipo inválido", () => {
    expect(() => processMunicipalGeoJson({} as never)).toThrow(TypeError);
    expect(() => normalizeMunicipalDataset(42)).toThrow(TypeError);
    expect(() => reprojectGeometryToWgs84(null, "EPSG:4326")).toThrow(TypeError);
  });

  it("reprojectGeometryToWgs84 rejeita CRS não aceito mesmo com geometria vazia de features", () => {
    expect(() =>
      reprojectGeometryToWgs84({ type: "Point", coordinates: [-51.94, -23.42] }, "EPSG:3857"),
    ).toThrow(/CRS/i);
    const projected = reprojectGeometryToWgs84(
      { type: "Point", coordinates: MARINGA_31982 },
      "EPSG:31982",
    ) as { type: "Point"; coordinates: [number, number] };
    expect(projected.coordinates[0]).toBeCloseTo(-51.9386, 6);
    expect(projected.coordinates[1]).toBeCloseTo(-23.4253, 6);
  });

  it("gera dataset vazio explícito e GeoJSON público com status/notice e metadados quando fonte está ausente", () => {
    const missingPath = join(makeTempDir("municipal-missing-"), "imoveis-municipais.geojson");
    const prepared = prepareMunicipalDataset({ inputPath: missingPath });
    expect(prepared.hasOfficialSource).toBe(false);
    expect(prepared.dataset).toEqual({
      type: "FeatureCollection",
      features: [],
      updatedAt: null,
      sourceCrs: "EPSG:4326",
      sourceSha256: null,
      status: "unpublished",
      notice: "Dados oficiais de imóveis ainda não publicados",
    });
    expect(JSON.parse(prepared.publicGeojson)).toEqual({
      type: "FeatureCollection",
      features: [],
      updatedAt: null,
      sourceCrs: "EPSG:4326",
      sourceSha256: null,
      status: "unpublished",
      notice: "Dados oficiais de imóveis ainda não publicados",
    });
    expect("crs" in JSON.parse(prepared.publicGeojson)).toBe(false);
  });

  it("distingue fonte oficial publicada com zero imóveis de fonte ausente no dataset e no GeoJSON público", () => {
    const tempDir = makeTempDir("municipal-published-empty-");
    const inputPath = join(tempDir, "imoveis-municipais.geojson");
    const officialEmptyText = `${JSON.stringify(featureCollection([], { updatedAt: "2026-12-14" }))}\n`;
    writeFileSync(inputPath, officialEmptyText);

    const prepared = prepareMunicipalDataset({ inputPath });
    expect(prepared.hasOfficialSource).toBe(true);
    expect(prepared.dataset.features).toEqual([]);
    expect(prepared.dataset.status).toBe("published");
    expect(prepared.dataset.updatedAt).toBe("2026-12-14");
    expect(prepared.dataset.notice).not.toContain("ainda não publicados");

    const publicGeo = JSON.parse(prepared.publicGeojson);
    expect("crs" in publicGeo).toBe(false);
    expect(publicGeo).toEqual({
      type: "FeatureCollection",
      features: [],
      updatedAt: "2026-12-14",
      sourceCrs: "EPSG:4326",
      sourceSha256: sha256Hex(officialEmptyText),
      status: "published",
      notice: prepared.dataset.notice,
    });
    expect(publicGeo.notice).not.toBe("Dados oficiais de imóveis ainda não publicados");
  });
});

describe("integração com syncEscritoresFuturo", () => {
  function makeFullSourceFixture(mutate?: (sourceDir: string) => void) {
    const fixtureRoot = makeTempDir("escritores-geojson-root-");
    const fixtureSource = join(fixtureRoot, "escritores-do-futuro");
    cpSync(canonicalSourceDir, fixtureSource, { recursive: true });
    mutate?.(fixtureSource);
    return { rootDir: fixtureRoot, frontendDir: join(fixtureRoot, "frontend") };
  }

  function listRelativeFiles(dir: string): Record<string, string> {
    const out: Record<string, string> = {};
    const walk = (current: string, prefix: string) => {
      for (const entry of readdirSync(current, { withFileTypes: true }).sort((a, b) =>
        a.name < b.name ? -1 : 1,
      )) {
        const full = join(current, entry.name);
        const rel = prefix ? `${prefix}/${entry.name}` : entry.name;
        if (entry.isDirectory()) walk(full, rel);
        else out[rel] = sha256Hex(readFileSync(full));
      }
    };
    if (existsSync(dir)) walk(dir, "");
    return out;
  }

  it("integra dataset vazio quando fonte oficial não existe e mantém contrato de retorno", () => {
    const tempFrontend = makeTempDir("escritores-sync-empty-");
    const result = syncEscritoresFuturo({ rootDir, frontendDir: tempFrontend });
    expect(result.documentCount).toBeGreaterThan(0);
    expect(existsSync(result.modelPath)).toBe(true);

    const generatedPath = join(
      tempFrontend,
      "src",
      "data",
      "escritores-futuro",
      "imoveis-municipais.generated.json",
    );
    const publicPath = join(
      tempFrontend,
      "public",
      "escritores-do-futuro",
      "dados",
      "imoveis-municipais.geojson",
    );
    expect(existsSync(generatedPath)).toBe(true);
    expect(existsSync(publicPath)).toBe(true);

    const generated = JSON.parse(readFileSync(generatedPath, "utf8"));
    expect(generated).toEqual({
      type: "FeatureCollection",
      features: [],
      updatedAt: null,
      sourceCrs: "EPSG:4326",
      sourceSha256: null,
      status: "unpublished",
      notice: "Dados oficiais de imóveis ainda não publicados",
    });
    const publicGeo = JSON.parse(readFileSync(publicPath, "utf8"));
    expect(publicGeo).toEqual({
      type: "FeatureCollection",
      features: [],
      updatedAt: null,
      sourceCrs: "EPSG:4326",
      sourceSha256: null,
      status: "unpublished",
      notice: "Dados oficiais de imóveis ainda não publicados",
    });
    expect("crs" in publicGeo).toBe(false);
  });

  it("processa base oficial opcional no sync, preserva fonte e gera saídas determinísticas", () => {
    const rawOfficial = featureCollection(
      [
        pointFeature(
          [404111.88032905856, 7409086.121181418],
          {
            matricula: "9001",
            usoAtual: "Praça",
            classificacao: "uso comum do povo",
            cpf: "123.456.789-09",
          },
          "muni-1",
        ),
      ],
      { crs: "EPSG:31982", updatedAt: "2026-12-15" },
    );
    const officialText = `${JSON.stringify(rawOfficial, null, 2)}\n`;

    const fixture = makeFullSourceFixture((dir) => {
      const dadosDir = join(dir, "dados");
      mkdirSync(dadosDir, { recursive: true });
      writeFileSync(join(dadosDir, "imoveis-municipais.geojson"), officialText);
    });
    const officialPath = join(fixture.rootDir, "escritores-do-futuro", "dados", "imoveis-municipais.geojson");
    const sourceHashBefore = sha256Hex(readFileSync(officialPath));

    const first = syncEscritoresFuturo(fixture);
    const datasetPath = join(
      fixture.frontendDir,
      "src",
      "data",
      "escritores-futuro",
      "imoveis-municipais.generated.json",
    );
    const publicPath = join(
      fixture.frontendDir,
      "public",
      "escritores-do-futuro",
      "dados",
      "imoveis-municipais.geojson",
    );
    expect(existsSync(datasetPath)).toBe(true);
    expect(existsSync(publicPath)).toBe(true);
    expect(first.municipalDatasetPath).toBe(datasetPath);
    expect(first.municipalGeojsonPath).toBe(publicPath);

    const dataset = JSON.parse(readFileSync(datasetPath, "utf8"));
    expect(dataset.features).toHaveLength(1);
    expect(dataset.features[0].id).toBe("muni-1");
    expect(dataset.features[0].properties).toMatchObject({
      matricula: "9001",
      usoAtual: "Praça",
      classificacao: "uso comum do povo",
    });
    expect(dataset.features[0].properties).not.toHaveProperty("cpf");
    expect(dataset.sourceCrs).toBe("EPSG:31982");
    expect(dataset.sourceSha256).toBe(sourceHashBefore);
    expect(dataset.updatedAt).toBe("2026-12-15");
    expect(dataset.features[0].geometry.coordinates[0]).toBeCloseTo(-51.9386, 6);

    const publicGeo = JSON.parse(readFileSync(publicPath, "utf8"));
    expect(publicGeo.type).toBe("FeatureCollection");
    expect("crs" in publicGeo).toBe(false);
    expect(publicGeo.features).toHaveLength(1);
    expect(publicGeo.updatedAt).toBe("2026-12-15");
    expect(publicGeo.sourceCrs).toBe("EPSG:31982");
    expect(publicGeo.sourceSha256).toBe(sourceHashBefore);
    expect(publicGeo.status).toBe("published");
    expect(typeof publicGeo.notice).toBe("string");
    expect(sha256Hex(readFileSync(officialPath))).toBe(sourceHashBefore);

    const firstGeneratedText = readFileSync(datasetPath, "utf8");
    const firstPublicText = readFileSync(publicPath, "utf8");
    syncEscritoresFuturo(fixture);
    expect(readFileSync(datasetPath, "utf8")).toBe(firstGeneratedText);
    expect(readFileSync(publicPath, "utf8")).toBe(firstPublicText);
  });

  it("aborta build com base oficial inválida antes de sobrescrever saídas existentes (validate-before-write)", () => {
    const validRaw = featureCollection(
      [pointFeature([-51.94, -23.42], { matricula: "1" })],
      { updatedAt: "2026-12-01" },
    );
    const fixture = makeFullSourceFixture((dir) => {
      const dadosDir = join(dir, "dados");
      mkdirSync(dadosDir, { recursive: true });
      writeFileSync(join(dadosDir, "imoveis-municipais.geojson"), JSON.stringify(validRaw));
    });

    syncEscritoresFuturo(fixture);
    const publicEscritoresDir = join(fixture.frontendDir, "public", "escritores-do-futuro");
    const dataEscritoresDir = join(fixture.frontendDir, "src", "data", "escritores-futuro");
    const snapshotBefore = {
      ...listRelativeFiles(publicEscritoresDir),
      ...listRelativeFiles(dataEscritoresDir),
    };
    expect(Object.keys(snapshotBefore).length).toBeGreaterThan(30);

    const invalidCases: { content: string; pattern: RegExp }[] = [
      {
        content: JSON.stringify(featureCollection([], { crs: "EPSG:3857" })),
        pattern: /CRS/i,
      },
      {
        content: "{ geojson quebrado",
        pattern: /JSON|GeoJSON/i,
      },
      {
        content: JSON.stringify(featureCollection([pointFeature([500, -23.4])], { crs: "EPSG:4326" })),
        pattern: /coordenada/i,
      },
    ];

    for (const invalid of invalidCases) {
      const officialPath = join(fixture.rootDir, "escritores-do-futuro", "dados", "imoveis-municipais.geojson");
      writeFileSync(officialPath, invalid.content);
      expect(() => syncEscritoresFuturo(fixture)).toThrow(invalid.pattern);
      const snapshotAfter = {
        ...listRelativeFiles(publicEscritoresDir),
        ...listRelativeFiles(dataEscritoresDir),
      };
      expect(snapshotAfter).toEqual(snapshotBefore);
    }

    const freshFixture = makeFullSourceFixture((dir) => {
      const dadosDir = join(dir, "dados");
      mkdirSync(dadosDir, { recursive: true });
      writeFileSync(
        join(dadosDir, "imoveis-municipais.geojson"),
        JSON.stringify(featureCollection([], { crs: "EPSG:9999" })),
      );
    });
    expect(() => syncEscritoresFuturo(freshFixture)).toThrow(/CRS/i);
    expect(existsSync(join(freshFixture.frontendDir, "public", "escritores-do-futuro", "anexos"))).toBe(false);
    expect(
      existsSync(
        join(
          freshFixture.frontendDir,
          "src",
          "data",
          "escritores-futuro",
          "imoveis-municipais.generated.json",
        ),
      ),
    ).toBe(false);
  });
});
