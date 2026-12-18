import { useReducer } from "react";
import { act, fireEvent, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { createEmptyIdea } from "../../../lib/escritores-futuro/catalog";
import { UNPUBLISHED_DATA_NOTICE } from "../../../lib/escritores-futuro/geojson";
import type {
  MunicipalDatasetStatus,
  MunicipalFeature,
} from "../../../lib/escritores-futuro/geojson";
import {
  createInitialOnboardingState,
  onboardingReducer,
  type OnboardingState,
} from "../../../lib/escritores-futuro/onboarding-state";
import { getKitReadiness } from "../../../lib/escritores-futuro/readiness";
import type { IdeaDraftV1 } from "../../../lib/escritores-futuro/types";
import { renderWithMui } from "../../../test/render-mui";
import LocationStep, {
  composeLocationQ75,
  OSM_SEARCH_TIMEOUT_MS,
  type LocationStepProps,
  type MunicipalPropertyFeature,
} from "./LocationStep";
import type { StepProps } from "./OnboardingShell";

const leafletMock = vi.hoisted(() => ({
  maps: [] as Array<{ removed: boolean; remove: () => void; fitBounds: ReturnType<typeof vi.fn> }>,
}));

vi.mock("leaflet", () => {
  function createLayer(kind: string) {
    const layer = {
      kind,
      styles: [] as Record<string, unknown>[],
      handlers: {} as Record<string, () => void>,
      addTo(map: { addLayer: (item: unknown) => void }) {
        map.addLayer(layer);
        return layer;
      },
      remove() {},
      setStyle(style: Record<string, unknown>) {
        layer.styles.push(style);
        return layer;
      },
      bindPopup() {
        return layer;
      },
      on(event: string, handler: () => void) {
        layer.handlers[event] = handler;
        return layer;
      },
    };
    return layer;
  }

  const impl = {
    map(container: HTMLElement) {
      const map = {
        container,
        layers: new Set<unknown>(),
        removed: false,
        addLayer(item: unknown) {
          map.layers.add(item);
        },
        removeLayer(item: unknown) {
          map.layers.delete(item);
        },
        fitBounds: vi.fn(),
        remove: vi.fn(() => {
          map.removed = true;
          map.layers.clear();
        }),
      };
      leafletMock.maps.push(map);
      return map;
    },
    tileLayer() {
      return createLayer("tileLayer");
    },
    circleMarker() {
      return createLayer("circleMarker");
    },
    geoJSON(
      data: { features: MunicipalFeature[] },
      options: {
        pointToLayer?: (feature: MunicipalFeature, latlng: [number, number]) => unknown;
        onEachFeature?: (feature: MunicipalFeature, layer: unknown) => void;
      } = {},
    ) {
      const group = createLayer("geoJSON") as ReturnType<typeof createLayer> & {
        getBounds: () => { isValid: () => boolean };
        children: unknown[];
      };
      group.children = [];
      for (const feature of data.features) {
        if (feature.geometry.type === "Point") {
          const [lon, lat] = feature.geometry.coordinates;
          const child =
            options.pointToLayer?.(feature, [lat, lon]) ?? createLayer("defaultPoint");
          options.onEachFeature?.(feature, child);
          group.children.push(child);
        }
      }
      group.getBounds = () => ({ isValid: () => group.children.length > 0 });
      return group;
    },
  };

  const proxy = new Proxy(impl, {
    get(target, prop) {
      return target[prop as keyof typeof target];
    },
  });
  return { default: proxy };
});

const DEFAULT_NOW = "2026-12-18T12:00:00.000Z";
const DEFAULT_ID = "3f6b2a90-4c7d-4e1a-9b2c-8d5e0f1a2b3c";

function makeFeature(
  id: string,
  matricula: string | undefined,
  endereco: string,
  coordinates: [number, number] = [-51.93, -23.42],
): MunicipalPropertyFeature {
  return {
    type: "Feature",
    id,
    geometry: { type: "Point", coordinates },
    properties: {
      ...(matricula !== undefined ? { matricula } : {}),
      endereco,
      localizacaoPorPonto: true,
    },
  };
}

const DEFAULT_FEATURES: MunicipalPropertyFeature[] = [
  makeFeature("imovel-1", "12345", "Rua das Flores, 100", [-51.9386, -23.4205]),
];

function okResponse(payload: unknown): Response {
  return { ok: true, status: 200, json: async () => payload } as Response;
}

function makeStaticProps(
  overrides: Partial<LocationStepProps> = {},
): LocationStepProps {
  return {
    draft: createEmptyIdea(DEFAULT_NOW, DEFAULT_ID),
    dispatch: vi.fn(),
    errors: [],
    onContinue: vi.fn(),
    onBack: vi.fn(),
    features: DEFAULT_FEATURES,
    updatedAt: "2026-12-10T12:00:00.000Z",
    status: "published",
    ...overrides,
  };
}

function renderStaticLocation(overrides: Partial<LocationStepProps> = {}) {
  const props = makeStaticProps(overrides);
  const view = renderWithMui(<LocationStep {...props} />);
  return { ...view, props };
}

function renderStatefulLocation(options?: {
  draft?: IdeaDraftV1;
  features?: MunicipalPropertyFeature[];
  updatedAt?: string | null;
  status?: MunicipalDatasetStatus;
  notice?: string | null;
  fetcher?: typeof fetch;
  onContinueSpy?: () => void;
  onBackSpy?: () => void;
}) {
  let latestState: OnboardingState = {
    ...createInitialOnboardingState(options?.draft),
    currentStep: "location",
    visitedSteps: ["welcome", "concept", "location"],
  };
  const initialState = latestState;

  function Harness() {
    const [state, dispatch] = useReducer(onboardingReducer, initialState);
    latestState = state;
    if (state.currentStep !== "location") {
      return <h2>Capítulo seguinte</h2>;
    }
    return (
      <LocationStep
        draft={state.draft}
        dispatch={dispatch}
        errors={state.errors}
        onContinue={() => {
          options?.onContinueSpy?.();
          dispatch({ type: "completeStep" });
        }}
        onBack={() => {
          options?.onBackSpy?.();
          dispatch({ type: "goToStep", step: "concept" });
        }}
        features={options?.features ?? DEFAULT_FEATURES}
        updatedAt={options?.updatedAt !== undefined ? options.updatedAt : "2026-12-10T12:00:00.000Z"}
        status={options?.status ?? "published"}
        notice={options?.notice}
        fetcher={options?.fetcher}
      />
    );
  }

  const view = renderWithMui(<Harness />);
  return {
    ...view,
    getState: () => latestState,
    getDraft: () => latestState.draft,
  };
}

describe("LocationStep", () => {
  it("não renderiza kicker acima do h2 e move pergunta 75 do Anexo I para a introdução", () => {
    renderStaticLocation();
    expect(screen.queryByText("Onde acontece · pergunta 75 do Anexo I")).toBeNull();
    const heading = screen.getByRole("heading", { name: "Onde acontece" });
    expect(heading).toBeInTheDocument();
    expect(heading.previousElementSibling).toBeNull();
    expect(
      screen.getByText(
        (content, element) =>
          element?.tagName === "P" &&
          content.includes("pergunta 75 do Anexo I") &&
          content.includes("Onde o problema acontece"),
      ),
    ).toBeInTheDocument();
  });
  beforeEach(() => {
    leafletMock.maps.length = 0;
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it("não consulta enquanto digita e limita chamadas explícitas a uma por segundo", async () => {
    const user = userEvent.setup();
    const fetcher = vi.fn(async () => okResponse([])) as unknown as typeof fetch;
    renderStatefulLocation({ fetcher });

    expect(
      screen.getByText(/somente o texto digitado neste campo será enviado ao openstreetmap/i),
    ).toBeTruthy();
    expect(screen.getByText(/sem busca automática ao digitar/i)).toBeTruthy();

    await user.type(screen.getByLabelText(/buscar endereço/i), "Avenida Brasil");
    expect(fetcher).not.toHaveBeenCalled();

    await user.click(screen.getByRole("button", { name: /^buscar$/i }));
    await user.click(screen.getByRole("button", { name: /^buscar$/i }));
    expect(fetcher).toHaveBeenCalledTimes(1);
  });

  it("permite nova busca explícita após intervalo de um segundo sem repetir automaticamente", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "Date"] });
    const fetcher = vi.fn(async () => okResponse([])) as unknown as typeof fetch;
    renderStatefulLocation({ fetcher });

    const input = screen.getByLabelText(/buscar endereço/i);
    fireEvent.change(input, { target: { value: "Avenida Brasil" } });
    fireEvent.click(screen.getByRole("button", { name: /^buscar$/i }));
    expect(fetcher).toHaveBeenCalledTimes(1);

    await act(async () => {
      await vi.advanceTimersByTimeAsync(999);
    });
    fireEvent.click(screen.getByRole("button", { name: /^buscar$/i }));
    expect(fetcher).toHaveBeenCalledTimes(1);

    await act(async () => {
      await vi.advanceTimersByTimeAsync(1);
    });
    fireEvent.click(screen.getByRole("button", { name: /^buscar$/i }));
    expect(fetcher).toHaveBeenCalledTimes(2);
    const calls = (fetcher as unknown as ReturnType<typeof vi.fn>).mock.calls;
    expect(calls[1]?.[0]).toBe(calls[0]?.[0]);
  });

  it("timeout ou zero resultados mantém endereço, coordenadas e local desconhecido utilizáveis", async () => {
    const user = userEvent.setup();

    const timeoutFetcher = vi
      .fn()
      .mockRejectedValue(new DOMException("Timeout", "TimeoutError")) as unknown as typeof fetch;
    const first = renderStatefulLocation({ fetcher: timeoutFetcher });

    await user.type(screen.getByLabelText(/buscar endereço/i), "Rua sem conexão");
    await user.click(screen.getByRole("button", { name: /^buscar$/i }));

    expect(await screen.findByRole("alert")).toHaveTextContent(/não foi possível buscar/i);
    expect(screen.getByLabelText(/descreva o local/i)).toBeEnabled();
    expect(screen.getByLabelText(/ainda não sei o local/i)).toBeEnabled();
    expect(screen.getByLabelText(/^endereço$/i)).toBeEnabled();
    expect(screen.getByLabelText(/bairro/i)).toBeEnabled();
    expect(screen.getByLabelText(/referência/i)).toBeEnabled();
    expect(screen.getByLabelText(/longitude/i)).toBeEnabled();
    expect(screen.getByLabelText(/latitude/i)).toBeEnabled();

    await user.type(screen.getByLabelText(/descreva o local/i), "Descrição manual após timeout");
    expect(screen.getByLabelText(/descreva o local/i)).toHaveValue("Descrição manual após timeout");
    first.unmount();

    const emptyFetcher = vi.fn(async () => okResponse([])) as unknown as typeof fetch;
    renderStatefulLocation({ fetcher: emptyFetcher });
    await user.type(screen.getByLabelText(/buscar endereço/i), "Rua que não existe 99999");
    await user.click(screen.getByRole("button", { name: /^buscar$/i }));

    expect(await screen.findByText(/nenhum endereço encontrado/i)).toBeTruthy();
    expect(screen.queryByRole("alert")).toBeNull();
    expect(screen.getByLabelText(/descreva o local/i)).toBeEnabled();
    expect(screen.getByLabelText(/ainda não sei o local/i)).toBeEnabled();

    await user.type(screen.getByLabelText(/longitude/i), "-51.9386");
    await user.type(screen.getByLabelText(/latitude/i), "-23.4253");
    expect(screen.getByLabelText(/longitude/i)).toHaveValue("-51.9386");
    expect(screen.getByLabelText(/latitude/i)).toHaveValue("-23.4253");
  });

  it("usa AbortController no timeout real, aborta no desmontar e recupera em nova busca", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "Date"] });
    const signals: Array<AbortSignal | undefined> = [];

    const fetcher = vi.fn((_url: string | URL | Request, init?: RequestInit) => {
      const callIndex = signals.length;
      signals.push(init?.signal ?? undefined);
      if (callIndex <= 1) {
        return new Promise<Response>((_resolve, reject) => {
          init?.signal?.addEventListener("abort", () => {
            reject(new DOMException("The operation was aborted", "AbortError"));
          });
        });
      }
      return Promise.resolve(
        okResponse([
          {
            place_id: 55,
            lat: "-23.42",
            lon: "-51.93",
            display_name: "Rua Recuperada, Maringá",
            address: { road: "Rua Recuperada" },
          },
        ]),
      );
    }) as unknown as typeof fetch;

    const { unmount } = renderStatefulLocation({ fetcher });
    fireEvent.change(screen.getByLabelText(/buscar endereço/i), {
      target: { value: "Rua Recuperada" },
    });
    fireEvent.click(screen.getByRole("button", { name: /^buscar$/i }));
    expect(fetcher).toHaveBeenCalledTimes(1);
    expect(screen.getByLabelText(/descreva o local/i)).toBeEnabled();
    expect(screen.getByLabelText(/ainda não sei o local/i)).toBeEnabled();
    expect(screen.getByLabelText(/longitude/i)).toBeEnabled();

    await act(async () => {
      await vi.advanceTimersByTimeAsync(OSM_SEARCH_TIMEOUT_MS);
    });
    expect(screen.getByRole("alert")).toHaveTextContent(/não foi possível buscar/i);
    expect(signals[0]?.aborted).toBe(true);

    await act(async () => {
      await vi.advanceTimersByTimeAsync(1000);
    });
    fireEvent.click(screen.getByRole("button", { name: /^buscar$/i }));
    expect(fetcher).toHaveBeenCalledTimes(2);
    expect(screen.queryByRole("alert")).toBeNull();

    unmount();
    expect(signals[1]?.aborted).toBe(true);
  });

  it("envia somente a consulta ao Nominatim sem colocar respostas de capítulos na URL ou em logs", async () => {
    const user = userEvent.setup();
    const logSpy = vi.spyOn(console, "log").mockImplementation(() => {});
    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    const warnSpy = vi.spyOn(console, "warn").mockImplementation(() => {});
    const fetcher = vi.fn(async () => okResponse([])) as unknown as typeof fetch;

    const base = createEmptyIdea(DEFAULT_NOW, DEFAULT_ID);
    const draft: IdeaDraftV1 = {
      ...base,
      concept: { ...base.concept, q73: "SEGREDO_PROBLEMA_73", q74: "SEGREDO_PUBLICO_74" },
      location: {
        ...base.location,
        text: "SEGREDO_DESCRICAO_LOCAL",
        reference: "SEGREDO_REFERENCIA_CASA",
        registration: "999999",
      },
    };
    renderStatefulLocation({ draft, fetcher });

    await user.type(screen.getByLabelText(/descreva o local/i), " ajuste manual");
    await user.type(screen.getByLabelText(/buscar endereço/i), "Praça Central, Maringá");
    await user.click(screen.getByRole("button", { name: /^buscar$/i }));

    expect(fetcher).toHaveBeenCalledTimes(1);
    const rawUrl = String((fetcher as unknown as ReturnType<typeof vi.fn>).mock.calls[0][0]);
    const url = new URL(rawUrl);
    expect(`${url.origin}${url.pathname}`).toBe("https://nominatim.openstreetmap.org/search");
    expect(url.searchParams.get("q")).toBe("Praça Central, Maringá");
    expect(url.searchParams.get("format")).toBe("jsonv2");
    expect(url.searchParams.get("countrycodes")).toBe("br");

    for (const forbidden of [
      "SEGREDO_PROBLEMA_73",
      "SEGREDO_PUBLICO_74",
      "SEGREDO_DESCRICAO_LOCAL",
      "SEGREDO_REFERENCIA_CASA",
      "999999",
      draft.proposalId,
    ]) {
      expect(rawUrl).not.toContain(forbidden);
    }
    for (const spy of [logSpy, errorSpy, warnSpy]) {
      for (const call of spy.mock.calls) {
        expect(JSON.stringify(call)).not.toContain("SEGREDO_");
      }
    }
  });

  it("seleciona resultado do OSM preenchendo endereço, bairro e ponto [longitude, latitude] sem matrícula inventada", async () => {
    const user = userEvent.setup();
    const fetcher = vi.fn(async () =>
      okResponse([
        {
          place_id: 777,
          lat: "-23.4188",
          lon: "-51.9362",
          display_name: "Avenida XV de Novembro, Centro, Maringá - PR, Brasil",
          address: {
            road: "Avenida XV de Novembro",
            house_number: "2500",
            suburb: "Centro",
          },
        },
      ]),
    ) as unknown as typeof fetch;

    const { getDraft } = renderStatefulLocation({ fetcher });

    await user.type(screen.getByLabelText(/buscar endereço/i), "Avenida XV de Novembro");
    await user.click(screen.getByRole("button", { name: /^buscar$/i }));
    const useButton = await screen.findByRole("button", { name: /usar este endereço/i });
    await user.click(useButton);

    expect(screen.getByLabelText(/^endereço$/i)).toHaveValue("Avenida XV de Novembro, 2500");
    expect(screen.getByLabelText(/bairro/i)).toHaveValue("Centro");
    expect(screen.getByLabelText(/longitude/i)).toHaveValue("-51.9362");
    expect(screen.getByLabelText(/latitude/i)).toHaveValue("-23.4188");

    const location = getDraft().location;
    expect(location.point).toEqual([-51.9362, -23.4188]);
    expect(location.source).toBe("osm");
    expect(location.status).toBe("known");
    expect(location.registration).toBe("");
    expect(location.propertyId).toBeNull();
    expect(location.geometry).toBeNull();
    expect(location.text.length).toBeGreaterThan(0);

    await user.clear(screen.getByLabelText(/descreva o local/i));
    await user.type(screen.getByLabelText(/descreva o local/i), "Entorno da praça central");
    await user.type(screen.getByLabelText(/referência/i), "Em frente à catedral");

    const q75 = getDraft().concept.q75;
    expect(q75).toContain("Entorno da praça central");
    expect(q75).toContain("Em frente à catedral");
    expect(q75).toBe(composeLocationQ75(getDraft().location));
  });

  it("compõe q75 com texto e referência sem loops de dispatch e atualiza antes de concluir", async () => {
    const user = userEvent.setup();
    const baseDraft = createEmptyIdea(DEFAULT_NOW, DEFAULT_ID);
    const draft: IdeaDraftV1 = {
      ...baseDraft,
      location: {
        ...baseDraft.location,
        text: "Praça do Bairro Alto",
        reference: "Quadra 12",
      },
      concept: { ...baseDraft.concept, q75: "texto antigo obsoleto" },
    };
    const dispatch = vi.fn();
    const onContinue = vi.fn();

    renderStaticLocation({ draft, dispatch, onContinue });

    await waitFor(() => {
      expect(
        dispatch.mock.calls.some(
          ([action]) =>
            action.type === "setConcept" &&
            action.field === "q75" &&
            String(action.value).includes("Praça do Bairro Alto") &&
            String(action.value).includes("Quadra 12") &&
            !String(action.value).includes("texto antigo obsoleto"),
        ),
      ).toBe(true);
    });

    const dispatchCountAfterSync = dispatch.mock.calls.length;
    await new Promise((resolve) => setTimeout(resolve, 30));
    expect(dispatch.mock.calls.length).toBe(dispatchCountAfterSync);

    onContinue.mockClear();
    dispatch.mockClear();
    await user.click(screen.getByRole("button", { name: /salvar e continuar/i }));
    expect(onContinue).toHaveBeenCalledTimes(1);
    const lastQ75Index = dispatch.mock.calls.findLastIndex(
      ([action]) => action.type === "setConcept" && action.field === "q75",
    );
    if (lastQ75Index >= 0) {
      const setConceptOrder = dispatch.mock.invocationCallOrder[lastQ75Index];
      const continueOrder = onContinue.mock.invocationCallOrder[0];
      expect(setConceptOrder).toBeLessThan(continueOrder);
    }
  });

  it("não despacha setConcept duplicado no envio quando q75 já corresponde ao local", async () => {
    const user = userEvent.setup();
    const baseDraft = createEmptyIdea(DEFAULT_NOW, DEFAULT_ID);
    const location = {
      ...baseDraft.location,
      text: "Praça da Sé",
      reference: "Lado sul",
    };
    const composed = composeLocationQ75(location);
    const draft: IdeaDraftV1 = {
      ...baseDraft,
      location,
      concept: { ...baseDraft.concept, q75: composed },
    };
    const dispatch = vi.fn();
    const onContinue = vi.fn();

    renderStaticLocation({ draft, dispatch, onContinue });
    dispatch.mockClear();

    await user.click(screen.getByRole("button", { name: /salvar e continuar/i }));
    expect(onContinue).toHaveBeenCalledTimes(1);
    expect(
      dispatch.mock.calls.filter(([action]) => action.type === "setConcept"),
    ).toHaveLength(0);
  });

  it("conclui capítulo com local conhecido gravando q75 no rascunho para prontidão do kit", async () => {
    const user = userEvent.setup();
    const onContinueSpy = vi.fn();
    const { getDraft, getState } = renderStatefulLocation({ onContinueSpy });

    await user.type(
      screen.getByLabelText(/descreva o local/i),
      "Praças públicas do Jardim Novo",
    );
    await user.type(screen.getByLabelText(/referência/i), "Perto do centro de saúde");
    await user.click(screen.getByRole("button", { name: /salvar e continuar/i }));

    expect(onContinueSpy).toHaveBeenCalledTimes(1);
    expect(getState().currentStep).toBe("execution");
    expect(screen.getByRole("heading", { name: "Capítulo seguinte" })).toBeTruthy();

    const draft = getDraft();
    expect(draft.concept.q75).toBe(composeLocationQ75(draft.location));
    expect(draft.concept.q75).toContain("Praças públicas do Jardim Novo");
    expect(draft.concept.q75).toContain("Perto do centro de saúde");
    expect(
      getKitReadiness(draft).missing.some(
        (item) => item.kind === "question" && item.questionNumber === 75,
      ),
    ).toBe(false);
  });

  it("valida location.text em local conhecido focando o campo e aceita ainda não sei sem exigir q75", async () => {
    const user = userEvent.setup();
    const base = createEmptyIdea(DEFAULT_NOW, DEFAULT_ID);
    const initialDraft: IdeaDraftV1 = {
      ...base,
      concept: { ...base.concept, q75: "q75 antigo que deve ser limpo" },
    };
    const onContinueSpy = vi.fn();
    const { getDraft, getState } = renderStatefulLocation({
      draft: initialDraft,
      onContinueSpy,
    });

    await user.type(screen.getByLabelText(/^endereço$/i), "Rua já preenchida, 50");
    await user.click(screen.getByRole("button", { name: /salvar e continuar/i }));

    expect(onContinueSpy).toHaveBeenCalledTimes(1);
    expect(getState().currentStep).toBe("location");
    expect(getState().errors.map((error) => error.field)).toContain("location.text");

    const textField = screen.getByLabelText(/descreva o local/i);
    expect(textField).toHaveAttribute("aria-invalid", "true");
    expect(textField).toHaveFocus();
    expect(textField.getAttribute("aria-describedby")).toContain("location-text-error");
    expect(document.getElementById("location-text-error")).toHaveTextContent(
      /descreva onde a ideia acontece|ainda não sabe/i,
    );
    expect(screen.getByLabelText(/^endereço$/i)).toHaveValue("Rua já preenchida, 50");

    await user.type(textField, "Local descrito depois do erro");
    expect(textField).not.toHaveAttribute("aria-invalid", "true");
    expect(document.getElementById("location-text-error")).toBeNull();

    await user.clear(textField);
    await user.click(screen.getByRole("button", { name: /salvar e continuar/i }));
    expect(textField).toHaveAttribute("aria-invalid", "true");

    await user.click(screen.getByLabelText(/ainda não sei o local/i));
    expect(screen.getByLabelText(/ainda não sei o local/i)).toBeChecked();
    expect(getDraft().location.status).toBe("unknown");
    expect(textField).not.toHaveAttribute("aria-invalid", "true");

    await user.click(screen.getByRole("button", { name: /salvar e continuar/i }));
    expect(getState().currentStep).toBe("execution");
    const finalDraft = getDraft();
    expect(finalDraft.location.status).toBe("unknown");
    expect(finalDraft.concept.q75).toBe("");
    expect(
      getKitReadiness(finalDraft).missing.some(
        (item) => item.kind === "question" && item.questionNumber === 75,
      ),
    ).toBe(false);
  });

  it("limpa q75 ao marcar ainda não sei e recompõe a partir do texto preservado ao desmarcar", async () => {
    const user = userEvent.setup();
    const base = createEmptyIdea(DEFAULT_NOW, DEFAULT_ID);
    const draft: IdeaDraftV1 = {
      ...base,
      location: { ...base.location, text: "Praça da Matriz", reference: "Fonte antiga" },
      concept: { ...base.concept, q75: "rascunho anterior" },
    };
    const { getDraft } = renderStatefulLocation({ draft });

    const checkbox = screen.getByLabelText(/ainda não sei o local/i);
    await user.click(checkbox);
    expect(getDraft().location.status).toBe("unknown");
    expect(getDraft().location.text).toBe("Praça da Matriz");
    expect(getDraft().concept.q75).toBe("");

    await user.click(checkbox);
    expect(getDraft().location.status).toBe("known");
    expect(getDraft().concept.q75).toBe(composeLocationQ75(getDraft().location));
    expect(getDraft().concept.q75).toContain("Praça da Matriz");
    expect(getDraft().concept.q75).toContain("Fonte antiga");
  });

  it("reutiliza MunicipalMap para selecionar imóvel oficial com matrícula real e data de atualização", async () => {
    const user = userEvent.setup();
    const features: MunicipalPropertyFeature[] = [
      makeFeature("imovel-a", "7788", "Avenida Paraná, 900", [-51.94, -23.43]),
      makeFeature("imovel-b", undefined, "Rua do Imóvel Sem Matrícula", [-51.95, -23.44]),
    ];
    const updatedAt = "2026-12-11T08:30:00.000Z";
    const { getDraft, container } = renderStatefulLocation({
      features,
      updatedAt,
      status: "published",
    });

    expect(screen.getByText("Mapa interativo")).toBeTruthy();
    expect(screen.getByText("Lista de imóveis municipais")).toBeTruthy();
    expect(screen.getAllByText(`Data da última atualização geral: ${updatedAt}`).length).toBeGreaterThan(0);
    expect(
      screen.getByRole("link", { name: /baixar geojson dos imóveis/i }),
    ).toHaveAttribute("href", "/escritores-do-futuro/dados/imoveis-municipais.geojson");

    await user.click(
      screen.getByRole("button", { name: /selecionar imóvel matrícula 7788/i }),
    );

    let location = getDraft().location;
    expect(location.propertyId).toBe("imovel-a");
    expect(location.registration).toBe("7788");
    expect(location.address).toBe("Avenida Paraná, 900");
    expect(location.point).toEqual([-51.94, -23.43]);
    expect(location.geometry).toEqual(features[0].geometry);
    expect(location.source).toBe("municipal");
    expect(location.sourceUpdatedAt).toBe(updatedAt);
    expect(location.status).toBe("known");
    expect(screen.getByLabelText(/matrícula do imóvel/i)).toHaveValue("7788");
    expect(
      screen.getByRole("button", { name: /selecionar imóvel matrícula 7788/i }),
    ).toHaveAttribute("aria-pressed", "true");

    await user.click(
      screen.getByRole("button", { name: /selecionar imóvel matrícula não informada/i }),
    );
    location = getDraft().location;
    expect(location.propertyId).toBe("imovel-b");
    expect(location.registration).toBe("");
    expect(screen.getByLabelText(/matrícula do imóvel/i)).toHaveValue(
      "Não informada na base municipal",
    );
    expect(container.innerHTML).not.toContain("matrícula inventada");
  });

  it("declara base municipal não publicada e mantém entrada manual disponível", () => {
    renderStatefulLocation({
      features: [],
      updatedAt: null,
      status: "unpublished",
      notice: UNPUBLISHED_DATA_NOTICE,
    });

    expect(screen.getByText(UNPUBLISHED_DATA_NOTICE)).toBeTruthy();
    expect(screen.getByLabelText(/descreva o local/i)).toBeEnabled();
    expect(screen.getByLabelText(/^endereço$/i)).toBeEnabled();
    expect(screen.getByLabelText(/ainda não sei o local/i)).toBeEnabled();
    expect(screen.queryByLabelText(/matrícula do imóvel/i)).toBeNull();
  });

  it("mantém coordenadas em [longitude, latitude], valida limites e limpa vínculo ao editar manualmente", async () => {
    const user = userEvent.setup();
    const base = createEmptyIdea(DEFAULT_NOW, DEFAULT_ID);
    const selectedMunicipalDraft: IdeaDraftV1 = {
      ...base,
      location: {
        ...base.location,
        registration: "4455",
        propertyId: "imovel-1",
        source: "municipal",
      },
    };
    const { getDraft } = renderStatefulLocation({ draft: selectedMunicipalDraft });

    await user.type(screen.getByLabelText(/longitude/i), "-51.5");
    await user.type(screen.getByLabelText(/latitude/i), "-23.25");
    expect(getDraft().location.point).toEqual([-51.5, -23.25]);
    expect(getDraft().location.source).toBe("manual");
    expect(getDraft().location.propertyId).toBeNull();
    expect(getDraft().location.registration).toBe("");

    const latitudeInput = screen.getByLabelText(/latitude/i);
    await user.clear(latitudeInput);
    await user.type(latitudeInput, "-95");
    expect(latitudeInput).toHaveAttribute("aria-invalid", "true");
    expect(getDraft().location.point).toBeNull();

    await user.type(screen.getByLabelText(/descreva o local/i), "Local com descrição manual");
    await user.click(screen.getByRole("button", { name: /salvar e continuar/i }));
    expect(screen.getByRole("heading", { name: "Capítulo seguinte" })).toBeTruthy();
    expect(getDraft().location.point).toBeNull();
  });

  it("suporta Enter no campo de busca sem enviar o capítulo e botões Voltar/Salvar com alvo de 48px", async () => {
    const user = userEvent.setup();
    const fetcher = vi.fn(async () => okResponse([])) as unknown as typeof fetch;
    const onContinueSpy = vi.fn();
    const onBackSpy = vi.fn();
    renderStatefulLocation({ fetcher, onContinueSpy, onBackSpy });

    await user.type(screen.getByLabelText(/buscar endereço/i), "Rua Paraná{enter}");
    expect(fetcher).toHaveBeenCalledTimes(1);
    expect(onContinueSpy).not.toHaveBeenCalled();

    for (const name of [/^buscar$/i, /^voltar$/i, /salvar e continuar/i]) {
      const button = screen.getByRole("button", { name });
      expect(Number.parseFloat(window.getComputedStyle(button).minHeight)).toBeGreaterThanOrEqual(
        48,
      );
    }
    for (const label of [/descreva o local/i, /^endereço$/i, /bairro/i, /referência/i]) {
      const input = screen.getByLabelText(label);
      expect(Number.parseFloat(window.getComputedStyle(input).fontSize)).toBeGreaterThanOrEqual(16);
    }
    expect(screen.queryByText(/\d+\s*(min|minutos|hora|horas)\b/i)).toBeNull();

    await user.click(screen.getByRole("button", { name: /^voltar$/i }));
    expect(onBackSpy).toHaveBeenCalledTimes(1);
  });

  it("renderiza valores com HTML como texto puro e não interpreta marcação", () => {
    const base = createEmptyIdea(DEFAULT_NOW, DEFAULT_ID);
    const payload = "<img src=x onerror=alert(1)> Praça";
    const draft: IdeaDraftV1 = {
      ...base,
      location: { ...base.location, text: payload, reference: "<b>ref</b>" },
    };
    const { container } = renderStaticLocation({ draft });
    expect(screen.getByLabelText(/descreva o local/i)).toHaveValue(payload);
    expect(container.querySelector("img")).toBeNull();
    expect(screen.queryByRole("img")).toBeNull();
  });

  it("usa tipos públicos compatíveis com StepProps e MunicipalFeature", () => {
    const stepProps: StepProps = makeStaticProps();
    const features: MunicipalFeature[] = DEFAULT_FEATURES;
    const props: LocationStepProps = {
      ...stepProps,
      features,
      updatedAt: null,
    };
    renderWithMui(<LocationStep {...props} />);
    expect(within(screen.getByRole("form", { name: /onde acontece/i })).getByLabelText(/buscar endereço/i)).toBeTruthy();
  });
});
