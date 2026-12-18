import { useState } from "react";
import { act, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import MunicipalMap from "./MunicipalMap";
import type { MunicipalFeature } from "../../../lib/escritores-futuro/geojson";
import { renderWithMui } from "../../../test/render-mui";

type FakeLayer = {
  kind: string;
  feature?: MunicipalFeature;
  latlng?: [number, number];
  options?: Record<string, unknown>;
  handlers: Record<string, (event?: unknown) => void>;
  popups: HTMLElement[];
  styles: Record<string, unknown>[];
  addTo: (map: FakeMap) => FakeLayer;
  on: (event: string, handler: (event?: unknown) => void) => FakeLayer;
  bindPopup: (content: HTMLElement | string) => FakeLayer;
  setStyle: (style: Record<string, unknown>) => FakeLayer;
  remove: () => void;
};

type FakeMap = {
  container: HTMLElement;
  options: Record<string, unknown>;
  layers: Set<unknown>;
  removed: boolean;
  addLayer: (layer: unknown) => void;
  removeLayer: (layer: unknown) => void;
  setView: ReturnType<typeof vi.fn>;
  fitBounds: ReturnType<typeof vi.fn>;
  remove: ReturnType<typeof vi.fn>;
};

const leafletHarness = vi.hoisted(() => ({
  impl: null as Record<string, unknown> | null,
}));

vi.mock("leaflet", () => {
  const proxy = new Proxy(
    {},
    {
      get(_target, prop) {
        const impl = leafletHarness.impl;
        if (!impl) throw new Error("Leaflet mock não configurado");
        const value = impl[prop as string];
        return typeof value === "function"
          ? (value as (...args: unknown[]) => unknown).bind(impl)
          : value;
      },
    },
  );
  return { default: proxy };
});

const leafletCalls = {
  maps: [] as FakeMap[],
  tileLayers: [] as { url: string; options: Record<string, unknown> }[],
  circleMarkers: [] as FakeLayer[],
  geoJsonGroups: [] as { data: Record<string, unknown>; group: FakeLayer & { children: FakeLayer[] } }[],
};

function createFakeLayer(kind: string): FakeLayer {
  const layer: FakeLayer = {
    kind,
    handlers: {},
    popups: [],
    styles: [],
    addTo(map) {
      map.addLayer(layer);
      return layer;
    },
    on(event, handler) {
      layer.handlers[event] = handler;
      return layer;
    },
    bindPopup(content) {
      if (content instanceof HTMLElement) {
        layer.popups.push(content);
      } else {
        const div = document.createElement("div");
        div.innerHTML = String(content);
        layer.popups.push(div);
      }
      return layer;
    },
    setStyle(style) {
      layer.styles.push(style);
      return layer;
    },
    remove() {
      for (const map of leafletCalls.maps) map.removeLayer(layer);
    },
  };
  return layer;
}

function createFakeLeaflet() {
  return {
    map(container: HTMLElement, options: Record<string, unknown> = {}) {
      const map: FakeMap = {
        container,
        options,
        layers: new Set(),
        removed: false,
        addLayer(layer) {
          map.layers.add(layer);
        },
        removeLayer(layer) {
          map.layers.delete(layer);
        },
        setView: vi.fn(() => map),
        fitBounds: vi.fn(() => map),
        remove: vi.fn(() => {
          map.removed = true;
          map.layers.clear();
          map.container.innerHTML = "";
          map.container.classList.remove("leaflet-container");
        }),
      };
      container.classList.add("leaflet-container");
      leafletCalls.maps.push(map);
      return map;
    },
    tileLayer(url: string, options: Record<string, unknown> = {}) {
      leafletCalls.tileLayers.push({ url, options });
      return createFakeLayer("tileLayer");
    },
    circleMarker(latlng: [number, number], options: Record<string, unknown> = {}) {
      const layer = createFakeLayer("circleMarker");
      layer.latlng = latlng;
      layer.options = options;
      leafletCalls.circleMarkers.push(layer);
      return layer;
    },
    geoJSON(
      data: { features: MunicipalFeature[] },
      options: {
        pointToLayer?: (feature: MunicipalFeature, latlng: [number, number]) => FakeLayer;
        style?: (feature: MunicipalFeature) => Record<string, unknown>;
        onEachFeature?: (feature: MunicipalFeature, layer: FakeLayer) => void;
      } = {},
    ) {
      const group = createFakeLayer("geoJSON") as FakeLayer & { children: FakeLayer[] };
      group.children = [];
      for (const feature of data.features) {
        let child: FakeLayer;
        if (feature.geometry.type === "Point") {
          const [lng, lat] = feature.geometry.coordinates;
          child = options.pointToLayer
            ? options.pointToLayer(feature, [lat, lng])
            : createFakeLayer("defaultPoint");
        } else {
          child = createFakeLayer("vectorGeometry");
        }
        child.feature = feature;
        const style = options.style?.(feature);
        if (style) child.setStyle(style);
        options.onEachFeature?.(feature, child);
        group.children.push(child);
      }
      const originalAddTo = group.addTo;
      group.addTo = (map: FakeMap) => {
        originalAddTo(map);
        for (const child of group.children) child.addTo(map);
        return group;
      };
      (group as unknown as { getBounds: () => { isValid: () => boolean } }).getBounds = () => ({
        isValid: () => group.children.length > 0,
      });
      leafletCalls.geoJsonGroups.push({ data: data as unknown as Record<string, unknown>, group });
      return group;
    },
  };
}

const imovel: MunicipalFeature = {
  type: "Feature",
  id: "imovel-1",
  geometry: { type: "Point", coordinates: [-51.9386, -23.4253] },
  properties: {
    matricula: "12345",
    serventia: "1ª Serventia de Registro de Imóveis de Maringá",
    endereco: "Avenida XV de Novembro, 1000",
    inscricaoImobiliaria: "12.345.678-9",
    areaTerreno: 1500,
    areaConstruida: 620,
    classificacao: "uso especial",
    restricoes: ["Área institucional", "APP"],
    orgaoResponsavel: "Secretaria de Planejamento",
    usoAtual: "Equipamento cultural",
    situacaoOcupacao: "Ocupado por terceiro",
    instrumentoOcupacao: "Permissão de uso",
    vigencia: "2026-01-01 a 2031-01-01",
    ocupantePessoaJuridica: "Associação Cultural Maringá",
    atualizadoEm: "2026-11-30",
    localizacaoPorPonto: true,
  },
};

const segundoImovel: MunicipalFeature = {
  type: "Feature",
  id: "imovel-2",
  geometry: {
    type: "Polygon",
    coordinates: [
      [
        [-51.94, -23.43],
        [-51.93, -23.43],
        [-51.93, -23.42],
        [-51.94, -23.42],
        [-51.94, -23.43],
      ],
    ],
  },
  properties: {
    matricula: "67890",
    endereco: "Rua Goiás, 200",
    usoAtual: "Praça pública",
    situacaoOcupacao: "Imóvel sem uso",
    atualizadoEm: "2026-12-05",
    localizacaoPorPonto: false,
  },
};

afterEach(() => {
  vi.restoreAllMocks();
});

beforeEach(() => {
  leafletCalls.maps.length = 0;
  leafletCalls.tileLayers.length = 0;
  leafletCalls.circleMarkers.length = 0;
  leafletCalls.geoJsonGroups.length = 0;
  leafletHarness.impl = createFakeLeaflet();
});

describe("MunicipalMap", () => {
  it("lista os mesmos imóveis do mapa e permite seleção sem Leaflet", async () => {
    const user = userEvent.setup();
    const onSelect = vi.fn();
    renderWithMui(<MunicipalMap features={[imovel]} onSelect={onSelect} />);
    await user.click(screen.getByRole("button", { name: /selecionar.*matrícula/i }));
    expect(onSelect).toHaveBeenCalledWith(imovel.id);
  });

  it("permite pesquisar e selecionar quando o Leaflet está indisponível", async () => {
    leafletHarness.impl = {
      map() {
        throw new Error("WebGL/DOM indisponível para Leaflet");
      },
      tileLayer: createFakeLeaflet().tileLayer,
    };
    const user = userEvent.setup();
    const onSelect = vi.fn();
    renderWithMui(<MunicipalMap features={[imovel, segundoImovel]} onSelect={onSelect} />);

    expect(await screen.findByText(/mapa interativo indisponível/i)).toBeInTheDocument();
    const listRegion = screen.getByRole("region", { name: /lista de imóveis/i });
    expect(within(listRegion).getAllByRole("listitem")).toHaveLength(2);

    const search = screen.getByLabelText(/pesquisar imóveis/i);
    await user.type(search, "goias");
    expect(within(listRegion).getAllByRole("listitem")).toHaveLength(1);
    expect(within(listRegion).getByText(/Rua Goiás, 200/)).toBeInTheDocument();

    await user.click(
      within(listRegion).getByRole("button", { name: /selecionar.*matrícula.*67890/i }),
    );
    expect(onSelect).toHaveBeenCalledWith(segundoImovel.id);
    expect(
      within(listRegion).getByRole("button", { name: /selecionar.*matrícula.*67890/i }),
    ).toHaveAttribute("aria-pressed", "true");
  });

  it("exibe as mesmas informações públicas na lista e no popup do mapa, com seleção equivalente", async () => {
    const onSelect = vi.fn();
    const { container } = renderWithMui(
      <MunicipalMap
        features={[imovel, segundoImovel]}
        updatedAt="2026-12-15"
        selectedId={segundoImovel.id}
        onSelect={onSelect}
      />,
    );

    const mapRegion = screen.getByRole("region", { name: /mapa interativo/i });
    const listRegion = screen.getByRole("region", { name: /lista de imóveis/i });

    expect(within(mapRegion).getByText(/2026-12-15/)).toBeInTheDocument();
    expect(within(listRegion).getByText(/2026-12-15/)).toBeInTheDocument();

    const items = within(listRegion).getAllByRole("listitem");
    expect(items).toHaveLength(2);
    expect(items[0]).toHaveTextContent("12345");
    expect(items[1]).toHaveTextContent("67890");

    for (const value of [
      "12345",
      "Avenida XV de Novembro, 1000",
      "1ª Serventia de Registro de Imóveis de Maringá",
      "12.345.678-9",
      "1500",
      "620",
      "uso especial",
      "APP",
      "Secretaria de Planejamento",
      "Equipamento cultural",
      "Ocupado por terceiro",
      "Permissão de uso",
      "2026-01-01 a 2031-01-01",
      "Associação Cultural Maringá",
      "2026-11-30",
    ]) {
      expect(items[0]).toHaveTextContent(value);
    }
    expect(items[0]).toHaveTextContent(/ponto/i);
    expect(items[1]).toHaveTextContent("Imóvel sem uso");
    expect(items[1]).toHaveTextContent(/perímetro/i);

    const firstButton = within(items[0]).getByRole("button", { name: /selecionar/i });
    const secondButton = within(items[1]).getByRole("button", { name: /selecionar/i });
    expect(firstButton).toHaveAttribute("aria-pressed", "false");
    expect(secondButton).toHaveAttribute("aria-pressed", "true");

    await waitFor(() => expect(leafletCalls.geoJsonGroups.length).toBeGreaterThan(0));
    const latestGroup = leafletCalls.geoJsonGroups.at(-1)!.group;
    expect(latestGroup.children).toHaveLength(2);
    const firstPopup = latestGroup.children[0].popups[0];
    expect(firstPopup).toBeDefined();
    for (const value of [
      "12345",
      "Avenida XV de Novembro, 1000",
      "Equipamento cultural",
      "Ocupado por terceiro",
      "Associação Cultural Maringá",
    ]) {
      expect(firstPopup.textContent).toContain(value);
    }

    act(() => {
      latestGroup.children[1].handlers.click?.();
    });
    expect(onSelect).toHaveBeenCalledWith(segundoImovel.id);

    expect(leafletCalls.circleMarkers.length).toBeGreaterThan(0);
    expect(leafletCalls.circleMarkers[0].latlng).toEqual([-23.4253, -51.9386]);
    expect(container.querySelector("[data-marker-icon]")).toBeNull();
  });

  it("permite selecionar no mapa com estado local quando selectedId não é controlado", async () => {
    renderWithMui(<MunicipalMap features={[imovel]} />);
    await waitFor(() => expect(leafletCalls.geoJsonGroups.length).toBeGreaterThan(0));
    const child = leafletCalls.geoJsonGroups.at(-1)!.group.children[0];
    act(() => {
      child.handlers.click?.();
    });
    expect(
      await screen.findByRole("button", { name: /selecionar.*matrícula/i }),
    ).toHaveAttribute("aria-pressed", "true");
  });

  it("renderiza apenas geometrias selecionadas no mapa a partir das features filtradas na busca", async () => {
    const user = userEvent.setup();
    renderWithMui(<MunicipalMap features={[imovel, segundoImovel]} />);
    await waitFor(() => expect(leafletCalls.geoJsonGroups.length).toBeGreaterThan(0));

    const search = screen.getByLabelText(/pesquisar imóveis/i);
    await user.type(search, "67890");
    await waitFor(() => {
      const last = leafletCalls.geoJsonGroups.at(-1)!.data.features as MunicipalFeature[];
      expect(last.map((f) => f.id)).toEqual([segundoImovel.id]);
    });
  });

  it("pesquisa localmente sem rede e informa quando nenhum imóvel corresponde", async () => {
    const fetchSpy = vi.spyOn(globalThis, "fetch");
    const user = userEvent.setup();
    renderWithMui(<MunicipalMap features={[imovel, segundoImovel]} updatedAt="2026-12-15" />);

    const listRegion = screen.getByRole("region", { name: /lista de imóveis/i });
    const search = screen.getByLabelText(/pesquisar imóveis/i);
    await user.type(search, "goias");
    expect(within(listRegion).getAllByRole("listitem")).toHaveLength(1);

    await user.clear(search);
    await user.type(search, "termo-sem-correspondencia-xyz");
    expect(within(listRegion).queryAllByRole("listitem")).toHaveLength(0);
    expect(within(listRegion).getByText(/nenhum imóvel encontrado/i)).toBeInTheDocument();

    await user.clear(search);
    expect(within(listRegion).getAllByRole("listitem")).toHaveLength(2);
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it("mostra estado vazio explícito, atribuição OSM exata com link e download do GeoJSON", async () => {
    const { container, rerender } = renderWithMui(
      <MunicipalMap features={[]} updatedAt={null} />,
    );

    expect(screen.getByRole("alert")).toHaveTextContent(
      "Dados oficiais de imóveis ainda não publicados",
    );

    rerender(<MunicipalMap features={[imovel]} />);
    await waitFor(() => expect(leafletCalls.tileLayers.length).toBeGreaterThan(0));

    const staticAttribution = [...container.querySelectorAll("p")].find(
      (el) => el.textContent === "© OpenStreetMap contributors",
    );
    expect(staticAttribution).toBeDefined();
    const link = staticAttribution!.querySelector("a");
    expect(link).not.toBeNull();
    expect(link!.getAttribute("href")).toBe("https://www.openstreetmap.org/copyright");

    const tile = leafletCalls.tileLayers.at(-1)!;
    expect(tile.url).toBe("https://tile.openstreetmap.org/{z}/{x}/{y}.png");
    const attributionHost = document.createElement("div");
    attributionHost.innerHTML = String(tile.options.attribution);
    expect(attributionHost.textContent).toBe("© OpenStreetMap contributors");
    expect(attributionHost.querySelector("a")?.getAttribute("href")).toBe(
      "https://www.openstreetmap.org/copyright",
    );

    const downloadLinks = screen.getAllByRole("link", { name: /baixar.*geojson/i });
    expect(downloadLinks.length).toBeGreaterThan(0);
    for (const downloadLink of downloadLinks) {
      expect(downloadLink).toHaveAttribute(
        "href",
        "/escritores-do-futuro/dados/imoveis-municipais.geojson",
      );
      expect(downloadLink).toHaveAttribute("download");
    }

    expect(leafletCalls.tileLayers[0].url).toContain("openstreetmap.org");
  });

  it("centraliza o mapa em Maringá sem inventar coordenadas de imóveis quando vazio", async () => {
    renderWithMui(<MunicipalMap features={[]} />);
    await waitFor(() => expect(leafletCalls.maps).toHaveLength(1));
    const map = leafletCalls.maps[0];
    const center = (map.options.center ?? map.setView.mock.calls[0]?.[0]) as number[];
    expect(center).toBeDefined();
    expect(center[0]).toBeCloseTo(-23.425, 2);
    expect(center[1]).toBeCloseTo(-51.938, 2);
  });

  it("destrói a instância Leaflet no cleanup ao desmontar e ao trocar de montagem", async () => {
    const { unmount } = renderWithMui(<MunicipalMap features={[imovel]} />);
    await waitFor(() => expect(leafletCalls.maps).toHaveLength(1));
    const map = leafletCalls.maps[0];
    expect(map.removed).toBe(false);
    unmount();
    expect(map.remove).toHaveBeenCalledTimes(1);
    expect(map.removed).toBe(true);
  });

  it("renderiza valores municipais como texto, nunca como HTML executável", async () => {
    const xssFeature: MunicipalFeature = {
      type: "Feature",
      id: "xss-1",
      geometry: { type: "Point", coordinates: [-51.94, -23.42] },
      properties: {
        matricula: "<b>999</b>",
        endereco: '<img data-xss="sim" src="https://example.invalid/pixel.png">Texto',
      },
    };
    const { container } = renderWithMui(<MunicipalMap features={[xssFeature]} />);

    expect(container.querySelector("[data-xss]")).toBeNull();
    const listRegion = screen.getByRole("region", { name: /lista de imóveis/i });
    expect(listRegion.textContent).toContain("<b>999</b>");
    expect(listRegion.textContent).toContain("<img");

    await waitFor(() => expect(leafletCalls.geoJsonGroups.length).toBeGreaterThan(0));
    const popup = leafletCalls.geoJsonGroups.at(-1)!.group.children[0].popups[0];
    expect(popup).toBeDefined();
    expect(popup.querySelector("[data-xss]")).toBeNull();
    expect(popup.textContent).toContain("<img");
  });

  it("usa onSelect atualizado quando o callback muda entre renderizações", async () => {
    const firstSelect = vi.fn();
    const secondSelect = vi.fn();
    function Wrapper() {
      const [cb, setCb] = useState(() => firstSelect);
      return (
        <>
          <button type="button" onClick={() => setCb(() => secondSelect)}>
            trocar callback
          </button>
          <MunicipalMap features={[imovel]} onSelect={cb} />
        </>
      );
    }
    const user = userEvent.setup();
    renderWithMui(<Wrapper />);
    await user.click(screen.getByRole("button", { name: "trocar callback" }));
    await user.click(screen.getByRole("button", { name: /selecionar.*matrícula/i }));
    expect(firstSelect).not.toHaveBeenCalled();
    expect(secondSelect).toHaveBeenCalledWith(imovel.id);
  });
});
