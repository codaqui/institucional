import { describe, expect, it } from "vitest";
import { createKitReadyDraft } from "../../test/fixtures/escritores-futuro";
import { createEmptyIdea, selectKitDocuments } from "./catalog";
import { DraftStorageError, saveDraft } from "./draft";
import {
  STEP_ORDER,
  createInitialOnboardingState,
  onboardingReducer,
  type FieldError,
  type OnboardingAction,
  type OnboardingState,
  type StepId,
} from "./onboarding-state";
import { getOpenQuestions } from "./readiness";
import type { LocationData } from "./types";

function failingStorage(): Storage {
  return {
    length: 0,
    clear() {},
    getItem() {
      throw new DOMException("Bloqueado", "SecurityError");
    },
    key() {
      return null;
    },
    removeItem() {
      throw new DOMException("Bloqueado", "SecurityError");
    },
    setItem() {
      throw new DOMException("QuotaExceededError", "QuotaExceededError");
    },
  };
}

function makeState(overrides: Partial<OnboardingState> = {}): OnboardingState {
  return {
    draft: createKitReadyDraft(),
    currentStep: "welcome",
    visitedSteps: ["welcome"],
    errors: [],
    storageWarning: null,
    ...overrides,
  };
}

function fieldNames(errors: FieldError[]): string[] {
  return errors.map((error) => error.field);
}

function errorCodes(errors: FieldError[]): Array<string | undefined> {
  return errors.map((error) => error.code);
}

describe("contratos públicos e estado inicial", () => {
  it("exporta StepId, FieldError, OnboardingAction e OnboardingState compatíveis com o brief", () => {
    const steps: StepId[] = [
      "welcome",
      "concept",
      "location",
      "execution",
      "communication",
      "review",
    ];
    expect([...STEP_ORDER]).toEqual(steps);

    const fieldError: FieldError = { field: "q73", code: "required", message: "Responda" };
    const action: OnboardingAction = { type: "setConcept", field: "q73", value: "Problema" };
    const literalState: OnboardingState = {
      draft: createKitReadyDraft(),
      currentStep: "concept",
      visitedSteps: ["welcome", "concept"],
      errors: [fieldError],
      storageWarning: null,
    };

    expect(onboardingReducer(literalState, action).draft.concept.q73).toBe("Problema");
  });

  it("cria estado inicial em welcome com rascunho vazio e arquivos base", () => {
    const initial = createInitialOnboardingState();
    expect(initial.currentStep).toBe("welcome");
    expect(initial.visitedSteps).toEqual(["welcome"]);
    expect(initial.errors).toEqual([]);
    expect(initial.storageWarning).toBeNull();
    expect(initial.draft.files).toEqual(selectKitDocuments(initial.draft.execution));
    expect(initial.draft.concept.q73).toBe("");
  });
});

