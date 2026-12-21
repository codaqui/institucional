import { useReducer } from "react";
import { screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";

import { createEmptyIdea } from "../../../lib/escritores-futuro/catalog";
import {
  createInitialOnboardingState,
  onboardingReducer,
  type FieldError,
  type OnboardingState,
} from "../../../lib/escritores-futuro/onboarding-state";
import type { IdeaDraftV1 } from "../../../lib/escritores-futuro/types";
import { createKitReadyDraft } from "../../../test/fixtures/escritores-futuro";
import { renderWithMui } from "../../../test/render-mui";
import ConceptStep, {
  CONCEPT_FIELDS,
  CONCEPT_QUESTION_ORDER,
} from "./ConceptStep";
import type { StepProps } from "./OnboardingShell";

function makeStaticProps(overrides: Partial<StepProps> = {}): StepProps {
  return {
    draft: createEmptyIdea("2026-12-18T12:00:00.000Z", "3f6b2a90-4c7d-4e1a-9b2c-8d5e0f1a2b3c"),
    dispatch: vi.fn(),
    errors: [],
    onContinue: vi.fn(),
    onBack: vi.fn(),
    ...overrides,
  };
}

function baseConceptState(draft?: IdeaDraftV1): OnboardingState {
  return {
    ...createInitialOnboardingState(draft),
    currentStep: "concept",
    visitedSteps: ["welcome", "concept"],
  };
}

function StatefulConcept({
  initialDraft,
  onContinueSpy,
  onBackSpy,
}: {
  initialDraft?: IdeaDraftV1;
  onContinueSpy?: () => void;
  onBackSpy?: () => void;
}) {
  const [state, dispatch] = useReducer(onboardingReducer, baseConceptState(initialDraft));
  const props: StepProps = {
    draft: state.draft,
    dispatch,
    errors: state.errors,
    onContinue: () => {
      onContinueSpy?.();
      dispatch({ type: "completeStep" });
    },
    onBack: () => {
      onBackSpy?.();
      dispatch({ type: "goToStep", step: "welcome" });
    },
  };
  return <ConceptStep {...props} />;
}

describe("ConceptStep", () => {
  it("não renderiza kicker acima do heading e mantém título e conteúdo substantivo", () => {
    renderWithMui(<ConceptStep {...makeStaticProps()} />);
    expect(screen.queryByText("Conceituação · ideia em construção")).toBeNull();
    const heading = screen.getByRole("heading", { name: "Conceituação da ideia" });
    expect(heading).toBeInTheDocument();
    expect(heading.previousElementSibling).toBeNull();
  });
  it("pergunta problema antes do nome e anuncia erro sem apagar a resposta", async () => {
    const user = userEvent.setup();
    const onContinue = vi.fn();
    renderWithMui(<StatefulConcept onContinueSpy={onContinue} />);

    expect(screen.getAllByRole("textbox")[0]).toHaveAccessibleName(/problema/i);
    await user.type(screen.getAllByRole("textbox")[0], "Falta de leitura aos sábados");
    expect(screen.queryByRole("alert")).toBeNull();
    await user.click(screen.getByRole("button", { name: /salvar e continuar/i }));
    expect(screen.getAllByRole("textbox")[0]).toHaveValue("Falta de leitura aos sábados");

    expect(onContinue).toHaveBeenCalledTimes(1);
    expect(screen.getByRole("alert")).toHaveTextContent(/revise|pendente|erro/i);

    const problemField = document.getElementById("concept-q73");
    expect(problemField).not.toBeNull();
    expect(problemField).not.toHaveAttribute("aria-invalid", "true");

    const firstInvalid = screen.getByLabelText(/público e prioridade/i);
    expect(firstInvalid).toHaveAttribute("aria-invalid", "true");
    expect(firstInvalid).toHaveFocus();
    const describedBy = firstInvalid.getAttribute("aria-describedby")?.split(/\s+/) ?? [];
    expect(describedBy).toContain("concept-q74-error");
    expect(document.getElementById("concept-q74-error")).toHaveTextContent(/responda|informe|descreva/i);
  });

  it("segue a ordem 73, 74, 76, 77, 78, 79, 72 com labels obrigatórios e sem a pergunta 75", () => {
    const props = makeStaticProps();
    renderWithMui(<ConceptStep {...props} />);

    expect([...CONCEPT_QUESTION_ORDER]).toEqual([73, 74, 76, 77, 78, 79, 72]);
    expect(CONCEPT_FIELDS.map((item) => item.questionNumber)).toEqual([
      ...CONCEPT_QUESTION_ORDER,
    ]);
    for (const item of CONCEPT_FIELDS) {
      expect(item.field).toBe(`q${item.questionNumber}`);
    }

    const boxes = screen.getAllByRole("textbox");
    expect(boxes).toHaveLength(7);
    expect(boxes.map((box) => box.id)).toEqual([
      "concept-q73",
      "concept-q74",
      "concept-q76",
      "concept-q77",
      "concept-q78",
      "concept-q79",
      "concept-q72",
    ]);

    expect(boxes[0]).toHaveAccessibleName(/problema/i);
    expect(boxes[1]).toHaveAccessibleName(/público.*prioridade/i);
    expect(boxes[2]).toHaveAccessibleName(/solução.*passo a passo/i);
    expect(boxes[3]).toHaveAccessibleName(/mudança esperada/i);
    expect(boxes[4]).toHaveAccessibleName(/benefício para a cidade/i);
    expect(boxes[5]).toHaveAccessibleName(/pessoas e organizações que podem ajudar/i);
    expect(boxes[6]).toHaveAccessibleName(/nome da ideia/i);

    expect(screen.getByLabelText(/problema/i)).toBe(boxes[0]);
    for (const box of boxes) {
      expect(box).toBeRequired();
      expect(box).not.toHaveAttribute("aria-invalid", "true");
    }

    expect(document.getElementById("concept-q75")).toBeNull();
    for (const question of CONCEPT_QUESTION_ORDER) {
      expect(screen.getByText(new RegExp(`Pergunta ${question}\\b`))).toBeTruthy();
    }
  });

  it("conecta hints, exemplos e avisos de privacidade via aria-describedby em cada pergunta", () => {
    const draft = createKitReadyDraft();
    const props = makeStaticProps({ draft });
    renderWithMui(<ConceptStep {...props} />);

    const boxes = screen.getAllByRole("textbox");
    expect(boxes).toHaveLength(7);

    for (const box of boxes) {
      const describedBy = box.getAttribute("aria-describedby");
      expect(describedBy).toBeTruthy();
      const ids = (describedBy ?? "").split(/\s+/);
      expect(ids).toContain(`${box.id}-hint`);
      expect(ids).toContain(`${box.id}-example`);
      expect(ids).toContain(`${box.id}-privacy`);
      for (const id of ids) {
        const describedElement = document.getElementById(id);
        expect(describedElement).not.toBeNull();
        expect((describedElement?.textContent ?? "").trim().length).toBeGreaterThan(10);
      }
      expect(document.getElementById(`${box.id}-example`)).toHaveTextContent(/exemplo:/i);
      expect(document.getElementById(`${box.id}-privacy`)).toHaveTextContent(/^privacidade:/i);
    }

    expect(screen.getAllByText("Exemplo:")).toHaveLength(7);
    expect(screen.getAllByText(/^Privacidade:/)).toHaveLength(7);

    const q73 = draft.concept.q73;
    expect(boxes[0]).toHaveValue(q73);
  });

  it("renderiza HTML nas respostas como texto puro, sem interpretar marcação", () => {
    const draft = createKitReadyDraft();
    const htmlPayload = "<b>marca-nao-interpretada</b> & ideia";
    const { container } = renderWithMui(
      <ConceptStep
        {...makeStaticProps({
          draft: { ...draft, concept: { ...draft.concept, q73: htmlPayload } },
        })}
      />,
    );

    expect(screen.getAllByRole("textbox")[0]).toHaveValue(htmlPayload);
    expect(container.querySelector("b")).toBeNull();
  });

  it("foca o primeiro erro no envio e não rouba foco ao digitar ou limpar erros", async () => {
    const user = userEvent.setup();
    renderWithMui(<StatefulConcept />);

    await user.click(screen.getByRole("button", { name: /salvar e continuar/i }));
    expect(screen.getByRole("alert")).toBeTruthy();

    const problemField = document.getElementById("concept-q73") as HTMLTextAreaElement;
    expect(problemField).toHaveFocus();
    expect(problemField).toHaveAttribute("aria-invalid", "true");
    expect(document.querySelectorAll('[aria-invalid="true"]')).toHaveLength(7);

    await user.type(problemField, "Leitura comunitária aos sábados");
    expect(problemField).toHaveValue("Leitura comunitária aos sábados");
    expect(problemField).toHaveFocus();
    expect(problemField).not.toHaveAttribute("aria-invalid", "true");
    expect(document.getElementById("concept-q73-error")).toBeNull();
    expect(problemField.getAttribute("aria-describedby")).not.toContain("concept-q73-error");

    const q74 = document.getElementById("concept-q74") as HTMLTextAreaElement;
    expect(q74).toHaveAttribute("aria-invalid", "true");
    expect(screen.getByRole("alert")).toBeTruthy();
  });

  it("aceita erros externos por props e anuncia sem exigir dispatch interno de validação", async () => {
    const user = userEvent.setup();
    const errors: FieldError[] = [
      { field: "q73", code: "required", message: "Conte qual é o problema principal." },
    ];
    const onContinue = vi.fn();
    renderWithMui(<ConceptStep {...makeStaticProps({ errors, onContinue })} />);

    expect(screen.getByRole("alert")).toBeTruthy();
    const field = screen.getByLabelText(/problema/i);
    expect(field).toHaveAttribute("aria-invalid", "true");
    expect(field.getAttribute("aria-describedby")).toContain("concept-q73-error");
    expect(screen.getByText("Conte qual é o problema principal.")).toBeTruthy();

    await user.type(field, "Falta de livros no bairro");
    await user.click(screen.getByRole("button", { name: /salvar e continuar/i }));
    expect(onContinue).toHaveBeenCalledTimes(1);
    expect(field).toHaveValue("Falta de livros no bairro");
    expect(screen.getByText("Conte qual é o problema principal.")).toBeTruthy();
  });

  it("mantém todas as respostas ao voltar, desmontar e retornar ao capítulo", async () => {
    const user = userEvent.setup();
    const onBackSpy = vi.fn();

    function RoundTripHarness() {
      const [state, dispatch] = useReducer(onboardingReducer, baseConceptState());
      if (state.currentStep !== "concept") {
        return (
          <div>
            <h2>Boas-vindas</h2>
            <button type="button" onClick={() => dispatch({ type: "goToStep", step: "concept" })}>
              Retomar conceituação
            </button>
          </div>
        );
      }
      const props: StepProps = {
        draft: state.draft,
        dispatch,
        errors: state.errors,
        onContinue: () => dispatch({ type: "completeStep" }),
        onBack: () => {
          onBackSpy();
          dispatch({ type: "goToStep", step: "welcome" });
        },
      };
      return <ConceptStep {...props} />;
    }

    renderWithMui(<RoundTripHarness />);
    const boxes = screen.getAllByRole("textbox");
    await user.type(boxes[0], "Problema guardado no rascunho");
    await user.type(boxes[6], "Nome guardado no fim");

    await user.click(screen.getByRole("button", { name: "Voltar" }));
    expect(onBackSpy).toHaveBeenCalledTimes(1);
    expect(screen.queryAllByRole("textbox")).toHaveLength(0);

    await user.click(screen.getByRole("button", { name: "Retomar conceituação" }));
    const restored = screen.getAllByRole("textbox");
    expect(restored[0]).toHaveValue("Problema guardado no rascunho");
    expect(restored[6]).toHaveValue("Nome guardado no fim");
  });

  it("mantém alvos de toque de pelo menos 48px, texto de 16px e nenhuma estimativa de tempo", () => {
    renderWithMui(<ConceptStep {...makeStaticProps()} />);

    for (const name of ["Voltar", "Salvar e continuar"]) {
      const button = screen.getByRole("button", { name });
      expect(Number.parseFloat(window.getComputedStyle(button).minHeight)).toBeGreaterThanOrEqual(48);
    }

    for (const box of screen.getAllByRole("textbox")) {
      expect(Number.parseFloat(window.getComputedStyle(box).fontSize)).toBeGreaterThanOrEqual(16);
    }

    expect(screen.queryByText(/\d+\s*(min|minutos|hora|horas)\b/i)).toBeNull();
  });
});
