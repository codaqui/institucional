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
import { getKitReadiness, getOpenQuestions } from "./readiness";
import type { IdeaDraftV1, LocationData } from "./types";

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

  it("setLocation faz merge parcial e nunca escreve concept.q75", () => {
    const base = createKitReadyDraft();
    base.concept.q75 = "Resposta q75 mantida manualmente";
    const state = makeState({ draft: base, currentStep: "location" });
    const located = onboardingReducer(state, {
      type: "setLocation",
      value: { text: "Praça do Jardim Novo", reference: "em frente à escola", source: "manual" },
    });

    expect(located.draft.location.text).toBe("Praça do Jardim Novo");
    expect(located.draft.location.reference).toBe("em frente à escola");
    expect(located.draft.location.address).toBe(base.location.address);
    expect(located.draft.concept).toBe(base.concept);
    expect(located.draft.concept.q75).toBe("Resposta q75 mantida manualmente");

    const composedByTask6 = onboardingReducer(located, {
      type: "setConcept",
      field: "q75",
      value: "Resposta composta explicitamente pela Task 6",
    });
    expect(composedByTask6.draft.concept.q75).toBe("Resposta composta explicitamente pela Task 6");
    expect(composedByTask6.draft.location).toBe(located.draft.location);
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

  it("valida location pelos dados atuais de location, independentemente de concept.q75", () => {
    const knownLocation = createKitReadyDraft();
    knownLocation.concept.q75 = "";
    const advanced = onboardingReducer(makeState({ draft: knownLocation, currentStep: "location" }), {
      type: "completeStep",
    });
    expect(advanced.currentStep).toBe("execution");
    expect(advanced.errors).toEqual([]);
    expect(getKitReadiness(knownLocation).missing.map((item) => item.questionNumber)).toContain(75);

    const unknownState: LocationData = {
      ...knownLocation.location,
      status: "unknown",
      text: "",
      address: "",
      point: null,
    };
    const unknownDraft = { ...knownLocation, location: unknownState };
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

describe("regressão: setLocation sem q75 obsoleto e validação direta de location", () => {
  it("1. limpar todos os campos do local conhecido bloqueia conclusão mesmo com q75 antigo preenchido", () => {
    for (const blankText of ["", "   \n  "]) {
      const draft = createKitReadyDraft();
      const oldQ75 = draft.concept.q75;
      expect(oldQ75.trim().length).toBeGreaterThan(0);
      draft.location = {
        ...draft.location,
        text: blankText,
        address: "",
        neighborhood: "",
        reference: "",
        point: null,
      };

      const state = makeState({
        draft,
        currentStep: "location",
        visitedSteps: ["welcome", "concept", "location"],
      });
      const next = onboardingReducer(state, { type: "completeStep" });

      expect(next.currentStep).toBe("location");
      expect(next.visitedSteps).toEqual(["welcome", "concept", "location"]);
      expect(next.draft).toBe(draft);
      expect(next.draft.concept.q75).toBe(oldQ75);
      expect(fieldNames(next.errors)).toEqual(["location.text"]);
      expect(errorCodes(next.errors)).toEqual(["required"]);
    }

    const clearedViaAction = createKitReadyDraft();
    const clearedState = makeState({ draft: clearedViaAction, currentStep: "location" });
    const edited = onboardingReducer(clearedState, {
      type: "setLocation",
      value: { text: "", address: "", neighborhood: "", reference: "", point: null },
    });
    expect(edited.draft.concept.q75).toBe(clearedViaAction.concept.q75);
    expect(onboardingReducer(edited, { type: "completeStep" }).currentStep).toBe("location");
  });

  it("I3: conclui location com address, bairro, referência ou ponto composto sem exigir text sozinho", () => {
    const variants: Partial<LocationData>[] = [
      { text: "", address: "Rua Paraná, 1200" },
      { text: "", neighborhood: "Jardim Novo" },
      { text: "", reference: "Em frente à escola" },
      { text: "", point: [-51.9386, -23.4253], address: "", neighborhood: "", reference: "" },
    ];
    for (const locationPatch of variants) {
      const draft = createKitReadyDraft({
        location: {
          ...createKitReadyDraft().location,
          ...locationPatch,
        },
        concept: { ...createKitReadyDraft().concept, q75: "" },
      });
      const next = onboardingReducer(makeState({ draft, currentStep: "location" }), {
        type: "completeStep",
      });
      expect(next.currentStep, JSON.stringify(locationPatch)).toBe("execution");
      expect(next.errors).toEqual([]);
    }
  });

  it("I2: status unknown no state limpa point/geometry/registration/propertyId e preserva notas", () => {
    const base = createKitReadyDraft();
    const withMunicipal: IdeaDraftV1 = {
      ...base,
      location: {
        ...base.location,
        registration: "12345",
        propertyId: "imovel-9",
        geometry: { type: "Point", coordinates: [-51.9386, -23.4205] },
        point: [-51.9386, -23.4205],
        source: "municipal",
      },
    };
    const next = onboardingReducer(makeState({ draft: withMunicipal, currentStep: "location" }), {
      type: "setLocation",
      value: { status: "unknown" },
    });
    expect(next.draft.location).toMatchObject({
      status: "unknown",
      text: withMunicipal.location.text,
      address: withMunicipal.location.address,
      neighborhood: withMunicipal.location.neighborhood,
      reference: withMunicipal.location.reference,
      point: null,
      geometry: null,
      registration: "",
      propertyId: null,
    });

    const typedNote = onboardingReducer(next, {
      type: "setLocation",
      value: { reference: "perto de uma praça qualquer" },
    });
    expect(typedNote.draft.location.status).toBe("unknown");
    expect(typedNote.draft.location.reference).toBe("perto de uma praça qualquer");
  });

  it("2. patch de objeto completo mudando só point não sobrescreve concept.q75 manual", () => {
    const draft = createKitReadyDraft();
    const manualQ75 = "Resposta manual composta pelo cidadão, preservada integralmente.";
    draft.concept.q75 = manualQ75;
    const state = makeState({ draft, currentStep: "location" });

    const fullObjectPatch: LocationData = { ...draft.location, point: [-51.95, -23.43] };
    expect(fullObjectPatch.text).not.toBe("");

    const next = onboardingReducer(state, { type: "setLocation", value: fullObjectPatch });
    expect(next.draft.location).toEqual(fullObjectPatch);
    expect(next.draft.location.point).toEqual([-51.95, -23.43]);
    expect(next.draft.concept.q75).toBe(manualQ75);
    expect(next.draft.concept).toBe(draft.concept);

    const partialPoint = onboardingReducer(next, {
      type: "setLocation",
      value: { point: [-51.96, -23.44] },
    });
    expect(partialPoint.draft.location.point).toEqual([-51.96, -23.44]);
    expect(partialPoint.draft.concept.q75).toBe(manualQ75);
  });

  it("3. marcar local como desconhecido limpa erro q75/location existente e permite avançar", () => {
    const base = createKitReadyDraft();
    const draft = {
      ...base,
      location: {
        ...base.location,
        status: "known" as const,
        text: "",
        address: "",
        neighborhood: "",
        reference: "",
        point: null,
      },
    };
    const blocked = onboardingReducer(
      makeState({
        draft,
        currentStep: "location",
        errors: [
          { field: "q75", code: "required", message: "erro antigo q75" },
          { field: "location.text", code: "required", message: "erro location.text" },
        ],
      }),
      { type: "completeStep" },
    );
    expect(blocked.currentStep).toBe("location");
    expect(blocked.errors.length).toBeGreaterThan(0);

    const withSeededErrors: OnboardingState = {
      ...blocked,
      errors: [
        ...blocked.errors,
        { field: "q75", code: "required", message: "erro q75 legado" },
        { field: "selectedInstruments", code: "instrument-selection", message: "erro de outro capítulo" },
      ],
    };

    const markedUnknown = onboardingReducer(withSeededErrors, {
      type: "setLocation",
      value: { status: "unknown" },
    });
    expect(markedUnknown.draft.location.status).toBe("unknown");
    expect(markedUnknown.draft.concept.q75).toBe(draft.concept.q75);
    expect(markedUnknown.errors.map((error) => error.field)).toEqual(["selectedInstruments"]);

    const advanced = onboardingReducer(markedUnknown, { type: "completeStep" });
    expect(advanced.currentStep).toBe("execution");
    expect(advanced.errors).toEqual([]);
    expect(advanced.visitedSteps).toContain("location");

    const correctedText = onboardingReducer(blocked, {
      type: "setLocation",
      value: { text: "Praça central descrita novamente" },
    });
    expect(correctedText.errors).toEqual([]);
    expect(onboardingReducer(correctedText, { type: "completeStep" }).currentStep).toBe("execution");
  });

  it("4. local válido existente e demais dados do rascunho permanecem intactos", () => {
    const draft = createKitReadyDraft();
    const snapshot = structuredClone(draft);
    const state = makeState({ draft, currentStep: "location" });

    const directComplete = onboardingReducer(state, { type: "completeStep" });
    expect(directComplete.currentStep).toBe("execution");
    expect(directComplete.errors).toEqual([]);
    expect(directComplete.draft).toBe(draft);

    const edited = onboardingReducer(state, {
      type: "setLocation",
      value: { neighborhood: "Novo bairro", point: [-51.93, -23.41] },
    });
    expect(edited.draft.location.neighborhood).toBe("Novo bairro");
    expect(edited.draft.location.point).toEqual([-51.93, -23.41]);
    expect(edited.draft.location.text).toBe(draft.location.text);
    expect(edited.draft.concept).toBe(draft.concept);
    expect(edited.draft.execution).toBe(draft.execution);
    expect(edited.draft.communication).toBe(draft.communication);
    expect(edited.draft.files).toBe(draft.files);
    expect(edited.draft.openQuestions).toBe(draft.openQuestions);
    expect(draft).toEqual(snapshot);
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