describe("atualizações de campos (setConcept, setCommunication, setLocation, setExecution)", () => {
  it("storage indisponível preserva o estado em memória", () => {
    const state = makeState();
    const storageQueFalha = failingStorage();

    const next = onboardingReducer(state, { type: "setConcept", field: "q73", value: "Problema" });
    expect(() => saveDraft(storageQueFalha, next.draft)).toThrow(DraftStorageError);
    expect(next.draft.concept.q73).toBe("Problema");
  });

  it("setConcept atualiza só o campo, é imutável e não cria erros novos a cada tecla", () => {
    const base = createKitReadyDraft();
    const state = makeState({
      draft: base,
      currentStep: "concept",
      visitedSteps: ["welcome", "concept"],
      errors: [
        { field: "q73", code: "required", message: "erro antigo q73" },
        { field: "q74", code: "required", message: "erro q74" },
      ],
    });
    const snapshot = structuredClone(state);

    const next = onboardingReducer(state, { type: "setConcept", field: "q73", value: "Novo problema" });

    expect(next.draft.concept.q73).toBe("Novo problema");
    expect(next.draft.concept.q74).toBe(base.concept.q74);
    expect(next.draft.communication).toBe(base.communication);
    expect(next.draft.updatedAt).not.toBe("");
    expect(Date.parse(next.draft.updatedAt)).not.toBeNaN();
    expect(fieldNames(next.errors)).toEqual(["q74"]);
    expect(state).toEqual(snapshot);
    expect(base.concept.q73).toBe(snapshot.draft.concept.q73);
  });

  it("setCommunication atualiza q80 a q105 sem afetar conceituação", () => {
    const state = makeState({ currentStep: "communication" });
    const baseConcept = state.draft.concept;

    const first = onboardingReducer(state, { type: "setCommunication", field: "q80", value: "Público jovem" });
    const last = onboardingReducer(first, {
      type: "setCommunication",
      field: "q105",
      value: "Rodapé do site",
    });

    expect(last.draft.communication.q80).toBe("Público jovem");
    expect(last.draft.communication.q105).toBe("Rodapé do site");
    expect(last.draft.concept).toBe(baseConcept);
    expect(state.draft.communication.q80).not.toBe("Público jovem");
  });

  it("setLocation faz merge parcial e sincroniza q75 com texto e referência quando local é conhecido", () => {
    const state = makeState({ currentStep: "location" });
    const located = onboardingReducer(state, {
      type: "setLocation",
      value: { text: "Praça do Jardim Novo", reference: "em frente à escola", source: "manual" },
    });

    expect(located.draft.location.text).toBe("Praça do Jardim Novo");
    expect(located.draft.location.reference).toBe("em frente à escola");
    expect(located.draft.location.address).toBe(state.draft.location.address);
    expect(located.draft.concept.q75).toContain("Praça do Jardim Novo");
    expect(located.draft.concept.q75).toContain("em frente à escola");

    const overridden = onboardingReducer(located, {
      type: "setConcept",
      field: "q75",
      value: "Resposta composta editada explicitamente",
    });
    expect(overridden.draft.concept.q75).toBe("Resposta composta editada explicitamente");

    const pointOnly = onboardingReducer(overridden, {
      type: "setLocation",
      value: { point: [-51.94, -23.42] },
    });
    expect(pointOnly.draft.location.point).toEqual([-51.94, -23.42]);
    expect(pointOnly.draft.concept.q75).toBe("Resposta composta editada explicitamente");
  });

  it("setExecution atualiza files por selectKitDocuments e openQuestions por getOpenQuestions", () => {
    const state = makeState({ currentStep: "execution" });
    const selected = onboardingReducer(state, {
      type: "setExecution",
      value: { selectedInstruments: ["q7-subvencao", "q8-bonus"], answers: { "7": "Atividade 7" } },
    });

    const expectedExecution = {
      ...state.draft.execution,
      selectedInstruments: ["q7-subvencao", "q8-bonus"],
      answers: { ...state.draft.execution.answers, "7": "Atividade 7" },
    };
    expect(selected.draft.files).toEqual(selectKitDocuments(expectedExecution));
    expect(selected.draft.files.map((file) => file.name)).toContain(
      "anexo_III_caderno_documentos_14_a_17.docx",
    );
    expect(
      selected.draft.files
        .map((file) => file.name)
        .filter((name) => name === "anexo_III_caderno_documentos_14_a_17.docx"),
    ).toHaveLength(1);
    expect(selected.draft.execution.answers["24"]).toBe(state.draft.execution.answers["24"]);

    const withWorks = onboardingReducer(selected, {
      type: "setExecution",
      value: { hasWorks: true, answers: { "31": "Canteiro coberto" } },
    });
    expect(withWorks.draft.openQuestions).toEqual(getOpenQuestions(withWorks.draft));
    expect(withWorks.draft.openQuestions.map((item) => item.questionNumber)).not.toContain(31);
    expect(withWorks.draft.openQuestions.map((item) => item.questionNumber)).toContain(30);
    expect(withWorks.draft.execution.answers["7"]).toBe("Atividade 7");

    const withoutWorks = onboardingReducer(withWorks, {
      type: "setExecution",
      value: { hasWorks: false },
    });
    expect(withoutWorks.draft.openQuestions).toEqual([]);
    expect(withoutWorks.draft.files).toEqual(selected.draft.files);

    const tagsChanged = onboardingReducer(selected, {
      type: "setExecution",
      value: { actionTags: ["pesquisa"], participantTags: ["estudante"] },
    });
    expect(tagsChanged.draft.execution.answers).toEqual(selected.draft.execution.answers);
  });
});

