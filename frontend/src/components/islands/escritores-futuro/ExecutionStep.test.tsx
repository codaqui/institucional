import { useEffect, useReducer } from "react";
import { screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";

import model from "../../../data/escritores-futuro/anexo-i.generated.json";
import {
  createEmptyIdea,
  getInstrumentDefinition,
  getInstrumentHighlights,
  selectKitDocuments,
} from "../../../lib/escritores-futuro/catalog";
import {
  actionTagLabels,
  participantTagLabels,
} from "../../../lib/escritores-futuro/instrument-rules";
import {
  createInitialOnboardingState,
  onboardingReducer,
  type FieldError,
  type OnboardingState,
} from "../../../lib/escritores-futuro/onboarding-state";
import { getKitReadiness, getOpenQuestions } from "../../../lib/escritores-futuro/readiness";
import { buildAnexoIAnswers } from "../../../lib/escritores-futuro/anexo-markdown";
import type {
  ExecutionData,
  IdeaDraftV1,
} from "../../../lib/escritores-futuro/types";
import { createKitReadyDraft } from "../../../test/fixtures/escritores-futuro";
import { renderWithMui } from "../../../test/render-mui";
import ExecutionStep from "./ExecutionStep";
import type { StepProps } from "./OnboardingShell";

const FIXED_NOW = "2026-12-18T12:00:00.000Z";
const FIXED_ID = "3f6b2a90-4c7d-4e1a-9b2c-8d5e0f1a2b3c";

let user: ReturnType<typeof userEvent.setup>;

beforeEach(() => {
  user = userEvent.setup();
});

function buildInitialDraft(executionOverrides: Partial<ExecutionData>, baseDraft?: IdeaDraftV1): IdeaDraftV1 {
  const base = baseDraft ?? createEmptyIdea(FIXED_NOW, FIXED_ID);
  const execution: ExecutionData = {
    ...base.execution,
    ...executionOverrides,
    actionTags: executionOverrides.actionTags
      ? [...executionOverrides.actionTags]
      : [...base.execution.actionTags],
    participantTags: executionOverrides.participantTags
      ? [...executionOverrides.participantTags]
      : [...base.execution.participantTags],
    selectedInstruments: executionOverrides.selectedInstruments
      ? [...executionOverrides.selectedInstruments]
      : [...base.execution.selectedInstruments],
    answers: {
      ...base.execution.answers,
      ...(executionOverrides.answers ?? {}),
    },
  };
  const nextDraft: IdeaDraftV1 = {
    ...base,
    execution,
  };
  return {
    ...nextDraft,
    files: selectKitDocuments(execution),
    openQuestions: getOpenQuestions(nextDraft),
  };
}

function executionState(draft: IdeaDraftV1): OnboardingState {
  return {
    ...createInitialOnboardingState(draft),
    currentStep: "execution",
    visitedSteps: ["welcome", "concept", "location", "execution"],
  };
}

function StatefulExecution({
  initialDraft,
  draftRef,
  onContinueSpy,
  onBackSpy,
}: {
  initialDraft: IdeaDraftV1;
  draftRef: { current: IdeaDraftV1 };
  onContinueSpy?: () => void;
  onBackSpy?: () => void;
}) {
  const [state, dispatch] = useReducer(onboardingReducer, executionState(initialDraft));

  useEffect(() => {
    draftRef.current = state.draft;
  }, [draftRef, state.draft]);

  if (state.currentStep === "location") {
    return (
      <div>
        <h2>Localização</h2>
        <button
          type="button"
          onClick={() => dispatch({ type: "goToStep", step: "execution" })}
        >
          Voltar a instrumentos
        </button>
      </div>
    );
  }

  if (state.currentStep !== "execution") {
    return <h2>Próximo capítulo</h2>;
  }

  return (
    <ExecutionStep
      draft={state.draft}
      dispatch={dispatch}
      errors={state.errors}
      onContinue={() => {
        onContinueSpy?.();
        dispatch({ type: "completeStep" });
      }}
      onBack={() => {
        onBackSpy?.();
        dispatch({ type: "goToStep", step: "location" });
      }}
    />
  );
}

function renderExecutionStep(
  executionOverrides: Partial<ExecutionData> = {},
  options: {
    baseDraft?: IdeaDraftV1;
    onContinueSpy?: () => void;
    onBackSpy?: () => void;
  } = {},
) {
  const initialDraft = buildInitialDraft(executionOverrides, options.baseDraft);
  const draftRef: { current: IdeaDraftV1 } = { current: initialDraft };
  const result = renderWithMui(
    <StatefulExecution
      initialDraft={initialDraft}
      draftRef={draftRef}
      onContinueSpy={options.onContinueSpy}
      onBackSpy={options.onBackSpy}
    />,
  );
  return { ...result, draftRef };
}

function cardFor(instrumentId: string): HTMLElement {
  const element = document.querySelector<HTMLElement>(`[data-instrument-id="${instrumentId}"]`);
  expect(element).not.toBeNull();
  return element as HTMLElement;
}

describe("ExecutionStep", () => {
  it("não renderiza kicker acima do h2 e preserva conteúdo de instrumentos", () => {
    renderExecutionStep({ actionTags: ["cultura"] });
    expect(screen.queryByText("Instrumentos, atividades e obras · ideia em construção")).toBeNull();
    const heading = screen.getByRole("heading", { name: "Como pode acontecer" });
    expect(heading).toBeInTheDocument();
    expect(heading.previousElementSibling).toBeNull();
  });
  it("destaca somente por tags e exige atividade textual no instrumento confirmado", async () => {
    renderExecutionStep({ actionTags: ["cultura"], participantTags: ["osc"] });
    expect(screen.getByText(/termo de colaboração/i)).toHaveTextContent(/pode se aplicar/i);
    await user.click(screen.getByRole("checkbox", { name: /usar termo de colaboração/i }));
    await user.click(screen.getByRole("button", { name: /salvar e continuar/i }));
    expect(screen.getByRole("alert")).toHaveTextContent(/descreva a atividade/i);
  });

  it("mostra obra somente após confirmação e mantém q71 opcional", async () => {
    renderExecutionStep();
    expect(screen.queryByLabelText(/pergunta 30/i)).toBeNull();
    await user.click(screen.getByLabelText(/envolve obra/i));
    expect(screen.getByLabelText(/pergunta 30/i)).toBeTruthy();
    expect(screen.getByLabelText(/pergunta 71/i)).not.toBeRequired();
  });

  it("destaca apenas o mapa curado para as tags e explica o rótulo sem recomendação concluída", () => {
    renderExecutionStep({ actionTags: ["cultura"], participantTags: ["osc"] });
    const expected = getInstrumentHighlights(["cultura"], ["osc"]);
    expect(expected.map((item) => item.instrumentId)).toEqual([
      "q20-execucao-cultural",
      "q21-premiacao-cultural",
      "q22-bolsa-cultural",
      "q24-colaboracao",
    ]);

    expect(screen.getAllByText(/pode se aplicar; confirme com a orientação jurídica/i)).toHaveLength(4);
    expect(screen.queryByText(/recomendado|recomendação concluída/i)).toBeNull();
    expect(document.querySelectorAll("[data-instrument-id]")).toHaveLength(4);

    for (const item of expected) {
      const card = cardFor(item.instrumentId);
      expect(within(card).getByText(item.purpose)).toBeTruthy();
      expect(within(card).getByText(item.participants)).toBeTruthy();
      expect(within(card).getByText(new RegExp(`Pergunta ${item.questionNumber}\\b`))).toBeTruthy();
      expect(within(card).getByText(new RegExp(item.cadernoLabel, "i"))).toBeTruthy();
      expect(within(card).getByRole("checkbox")).not.toBeChecked();
    }
  });

  it("permite explorar todos os 46 instrumentos por ação explícita sem esconder os destacados", async () => {
    renderExecutionStep({ actionTags: ["cultura"], participantTags: ["osc"] });
    expect(document.querySelectorAll("[data-instrument-id]")).toHaveLength(4);

    await user.click(screen.getByRole("button", { name: /todos os 46 instrumentos/i }));
    expect(document.querySelectorAll("[data-instrument-id]")).toHaveLength(46);
    expect(screen.getByRole("checkbox", { name: /usar termo de colaboração/i })).toBeTruthy();

    await user.click(screen.getByRole("button", { name: /mostrar só destaques/i }));
    expect(document.querySelectorAll("[data-instrument-id]")).toHaveLength(4);
  });

  it("não usa palavras-chave de texto livre para destacar instrumentos", async () => {
    renderExecutionStep();
    expect(screen.queryByText(/pode se aplicar/i)).toBeNull();
    expect(screen.queryByRole("checkbox", { name: /usar termo de colaboração/i })).toBeNull();

    await user.type(
      screen.getByLabelText(/pergunta 71/i),
      "Termo de colaboração com organizações da sociedade civil e cultura",
    );

    expect(screen.queryByText(/pode se aplicar/i)).toBeNull();
    expect(screen.queryByRole("checkbox", { name: /usar termo de colaboração/i })).toBeNull();
    expect(document.querySelectorAll("[data-instrument-id]")).toHaveLength(0);
  });

  it("selecionar grava o slug curado, abre a pergunta original e salva atividade em answers pelo número", async () => {
    const onContinueSpy = vi.fn();
    const { draftRef } = renderExecutionStep(
      { actionTags: ["cultura"], participantTags: ["osc"] },
      { onContinueSpy },
    );

    await user.click(screen.getByRole("checkbox", { name: /usar termo de colaboração/i }));

    expect(draftRef.current.execution.selectedInstruments).toEqual(["q24-colaboracao"]);
    const checkbox = screen.getByRole("checkbox", { name: /usar termo de colaboração/i });
    expect(checkbox).toBeChecked();

    const card = cardFor("q24-colaboracao");
    expect(within(card).getByText(/Que atividades de interesse público/)).toHaveTextContent(
      model.questions["24"].prompt,
    );

    const activity = within(card).getByRole("textbox");
    expect(activity).toBeRequired();
    expect(activity).toHaveAccessibleName(/atividade/i);
    const describedBy = activity.getAttribute("aria-describedby")?.split(/\s+/) ?? [];
    expect(describedBy.length).toBeGreaterThan(0);

    const text = "Oficinas gratuitas de leitura nos sábados com associações do bairro";
    await user.type(activity, text);
    expect(draftRef.current.execution.answers["24"]).toBe(text);

    await user.click(screen.getByRole("button", { name: /salvar e continuar/i }));
    expect(onContinueSpy).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole("alert")).toBeNull();
    expect(screen.getByRole("heading", { name: "Próximo capítulo" })).toBeTruthy();
  });

  it("não apaga respostas nem instrumentos confirmados ao mudar tags", async () => {
    const { draftRef } = renderExecutionStep({ actionTags: ["cultura"], participantTags: ["osc"] });

    await user.click(screen.getByRole("checkbox", { name: /usar termo de colaboração/i }));
    const answerText = "Atividade confirmada que deve sobreviver à troca de categorias";
    const activityInput = within(cardFor("q24-colaboracao")).getByRole("textbox");
    await user.click(activityInput);
    await user.paste(answerText);

    const ruleText = "Regra comum preservada";
    const ruleInput = screen.getByLabelText(/pergunta 71/i);
    await user.click(ruleInput);
    await user.paste(ruleText);

    await user.click(screen.getByRole("checkbox", { name: actionTagLabels.cultura }));
    await user.click(screen.getByRole("checkbox", { name: participantTagLabels.osc }));
    await user.click(screen.getByRole("checkbox", { name: participantTagLabels.proprietario }));

    expect(draftRef.current.execution.actionTags).toEqual([]);
    expect(draftRef.current.execution.participantTags).toEqual(["proprietario"]);
    expect(getInstrumentHighlights([], ["proprietario"]).map((item) => item.instrumentId)).not.toContain(
      "q24-colaboracao",
    );

    expect(draftRef.current.execution.selectedInstruments).toEqual(["q24-colaboracao"]);
    expect(draftRef.current.execution.answers["24"]).toBe(answerText);
    expect(draftRef.current.execution.answers["71"]).toBe(ruleText);

    expect(screen.getByRole("checkbox", { name: /usar termo de colaboração/i })).toBeChecked();
    expect(within(cardFor("q24-colaboracao")).getByRole("textbox")).toHaveValue(answerText);
  });

  it("preserva texto digitado ao desmarcar/remarcar instrumento e mantém resposta em branco só enquanto desmarcado (I5)", async () => {
    const onContinueSpy = vi.fn();
    const { draftRef } = renderExecutionStep(
      { actionTags: ["cultura"], participantTags: ["osc"] },
      { onContinueSpy },
    );

    await user.click(screen.getByRole("button", { name: /salvar e continuar/i }));
    expect(screen.getByRole("alert")).toHaveTextContent(/pelo menos um instrumento/i);
    expect(onContinueSpy).toHaveBeenCalledTimes(1);
    expect(screen.getByRole("heading", { name: "Como pode acontecer" })).toBeTruthy();

    await user.click(screen.getByRole("checkbox", { name: /usar termo de colaboração/i }));
    const text = "Mediação de leitura com associações";
    await user.type(within(cardFor("q24-colaboracao")).getByRole("textbox"), text);

    expect(within(cardFor("q20-execucao-cultural")).queryByRole("textbox")).toBeNull();
    expect(draftRef.current.execution.answers["20"]).toBeUndefined();
    expect(draftRef.current.execution.selectedInstruments).toEqual(["q24-colaboracao"]);
    expect(getKitReadiness(draftRef.current).missing.filter((m) => m.kind.startsWith("instrument"))).toHaveLength(0);
    expect(buildAnexoIAnswers(draftRef.current).q24).toBe(text);

    await user.click(screen.getByRole("checkbox", { name: /usar termo de colaboração/i }));
    expect(draftRef.current.execution.selectedInstruments).toEqual([]);
    expect(draftRef.current.execution.answers["24"]).toBe(text);
    expect(buildAnexoIAnswers(draftRef.current).q24).toBe("");
    expect(screen.queryByRole("alert")).toBeNull();

    await user.click(screen.getByRole("button", { name: /salvar e continuar/i }));
    expect(screen.getByRole("alert")).toHaveTextContent(/pelo menos um instrumento/i);

    await user.click(screen.getByRole("checkbox", { name: /usar termo de colaboração/i }));
    expect(draftRef.current.execution.selectedInstruments).toEqual(["q24-colaboracao"]);
    expect(draftRef.current.execution.answers["24"]).toBe(text);
    expect(within(cardFor("q24-colaboracao")).getByRole("textbox")).toHaveValue(text);
    expect(buildAnexoIAnswers(draftRef.current).q24).toBe(text);
  });

  it("mostra caderno de cada escolha e deduplica caderno agrupado compartilhado", async () => {
    const { draftRef } = renderExecutionStep({ actionTags: ["inovacao"], participantTags: ["empresa"] });
    const sharedCaderno = "anexo_III_caderno_documentos_14_a_17.md";
    const definition7 = getInstrumentDefinition("q7-subvencao");
    const definition8 = getInstrumentDefinition("q8-bonus");
    expect(definition7?.caderno).toBe(sharedCaderno);
    expect(definition8?.caderno).toBe(sharedCaderno);

    expect(screen.queryByText(sharedCaderno)).toBeNull();
    expect(within(cardFor("q7-subvencao")).getByText(/Caderno dos Documentos 14 a 17/)).toBeTruthy();
    expect(within(cardFor("q8-bonus")).getByText(/Caderno dos Documentos 14 a 17/)).toBeTruthy();

    await user.click(screen.getByRole("checkbox", { name: /usar subvenção econômica/i }));
    await user.click(screen.getByRole("checkbox", { name: /usar bônus tecnológico/i }));

    expect(draftRef.current.execution.selectedInstruments).toEqual([
      "q7-subvencao",
      "q8-bonus",
    ]);
    expect(screen.getAllByText(sharedCaderno)).toHaveLength(1);
    expect(draftRef.current.files.filter((file) => file.name === sharedCaderno)).toHaveLength(1);
    expect(draftRef.current.files.map((file) => file.name)).toEqual(
      selectKitDocuments(draftRef.current.execution).map((file) => file.name),
    );

    await user.type(within(cardFor("q7-subvencao")).getByRole("textbox"), "Subvenção para P&D");
    await user.type(within(cardFor("q8-bonus")).getByRole("textbox"), "Bônus para validação");
    expect(screen.getAllByText(sharedCaderno)).toHaveLength(1);
  });

  it("mostra caderno individual do instrumento confirmado uma única vez", () => {
    renderExecutionStep({
      selectedInstruments: ["q24-colaboracao"],
      answers: { "24": "Atividade já respondida" },
    });
    expect(screen.getAllByText("anexo_III_caderno_documento_31.md")).toHaveLength(1);
  });

  it("agrupa obras 30–53 em bloco próprio com openQuestions sem tratá-las como instrumentos", async () => {
    const { draftRef } = renderExecutionStep({ actionTags: ["obra"], participantTags: ["empresa"] });
    expect(draftRef.current.execution.selectedInstruments).toEqual([]);
    expect(screen.queryByLabelText(/pergunta 30/i)).toBeNull();
    expect(screen.queryByLabelText(/pergunta 53/i)).toBeNull();

    await user.click(screen.getByLabelText(/envolve obra/i));
    expect(draftRef.current.execution.hasWorks).toBe(true);

    const workInputs = Array.from({ length: 24 }, (_, index) => {
      const question = 30 + index;
      const input = screen.getByLabelText(new RegExp(`pergunta ${question}\\b`, "i"));
      expect(input).not.toBeRequired();
      return input;
    });
    expect(workInputs).toHaveLength(24);

    await user.type(screen.getByLabelText(/pergunta 30/i), "Praça e 2 quadras");

    expect(draftRef.current.execution.answers["30"]).toBe("Praça e 2 quadras");
    expect(draftRef.current.openQuestions.map((item) => item.questionNumber)).toEqual(
      Array.from({ length: 23 }, (_, index) => 31 + index),
    );
    expect(draftRef.current.openQuestions).toHaveLength(23);
    expect(
      getKitReadiness(draftRef.current).missing.filter(
        (item) => item.questionNumber !== undefined && item.questionNumber >= 30 && item.questionNumber <= 53,
      ),
    ).toHaveLength(0);
    expect(draftRef.current.execution.selectedInstruments).toEqual([]);

    await user.type(screen.getByLabelText(/pergunta 71/i), "Audiência pública");

    expect(draftRef.current.execution.answers["71"]).toBe("Audiência pública");
    expect(draftRef.current.execution.selectedInstruments).toEqual([]);

    await user.click(screen.getByLabelText(/envolve obra/i));
    expect(draftRef.current.execution.hasWorks).toBe(false);
    expect(screen.queryByLabelText(/pergunta 30/i)).toBeNull();
    expect(draftRef.current.openQuestions).toEqual([]);

    await user.click(screen.getByLabelText(/envolve obra/i));
    expect(screen.getByLabelText(/pergunta 30/i)).toHaveValue("Praça e 2 quadras");
  });

  it("permite continuar com instrumento respondido mantendo 71 e obras em branco", async () => {
    const onContinueSpy = vi.fn();
    renderExecutionStep(
      {},
      { baseDraft: createKitReadyDraft(), onContinueSpy },
    );

    expect(screen.getByLabelText(/pergunta 71/i)).not.toBeRequired();
    expect(screen.queryByLabelText(/pergunta 30/i)).toBeNull();
    expect(screen.queryByRole("alert")).toBeNull();

    await user.click(screen.getByRole("button", { name: /salvar e continuar/i }));
    expect(onContinueSpy).toHaveBeenCalledTimes(1);
    expect(screen.getByRole("heading", { name: "Próximo capítulo" })).toBeTruthy();
  });

  it("foca o primeiro campo com erro e limpa o erro ao editar sem perder foco", async () => {
    renderExecutionStep({ actionTags: ["cultura"], participantTags: ["osc"] });
    await user.click(screen.getByRole("checkbox", { name: /usar termo de colaboração/i }));
    await user.click(screen.getByRole("button", { name: /salvar e continuar/i }));
    await screen.findByRole("alert");

    const activity = screen.getByLabelText(/atividade.*pergunta 24/i);
    expect(activity).toHaveAttribute("aria-invalid", "true");
    expect(activity).toHaveFocus();
    const errorId = "execution-answer-24-error";
    expect(activity.getAttribute("aria-describedby")?.split(/\s+/)).toContain(errorId);
    expect(document.getElementById(errorId)).toHaveTextContent(/descreva a atividade/i);
    expect(screen.getAllByRole("alert")).toHaveLength(1);

    await user.type(activity, "Leitura mediada em praças públicas");
    expect(activity).toHaveValue("Leitura mediada em praças públicas");
    expect(activity).toHaveFocus();
    expect(activity).not.toHaveAttribute("aria-invalid", "true");
    expect(document.getElementById(errorId)).toBeNull();
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("aceita errors externos por props e funciona com dispatch estático sem apagar digitação", async () => {
    const dispatch = vi.fn();
    const onContinue = vi.fn();
    const draft = buildInitialDraft({
      selectedInstruments: ["q24-colaboracao"],
      answers: { "24": "" },
    });
    const errors: FieldError[] = [
      {
        field: "24",
        code: "instrument-answer",
        questionNumber: 24,
        instrumentId: "q24-colaboracao",
        message: "Descreva a atividade desejada para a pergunta 24.",
      },
    ];
    const props: StepProps = { draft, dispatch, errors, onContinue, onBack: vi.fn() };
    const { rerender } = renderWithMui(<ExecutionStep {...props} />);

    expect(screen.getByRole("alert")).toHaveTextContent(/descreva a atividade/i);
    const activity = screen.getByLabelText(/atividade.*pergunta 24/i);
    expect(activity).toHaveAttribute("aria-invalid", "true");

    await user.type(activity, "Atividade digitada");
    expect(activity).toHaveValue("Atividade digitada");
    expect(dispatch).toHaveBeenCalledWith({
      type: "setExecution",
      value: { answers: { "24": "A" } },
    });
    expect(screen.getByRole("alert")).toHaveTextContent(/descreva a atividade/i);

    await user.click(screen.getByRole("button", { name: /salvar e continuar/i }));
    expect(onContinue).toHaveBeenCalledTimes(1);

    rerender(
      <ExecutionStep
        {...props}
        draft={{ ...draft, execution: { ...draft.execution, answers: { "24": "Atividade digitada" } } }}
        errors={[]}
      />,
    );
    expect(screen.queryByRole("alert")).toBeNull();
    expect(screen.getByLabelText(/atividade.*pergunta 24/i)).not.toHaveAttribute("aria-invalid", "true");
  });

  it("renderiza respostas com HTML como texto puro", () => {
    const htmlPayload = "<b>atividade-nao-interpretada</b>";
    const draft = createKitReadyDraft({
      execution: {
        ...createKitReadyDraft().execution,
        answers: { "24": htmlPayload, "71": htmlPayload },
      },
    });
    const { container } = renderWithMui(
      <ExecutionStep
        draft={draft}
        dispatch={vi.fn()}
        errors={[]}
        onContinue={vi.fn()}
        onBack={vi.fn()}
      />,
    );

    expect(screen.getByLabelText(/atividade.*pergunta 24/i)).toHaveValue(htmlPayload);
    expect(screen.getByLabelText(/pergunta 71/i)).toHaveValue(htmlPayload);
    expect(container.querySelector("b")).toBeNull();
  });

  it("usa fieldsets com legend, títulos hierárquicos, alvos de 48px e fonte 16px sem estimativa de tempo", async () => {
    renderExecutionStep({ actionTags: ["cultura"], participantTags: ["osc"] });

    const tagCheckbox = screen.getByRole("checkbox", { name: actionTagLabels.cultura });
    const actionFieldset = tagCheckbox.closest("fieldset");
    expect(actionFieldset).not.toBeNull();
    expect(actionFieldset?.querySelector("legend")).not.toBeNull();
    expect(
      screen.getByRole("checkbox", { name: participantTagLabels.osc }).closest("fieldset")?.querySelector("legend"),
    ).not.toBeNull();

    expect(screen.getByLabelText(/envolve obra/i).closest("fieldset")).not.toBeNull();
    expect(screen.getByLabelText(/pergunta 71/i).closest("fieldset")).not.toBeNull();

    expect(screen.getByRole("heading", { level: 2, name: "Como pode acontecer" })).toBeTruthy();
    expect(within(cardFor("q24-colaboracao")).getByRole("heading", { level: 4 })).toBeTruthy();

    for (const name of ["Voltar", "Salvar e continuar"]) {
      const button = screen.getByRole("button", { name });
      expect(Number.parseFloat(window.getComputedStyle(button).minHeight)).toBeGreaterThanOrEqual(48);
    }
    for (const checkbox of screen.getAllByRole("checkbox")) {
      const controlRoot = checkbox.parentElement as HTMLElement;
      expect(Number.parseFloat(window.getComputedStyle(controlRoot).minHeight)).toBeGreaterThanOrEqual(48);
    }

    await user.click(screen.getByRole("checkbox", { name: /usar termo de colaboração/i }));
    for (const box of screen.getAllByRole("textbox")) {
      expect(Number.parseFloat(window.getComputedStyle(box).fontSize)).toBeGreaterThanOrEqual(16);
    }

    expect(screen.queryByText(/\d+\s*(min|minutos|hora|horas)\b/i)).toBeNull();
  });

  it("mantém respostas e seleção ao voltar e retornar ao capítulo", async () => {
    const onBackSpy = vi.fn();
    renderExecutionStep({ actionTags: ["cultura"], participantTags: ["osc"] }, { onBackSpy });

    await user.click(screen.getByRole("checkbox", { name: /usar termo de colaboração/i }));
    const text = "Atividade guardada ao navegar entre capítulos";
    await user.type(within(cardFor("q24-colaboracao")).getByRole("textbox"), text);

    await user.click(screen.getByRole("button", { name: "Voltar" }));
    expect(onBackSpy).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole("checkbox", { name: /usar termo de colaboração/i })).toBeNull();

    await user.click(screen.getByRole("button", { name: "Voltar a instrumentos" }));
    expect(screen.getByRole("checkbox", { name: /usar termo de colaboração/i })).toBeChecked();
    expect(within(cardFor("q24-colaboracao")).getByRole("textbox")).toHaveValue(text);
  });
});
