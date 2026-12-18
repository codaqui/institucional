import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import PizZip from "pizzip";
import { act, fireEvent, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  DRAFT_KEY,
  MAX_DRAFT_CHARACTERS,
  serializeDraft,
} from "../../../lib/escritores-futuro/draft";
import { createEmptyIdea, selectKitDocuments } from "../../../lib/escritores-futuro/catalog";
import { downloadBlob } from "../../../lib/escritores-futuro/download";
import { buildKit, loadKitAssets } from "../../../lib/escritores-futuro/kit";
import type { IdeaDraftV1 } from "../../../lib/escritores-futuro/types";
import { createKitReadyDraft } from "../../../test/fixtures/escritores-futuro";
import { renderWithMui } from "../../../test/render-mui";
import { EscritoresFuturoOnboarding } from "./EscritoresFuturoOnboarding";

vi.mock("../../../lib/escritores-futuro/download", () => ({
  downloadBlob: vi.fn(),
}));

vi.mock("../../../lib/escritores-futuro/kit", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../../../lib/escritores-futuro/kit")>();
  return {
    ...actual,
    loadKitAssets: vi.fn(actual.loadKitAssets),
    buildKit: vi.fn(actual.buildKit),
  };
});

vi.mock("leaflet", () => {
  function createLayer(kind: string) {
    const layer = {
      kind,
      addTo(map: { addLayer: (item: unknown) => void }) {
        map.addLayer(layer);
        return layer;
      },
      remove() {},
      removeLayer() {},
      setStyle() {
        return layer;
      },
      bindPopup() {
        return layer;
      },
      on() {
        return layer;
      },
      off() {
        return layer;
      },
      getBounds() {
        return { isValid: () => false };
      },
    };
    return layer;
  }

  return {
    default: {
      map(container: HTMLElement) {
        const map = {
          container,
          layers: new Set<unknown>(),
          handlers: {} as Record<string, Array<(event?: unknown) => void>>,
          on(event: string, handler: (event?: unknown) => void) {
            map.handlers[event] = [...(map.handlers[event] ?? []), handler];
            return map;
          },
          off(event: string, handler?: (event?: unknown) => void) {
            if (!handler) delete map.handlers[event];
            else map.handlers[event] = (map.handlers[event] ?? []).filter((h) => h !== handler);
            return map;
          },
          addLayer(item: unknown) {
            map.layers.add(item);
          },
          removeLayer(item: unknown) {
            map.layers.delete(item);
          },
          fitBounds: vi.fn(),
          setView: vi.fn(),
          remove() {
            map.layers.clear();
          },
        };
        return map;
      },
      tileLayer() {
        return createLayer("tileLayer");
      },
      circleMarker() {
        return createLayer("circleMarker");
      },
      geoJSON() {
        return createLayer("geoJSON");
      },
    },
  };
});

const originalLocalStorageDescriptor = Object.getOwnPropertyDescriptor(window, "localStorage");

function toArrayBuffer(bytes: Uint8Array): ArrayBuffer {
  return bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer;
}