describe("completeStep: validação por capítulo, códigos estáveis e avanço", () => {
  it("avança de welcome para concept sempre que solicitado", () => {
    const state = makeState({ currentStep: "welcome" });
    const next = onboardingReducer(state, { type: "completeStep" });
    expect(next.currentStep).toBe("concept");
    expect(next.visitedSteps).toEqual(["welcome", "concept"]);
    expect(next.errors).toEqual([]);
  });

  it("avança validando, volta sem perda e impede salto para capítulo não visitado", () => {
    const estadoValido = makeState({
      currentStep: "concept",
      visitedSteps: ["welcome", "concept"],
    });

    const next = onboardingReducer(estadoValido, { type: "completeStep" });
    expect(next.currentStep).toBe("location");
    expect(onboardingReducer(next, { type: "goToStep", step: "review" }).currentStep).toBe("location");

    const back = onboardingReducer(next, { type: "goToStep", step: "concept" });
    expect(back.currentStep).toBe("concept");
    expect(back.draft).toBe(next.draft);
  });

  it("valida concept na ordem visual do capítulo, sem cobrar q75, e mantém códigos estáveis", () => {
    const draft = createEmptyIdea("2026-12-18T12:00:00.000Z", "id-concept-vazio");
    draft.concept.q75 = "";
    const state = makeState({
      draft,
      currentStep: "concept",
      visitedSteps: ["welcome", "concept"],
    });

    const first = onboardingReducer(state, { type: "completeStep" });
    expect(first.currentStep).toBe("concept");
    expect(first.visitedSteps).toEqual(["welcome", "concept"]);
    expect(first.draft).toBe(draft);
    expect(fieldNames(first.errors)).toEqual(["q73", "q74", "q76", "q77", "q78", "q79", "q72"]);
    expect(errorCodes(first.errors)).toEqual([
      "required",
      "required",
      "required",
      "required",
      "required",
      "required",
      "required",
    ]);
    expect(first.errors.every((error) => error.message.length > 0 && error.questionNumber)).toBe(true);

    const second = onboardingReducer(first, { type: "completeStep" });
    expect(second.errors).toEqual(first.errors);

    const partial = onboardingReducer(first, {
      type: "setConcept",
      field: "q73",
      value: "Problema já respondido sem erro",
    });
    const partialNext = onboardingReducer(partial, { type: "completeStep" });
    expect(fieldNames(partialNext.errors)).toEqual(["q74", "q76", "q77", "q78", "q79", "q72"]);
  });

  it("valida location aceitando local desconhecido com q75 vazio e exigindo q75 quando conhecido", () => {
    const knownBlank = createKitReadyDraft({ location: { ...createKitReadyDraft().location, status: "known" } });
    knownBlank.concept.q75 = "";
    const blocked = onboardingReducer(makeState({ draft: knownBlank, currentStep: "location" }), {
      type: "completeStep",
    });
    expect(blocked.currentStep).toBe("location");
    expect(fieldNames(blocked.errors)).toEqual(["q75"]);
    expect(errorCodes(blocked.errors)).toEqual(["required"]);

    const unknownState: LocationData = {
      ...knownBlank.location,
      status: "unknown",
      text: "",
      address: "",
      point: null,
    };
    const unknownDraft = { ...knownBlank, location: unknownState, concept: { ...knownBlank.concept, q75: "" } };
    const allowed = onboardingReducer(makeState({ draft: unknownDraft, currentStep: "location" }), {
      type: "completeStep",
    });
    expect(allowed.currentStep).toBe("execution");
    expect(allowed.visitedSteps).toContain("location");
    expect(allowed.visitedSteps).toContain("execution");
  });

  it("valida execution com códigos estáveis para seleção e atividades, sem exigir obra nem 71", () => {
    const noneSelected = createKitReadyDraft({
      execution: { ...createKitReadyDraft().execution, selectedInstruments: [], answers: {} },
    });
    const noSelectionResult = onboardingReducer(
      makeState({ draft: noneSelected, currentStep: "execution" }),
      { type: "completeStep" },
    );
    expect(noSelectionResult.currentStep).toBe("execution");
    expect(fieldNames(noSelectionResult.errors)).toEqual(["selectedInstruments"]);
    expect(errorCodes(noSelectionResult.errors)).toEqual(["instrument-selection"]);

    const unknownSlugOnly = createKitReadyDraft({
      execution: {
        ...createKitReadyDraft().execution,
        selectedInstruments: ["slug-desconhecido"],
        answers: { "24": "Resposta existente" },
      },
    });
    const unknownSlugResult = onboardingReducer(
      makeState({ draft: unknownSlugOnly, currentStep: "execution" }),
      { type: "completeStep" },
    );
    expect(errorCodes(unknownSlugResult.errors)).toEqual(["instrument-selection"]);

    const twoMissing = createKitReadyDraft({
      execution: {
        ...createKitReadyDraft().execution,
        selectedInstruments: ["q8-bonus", "q7-subvencao"],
        answers: { "24": "Resposta 24 preservada" },
        hasWorks: true,
      },
    });
    const state = makeState({ draft: twoMissing, currentStep: "execution" });
    const first = onboardingReducer(state, { type: "completeStep" });
    const second = onboardingReducer(state, { type: "completeStep" });

    expect(errorCodes(first.errors)).toEqual(["instrument-answer", "instrument-answer"]);
    expect(fieldNames(first.errors)).toEqual(["7", "8"]);
    expect(first.errors.map((error) => error.questionNumber)).toEqual([7, 8]);
    expect(first.errors.map((error) => error.instrumentId)).toEqual(["q7-subvencao", "q8-bonus"]);
    expect(second.errors).toEqual(first.errors);

    const readyDraft = {
      ...twoMissing,
      execution: {
        ...twoMissing.execution,
        answers: { ...twoMissing.execution.answers, "7": "Atividade 7 ok", "8": "Atividade 8 ok", "71": "" },
      },
      openQuestions: [],
    };
    const advanced = onboardingReducer(makeState({ draft: readyDraft, currentStep: "execution" }), {
      type: "completeStep",
    });
    expect(advanced.currentStep).toBe("communication");
    expect(advanced.errors).toEqual([]);
  });

  it("valida communication exigindo 80–99 e mantendo 100–105 opcionais", () => {
    const draft = createKitReadyDraft();
    draft.communication.q80 = "  ";
    draft.communication.q99 = "";
    draft.communication.q100 = "";
    draft.communication.q105 = "";

    const blocked = onboardingReducer(makeState({ draft, currentStep: "communication" }), {
      type: "completeStep",
    });
    expect(blocked.currentStep).toBe("communication");
    expect(fieldNames(blocked.errors)).toEqual(["q80", "q99"]);
    expect(errorCodes(blocked.errors)).toEqual(["required", "required"]);
    expect(draft.communication.q80).toBe("  ");

    draft.communication.q80 = "Grupos de divulgação respondidos";
    draft.communication.q99 = "Cartazes respondidos";
    const ready = onboardingReducer(makeState({ draft, currentStep: "communication" }), {
      type: "completeStep",
    });
    expect(ready.currentStep).toBe("review");
    expect(ready.visitedSteps).toContain("review");
  });
});

