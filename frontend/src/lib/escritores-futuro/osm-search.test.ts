import { afterEach, describe, expect, it, vi } from "vitest";

import {
  NOMINATIM_SEARCH_ENDPOINT,
  searchAddress,
  type OsmSearchResult,
} from "./osm-search";

function jsonResponse(payload: unknown, status = 200): Response {
  return {
    ok: status >= 200 && status < 300,
    status,
    json: async () => payload,
  } as Response;
}

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe("searchAddress", () => {
  it("consulta o Nominatim padrão com format=jsonv2, countrycodes=br e apenas o texto pesquisado", async () => {
    const fetcher = vi.fn(async () => jsonResponse([])) as unknown as typeof fetch;

    await searchAddress("  Avenida Brasil, Maringá  ", { fetcher });

    expect(fetcher).toHaveBeenCalledTimes(1);
    const [rawUrl, init] = (fetcher as unknown as ReturnType<typeof vi.fn>).mock.calls[0] as [
      string,
      RequestInit,
    ];
    expect(typeof rawUrl).toBe("string");
    const url = new URL(rawUrl);
    expect(`${url.origin}${url.pathname}`).toBe(NOMINATIM_SEARCH_ENDPOINT);
    expect(url.protocol).toBe("https:");
    expect(url.searchParams.get("q")).toBe("Avenida Brasil, Maringá");
    expect(url.searchParams.get("format")).toBe("jsonv2");
    expect(url.searchParams.get("countrycodes")).toBe("br");
    expect(init.method).toBe("GET");
    expect((init.headers as Record<string, string>).Accept).toBe("application/json");
    for (const secret of ["q73", "q74", "location.text", "registration"]) {
      expect(url.searchParams.has(secret)).toBe(false);
      expect(rawUrl).not.toContain(secret);
    }
  });

  it("normaliza resultados jsonv2 com ponto [longitude, latitude], endereço e bairro sem matrícula", async () => {
    const payload = [
      {
        place_id: 12345,
        lat: "-23.4205",
        lon: "-51.9386",
        display_name: "Avenida XV de Novembro, Zona 01, Maringá - PR, Brasil",
        address: {
          road: "Avenida XV de Novembro",
          house_number: "100",
          suburb: "Zona 01",
          city: "Maringá",
        },
      },
      {
        place_id: "67890",
        lat: "-23.41",
        lon: "-51.95",
        display_name: "Parque do Ingá, Maringá - PR, Brasil",
        address: {
          neighbourhood: "Zona Norte",
          city: "Maringá",
        },
      },
      {
        place_id: 99,
        lat: "-23.5",
        lon: "-52.0",
        display_name: "Ponto sem detalhes de endereço",
      },
      {
        place_id: 100,
        lat: "abc",
        lon: "-52.0",
        display_name: "Latitude inválida",
      },
      {
        place_id: 101,
        lat: "-23.5",
        lon: "-200",
        display_name: "Longitude fora do domínio",
      },
      null,
    ];
    const fetcher = vi.fn(async () => jsonResponse(payload)) as unknown as typeof fetch;

    const results: OsmSearchResult[] = await searchAddress("Centro", { fetcher });

    expect(results).toHaveLength(3);
    expect(results[0]).toEqual({
      placeId: "12345",
      displayName: "Avenida XV de Novembro, Zona 01, Maringá - PR, Brasil",
      point: [-51.9386, -23.4205],
      address: "Avenida XV de Novembro, 100",
      neighborhood: "Zona 01",
    });
    expect(results[1].point).toEqual([-51.95, -23.41]);
    expect(results[1].neighborhood).toBe("Zona Norte");
    expect(results[1].address).toBe("Parque do Ingá, Maringá - PR, Brasil");
    expect(results[2].address).toBe("Ponto sem detalhes de endereço");
    expect(results[2].neighborhood).toBe("");
    for (const result of results) {
      expect(result).not.toHaveProperty("matricula");
      expect(result).not.toHaveProperty("registration");
      expect(result).not.toHaveProperty("propertyId");
    }
  });

  it("não chama a rede para consulta vazia e usa globalThis.fetch quando fetcher não é informado", async () => {
    const fetcher = vi.fn(async () => jsonResponse([])) as unknown as typeof fetch;

    expect(await searchAddress("   ", { fetcher })).toEqual([]);
    expect(fetcher).not.toHaveBeenCalled();

    const globalFetcher = vi.fn(async () => jsonResponse([])) as unknown as typeof fetch;
    vi.stubGlobal("fetch", globalFetcher);
    await searchAddress("Rua Central");
    expect(globalFetcher).toHaveBeenCalledTimes(1);
    const calledUrl = (globalFetcher as unknown as ReturnType<typeof vi.fn>).mock
      .calls[0][0] as string;
    expect(calledUrl.startsWith(`${NOMINATIM_SEARCH_ENDPOINT}?`)).toBe(true);
  });

  it("aceita endpoint configurável HTTPS sem carregar parâmetros prévios ou URLs arbitrárias de dados", async () => {
    const fetcher = vi.fn(async () => jsonResponse([])) as unknown as typeof fetch;

    await searchAddress("Praça Central", {
      fetcher,
      endpoint: "https://nominatim.exemplo.test/search?preexistente=1&q=vazamento#frag",
    });

    const rawUrl = (fetcher as unknown as ReturnType<typeof vi.fn>).mock.calls[0][0] as string;
    const url = new URL(rawUrl);
    expect(`${url.origin}${url.pathname}`).toBe("https://nominatim.exemplo.test/search");
    expect(url.searchParams.get("preexistente")).toBeNull();
    expect(url.searchParams.get("q")).toBe("Praça Central");
    expect(url.hash).toBe("");
    expect(rawUrl).not.toContain("vazamento");

    await expect(
      searchAddress("Praça", { fetcher, endpoint: "http://inseguro.exemplo.test/search" }),
    ).rejects.toThrow(/https|endpoint|url/i);
  });

  it("propaga o AbortSignal e não chama fetcher quando o sinal já está abortado", async () => {
    const fetcher = vi.fn(async () => jsonResponse([])) as unknown as typeof fetch;
    const controller = new AbortController();

    await searchAddress("Rua A", { fetcher, signal: controller.signal });
    const init = (fetcher as unknown as ReturnType<typeof vi.fn>).mock.calls[0][1] as RequestInit;
    expect(init.signal).toBe(controller.signal);

    controller.abort();
    await expect(
      searchAddress("Rua B", { fetcher, signal: controller.signal }),
    ).rejects.toMatchObject({ name: "AbortError" });
    expect(fetcher).toHaveBeenCalledTimes(1);
  });

  it("falha em HTTP de erro ou JSON fora do contrato sem expor consulta nem URL na mensagem", async () => {
    const query = "segredo-consulta-xyz";
    const httpError = vi.fn(async () => jsonResponse([], 429)) as unknown as typeof fetch;
    await expect(
      searchAddress(query, { fetcher: httpError, endpoint: "https://privado.exemplo.test/busca" }),
    ).rejects.toThrow(/429/);
    const httpErrorMessage = await searchAddress(query, {
      fetcher: httpError,
      endpoint: "https://privado.exemplo.test/busca",
    }).catch((error: unknown) => (error instanceof Error ? error.message : String(error)));
    expect(httpErrorMessage).not.toContain(query);
    expect(httpErrorMessage).not.toContain("privado.exemplo.test");

    const nonArray = vi.fn(async () =>
      jsonResponse({ error: "Unable to geocode", detail: query }),
    ) as unknown as typeof fetch;
    await expect(searchAddress(query, { fetcher: nonArray })).rejects.toThrow();

    const networkError = vi.fn(async () => {
      throw new TypeError("Failed to fetch");
    }) as unknown as typeof fetch;
    await expect(searchAddress(query, { fetcher: networkError })).rejects.toThrow();
  });
});
