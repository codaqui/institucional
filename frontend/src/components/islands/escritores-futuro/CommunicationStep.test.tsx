import { useReducer } from "react";
import { fireEvent, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { createEmptyIdea } from "../../../lib/escritores-futuro/catalog";
import {
  createInitialOnboardingState,
  onboardingReducer,
  type FieldError,
  type OnboardingState,
} from "../../../lib/escritores-futuro/onboarding-state";
import { getKitReadiness } from "../../../lib/escritores-futuro/readiness";
import type { IdeaDraftV1 } from "../../../lib/escritores-futuro/types";
import { createKitReadyDraft } from "../../../test/fixtures/escritores-futuro";
import { renderWithMui } from "../../../test/render-mui";
import CommunicationStep, {
  COMMUNICATION_FIELDS,
  COMMUNICATION_GROUPS,
} from "./CommunicationStep";
import type { StepProps } from "./OnboardingShell";

const FIXED_NOW = "2026-12-18T12:00:00.000Z";
const FIXED_ID = "3f6b2a90-4c7d-4e1a-9b2c-8d5e0f1a2b3c";

let user: ReturnType<typeof userEvent.setup>;

beforeEach(() => {
  user = userEvent.setup();
});

function backgroundDeclarationsFor(element: HTMLElement): string[] {
  const classes = Array.from(element.classList);
  const results: string[] = [];
  for (const sheet of Array.from(document.styleSheets)) {
    let rules: CSSRuleList;
    try {
      rules = sheet.cssRules;
    } catch {
      continue;
    }
    for (const rule of Array.from(rules)) {
      if (!(rule instanceof CSSStyleRule)) continue;
      const selectors = rule.selectorText.split(",").map((s) => s.trim());
      if (!selectors.some((sel) => classes.some((cls) => sel.includes(`.${cls}`)))) continue;
      const bg = rule.style.backgroundColor || rule.style.getPropertyValue("background-color");
      if (bg) results.push(bg);
    }
  }
  return results;
}

function communicationState(draft: IdeaDraftV1): OnboardingState {
  return {
    ...createInitialOnboardingState(draft),
    currentStep: "communication",
    visitedSteps: ["welcome", "concept", "location", "execution", "communication"],
  };
}

function StatefulCommunication({
  initialDraft,
  stateRef,
  onContinueSpy,
  onBackSpy,
}: {
  initialDraft: IdeaDraftV1;
  stateRef: { current: OnboardingState };
  onContinueSpy?: () => void;
  onBackSpy?: () => void;
}) {
  const [state, dispatch] = useReducer(onboardingReducer, communicationState(initialDraft));
  stateRef.current = state;

  if (state.currentStep !== "communication") {
    return <h2 data-testid="next-chapter">Revisão e download</h2>;
  }

  return (
    <CommunicationStep
      draft={state.draft}
      dispatch={dispatch}
      errors={state.errors}
      onContinue={() => {
        onContinueSpy?.();
        dispatch({ type: "completeStep" });
      }}
      onBack={() => {
        onBackSpy?.();
        dispatch({ type: "goToStep", step: "execution" });
      }}
    />
  );
}

function renderCommunicationStep(
  initialDraft: IdeaDraftV1 = createEmptyIdea(FIXED_NOW, FIXED_ID),
  options: { onContinueSpy?: () => void; onBackSpy?: () => void } = {},
) {
  const stateRef: { current: OnboardingState } = {
    current: communicationState(initialDraft),
  };
  const result = renderWithMui(
    <StatefulCommunication
      initialDraft={initialDraft}
      stateRef={stateRef}
      onContinueSpy={options.onContinueSpy}
      onBackSpy={options.onBackSpy}
    />,
  );
  return { ...result, stateRef };
}

function makeStaticProps(overrides: Partial<StepProps> = {}): StepProps {
  return {
    draft: createEmptyIdea(FIXED_NOW, FIXED_ID),
    dispatch: vi.fn(),
    errors: [],
    onContinue: vi.fn(),
    onBack: vi.fn(),
    ...overrides,
  };
}

function questionInput(questionNumber: number): HTMLElement {
  return screen.getByRole("textbox", { name: new RegExp(`^Pergunta ${questionNumber}\\b`, "i") });
}

describe("CommunicationStep", () => {
  it("não renderiza kicker acima do h2 e preserva introdução de divulgação", () => {
    renderCommunicationStep();
    expect(screen.queryByText("Divulgação e jornada do site · ideia em construção")).toBeNull();
    const heading = screen.getByRole("heading", { name: "Como contar à cidade" });
    expect(heading).toBeInTheDocument();
    expect(heading.previousElementSibling).toBeNull();
    expect(screen.getByText(/As perguntas de 80 a 99 são necessárias/i)).toBeInTheDocument();
  });
  it("exige 80–99 e mantém 100–105 opcionais", () => {
    expect(getKitReadiness(createKitReadyDraft()).ready).toBe(true);
    const draft = createKitReadyDraft();
    draft.communication.q99 = "";
    expect(getKitReadiness(draft).missing.map((field) => field.questionNumber)).toContain(99);
    draft.communication.q99 = "Cartaz respondido";
    draft.communication.q100 = "";
    expect(getKitReadiness(draft).ready).toBe(true);
  });

  it("agrupa 80–99 em públicos, mensagem, dúvidas, números e peças, com 100–105 em seção opcional", () => {
    renderWithMui(<CommunicationStep {...makeStaticProps()} />);

    expect(COMMUNICATION_FIELDS).toHaveLength(26);
    expect(COMMUNICATION_FIELDS.map((field) => field.questionNumber).slice().sort((a, b) => a - b)).toEqual(
      Array.from({ length: 26 }, (_, index) => 80 + index),
    );

    for (const pattern of [/públicos/i, /mensagem/i, /dúvidas/i, /números/i, /peças/i]) {
      const group = COMMUNICATION_GROUPS.find((item) => pattern.test(item.title));
      expect(group).toBeDefined();
      expect(screen.getByRole("heading", { name: pattern })).toBeTruthy();
    }

    const requiredNumbers = COMMUNICATION_GROUPS.filter((group) => group.required)
      .flatMap((group) => group.questionNumbers)
      .slice()
      .sort((a, b) => a - b);
    expect(requiredNumbers).toEqual(Array.from({ length: 20 }, (_, index) => 80 + index));

    const optionalRegion = screen.getByRole("region", {
      name: /jornada do site do programa proposto/i,
    });
    const optionalBoxes = within(optionalRegion).getAllByRole("textbox");
    expect(optionalBoxes).toHaveLength(6);
    for (const box of optionalBoxes) {
      expect(box).not.toBeRequired();
    }

    const boxes = screen.getAllByRole("textbox");
    expect(boxes).toHaveLength(26);
    const requiredBoxes = boxes.filter((box) => (box as HTMLTextAreaElement).required);
    expect(requiredBoxes).toHaveLength(20);

    const wrappers = Array.from(document.querySelectorAll("[data-communication-question]"));
    expect(wrappers).toHaveLength(26);
    expect(
      wrappers.map((item) => Number(item.getAttribute("data-communication-question"))).sort((a, b) => a - b),
    ).toEqual(Array.from({ length: 26 }, (_, index) => 80 + index));
  });

  it("explica por que cada resposta será usada e mostra o enunciado oficial", () => {
    renderWithMui(<CommunicationStep {...makeStaticProps()} />);

    for (const spec of COMMUNICATION_FIELDS) {
      expect(spec.whyUsed.trim().length).toBeGreaterThan(10);
      const input = questionInput(spec.questionNumber);
      const describedBy = input.getAttribute("aria-describedby")?.split(/\s+/) ?? [];
      expect(describedBy).toContain(`communication-${spec.field}-why`);
      expect(document.getElementById(`communication-${spec.field}-why`)).toHaveTextContent(
        spec.whyUsed,
      );
    }

    expect(screen.getByText(/O que cada grupo já sabe sobre o assunto e o que ainda precisa saber/i)).toBeTruthy();
  });

  it("não coleta 993–999 nem campos de contato ou protocolo", () => {
    renderWithMui(<CommunicationStep {...makeStaticProps()} />);

    for (let question = 993; question <= 999; question += 1) {
      expect(document.querySelector(`[name="q${question}"]`)).toBeNull();
      expect(document.getElementById(`communication-q${question}`)).toBeNull();
    }
    expect(screen.queryByText(/\b99[3-9]\b/)).toBeNull();
    expect(screen.getAllByRole("textbox")).toHaveLength(26);
  });

  it("escreve communication.q80 a q105 com ações setCommunication sem apagar os demais campos", () => {
    const dispatch = vi.fn();
    const draft = createKitReadyDraft();
    renderWithMui(<CommunicationStep {...makeStaticProps({ draft, dispatch })} />);

    fireEvent.change(document.getElementById("communication-q80")!, {
      target: { value: "Moradores do bairro e professores" },
    });
    fireEvent.change(document.getElementById("communication-q105")!, {
      target: { value: "Página pública com programação e doações" },
    });

    expect(dispatch).toHaveBeenCalledWith({
      type: "setCommunication",
      field: "q80",
      value: "Moradores do bairro e professores",
    });
    expect(dispatch).toHaveBeenCalledWith({
      type: "setCommunication",
      field: "q105",
      value: "Página pública com programação e doações",
    });

    for (const spec of COMMUNICATION_FIELDS) {
      const value = `Valor editado ${spec.questionNumber}`;
      fireEvent.change(document.getElementById(`communication-${spec.field}`)!, {
        target: { value },
      });
      expect(dispatch).toHaveBeenLastCalledWith({
        type: "setCommunication",
        field: spec.field,
        value,
      });
    }
    expect(dispatch).toHaveBeenCalledTimes(COMMUNICATION_FIELDS.length + 2);
  });

  it("mantém valores no reducer e preserva respostas ao editar apenas um campo", async () => {
    const draft = createKitReadyDraft({
      communication: { ...createKitReadyDraft().communication, q100: "Inscrição em três passos." },
    });
    const { stateRef } = renderCommunicationStep(draft);

    const q80 = document.getElementById("communication-q80") as HTMLTextAreaElement;
    await user.clear(q80);
    await user.type(q80, "Famílias do Jardim Novo e comerciantes da praça");

    const q100 = document.getElementById("communication-q100") as HTMLTextAreaElement;
    await user.type(q100, ", incluindo página de doações");

    expect(stateRef.current.draft.communication.q80).toBe(
      "Famílias do Jardim Novo e comerciantes da praça",
    );
    expect(stateRef.current.draft.communication.q100).toBe(
      "Inscrição em três passos., incluindo página de doações",
    );
    expect(stateRef.current.draft.communication.q81).toBe(draft.communication.q81);
    expect(stateRef.current.draft.concept).toEqual(draft.concept);
  });

  it("bloqueia avanço com q99 vazio, foca a pendência e libera quando preenchida sem exigir opcionais", async () => {
    const onContinueSpy = vi.fn();
    const draft = createKitReadyDraft({
      communication: { ...createKitReadyDraft().communication, q99: "   " },
    });
    const { stateRef } = renderCommunicationStep(draft, { onContinueSpy });

    await user.click(screen.getByRole("button", { name: /salvar e continuar/i }));

    expect(onContinueSpy).toHaveBeenCalledTimes(1);
    expect(stateRef.current.currentStep).toBe("communication");
    expect(screen.getByRole("alert")).toHaveTextContent(/revise|pendente/i);

    const q99 = document.getElementById("communication-q99") as HTMLTextAreaElement;
    expect(q99).toHaveAttribute("aria-invalid", "true");
    expect(q99).toHaveFocus();
    const describedBy = q99.getAttribute("aria-describedby")?.split(/\s+/) ?? [];
    expect(describedBy).toContain("communication-q99-error");
    expect(document.getElementById("communication-q99-error")).toHaveTextContent(/99|cartaz|folheto|responda/i);

    const q80 = document.getElementById("communication-q80") as HTMLTextAreaElement;
    expect(q80).not.toHaveAttribute("aria-invalid", "true");
    const q100 = document.getElementById("communication-q100") as HTMLTextAreaElement;
    expect(q100).not.toHaveAttribute("aria-invalid", "true");
    expect(q100).not.toBeRequired();

    await user.clear(q99);
    await user.type(q99, "Cartazes nos postes da praça e folhetos na escola");
    expect(q99).toHaveValue("Cartazes nos postes da praça e folhetos na escola");
    expect(q99).toHaveFocus();
    expect(q99).not.toHaveAttribute("aria-invalid", "true");
    expect(document.getElementById("communication-q99-error")).toBeNull();
    expect(screen.queryByRole("alert")).toBeNull();

    await user.click(screen.getByRole("button", { name: /salvar e continuar/i }));
    expect(onContinueSpy).toHaveBeenCalledTimes(2);
    expect(stateRef.current.currentStep).toBe("review");
    expect(stateRef.current.draft.communication.q99).toBe(
      "Cartazes nos postes da praça e folhetos na escola",
    );
  });

  it("em rascunho vazio exige as 20 respostas, foca a primeira e não rouba foco ao digitar", async () => {
    renderCommunicationStep(createEmptyIdea(FIXED_NOW, FIXED_ID));

    await user.click(screen.getByRole("button", { name: /salvar e continuar/i }));

    expect(document.querySelectorAll('[aria-invalid="true"]')).toHaveLength(20);
    const q80 = document.getElementById("communication-q80") as HTMLTextAreaElement;
    expect(q80).toHaveFocus();

    await user.type(q80, "Moradores e comerciantes locais");
    expect(q80).toHaveValue("Moradores e comerciantes locais");
    expect(q80).toHaveFocus();
    expect(q80).not.toHaveAttribute("aria-invalid", "true");
    expect(document.querySelectorAll('[aria-invalid="true"]')).toHaveLength(19);
    expect(screen.getByRole("alert")).toBeTruthy();
  });

  it("aceita erros externos via props sem exigir dispatch de validação", async () => {
    const onContinue = vi.fn();
    const errors: FieldError[] = [
      { field: "q85", questionNumber: 85, code: "required", message: "Escreva a mensagem principal em uma frase." },
      { field: "q73", questionNumber: 73, code: "required", message: "Erro de outro capítulo." },
    ];
    renderWithMui(<CommunicationStep {...makeStaticProps({ errors, onContinue })} />);

    expect(screen.getByRole("alert")).toHaveTextContent(/1 resposta pendente/i);
    expect(screen.queryByText("Erro de outro capítulo.")).toBeNull();

    const q85 = document.getElementById("communication-q85") as HTMLTextAreaElement;
    expect(q85).toHaveAttribute("aria-invalid", "true");
    expect(screen.getByText("Escreva a mensagem principal em uma frase.")).toBeTruthy();
    expect(q85.getAttribute("aria-describedby")).toContain("communication-q85-error");

    await user.click(screen.getByRole("button", { name: /salvar e continuar/i }));
    expect(onContinue).toHaveBeenCalledTimes(1);
  });

  it("permite voltar preservando respostas ao retomar o capítulo", async () => {
    const onBackSpy = vi.fn();
    const draft = createKitReadyDraft();
    function RoundTrip() {
      const [state, dispatch] = useReducer(
        onboardingReducer,
        communicationState(draft),
      );
      if (state.currentStep !== "communication") {
        return (
          <div>
            <h2>Como pode acontecer</h2>
            <button
              type="button"
              onClick={() => dispatch({ type: "goToStep", step: "communication" })}
            >
              Retomar divulgação
            </button>
          </div>
        );
      }
      return (
        <CommunicationStep
          draft={state.draft}
          dispatch={dispatch}
          errors={state.errors}
          onContinue={() => dispatch({ type: "completeStep" })}
          onBack={() => {
            onBackSpy();
            dispatch({ type: "goToStep", step: "execution" });
          }}
        />
      );
    }

    renderWithMui(<RoundTrip />);
    const q92 = document.getElementById("communication-q92") as HTMLTextAreaElement;
    await user.clear(q92);
    await user.type(q92, "Notícia revisada com título e parágrafo");

    await user.click(screen.getByRole("button", { name: "Voltar" }));
    expect(onBackSpy).toHaveBeenCalledTimes(1);
    expect(screen.queryAllByRole("textbox")).toHaveLength(0);

    await user.click(screen.getByRole("button", { name: "Retomar divulgação" }));
    expect(document.getElementById("communication-q92")).toHaveValue(
      "Notícia revisada com título e parágrafo",
    );
  });

  it("renderiza HTML como texto, mantém alvos de toque de 48px e fonte de 16px", () => {
    const draft = createKitReadyDraft({
      communication: {
        ...createKitReadyDraft().communication,
        q84: "<script>alert(1)</script>Explicação simples",
      },
    });
    const { container } = renderWithMui(<CommunicationStep {...makeStaticProps({ draft })} />);

    expect(screen.getByDisplayValue("<script>alert(1)</script>Explicação simples")).toBeTruthy();
    expect(container.querySelector("script")).toBeNull();

    for (const name of ["Voltar", "Salvar e continuar"]) {
      const button = screen.getByRole("button", { name });
      expect(Number.parseFloat(window.getComputedStyle(button).minHeight)).toBeGreaterThanOrEqual(48);
    }
    for (const box of screen.getAllByRole("textbox")) {
      expect(Number.parseFloat(window.getComputedStyle(box).fontSize)).toBeGreaterThanOrEqual(16);
    }
  });

  it("usa superfície semântica adaptativa em Onde será usada (sem primary-50 fixo) e --cq-link no lead (C1)", () => {
    document.documentElement.dataset.theme = "dark";
    renderWithMui(<CommunicationStep {...makeStaticProps({})} />);

    const whyBlocks = Array.from(document.querySelectorAll<HTMLElement>('[id$="-why"]')).filter((el) =>
      el.textContent?.includes("Onde será usada:"),
    );
    expect(whyBlocks.length).toBeGreaterThanOrEqual(26);
    for (const block of whyBlocks) {
      const backgrounds = backgroundDeclarationsFor(block);
      expect(backgrounds.length, `regra de fundo de #${block.id}`).toBeGreaterThan(0);
      for (const bg of backgrounds) {
        expect(bg).not.toContain("--cq-color-primary-50");
      }
      const lead = block.querySelector("strong");
      expect(lead).not.toBeNull();
      const leadColors: string[] = [];
      for (const sheet of Array.from(document.styleSheets)) {
        let rules: CSSRuleList;
        try {
          rules = sheet.cssRules;
        } catch {
          continue;
        }
        for (const rule of Array.from(rules)) {
          if (!(rule instanceof CSSStyleRule)) continue;
          if (
            rule.selectorText
              .split(",")
              .some((sel) =>
                Array.from(lead!.classList).some((cls) => sel.trim().includes(`.${cls}`)),
              )
          ) {
            const color = rule.style.color;
            if (color) leadColors.push(color);
          }
        }
      }
      expect(leadColors.some((c) => c.includes("--cq-link"))).toBe(true);
    }
    delete document.documentElement.dataset.theme;
  });
});