describe("goToStep e edição iniciada pela revisão", () => {
  it("permite abrir boas-vindas e capítulos anteriores ou já visitados, e impede saltos novos", () => {
    const state = makeState({
      currentStep: "location",
      visitedSteps: ["welcome", "concept", "location"],
    });

    expect(onboardingReducer(state, { type: "goToStep", step: "welcome" }).currentStep).toBe("welcome");
    expect(onboardingReducer(state, { type: "goToStep", step: "concept" }).currentStep).toBe("concept");
    expect(onboardingReducer(state, { type: "goToStep", step: "execution" }).currentStep).toBe("location");

    const backToConcept = onboardingReducer(state, { type: "goToStep", step: "concept" });
    expect(onboardingReducer(backToConcept, { type: "goToStep", step: "location" }).currentStep).toBe(
      "location",
    );
  });

  it("da revisão abre qualquer capítulo mesmo incompleto e retorna à revisão após completeStep válido", () => {
    const incomplete = createKitReadyDraft();
    incomplete.concept.q73 = "";
    incomplete.communication.q85 = "";
    const reviewState = makeState({
      draft: incomplete,
      currentStep: "review",
      visitedSteps: ["welcome", "concept", "review"],
    });

    const editingConcept = onboardingReducer(reviewState, { type: "goToStep", step: "concept" });
    expect(editingConcept.currentStep).toBe("concept");
    expect(editingConcept.editingFromReview).toBe(true);
    expect(editingConcept.draft).toBe(incomplete);
    expect(editingConcept.errors).toEqual([]);

    const invalidComplete = onboardingReducer(editingConcept, { type: "completeStep" });
    expect(invalidComplete.currentStep).toBe("concept");
    expect(fieldNames(invalidComplete.errors)).toEqual(["q73"]);

    const fixedConcept = onboardingReducer(editingConcept, {
      type: "setConcept",
      field: "q73",
      value: "Problema corrigido a partir da revisão",
    });
    const backToReview = onboardingReducer(fixedConcept, { type: "completeStep" });
    expect(backToReview.currentStep).toBe("review");
    expect(backToReview.editingFromReview).toBe(false);
    expect(backToReview.draft.concept.q73).toBe("Problema corrigido a partir da revisão");
    expect(backToReview.draft.communication.q85).toBe("");

    const jumpDuringReviewEdit = onboardingReducer(editingConcept, {
      type: "goToStep",
      step: "communication",
    });
    expect(jumpDuringReviewEdit.currentStep).toBe("communication");
    expect(jumpDuringReviewEdit.editingFromReview).toBe(true);

    const backViaNav = onboardingReducer(editingConcept, { type: "goToStep", step: "review" });
    expect(backViaNav.currentStep).toBe("review");
    expect(backViaNav.editingFromReview).toBe(false);
  });
});

