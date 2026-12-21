import { useState } from "react";
import { act, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import MunicipalMap, { MunicipalMap as NamedMunicipalMap } from "./MunicipalMap";
import { UNPUBLISHED_DATA_NOTICE } from "../../../lib/escritores-futuro/geojson";
import type { MunicipalFeature } from "../../../lib/escritores-futuro/geojson";
import { createCodaquiTheme } from "../../../lib/mui-theme";
import { renderWithMui } from "../../../test/render-mui";

type FakeLayer = {
  kind: string;
  feature?: MunicipalFeature;
  latlng?: [number, number];
  options?: Record<string, unknown>;
  handlers: Record<string, (event?: unknown) => void>;
  popups: HTMLElement[];
  popupContent?: HTMLElement | null;
  popupOpen?: boolean;
  children?: FakeLayer[];
  removed?: boolean;
  styles: Record<string, unknown>[];
  addTo: (map: FakeMap) => FakeLayer;
  on: (event: string, handler: (event?: unknown) => void) => FakeLayer;
  off: (event: string, handler?: (event?: unknown) => void) => FakeLayer;
  bindPopup: (content: HTMLElement | string) => FakeLayer;
  setStyle: (style: Record<string, unknown>) => FakeLayer;
  remove: () => void;
};

type FakeMap = {
  container: HTMLElement;
  options: Record<string, unknown>;
  layers: Set<unknown>;
  openPopupLayer: FakeLayer | null;
  removed: boolean;
  handlers: Record<string, Array<(event?: unknown) => void>>;
  addLayer: (layer: unknown) => void;
  removeLayer: (layer: unknown) => void;
  on: (event: string, handler: (event?: unknown) => void) => FakeMap;
  off: (event: string, handler?: (event?: unknown) => void) => FakeMap;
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
    popupContent: null,
    popupOpen: false,
    removed: false,
    styles: [],
    addTo(map) {
      map.addLayer(layer);
      return layer;
    },
    on(event, handler) {
      layer.handlers[event] = handler;
      return layer;
    },
    off(event, handler) {
      if (!handler || layer.handlers[event] === handler) delete layer.handlers[event];
      return layer;
    },
    bindPopup(content) {
      const el =
        content instanceof HTMLElement ? content : document.createElement("div");
      if (!(content instanceof HTMLElement)) el.innerHTML = String(content);
      layer.popupContent = el;
      layer.popups = [el];
      return layer;
    },
    setStyle(style) {
      layer.styles.push(style);
      layer.options = { ...(layer.options ?? {}), ...style };
      return layer;
    },
    remove() {
      layer.removed = true;
      layer.popupOpen = false;
      for (const map of leafletCalls.maps) {
        if (map.openPopupLayer === layer) map.openPopupLayer = null;
        map.removeLayer(layer);
      }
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
        openPopupLayer: null,
        removed: false,
        handlers: {},
        on(event, handler) {
          map.handlers[event] = [...(map.handlers[event] ?? []), handler];
          return map;
        },
        off(event, handler) {
          if (!handler) {
            delete map.handlers[event];
          } else {
            map.handlers[event] = (map.handlers[event] ?? []).filter((h) => h !== handler);
          }
          return map;
        },
        addLayer(layer) {
          map.layers.add(layer);
        },
        removeLayer(layer) {
          map.layers.delete(layer);
          if (map.openPopupLayer === layer) {
            (layer as FakeLayer).popupOpen = false;
            map.openPopupLayer = null;
          }
        },
        setView: vi.fn(() => map),
        fitBounds: vi.fn(() => map),
        remove: vi.fn(() => {
          map.removed = true;
          map.layers.clear();
          map.openPopupLayer = null;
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
      layer.options = { ...options };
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
      group.remove = () => {
        group.removed = true;
        for (const child of group.children) child.remove();
        for (const map of leafletCalls.maps) map.removeLayer(group);
      };
      (group as unknown as { getBounds: () => { isValid: () => boolean } }).getBounds = () => ({
        isValid: () => group.children.length > 0,
      });
      leafletCalls.geoJsonGroups.push({ data: data as unknown as Record<string, unknown>, group });
      return group;
    },
  };
}

function simulateMapLayerClick(map: FakeMap, layer: FakeLayer) {
  act(() => {
    if (layer.popupContent) {
      if (map.openPopupLayer && map.openPopupLayer !== layer) {
        map.openPopupLayer.popupOpen = false;
      }
      map.openPopupLayer = layer;
      layer.popupOpen = true;
    }
    layer.handlers.click?.();
  });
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
  delete document.documentElement.dataset.theme;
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

    expect(screen.getByRole("status")).toHaveTextContent(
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

  it("mantém o popup aberto e o viewport ao selecionar no mapa ou na lista", async () => {
    const user = userEvent.setup();
    renderWithMui(<MunicipalMap features={[imovel, segundoImovel]} />);
    await waitFor(() => expect(leafletCalls.geoJsonGroups.length).toBeGreaterThan(0));

    const map = leafletCalls.maps[0];
    const initialGroup = leafletCalls.geoJsonGroups.at(-1)!.group;
    const firstLayer = initialGroup.children![0];

    const fitCallsAfterLoad = map.fitBounds.mock.calls.length;
    const setViewCallsAfterLoad = map.setView.mock.calls.length;

    simulateMapLayerClick(map, firstLayer);
    expect(firstLayer.popupOpen).toBe(true);
    expect(map.openPopupLayer).toBe(firstLayer);
    expect(
      screen.getByRole("button", { name: /selecionar.*matrícula.*12345/i }),
    ).toHaveAttribute("aria-pressed", "true");

    expect(initialGroup.removed).not.toBe(true);
    expect(firstLayer.removed).not.toBe(true);
    expect(firstLayer.popupOpen).toBe(true);
    expect(map.openPopupLayer).toBe(firstLayer);
    expect(map.fitBounds.mock.calls).toHaveLength(fitCallsAfterLoad);
    expect(map.setView.mock.calls).toHaveLength(setViewCallsAfterLoad);

    await user.click(
      screen.getByRole("button", { name: /selecionar.*matrícula.*67890/i }),
    );
    expect(
      screen.getByRole("button", { name: /selecionar.*matrícula.*67890/i }),
    ).toHaveAttribute("aria-pressed", "true");

    expect(leafletCalls.geoJsonGroups.at(-1)!.group).toBe(initialGroup);
    expect(initialGroup.removed).not.toBe(true);
    expect(firstLayer.removed).not.toBe(true);
    expect(firstLayer.popupOpen).toBe(true);
    expect(map.openPopupLayer).toBe(firstLayer);
    expect(map.fitBounds.mock.calls).toHaveLength(fitCallsAfterLoad);
    expect(map.setView.mock.calls).toHaveLength(setViewCallsAfterLoad);
    expect(firstLayer.styles.length).toBeGreaterThan(1);
  });

  it("atualiza camadas na busca sem resetar o viewport a cada tecla e permite ajuste explícito", async () => {
    const user = userEvent.setup();
    renderWithMui(<MunicipalMap features={[imovel, segundoImovel]} />);
    await waitFor(() => expect(leafletCalls.geoJsonGroups.length).toBeGreaterThan(0));
    await waitFor(() => expect(leafletCalls.maps[0].fitBounds.mock.calls.length).toBeGreaterThan(0));

    const map = leafletCalls.maps[0];
    const fitAfterLoad = map.fitBounds.mock.calls.length;
    const setViewAfterLoad = map.setView.mock.calls.length;

    const search = screen.getByLabelText(/pesquisar imóveis/i);
    await user.type(search, "67890");

    const lastGroup = leafletCalls.geoJsonGroups.at(-1)!.group;
    expect((lastGroup.children ?? []).map((child) => child.feature?.id)).toEqual([
      segundoImovel.id,
    ]);
    expect(map.fitBounds.mock.calls).toHaveLength(fitAfterLoad);
    expect(map.setView.mock.calls).toHaveLength(setViewAfterLoad);

    await user.click(screen.getByRole("button", { name: /enquadrar.*no mapa/i }));
    expect(map.fitBounds.mock.calls.length).toBeGreaterThan(fitAfterLoad);
  });

  it("distingue base publicada sem imóveis de base ainda não publicada", () => {
    const { rerender } = renderWithMui(
      <MunicipalMap
        features={[]}
        status="unpublished"
        notice={UNPUBLISHED_DATA_NOTICE}
        updatedAt={null}
      />,
    );
    expect(screen.getByRole("status")).toHaveTextContent(
      "Dados oficiais de imóveis ainda não publicados",
    );

    rerender(
      <MunicipalMap
        features={[]}
        status="published"
        notice="Dados oficiais de imóveis publicados a partir da base municipal"
        updatedAt="2026-12-14"
      />,
    );
    expect(screen.queryByText(/ainda não publicados/i)).toBeNull();
    const status = screen.getByRole("status");
    expect(status).toHaveTextContent("Dados oficiais de imóveis publicados a partir da base municipal");
    expect(status).toHaveTextContent(/publicada/i);
    expect(screen.queryByRole("alert")).toBeNull();
  });

  function currentMarkerColor(layer: FakeLayer): unknown {
    return layer.styles.at(-1)?.color ?? layer.options?.color;
  }

  function matchedTextColors(el: HTMLElement): string[] {
    const colors: string[] = [];
    const visit = (rules: CSSRuleList) => {
      for (const rule of Array.from(rules)) {
        if ("selectorText" in rule && typeof rule.selectorText === "string") {
          const styleRule = rule as CSSStyleRule;
          if (styleRule.style?.color && el.matches(rule.selectorText)) {
            colors.push(styleRule.style.color.toLowerCase());
          }
        }
        if ("cssRules" in rule) {
          visit((rule as CSSGroupingRule).cssRules);
        }
      }
    };
    for (const sheet of Array.from(document.styleSheets)) {
      try {
        if (sheet.cssRules) visit(sheet.cssRules);
      } catch {
        // folhas externas sem acesso não contêm CSS local do Emotion
      }
    }
    return colors;
  }

  it("aplica tema Codaqui e dark mode ao renderizar sem renderWithMui (export default)", async () => {
    document.documentElement.dataset.theme = "dark";
    render(<MunicipalMap features={[imovel]} />);

    const darkTheme = createCodaquiTheme("dark");
    await waitFor(() => expect(leafletCalls.circleMarkers.length).toBeGreaterThan(0));
    const marker = leafletCalls.circleMarkers[0];
    await waitFor(() =>
      expect(currentMarkerColor(marker)).toBe(darkTheme.palette.primary.main),
    );

    await waitFor(() => {
      const updatedParagraph = screen.getAllByText(/Data da última atualização geral/)[0];
      const colors = matchedTextColors(updatedParagraph);
      expect(colors.some((c) => c === "#c9bfd1" || c === "rgb(201, 191, 209)")).toBe(true);
      expect(colors.some((c) => c === "#696169" || c === "rgb(105, 97, 105)")).toBe(false);
    });
  });

  it("responde a troca light → dark via MutationObserver sem recriar camadas (named export sem wrapper)", async () => {
    expect(NamedMunicipalMap).toBe(MunicipalMap);
    document.documentElement.dataset.theme = "light";
    render(<NamedMunicipalMap features={[imovel]} />);

    await waitFor(() => expect(leafletCalls.circleMarkers.length).toBeGreaterThan(0));
    const lightTheme = createCodaquiTheme("light");
    const darkTheme = createCodaquiTheme("dark");
    const marker = leafletCalls.circleMarkers[0];
    await waitFor(() =>
      expect(currentMarkerColor(marker)).toBe(lightTheme.palette.primary.main),
    );

    const updatedParagraph = screen.getAllByText(/Data da última atualização geral/)[0];
    expect(matchedTextColors(updatedParagraph).some((c) => c === "#696169" || c === "rgb(105, 97, 105)")).toBe(true);

    const groupBeforeThemeChange = leafletCalls.geoJsonGroups.at(-1)!.group;
    await act(async () => {
      document.documentElement.dataset.theme = "dark";
    });

    await waitFor(() =>
      expect(currentMarkerColor(marker)).toBe(darkTheme.palette.primary.main),
    );
    expect(groupBeforeThemeChange.removed).not.toBe(true);
    expect(leafletCalls.geoJsonGroups.at(-1)!.group).toBe(groupBeforeThemeChange);

    await waitFor(() => {
      const colors = matchedTextColors(updatedParagraph);
      expect(colors.some((c) => c === "#c9bfd1" || c === "rgb(201, 191, 209)")).toBe(true);
      expect(colors.some((c) => c === "#696169" || c === "rgb(105, 97, 105)")).toBe(false);
    });
  });

  it("emite [lng, lat] em clique no basemap e remove o listener no unmount (C3)", async () => {
    const onPointSelect = vi.fn();
    const { unmount } = renderWithMui(
      <MunicipalMap features={[]} onPointSelect={onPointSelect} />,
    );
    const map = await waitFor(() => {
      expect(leafletCalls.maps).toHaveLength(1);
      return leafletCalls.maps[0];
    });
    await waitFor(() => expect((map.handlers.click ?? []).length).toBe(1));

    act(() => {
      for (const handler of [...(map.handlers.click ?? [])]) {
        handler({ latlng: { lat: -23.4312, lng: -51.9456 } });
      }
    });
    expect(onPointSelect).toHaveBeenCalledTimes(1);
    expect(onPointSelect).toHaveBeenCalledWith([-51.9456, -23.4312]);

    unmount();
    expect((map.handlers.click ?? []).length).toBe(0);
  });

  it("renderiza circleMarker destacado para point e o atualiza/remove conforme prop e tema (C3)", async () => {
    const { rerender, unmount } = renderWithMui(
      <MunicipalMap features={[]} point={[-51.95, -23.43]} />,
    );
    const map = await waitFor(() => {
      expect(leafletCalls.maps).toHaveLength(1);
      return leafletCalls.maps[0];
    });

    const firstMarker = await waitFor(() => {
      const found = leafletCalls.circleMarkers.find(
        (layer) => layer.latlng?.[0] === -23.43 && layer.latlng?.[1] === -51.95,
      );
      expect(found).toBeDefined();
      expect(map.layers.has(found)).toBe(true);
      return found!;
    });
    expect(Number(firstMarker.options?.fillOpacity)).toBeGreaterThan(0.5);

    rerender(<MunicipalMap features={[]} point={[-51.91, -23.41]} />);
    await waitFor(() => {
      expect(firstMarker.removed).toBe(true);
      expect(
        leafletCalls.circleMarkers.some(
          (layer) => !layer.removed && layer.latlng?.[0] === -23.41 && layer.latlng?.[1] === -51.91,
        ),
      ).toBe(true);
    });

    rerender(<MunicipalMap features={[]} point={null} />);
    await waitFor(() => {
      expect(leafletCalls.circleMarkers.every((layer) => layer.removed)).toBe(true);
    });
    expect(map.layers.size).toBeGreaterThanOrEqual(0);
    unmount();
  });

  it("mantém botões outlined/seleção com minHeight 48px e cor --cq-link em outlined mesmo com features (I7)", async () => {
    renderWithMui(<MunicipalMap features={[imovel, segundoImovel]} status="published" />);
    await waitFor(() => expect(leafletCalls.maps.length).toBe(1));

    const download = screen.getByRole("link", { name: /baixar geojson dos imóveis/i });
    expect(Number.parseFloat(window.getComputedStyle(download).minHeight)).toBeGreaterThanOrEqual(48);

    await waitFor(() => {
      const fitButton = screen.queryByRole("button", { name: /enquadrar imóveis no mapa/i });
      if (fitButton) {
        expect(Number.parseFloat(window.getComputedStyle(fitButton).minHeight)).toBeGreaterThanOrEqual(48);
        expect(window.getComputedStyle(fitButton).color).toContain("var(--cq-link)");
      }
    });
    const fitButton = await screen.findByRole("button", { name: /enquadrar imóveis no mapa/i });
    expect(Number.parseFloat(window.getComputedStyle(fitButton).minHeight)).toBeGreaterThanOrEqual(48);
    expect(window.getComputedStyle(fitButton).color).toContain("var(--cq-link)");

    for (const button of screen.getAllByRole("button", { name: /selecionar imóvel matrícula/i })) {
      expect(Number.parseFloat(window.getComputedStyle(button).minHeight)).toBeGreaterThanOrEqual(48);
      expect(window.getComputedStyle(button).color).toContain("var(--cq-link)");
    }

    await userEvent.setup().click(
      screen.getAllByRole("button", { name: /selecionar imóvel matrícula/i })[0],
    );
    const selectedButton = screen.getByRole("button", { name: /selecionar imóvel matrícula 12345/i });
    expect(Number.parseFloat(window.getComputedStyle(selectedButton).minHeight)).toBeGreaterThanOrEqual(48);
  });
});
