import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { useReducer, type Dispatch, type ReactNode } from "react";
import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";

import {
  createInitialOnboardingState,
  onboardingReducer,
  type FieldError,
  type OnboardingAction,
  type OnboardingState,
  type StepId,
} from "../../../lib/escritores-futuro/onboarding-state";
import { createKitReadyDraft } from "../../../test/fixtures/escritores-futuro";
import { renderWithMui } from "../../../test/render-mui";
import OnboardingShell, {
  type OnboardingShellProps,
  type StepProps,
} from "./OnboardingShell";

const COMPONENT_FILES = [
  "OnboardingShell.tsx",
  "ChapterNav.tsx",
  "KitSummary.tsx",
  "ConceptStep.tsx",
] as const;

function readComponentSource(fileName: string): string {
  return readFileSync(
    resolve(process.cwd(), "src/components/islands/escritores-futuro", fileName),
    "utf8",
  );
}

function makeProps(overrides: Partial<OnboardingState> = {}): OnboardingShellProps {
  const draft = createKitReadyDraft();
  const state: OnboardingState = {
    ...createInitialOnboardingState(draft),
    currentStep: "concept",
    visitedSteps: ["welcome", "concept"],
    ...overrides,
  };
  return {
    state,
    onNavigate: vi.fn(),
    kitDocuments: draft.files,
  };
}

function mockCompactViewport(matches: boolean) {
  vi.stubGlobal(
    "matchMedia",
    vi.fn().mockImplementation((query: string) => ({
      matches,
      media: query,
      onchange: null,
      addListener: () => {},
      removeListener: () => {},
      addEventListener: () => {},
      removeEventListener: () => {},
      dispatchEvent: () => false,
    })),
  );
}

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

function mediaStylesFor(element: HTMLElement, insideMinWidthMedia: boolean): CSSStyleDeclaration[] {
  type CandidateRule = CSSRule & {
    cssRules?: CSSRuleList;
    conditionText?: string;
    selectorText?: string;
    style?: CSSStyleDeclaration;
  };
  const matches: CSSStyleDeclaration[] = [];

  function walk(rules: CSSRuleList, inMedia: boolean) {
    for (const raw of Array.from(rules)) {
      const rule = raw as CandidateRule;
      if (rule.selectorText && rule.style) {
        try {
          if (element.matches(rule.selectorText) && inMedia === insideMinWidthMedia) {
            matches.push(rule.style);
          }
        } catch {
          // seletores complexos não suportados pelo jsdom são ignorados
        }
      } else if (rule.cssRules && rule.cssRules.length > 0) {
        const condition = rule.conditionText ?? "";
        walk(rule.cssRules, inMedia || condition.includes("min-width"));
      }
    }
  }

  for (const sheet of Array.from(document.styleSheets)) {
    try {
      if (sheet.cssRules) walk(sheet.cssRules, false);
    } catch {
      // folha externa inacessível
    }
  }
  return matches;
}

function expectOuterStickyStartLg(element: HTMLElement) {
  const mediaStyles = mediaStylesFor(element, true);
  const nonMediaStyles = mediaStylesFor(element, false);

  expect(mediaStyles.some((s) => s.getPropertyValue("position") === "sticky")).toBe(true);
  expect(mediaStyles.some((s) => s.getPropertyValue("top") !== "")).toBe(true);
  expect(mediaStyles.some((s) => s.getPropertyValue("max-height") !== "")).toBe(true);
  expect(mediaStyles.some((s) => s.getPropertyValue("align-self") === "start")).toBe(true);
  expect(nonMediaStyles.some((s) => s.getPropertyValue("position") === "sticky")).toBe(false);
}