describe("storageWarning, reset e pureza do reducer", () => {
  it("setStorageWarning registra aviso de falha de storage sem tocar no rascunho em memória", () => {
    const state = makeState({ currentStep: "concept" });
    const warned = onboardingReducer(state, { type: "setStorageWarning", warning: "unavailable" });
    expect(warned.storageWarning).toBe("unavailable");
    expect(warned.draft).toBe(state.draft);
    expect(warned.currentStep).toBe("concept");

    const cleared = onboardingReducer(warned, { type: "setStorageWarning", warning: null });
    expect(cleared.storageWarning).toBeNull();
  });

  it("reset volta a welcome com novo rascunho vazio (ou rascunho importado) e limpa avisos e erros", () => {
    const previous = makeState({
      currentStep: "execution",
      visitedSteps: ["welcome", "concept", "location", "execution"],
      errors: [{ field: "q7", message: "erro" }],
      storageWarning: "invalid",
      editingFromReview: true,
    });
    const snapshot = structuredClone(previous);

    const reset = onboardingReducer(previous, { type: "reset" });
    expect(reset.currentStep).toBe("welcome");
    expect(reset.visitedSteps).toEqual(["welcome"]);
    expect(reset.errors).toEqual([]);
    expect(reset.storageWarning).toBeNull();
    expect(reset.editingFromReview).toBe(false);
    expect(reset.draft.concept.q73).toBe("");
    expect(reset.draft.proposalId).not.toBe(previous.draft.proposalId);
    expect(previous).toEqual(snapshot);

    const imported = createKitReadyDraft();
    const resetWithDraft = onboardingReducer(previous, { type: "reset", draft: imported });
    expect(resetWithDraft.draft).toBe(imported);
    expect(resetWithDraft.currentStep).toBe("welcome");
  });

  it("ações bloqueadas ou sem mudança devolvem referência de estado estável", () => {
    const state = makeState({ currentStep: "concept" });
    expect(onboardingReducer(state, { type: "goToStep", step: "review" })).toBe(state);
    expect(onboardingReducer(state, { type: "goToStep", step: "inexistente" as StepId })).toBe(state);
  });
});
