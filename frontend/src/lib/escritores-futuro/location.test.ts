import { describe, expect, it } from "vitest";

import { createEmptyIdea } from "./catalog";
import {
  composeLocationQ75,
  isValidWgs84Geometry,
  isValidWgs84Point,
  normalizeWgs84Geometry,
  sanitizeLocationForStatus,
} from "./location";
import type { LocationData } from "./types";

function locationBase(patch: Partial<LocationData> = {}): LocationData {
  return { ...createEmptyIdea("2026-12-18T12:00:00.000Z", "id-loc-test").location, ...patch };
}

describe("composeLocationQ75 e sanitizeLocationForStatus (C2, C3, I2, I3)", () => {
  it("compõe unknown com 'Ainda não sei o local' mais notas parciais deduplicadas e nunca vazio", () => {
    const emptyUnknown = locationBase({ status: "unknown" });
    expect(composeLocationQ75(emptyUnknown)).toBe("Ainda não sei o local");

    const partial = locationBase({
      status: "unknown",
      text: "Região central da cidade",
      address: "Avenida XV de Novembro",
      neighborhood: "Centro",
      reference: "Próximo à praça",
    });
    const composed = composeLocationQ75(partial);
    expect(composed.startsWith("Ainda não sei o local")).toBe(true);
    expect(composed).toContain("Região central da cidade");
    expect(composed).toContain("Avenida XV de Novembro");
    expect(composed).toContain("Centro");
    expect(composed).toContain("Próximo à praça");

    const duplicated = locationBase({
      status: "unknown",
      text: "Na Avenida XV de Novembro perto do Centro",
      address: "Avenida XV de Novembro",
      reference: "Avenida XV de Novembro",
    });
    const deduped = composeLocationQ75(duplicated);
    expect(deduped.split("Avenida XV de Novembro")).toHaveLength(2);
  });

  it("compõe known aceitando endereço/bairro/referência/ponto sem text e inclui coordenadas do ponto", () => {
    const onlyPoint = locationBase({ status: "known", point: [-51.9386, -23.4253] });
    const pointQ75 = composeLocationQ75(onlyPoint);
    expect(pointQ75.trim().length).toBeGreaterThan(0);
    expect(pointQ75).toContain("-51.9386");
    expect(pointQ75).toContain("-23.4253");

    const addressOnly = locationBase({ status: "known", text: "", address: "Rua Paraná, 800" });
    expect(composeLocationQ75(addressOnly)).toContain("Rua Paraná, 800");

    const combined = locationBase({
      status: "known",
      text: "Entorno da praça",
      address: "Rua Paraná, 800",
      neighborhood: "Centro",
      reference: "Em frente à estação",
      point: [-51.9386, -23.4253],
    });
    const q75 = composeLocationQ75(combined);
    for (const expected of [
      "Entorno da praça",
      "Rua Paraná, 800",
      "Centro",
      "Em frente à estação",
      "-51.9386",
    ]) {
      expect(q75).toContain(expected);
    }
  });

  it("sanitizeLocationForStatus limpa ponto/geometria/matrícula/imóvel em unknown preservando notas", () => {
    const dirtyUnknown = locationBase({
      status: "unknown",
      text: "Talvez na zona norte",
      address: "Rua X",
      neighborhood: "Zona Norte",
      reference: "Quadra 4",
      point: [-51.9, -23.4],
      geometry: { type: "Point", coordinates: [-51.9, -23.4] },
      registration: "12345",
      propertyId: "imovel-1",
      source: "municipal",
      sourceUpdatedAt: "2026-11-01",
    });
    const clean = sanitizeLocationForStatus(dirtyUnknown);
    expect(clean).toMatchObject({
      status: "unknown",
      text: "Talvez na zona norte",
      address: "Rua X",
      neighborhood: "Zona Norte",
      reference: "Quadra 4",
      point: null,
      geometry: null,
      registration: "",
      propertyId: null,
      source: null,
      sourceUpdatedAt: null,
    });
    const q75 = composeLocationQ75(dirtyUnknown);
    expect(q75).toContain("Talvez na zona norte");
    expect(q75).not.toContain("12345");
    expect(q75).not.toContain("-51.9");

    const known = locationBase({ status: "known", point: [-51.9, -23.4] });
    expect(sanitizeLocationForStatus(known)).toEqual(known);
  });
});

describe("validador puro compartilhado WGS 84 (I4)", () => {
  it("valida point [lng, lat] no domínio e rejeita fora de domínio/não numérico", () => {
    expect(isValidWgs84Point([-51.9386, -23.4253])).toBe(true);
    expect(isValidWgs84Point([-180, -90])).toBe(true);
    expect(isValidWgs84Point([180, 90])).toBe(true);
    for (const bad of [
      [999, 999],
      [500, 120],
      [-180.1, 0],
      [0, -90.01],
      ["-51.9", "-23.4"],
      [-51.9],
      null,
      { lng: -51, lat: -23 },
    ]) {
      expect(isValidWgs84Point(bad)).toBe(false);
    }
  });

  it("valida Point/Polygon/MultiPolygon com anéis e vértices reais e rejeita anéis vazios/não numéricos", () => {
    const openRing = [
      [-51.94, -23.42],
      [-51.93, -23.42],
      [-51.93, -23.41],
      [-51.94, -23.41],
    ];
    const polygon = normalizeWgs84Geometry({ type: "Polygon", coordinates: [openRing] });
    expect(polygon.type).toBe("Polygon");
    if (polygon.type === "Polygon") {
      expect(polygon.coordinates[0]).toHaveLength(5);
      expect(polygon.coordinates[0][0]).toEqual(polygon.coordinates[0][4]);
    }
    expect(isValidWgs84Geometry({ type: "Point", coordinates: [-51.9, -23.4] })).toBe(true);
    expect(
      isValidWgs84Geometry({ type: "MultiPolygon", coordinates: [[openRing]] }),
    ).toBe(true);

    const invalidGeometries: unknown[] = [
      { type: "Polygon", coordinates: [] },
      { type: "Polygon", coordinates: [[]] },
      { type: "Polygon", coordinates: [[["a", "b"], ["c", "d"], ["e", "f"]]] },
      {
        type: "Polygon",
        coordinates: [
          [
            [-51.9, -23.4],
            [999, -23.4],
            [-51.9, -23.41],
          ],
        ],
      },
      {
        type: "Polygon",
        coordinates: [
          [
            [-51.9, -23.4],
            [-51.91, -23.41],
          ],
        ],
      },
      { type: "MultiPolygon", coordinates: [] },
      { type: "MultiPolygon", coordinates: [[]] },
      { type: "Point", coordinates: [] },
      { type: "Point", coordinates: ["x", "y"] },
      null,
    ];
    for (const geometry of invalidGeometries) {
      expect(isValidWgs84Geometry(geometry)).toBe(false);
      expect(() => normalizeWgs84Geometry(geometry)).toThrow(/WGS 84|coordenada|anel|polígono/i);
    }
  });
});