describe("OnboardingShell", () => {
  it("usa position sticky e align-self start nos grid items externos nav/aside em lg, sem wrappers sticky aninhados", () => {
    mockCompactViewport(false);
    renderWithMui(
      <OnboardingShell {...makeProps()}>
        <div style={{ minHeight: "2400px" }}>Capítulo longo</div>
      </OnboardingShell>,
    );

    const nav = screen.getByRole("navigation", { name: /capítulos/i });
    expect(nav.firstElementChild?.tagName).toBe("H2");
    expectOuterStickyStartLg(nav);
    const navMedia = mediaStylesFor(nav, true);
    expect(navMedia.some((s) => s.getPropertyValue("overflow-y") === "auto")).toBe(true);

    const kitAside = screen.getByRole("complementary", { name: /seu kit/i });
    expect(kitAside.firstElementChild?.tagName).toBe("H2");
    expectOuterStickyStartLg(kitAside);
    const kitMedia = mediaStylesFor(kitAside, true);
    expect(kitMedia.every((s) => s.getPropertyValue("overflow-y") !== "auto")).toBe(true);
    expect(kitMedia.some((s) => s.getPropertyValue("display") === "flex" && s.getPropertyValue("flex-direction") === "column")).toBe(true);
  });

  it("mantém formatos, títulos/nomes de anexos e badge de status fora do contêiner rolável das listas", () => {
    mockCompactViewport(false);
    const props = makeProps();
    renderWithMui(<OnboardingShell {...props}><h2>Capítulo longo</h2></OnboardingShell>);

    const kitAside = screen.getByRole("complementary", { name: /seu kit/i });
    const badge = screen.getByText("Rascunho salvo neste navegador");
    const lists = within(kitAside).getAllByRole("list");
    expect(lists.length).toBeGreaterThan(0);

    for (const list of lists) {
      expect(list.contains(badge)).toBe(false);
    }
    const scrollContainer = lists[0].parentElement;
    expect(scrollContainer).not.toBeNull();
    expect(scrollContainer!.contains(badge)).toBe(false);

    for (const file of props.kitDocuments) {
      expect(screen.getByText(file.name)).toBeInTheDocument();
    }
    expect(screen.getByRole("heading", { name: /Anexos selecionados/i })).toBeInTheDocument();
    for (const label of ["Conceituação da ideia", "Anexo I preenchido", "Local da proposta", "Guia para a IA"]) {
      expect(within(kitAside).getByText(label)).toBeInTheDocument();
    }
  });

  it("mostra capítulos, progresso e kit sem depender só de cor", () => {
    const props = makeProps();
    renderWithMui(<OnboardingShell {...props}><h2>Conteúdo atual</h2></OnboardingShell>);
    expect(screen.getByRole("navigation", { name: /capítulos/i })).toBeTruthy();
    expect(screen.getByRole("heading", { name: "Conteúdo atual" })).toBeTruthy();
    expect(screen.getByText(/Markdown editável/i)).toBeTruthy();

    const nav = screen.getByRole("navigation", { name: /capítulos/i });
    const currentItem = within(nav).getByRole("listitem", { current: "step" });
    expect(currentItem).toHaveAttribute("aria-current", "step");
    expect(currentItem).toHaveTextContent(/conceituação/i);
    expect(currentItem).toHaveTextContent(/etapa atual/i);
    expect(document.querySelectorAll('[aria-current="step"]')).toHaveLength(1);

    expect(within(nav).getByText(/etapa 2 de 6/i)).toBeTruthy();
    expect(screen.getByRole("progressbar", { name: /progresso/i })).toHaveAttribute("aria-valuenow");
    expect(within(nav).getByText("Visitado")).toBeTruthy();
    expect(within(nav).getAllByText(/ainda não visitado/i)).toHaveLength(4);

    expect(screen.getByRole("heading", { name: /seu kit de continuação/i })).toBeTruthy();
    for (const file of props.kitDocuments) {
      expect(screen.getByText(file.name)).toBeTruthy();
    }
    expect(screen.getByText(/rascunho salvo neste navegador/i)).toBeTruthy();
    expect(screen.getByText(/sem cadastro.*neste navegador/i)).toBeTruthy();

    const mainLandmarks = document.querySelectorAll("main");
    expect(mainLandmarks.length).toBeLessThanOrEqual(1);
  });

  it("expõe como botão somente capítulos que podem ser abertos e respeita onNavigate", async () => {
    const user = userEvent.setup();
    const props = makeProps();
    renderWithMui(<OnboardingShell {...props}><h2>Conteúdo atual</h2></OnboardingShell>);

    const nav = screen.getByRole("navigation", { name: /capítulos/i });
    expect(within(nav).getByRole("button", { name: "Boas-vindas" })).toBeTruthy();
    expect(within(nav).queryByRole("button", { name: "Conceituação" })).toBeNull();
    expect(within(nav).queryByRole("button", { name: "Onde acontece" })).toBeNull();
    expect(within(nav).queryByRole("button", { name: "Revisão e download" })).toBeNull();

    const currentItem = within(nav).getByRole("listitem", { current: "step" });
    await user.click(within(nav).getByRole("button", { name: "Boas-vindas" }));
    expect(props.onNavigate).toHaveBeenCalledTimes(1);
    expect(props.onNavigate).toHaveBeenCalledWith("welcome");
    expect(currentItem).toHaveAttribute("aria-current", "step");
  });

  it("permite abrir qualquer capítulo a partir da revisão ou edição iniciada na revisão", async () => {
    const user = userEvent.setup();
    const reviewProps = makeProps({
      currentStep: "review",
      visitedSteps: ["welcome", "concept", "review"],
    });
    const { unmount } = renderWithMui(<OnboardingShell {...reviewProps}><h2>Revisão</h2></OnboardingShell>);

    for (const title of ["Boas-vindas", "Conceituação", "Onde acontece", "Como pode acontecer", "Como contar à cidade"]) {
      expect(screen.getByRole("button", { name: title })).toBeTruthy();
    }
    await user.click(screen.getByRole("button", { name: "Onde acontece" }));
    expect(reviewProps.onNavigate).toHaveBeenCalledWith("location");
    unmount();

    const editingProps = makeProps({
      currentStep: "concept",
      visitedSteps: ["welcome", "concept", "review"],
      editingFromReview: true,
    });
    renderWithMui(<OnboardingShell {...editingProps}><h2>Conceituação</h2></OnboardingShell>);
    expect(screen.getByRole("button", { name: "Revisão e download" })).toBeTruthy();
  });

  it("mantém o conteúdo montado e sem perda ao mudar kitDocuments e atualiza o resumo", async () => {
    const user = userEvent.setup();
    const props = makeProps();
    const view = (kitDocuments: typeof props.kitDocuments, children: ReactNode) => (
      <OnboardingShell {...props} kitDocuments={kitDocuments}>{children}</OnboardingShell>
    );

    const { rerender } = renderWithMui(
      view(
        props.kitDocuments,
        <div>
          <h2>Conteúdo atual</h2>
          <label htmlFor="work-field">Campo em edição</label>
          <textarea id="work-field" defaultValue="" />
        </div>,
      ),
    );

    const field = screen.getByLabelText("Campo em edição");
    await user.type(field, "Trabalho que não pode sumir");
    const removedDocument = props.kitDocuments[props.kitDocuments.length - 1];
    const reducedKit = props.kitDocuments.slice(0, -1);

    rerender(
      view(
        reducedKit,
        <div>
          <h2>Conteúdo atual</h2>
          <label htmlFor="work-field">Campo em edição</label>
          <textarea id="work-field" defaultValue="" />
        </div>,
      ),
    );

    expect(screen.getByLabelText("Campo em edição")).toBe(field);
    expect(field).toHaveValue("Trabalho que não pode sumir");
    expect(screen.getAllByRole("heading", { name: "Conteúdo atual" })).toHaveLength(1);
    if (removedDocument && !reducedKit.some((item) => item.name === removedDocument.name)) {
      expect(screen.queryByText(removedDocument.name)).toBeNull();
    }

    rerender(
      view(
        props.kitDocuments,
        <div>
          <h2>Outro capítulo</h2>
          <p>Conteúdo novo</p>
        </div>,
      ),
    );
    expect(screen.getByRole("heading", { name: "Outro capítulo" })).toBeTruthy();
    expect(screen.queryByLabelText("Campo em edição")).toBeNull();
  });

  it("foca o heading do capítulo após navegação e não rouba foco no mount inicial", async () => {
    const user = userEvent.setup();
    const onNavigate = vi.fn();

    function Harness() {
      const initial = createInitialOnboardingState(createKitReadyDraft());
      const [state, dispatch] = useReducer(onboardingReducer, {
        ...initial,
        currentStep: "concept" as StepId,
        visitedSteps: ["welcome", "concept"] as StepId[],
      });

      return (
        <>
          <button type="button" onClick={() => dispatch({ type: "goToStep", step: "concept" })}>
            Ir para conceituação externa
          </button>
          <OnboardingShell
            state={state}
            onNavigate={(step) => {
              onNavigate(step);
              dispatch({ type: "goToStep", step });
            }}
            kitDocuments={state.draft.files}
          >
            {state.currentStep === "welcome" ? (
              <div>
                <h2>Boas-vindas da proposta</h2>
                <p>Explicação inicial</p>
              </div>
            ) : (
              <div>
                <h2>Conceituação em curso</h2>
              </div>
            )}
          </OnboardingShell>
        </>
      );
    }

    renderWithMui(<Harness />);
    const initialHeading = screen.getByRole("heading", { name: "Conceituação em curso" });
    expect(initialHeading).not.toHaveFocus();

    await user.click(screen.getByRole("button", { name: "Boas-vindas" }));
    const welcomeHeading = screen.getByRole("heading", { name: "Boas-vindas da proposta" });
    await waitFor(() => expect(welcomeHeading).toHaveFocus());
    expect(welcomeHeading).toHaveAttribute("tabindex", "-1");

    const externalButton = screen.getByRole("button", { name: "Ir para conceituação externa" });
    externalButton.focus();
    await user.click(externalButton);
    const conceptHeading = screen.getByRole("heading", { name: "Conceituação em curso" });
    await waitFor(() => expect(conceptHeading).toHaveFocus());
    expect(onNavigate).toHaveBeenCalledWith("welcome");
  });

  it("no mobile condensa o progresso, mantém uma única nav e empilha progresso, tarefa e kit", () => {
    mockCompactViewport(true);
    const props = makeProps();
    renderWithMui(<OnboardingShell {...props}><h2>Conteúdo atual</h2></OnboardingShell>);

    const nav = screen.getByRole("navigation", { name: /capítulos/i });
    expect(nav).toHaveAttribute("data-layout", "compact");
    expect(within(nav).queryByRole("list", { name: /lista de capítulos/i })).toBeNull();
    expect(nav.textContent).toMatch(/capítulo atual/i);
    expect(nav.querySelectorAll('[aria-current="step"]')).toHaveLength(1);
    expect(document.querySelectorAll('[aria-current="step"]')).toHaveLength(1);

    const task = screen.getByRole("region", { name: /trabalho do capítulo/i });
    const kit = screen.getByRole("complementary", { name: /seu kit/i });
    expect(nav.compareDocumentPosition(task) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(task.compareDocumentPosition(kit) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(screen.getAllByRole("heading", { name: "Conteúdo atual" })).toHaveLength(1);
  });

  it("anuncia storageWarning em região viva moderada sem expor respostas", () => {
    const secretAnswer = "SegredoPessoalDoRascunho123";
    for (const warning of ["unavailable", "invalid", "incompatible"] as const) {
      const props = makeProps({ storageWarning: warning });
      props.state.draft.concept.q73 = secretAnswer;
      const { unmount } = renderWithMui(
        <OnboardingShell {...props}><h2>Conteúdo atual</h2></OnboardingShell>,
      );

      const status = screen.getByRole("status");
      expect(status).toHaveAttribute("aria-live", "polite");
      expect(status.textContent).not.toContain(secretAnswer);
      expect(screen.queryByText(/rascunho salvo neste navegador/i)).toBeNull();
      unmount();
    }

    const cleanProps = makeProps({ storageWarning: null });
    renderWithMui(<OnboardingShell {...cleanProps}><h2>Conteúdo atual</h2></OnboardingShell>);
    expect(screen.queryByRole("status")).toBeNull();
  });

  it("não publica estimativa de tempo antes de medição", () => {
    renderWithMui(<OnboardingShell {...makeProps()}><h2>Conteúdo atual</h2></OnboardingShell>);
    expect(screen.queryByText(/\d+\s*(min|minutos|hora|horas)\b/i)).toBeNull();
  });
});

describe("contratos de composição dos componentes internos", () => {
  it("não envolve MuiIslandProvider nem usa import barril de @mui/material nos componentes internos", () => {
    for (const fileName of COMPONENT_FILES) {
      const source = readComponentSource(fileName);
      expect(source).not.toContain("MuiIslandProvider");
      expect(source).not.toMatch(/from\s+["']@mui\/material["']/);
    }
  });

  it("OnboardingShell não importa formulários dos capítulos", () => {
    const source = readComponentSource("OnboardingShell.tsx");
    expect(source).not.toContain("ConceptStep");
    expect(source).not.toContain("LocationStep");
    expect(source).not.toContain("ExecutionStep");
    expect(source).not.toContain("CommunicationStep");
    expect(source).not.toContain("ReviewStep");
  });

  it("exporta StepProps com o contrato exato compartilhado com as próximas etapas", () => {
    const draft = createKitReadyDraft();
    const dispatch: Dispatch<OnboardingAction> = vi.fn();
    const errors: FieldError[] = [{ field: "q73", message: "Preencha" }];
    const stepProps: StepProps = {
      draft,
      dispatch,
      errors,
      onContinue: () => {},
      onBack: () => {},
    };
    expect(stepProps.draft).toBe(draft);
    expect(stepProps.errors).toBe(errors);
    expect(typeof stepProps.dispatch).toBe("function");
    expect(typeof stepProps.onContinue).toBe("function");
    expect(typeof stepProps.onBack).toBe("function");
  });
});