function mockKitAssets() {
  const fetchMock = vi.fn(async (input: RequestInfo | URL, _init?: RequestInit) => {
    const url = String(input);
    const relativePath = url.replace(/^https?:\/\/[^/]+\//, "").replace(/^\/+/, "");
    const bytes = new Uint8Array(readFileSync(resolve(process.cwd(), "public", relativePath)));
    return {
      ok: true,
      status: 200,
      arrayBuffer: async () => toArrayBuffer(bytes),
    };
  });
  vi.stubGlobal("fetch", fetchMock);
  return fetchMock;
}

function lastDownloadedText(mimeType: string): string {
  const call = vi
    .mocked(downloadBlob)
    .mock.calls.filter(([, , type]) => type === mimeType)
    .at(-1);
  if (!call) throw new Error(`Nenhum download ${mimeType} capturado.`);
  return new TextDecoder().decode(call[0]);
}

async function resumeAndOpenReview(user: ReturnType<typeof userEvent.setup>) {
  await user.click(screen.getByRole("button", { name: /retomar rascunho/i }));
  await user.click(screen.getByRole("button", { name: /revisar/i }));
  await screen.findByRole("heading", { name: "Revisão e download" });
}

describe("EscritoresFuturoOnboarding", () => {
  beforeEach(() => {
    localStorage.clear();
    vi.mocked(downloadBlob).mockReset();
    vi.mocked(loadKitAssets).mockClear();
    vi.mocked(buildKit).mockClear();
  });

  afterEach(() => {
    if (originalLocalStorageDescriptor) {
      Object.defineProperty(window, "localStorage", originalLocalStorageDescriptor);
    }
    localStorage.clear();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it("retoma rascunho, revisa, gera o kit e não apaga os dados", async () => {
    const user = userEvent.setup();
    localStorage.setItem(DRAFT_KEY, serializeDraft(createKitReadyDraft()));
    mockKitAssets();
    renderWithMui(<EscritoresFuturoOnboarding />);
    await user.click(screen.getByRole("button", { name: /retomar rascunho/i }));
    await user.click(screen.getByRole("button", { name: /revisar/i }));
    await user.click(screen.getByRole("button", { name: /baixar kit completo/i }));
    await waitFor(() => expect(downloadBlob).toHaveBeenCalled());
    expect(JSON.parse(localStorage.getItem(DRAFT_KEY)!)).toMatchObject({ schemaVersion: "escritores-do-futuro/ideia-v1" });
    const requestedUrls = vi.mocked(fetch).mock.calls.map(([input]) => String(input));
    expect(requestedUrls.every((url) => !/api\.codaqui|gemini|openai/i.test(url))).toBe(true);

    expect(requestedUrls.length).toBeGreaterThan(0);
    expect(requestedUrls.every((url) => url.startsWith("/escritores-do-futuro/"))).toBe(true);
    expect(downloadBlob).toHaveBeenCalledTimes(1);
    const [bytes, filename, mimeType] = vi.mocked(downloadBlob).mock.calls[0];
    expect(String.fromCharCode(bytes[0], bytes[1])).toBe("PK");
    expect(bytes.byteLength).toBeGreaterThan(100_000);
    expect(filename).toMatch(/^escritores-do-futuro-literatura-nos-bairros-\d{4}-\d{2}-\d{2}\.zip$/);
    expect(mimeType).toBe("application/zip");

    const persisted = JSON.parse(localStorage.getItem(DRAFT_KEY)!) as IdeaDraftV1;
    expect(persisted.concept.q72).toBe("Literatura nos bairros");
    expect(persisted.proposalId).toBe(createKitReadyDraft().proposalId);
    expect(screen.getByRole("heading", { name: "Revisão e download" })).toBeInTheDocument();
    expect(await screen.findByText(/kit baixado.*rascunho continua/i)).toBeInTheDocument();
  }, 20_000);

  it("usa documentos canônicos em ReviewStep e no JSON mesmo com files importado obsoleto", async () => {
    const user = userEvent.setup();
    const draft = createKitReadyDraft({ files: [] });
    localStorage.setItem(DRAFT_KEY, serializeDraft(draft));
    mockKitAssets();
    renderWithMui(<EscritoresFuturoOnboarding />);

    await resumeAndOpenReview(user);

    const canonicalNames = selectKitDocuments(draft.execution).map((doc) => doc.name).sort();
    expect(canonicalNames.length).toBeGreaterThan(1);
    for (const name of canonicalNames) {
      expect(screen.getByText(`anexos/${name}`)).toBeInTheDocument();
    }

    await user.click(screen.getByRole("button", { name: "Baixar rascunho em JSON" }));
    const exported = JSON.parse(lastDownloadedText("application/json")) as IdeaDraftV1;
    expect(exported.files.map((doc) => doc.name).sort()).toEqual(canonicalNames);
    expect(exported.files.every((doc) => doc.publicPath.startsWith("/escritores-do-futuro/anexos/"))).toBe(true);
    expect(localStorage.getItem(DRAFT_KEY)).not.toBeNull();
  });

  it("não oferece Retomar rascunho para rascunho vazio sem respostas", async () => {
    const user = userEvent.setup();
    const emptyDraft = createEmptyIdea("2026-12-18T12:00:00.000Z", "empty-draft-id");
    localStorage.setItem(DRAFT_KEY, serializeDraft(emptyDraft));
    mockKitAssets();
    const first = renderWithMui(<EscritoresFuturoOnboarding />);

    expect(screen.queryByRole("button", { name: /retomar rascunho/i })).toBeNull();
    await user.click(screen.getByRole("button", { name: "Começar minha ideia" }));
    await screen.findByRole("heading", { name: "Conceituação da ideia" });
    first.unmount();

    renderWithMui(<EscritoresFuturoOnboarding />);
    expect(screen.queryByRole("button", { name: /retomar rascunho/i })).toBeNull();
    expect(screen.getByRole("button", { name: "Começar minha ideia" })).toBeInTheDocument();
  });

  it("mantém rascunho em memória e oferece JSON quando o armazenamento local está indisponível", async () => {
    const user = userEvent.setup();
    Object.defineProperty(window, "localStorage", {
      configurable: true,
      get() {
        throw new DOMException("Bloqueado pelo navegador", "SecurityError");
      },
    });
    mockKitAssets();
    renderWithMui(<EscritoresFuturoOnboarding />);

    expect(
      await screen.findByText(/Não foi possível gravar o rascunho neste navegador/i),
    ).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /retomar rascunho/i })).toBeNull();

    await user.click(screen.getByRole("button", { name: "Começar minha ideia" }));
    const problemInput = await screen.findByLabelText(/O problema, com suas palavras/i);
    await user.type(problemInput, "Falta de leitura gratuita no bairro");

    await user.click(screen.getByRole("button", { name: "Revisar proposta" }));
    await screen.findByRole("heading", { name: "Revisão e download" });
    await user.click(screen.getByRole("button", { name: "Baixar rascunho em JSON" }));

    const exported = JSON.parse(lastDownloadedText("application/json")) as IdeaDraftV1;
    expect(exported.concept.q73).toBe("Falta de leitura gratuita no bairro");
    expect(exported.schemaVersion).toBe("escritores-do-futuro/ideia-v1");
    expect(downloadBlob).toHaveBeenCalledTimes(1);
    expect(vi.mocked(fetch).mock.calls.every(([input]) => !/api\.codaqui/i.test(String(input)))).toBe(true);
  });

  it("apaga com confirmação, preserva em cancelamento/Escape e não recria chave por autosave", async () => {
    const user = userEvent.setup();
    localStorage.setItem(DRAFT_KEY, serializeDraft(createKitReadyDraft()));
    mockKitAssets();
    renderWithMui(<EscritoresFuturoOnboarding />);

    await resumeAndOpenReview(user);

    const clearTriggerName = "Apagar rascunho deste navegador";
    await user.click(screen.getByRole("button", { name: clearTriggerName }));
    expect(screen.getByText(/A exclusão é permanente/i)).toBeInTheDocument();
    await user.keyboard("{Escape}");
    expect(screen.queryByText(/A exclusão é permanente/i)).toBeNull();
    expect(screen.getByRole("button", { name: clearTriggerName })).toHaveFocus();
    expect(localStorage.getItem(DRAFT_KEY)).not.toBeNull();

    await user.click(screen.getByRole("button", { name: clearTriggerName }));
    await user.click(screen.getByRole("button", { name: "Cancelar" }));
    expect(screen.queryByText(/A exclusão é permanente/i)).toBeNull();
    expect(localStorage.getItem(DRAFT_KEY)).not.toBeNull();

    await user.click(screen.getByRole("button", { name: clearTriggerName }));
    await user.click(screen.getByRole("button", { name: "Confirmar exclusão do rascunho" }));

    await waitFor(() => expect(localStorage.getItem(DRAFT_KEY)).toBeNull());
    await new Promise((resolveTimer) => setTimeout(resolveTimer, 300));
    expect(localStorage.getItem(DRAFT_KEY)).toBeNull();
    expect(screen.getByRole("heading", { name: "Conte sua ideia" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /retomar rascunho/i })).toBeNull();
  });

  it("navega por teclado, move foco ao heading da nova etapa e foca o primeiro erro", async () => {
    const user = userEvent.setup();
    mockKitAssets();
    renderWithMui(<EscritoresFuturoOnboarding />);

    const startButton = screen.getByRole("button", { name: "Começar minha ideia" });
    let reachedByTab = false;
    for (let index = 0; index < 40; index += 1) {
      await user.tab();
      if (document.activeElement === startButton) {
        reachedByTab = true;
        break;
      }
    }
    expect(reachedByTab).toBe(true);

    await user.keyboard("{Enter}");
    const conceptHeading = await screen.findByRole("heading", { name: "Conceituação da ideia" });
    await waitFor(() => expect(conceptHeading).toHaveFocus());

    let reachedSubmit = false;
    for (let index = 0; index < 80; index += 1) {
      await user.tab();
      if (
        document.activeElement instanceof HTMLButtonElement &&
        document.activeElement.type === "submit" &&
        document.activeElement.textContent === "Salvar e continuar"
      ) {
        reachedSubmit = true;
        break;
      }
    }
    expect(reachedSubmit).toBe(true);

    await user.keyboard("{Enter}");
    await waitFor(() => expect(document.getElementById("concept-q73")).toHaveFocus());
    expect(screen.getAllByRole("alert").length).toBeGreaterThan(0);
  }, 20_000);

  it("importa JSON localmente com files canônicos e sem rede", async () => {
    const user = userEvent.setup();
    const imported = createKitReadyDraft({
      files: [],
      concept: { ...createKitReadyDraft().concept, q72: "Cadernos de histórias do bairro" },
    });
    const fetchMock = mockKitAssets();
    renderWithMui(<EscritoresFuturoOnboarding />);
    fetchMock.mockClear();

    const input = screen.getByLabelText(/importar rascunho em json/i);
    const file = new File([serializeDraft(imported)], "rascunho.json", { type: "application/json" });
    await user.upload(input, file);

    expect(await screen.findByText(/Rascunho importado com sucesso\. Suas respostas/)).toBeInTheDocument();
    expect(fetchMock).not.toHaveBeenCalled();

    await waitFor(() => {
      const saved = JSON.parse(localStorage.getItem(DRAFT_KEY) ?? "null") as IdeaDraftV1 | null;
      expect(saved?.concept.q72).toBe("Cadernos de histórias do bairro");
      expect(saved?.files.map((doc) => doc.name).sort()).toEqual(
        selectKitDocuments(imported.execution).map((doc) => doc.name).sort(),
      );
    });

    await user.click(screen.getByRole("button", { name: /retomar rascunho/i }));
    await user.click(screen.getByRole("button", { name: /revisar/i }));
    expect(screen.getByRole("button", { name: /baixar kit completo/i })).toBeEnabled();
  });

  it("rejeita importação acima de 2.000.000 caracteres, JSON inválido ou versão incompatível sem sobrescrever o salvo", async () => {
    const user = userEvent.setup();
    const existing = createKitReadyDraft();
    localStorage.setItem(DRAFT_KEY, serializeDraft(existing));
    const fetchMock = mockKitAssets();
    renderWithMui(<EscritoresFuturoOnboarding />);
    fetchMock.mockClear();

    const input = screen.getByLabelText(/importar rascunho em json/i);
    const existingRaw = localStorage.getItem(DRAFT_KEY);

    await user.upload(
      input,
      new File(["a".repeat(MAX_DRAFT_CHARACTERS + 1)], "grande.json", { type: "application/json" }),
    );
    const sizeError = await screen.findByText(/O arquivo ultrapassa o limite de 2\.000\.000 caracteres/i);
    expect(sizeError.closest('[role="alert"]')).not.toBeNull();

    await user.upload(input, new File(["{rascunho quebrado"], "quebrado.json", { type: "application/json" }));
    expect(await screen.findByText(/JSON de rascunho inválido|estrutura do rascunho inválida/i)).toBeInTheDocument();

    await user.upload(
      input,
      new File([JSON.stringify({ schemaVersion: "escritores-do-futuro/ideia-v0" })], "v0.json", {
        type: "application/json",
      }),
    );
    expect(await screen.findByText(/versão incompatível/i)).toBeInTheDocument();

    expect(localStorage.getItem(DRAFT_KEY)).toBe(existingRaw);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("grava autosave sem atraso antes de recarga imediata após digitar", async () => {
    const user = userEvent.setup();
    localStorage.setItem(DRAFT_KEY, serializeDraft(createKitReadyDraft()));
    mockKitAssets();
    renderWithMui(<EscritoresFuturoOnboarding />);

    await user.click(screen.getByRole("button", { name: "Retomar rascunho" }));
    const input = await screen.findByLabelText(/Nome da ideia/i);
    await user.clear(input);
    await user.type(input, "Nome persistido imediatamente");

    expect(JSON.parse(localStorage.getItem(DRAFT_KEY)!).concept.q72).toBe("Nome persistido imediatamente");
  });

  it("não deixa user.dblClick em Começar minha ideia contornar confirmação nem alterar rascunho/salvo", async () => {
    const user = userEvent.setup();
    const originalDraft = createKitReadyDraft();
    const originalRaw = serializeDraft(originalDraft);
    localStorage.setItem(DRAFT_KEY, originalRaw);
    mockKitAssets();
    renderWithMui(<EscritoresFuturoOnboarding />);

    await user.dblClick(screen.getByRole("button", { name: "Começar minha ideia" }));

    expect(screen.getByRole("heading", { name: "Conte sua ideia" })).toBeInTheDocument();
    expect(screen.queryByRole("heading", { name: "Conceituação da ideia" })).toBeNull();
    expect(screen.getByText(/Já existe um rascunho salvo neste navegador/i)).toBeInTheDocument();
    expect(localStorage.getItem(DRAFT_KEY)).toBe(originalRaw);

    await user.click(screen.getByRole("button", { name: "Cancelar" }));
    expect(localStorage.getItem(DRAFT_KEY)).toBe(originalRaw);
    await user.click(screen.getByRole("button", { name: "Retomar rascunho" }));
    expect(await screen.findByLabelText(/O problema, com suas palavras/i)).toHaveValue(originalDraft.concept.q73);
    expect(localStorage.getItem(DRAFT_KEY)).toBe(originalRaw);
  });

  it("não deixa duplo Enter no gatilho Começar minha ideia confirmar nem apagar rascunho/salvo", async () => {
    const user = userEvent.setup();
    const originalDraft = createKitReadyDraft();
    const originalRaw = serializeDraft(originalDraft);
    localStorage.setItem(DRAFT_KEY, originalRaw);
    mockKitAssets();
    renderWithMui(<EscritoresFuturoOnboarding />);

    const trigger = screen.getByRole("button", { name: "Começar minha ideia" });
    trigger.focus();
    await user.keyboard("{Enter}{Enter}");

    expect(screen.getByRole("heading", { name: "Conte sua ideia" })).toBeInTheDocument();
    expect(screen.queryByRole("heading", { name: "Conceituação da ideia" })).toBeNull();
    expect(screen.getByRole("button", { name: "Confirmar ideia nova" })).toBeInTheDocument();
    expect(localStorage.getItem(DRAFT_KEY)).toBe(originalRaw);

    await user.click(screen.getByRole("button", { name: "Cancelar" }));
    expect(localStorage.getItem(DRAFT_KEY)).toBe(originalRaw);
    expect(screen.getByRole("button", { name: "Retomar rascunho" })).toBeInTheDocument();
  });

  it("preserva DRAFT_KEY após Confirmar até a primeira edição real e grava só respostas novas", async () => {
    const user = userEvent.setup();
    const originalDraft = createKitReadyDraft();
    const originalRaw = serializeDraft(originalDraft);
    localStorage.setItem(DRAFT_KEY, originalRaw);
    mockKitAssets();
    renderWithMui(<EscritoresFuturoOnboarding />);

    await user.click(screen.getByRole("button", { name: "Começar minha ideia" }));
    await user.click(screen.getByRole("button", { name: "Confirmar ideia nova" }));

    expect(await screen.findByRole("heading", { name: "Conceituação da ideia" })).toBeInTheDocument();
    expect(screen.getByLabelText(/O problema, com suas palavras/i)).toHaveValue("");
    expect(screen.getByLabelText(/Nome da ideia/i)).toHaveValue("");
    expect(localStorage.getItem(DRAFT_KEY)).toBe(originalRaw);

    window.dispatchEvent(new Event("pagehide"));
    expect(localStorage.getItem(DRAFT_KEY)).toBe(originalRaw);

    await user.type(screen.getByLabelText(/O problema, com suas palavras/i), "Primeira resposta real da nova ideia");

    const saved = JSON.parse(localStorage.getItem(DRAFT_KEY)!) as IdeaDraftV1;
    expect(saved.proposalId).not.toBe(originalDraft.proposalId);
    expect(saved.concept.q73).toBe("Primeira resposta real da nova ideia");
    expect(saved.concept.q72).toBe("");
    expect(saved.communication.q80).toBe("");
    expect(saved.execution.selectedInstruments).toEqual([]);
    expect(localStorage.getItem(DRAFT_KEY)).not.toBe(originalRaw);
  });

  it("gerencia foco, ARIA, Escape e ciclo de Tab na confirmação de Começar minha ideia", async () => {
    const user = userEvent.setup();
    const originalRaw = serializeDraft(createKitReadyDraft());
    localStorage.setItem(DRAFT_KEY, originalRaw);
    mockKitAssets();
    renderWithMui(<EscritoresFuturoOnboarding />);

    const trigger = screen.getByRole("button", { name: "Começar minha ideia" });
    expect(trigger).toHaveAttribute("aria-expanded", "false");
    expect(trigger).toHaveAttribute("aria-controls", "new-idea-confirmation");

    await user.click(trigger);

    expect(trigger).toBeDisabled();
    expect(trigger).toHaveAttribute("aria-expanded", "true");
    expect(document.getElementById("new-idea-confirm-desc")).toHaveFocus();
    const confirmButton = screen.getByRole("button", { name: "Confirmar ideia nova" });
    const cancelButton = screen.getByRole("button", { name: "Cancelar" });

    await user.tab();
    expect(confirmButton).toHaveFocus();
    await user.tab();
    expect(cancelButton).toHaveFocus();
    await user.tab();
    expect(confirmButton).toHaveFocus();
    expect(screen.queryByRole("button", { name: "Retomar rascunho" })).toBeInTheDocument();

    await user.tab();
    expect(cancelButton).toHaveFocus();
    await user.keyboard("{Enter}");
    expect(screen.queryByRole("button", { name: "Confirmar ideia nova" })).toBeNull();
    expect(trigger).toBeEnabled();
    expect(trigger).toHaveAttribute("aria-expanded", "false");
    expect(trigger).toHaveFocus();
    expect(localStorage.getItem(DRAFT_KEY)).toBe(originalRaw);

    await user.keyboard("{Enter}");
    expect(trigger).toBeDisabled();
    expect(document.getElementById("new-idea-confirm-desc")).toHaveFocus();

    await user.tab({ shift: true });
    expect(screen.getByRole("button", { name: "Cancelar" })).toHaveFocus();

    await user.keyboard("{Escape}");
    expect(screen.queryByRole("button", { name: "Confirmar ideia nova" })).toBeNull();
    expect(trigger).toBeEnabled();
    expect(trigger).toHaveAttribute("aria-expanded", "false");
    expect(trigger).toHaveFocus();
    expect(localStorage.getItem(DRAFT_KEY)).toBe(originalRaw);
    expect(screen.getByRole("button", { name: "Retomar rascunho" })).toBeInTheDocument();
  });

  it("fecha com Escape mesmo se foco cair em body fora do fieldset durante confirmação", async () => {
    const user = userEvent.setup();
    const originalRaw = serializeDraft(createKitReadyDraft());
    localStorage.setItem(DRAFT_KEY, originalRaw);
    mockKitAssets();
    renderWithMui(<EscritoresFuturoOnboarding />);

    await user.click(screen.getByRole("button", { name: "Começar minha ideia" }));
    expect(screen.getByRole("button", { name: "Confirmar ideia nova" })).toBeInTheDocument();

    (document.activeElement as HTMLElement | null)?.blur();
    expect(document.activeElement).toBe(document.body);

    await user.keyboard("{Escape}");
    expect(screen.queryByRole("button", { name: "Confirmar ideia nova" })).toBeNull();
    const trigger = screen.getByRole("button", { name: "Começar minha ideia" });
    expect(trigger).toBeEnabled();
    expect(trigger).toHaveFocus();
    expect(localStorage.getItem(DRAFT_KEY)).toBe(originalRaw);
  });

  it("previne default de mousedown fora do fieldset durante confirmação e permite dentro", async () => {
    const user = userEvent.setup();
    localStorage.setItem(DRAFT_KEY, serializeDraft(createKitReadyDraft()));
    mockKitAssets();
    renderWithMui(<EscritoresFuturoOnboarding />);

    await user.click(screen.getByRole("button", { name: "Começar minha ideia" }));
    const trigger = screen.getByRole("button", { name: "Começar minha ideia" });
    const confirmButton = screen.getByRole("button", { name: "Confirmar ideia nova" });
    expect(trigger).toBeDisabled();

    const outsideTriggerCancelled = fireEvent.mouseDown(trigger, { bubbles: true, cancelable: true });
    const outsideSection = screen.getByRole("region", { name: /trabalho do capítulo/i });
    const outsideSectionCancelled = fireEvent.mouseDown(outsideSection, { bubbles: true, cancelable: true });
    const insideConfirmCancelled = fireEvent.mouseDown(confirmButton, { bubbles: true, cancelable: true });

    expect(outsideTriggerCancelled).toBe(false);
    expect(outsideSectionCancelled).toBe(false);
    expect(insideConfirmCancelled).toBe(true);
    expect(document.getElementById("new-idea-confirm-desc")).toHaveFocus();
  });

  it("mantém ZIP bloqueado sem prontidão e libera apenas JSON do rascunho", async () => {
    const user = userEvent.setup();
    mockKitAssets();
    renderWithMui(<EscritoresFuturoOnboarding />);

    await user.click(screen.getByRole("button", { name: "Revisar proposta" }));
    expect(await screen.findByRole("button", { name: /baixar kit completo/i })).toBeDisabled();
    expect(screen.getByRole("button", { name: "Baixar rascunho em JSON" })).toBeEnabled();
    await user.click(screen.getByRole("button", { name: "Baixar rascunho em JSON" }));
    expect(downloadBlob).toHaveBeenCalledTimes(1);
    expect(vi.mocked(downloadBlob).mock.calls[0]?.[2]).toBe("application/json");
  });

  it("edita a partir da revisão e volta à revisão ao salvar, sem perder respostas", async () => {
    const user = userEvent.setup();
    localStorage.setItem(DRAFT_KEY, serializeDraft(createKitReadyDraft()));
    mockKitAssets();
    renderWithMui(<EscritoresFuturoOnboarding />);

    await resumeAndOpenReview(user);
    await user.click(screen.getByRole("button", { name: "Editar conceituação" }));

    const nameInput = await screen.findByLabelText(/Nome da ideia/i);
    await user.clear(nameInput);
    await user.type(nameInput, "Literatura nos Bairros e Vilas");
    await user.click(screen.getByRole("button", { name: "Salvar e continuar" }));

    const reviewHeading = await screen.findByRole("heading", { name: "Revisão e download" });
    await waitFor(() => expect(reviewHeading).toHaveFocus());
    expect(screen.getByText("Literatura nos Bairros e Vilas")).toBeInTheDocument();
    await waitFor(() => {
      expect(localStorage.getItem(DRAFT_KEY)).toContain("Literatura nos Bairros e Vilas");
    });
  }, 20_000);

  it("não mistura aviso informativo municipal com alerta de erro da busca OSM", async () => {
    const user = userEvent.setup();
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => ({
        ok: false,
        status: 503,
        json: async () => [],
      })),
    );
    renderWithMui(<EscritoresFuturoOnboarding />);

    await user.click(screen.getByRole("button", { name: "Revisar proposta" }));
    await user.click(await screen.findByRole("button", { name: "Editar local" }));
    await screen.findByRole("heading", { name: "Onde acontece" });

    await user.type(screen.getByLabelText("Buscar endereço"), "Avenida XV de Novembro, Maringá");
    await user.click(screen.getByRole("button", { name: "Buscar" }));

    await waitFor(() => {
      expect(screen.getByRole("alert")).toHaveTextContent(/não foi possível buscar/i);
    });
    expect(screen.getAllByRole("alert")).toHaveLength(1);

    const municipalNotice = screen.getByText("Dados oficiais de imóveis ainda não publicados");
    expect(municipalNotice.closest('[role="status"]')).not.toBeNull();
  }, 20_000);

  it("ignora clique duplo concorrente enquanto o kit está sendo gerado", async () => {
    const user = userEvent.setup();
    localStorage.setItem(DRAFT_KEY, serializeDraft(createKitReadyDraft()));
    const baseFetch = mockKitAssets();
    let release: (() => void) | undefined;
    const gate = new Promise<void>((resolveGate) => {
      release = resolveGate;
    });
    const slowFetch = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      await gate;
      return baseFetch.getMockImplementation()!(input, init);
    });
    vi.stubGlobal("fetch", slowFetch);
    renderWithMui(<EscritoresFuturoOnboarding />);

    await resumeAndOpenReview(user);
    const button = screen.getByRole("button", { name: /baixar kit completo/i });
    await user.click(button);
    await user.click(button);

    expect(slowFetch).toHaveBeenCalledTimes(1);
    release!();
    await waitFor(() => expect(downloadBlob).toHaveBeenCalledTimes(1));
    await new Promise((resolveTimer) => setTimeout(resolveTimer, 300));
    expect(downloadBlob).toHaveBeenCalledTimes(1);
  }, 20_000);

  it("rejeita importação JSON com point fora do domínio ou anel de geometria inválido sem tocar rascunho (I4)", async () => {
    const user = userEvent.setup();
    const existing = createKitReadyDraft();
    localStorage.setItem(DRAFT_KEY, serializeDraft(existing));
    const fetchMock = mockKitAssets();
    renderWithMui(<EscritoresFuturoOnboarding />);
    fetchMock.mockClear();

    const input = screen.getByLabelText(/importar rascunho em json/i);
    const existingRaw = localStorage.getItem(DRAFT_KEY);

    const outOfDomain = {
      ...existing,
      location: { ...existing.location, point: [999, 999] },
    };
    await user.upload(
      input,
      new File([JSON.stringify(outOfDomain)], "ponto-invalido.json", { type: "application/json" }),
    );
    const firstError = await screen.findByRole("alert");
    expect(firstError).toHaveTextContent(/estrutura do rascunho é inválida/i);

    const emptyRing = {
      ...existing,
      location: {
        ...existing.location,
        geometry: { type: "Polygon", coordinates: [] },
        point: null,
      },
    };
    await user.upload(
      input,
      new File([JSON.stringify(emptyRing)], "anel-vazio.json", { type: "application/json" }),
    );
    await waitFor(() => {
      expect(screen.getAllByRole("alert").some((el) => /estrutura do rascunho é inválida/i.test(el.textContent ?? ""))).toBe(true);
    });

    expect(localStorage.getItem(DRAFT_KEY)).toBe(existingRaw);
    expect(screen.queryByText(/Rascunho importado com sucesso/)).toBeNull();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("distingue falha de fetch de assets (conexão) de erro local determinístico do kit (I4)", async () => {
    const user = userEvent.setup();
    localStorage.setItem(DRAFT_KEY, serializeDraft(createKitReadyDraft()));
    mockKitAssets();
    renderWithMui(<EscritoresFuturoOnboarding />);
    await resumeAndOpenReview(user);

    const networkError = new Error("fetch failed");
    networkError.name = "KitAssetLoadError";
    vi.mocked(loadKitAssets).mockImplementationOnce(async () => {
      throw networkError;
    });
    await user.click(screen.getByRole("button", { name: /baixar kit completo/i }));
    const networkAlert = await screen.findByText(/confira sua conexão|carregar os arquivos públicos pela rede/i);
    expect(networkAlert.closest('[role="alert"]')).not.toBeNull();
    expect(downloadBlob).not.toHaveBeenCalled();

    vi.mocked(buildKit).mockImplementationOnce(async () => {
      throw new Error("Modelo do Anexo I inválido: word/document.xml ausente.");
    });
    await user.click(screen.getByRole("button", { name: /baixar kit completo/i }));
    const localAlert = await screen.findByText(/montar o kit com os dados atuais do rascunho/i);
    const alertBox = localAlert.closest('[role="alert"]');
    expect(alertBox).not.toBeNull();
    expect(alertBox?.textContent ?? "").not.toMatch(/conexão/i);
    expect(downloadBlob).not.toHaveBeenCalled();
  }, 20_000);

  it("não baixa ZIP desatualizado nem anuncia sucesso se o rascunho mudar durante build pausado (I6)", async () => {
    const user = userEvent.setup();
    localStorage.setItem(DRAFT_KEY, serializeDraft(createKitReadyDraft()));
    mockKitAssets();

    let release: (() => void) | undefined;
    const gate = new Promise<void>((resolveGate) => {
      release = resolveGate;
    });
    vi.mocked(buildKit).mockImplementationOnce(async () => {
      await gate;
      return new Uint8Array([0x50, 0x4b, 0x05, 0x06]);
    });

    renderWithMui(<EscritoresFuturoOnboarding />);
    await resumeAndOpenReview(user);
    await user.click(screen.getByRole("button", { name: /baixar kit completo/i }));
    await waitFor(() => expect(vi.mocked(buildKit)).toHaveBeenCalledTimes(1));

    await user.click(screen.getByRole("button", { name: /editar conceituação/i }));
    await waitFor(() => expect(document.getElementById("concept-q72")).not.toBeNull());
    fireEvent.change(document.getElementById("concept-q72")!, {
      target: { value: "Título alterado durante geração do kit" },
    });

    await act(async () => {
      release!();
      await gate;
    });

    await screen.findByText(/rascunho foi alterado durante a geração do kit/i);
    expect(downloadBlob).not.toHaveBeenCalled();
    expect(screen.queryByText(/Kit baixado\. Seu rascunho continua salvo/i)).toBeNull();

    await user.click(screen.getByRole("button", { name: /salvar e continuar/i }));
    await screen.findByRole("heading", { name: "Revisão e download" });
    await user.click(screen.getByRole("button", { name: /baixar kit completo/i }));

    await waitFor(() => expect(downloadBlob).toHaveBeenCalledTimes(1), { timeout: 10_000 });
    const [zipBytes] = vi.mocked(downloadBlob).mock.calls[0];
    const zip = new PizZip(zipBytes);
    const ideaJson = JSON.parse(zip.file("ideia.json")!.asText()) as IdeaDraftV1;
    expect(ideaJson.concept.q72).toBe("Título alterado durante geração do kit");
    expect(await screen.findByText(/Kit baixado\. Seu rascunho continua salvo/i)).toBeInTheDocument();
  }, 30_000);

  it("oferece link público ao mapa e não coleta contato nem protocolo", () => {
    mockKitAssets();
    renderWithMui(<EscritoresFuturoOnboarding />);

    const nav = screen.getByRole("navigation", { name: /capítulos/i });
    expect(within(nav).getByText(/Etapa 1 de 6/i)).toBeInTheDocument();
    const mapLink = screen.getByRole("link", { name: /mapa público/i });
    expect(mapLink).toHaveAttribute("href", "/escritores-do-futuro/mapa/");
    expect(document.querySelector('input[type="email"], input[type="tel"]')).toBeNull();
  });
});
