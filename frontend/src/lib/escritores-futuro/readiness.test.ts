import { describe, expect, it } from "vitest";
import model from "../../data/escritores-futuro/anexo-i.generated.json";
import { createKitReadyDraft } from "../../test/fixtures/escritores-futuro";
import { getKitReadiness, getOpenQuestions } from "./readiness";
import type { IdeaDraftV1 } from "./types";

type ConceptKey = keyof IdeaDraftV1["concept"];
type CommunicationKey = keyof IdeaDraftV1["communication"];

function questionNumbers(draft: IdeaDraftV1): number[] {
  return getKitReadiness(draft).missing
    .map((item) => item.questionNumber)
    .filter((value): value is number => typeof value === "number");
}

describe("getKitReadiness", () => {
  it("considera pronto o rascunho completo sem depender de 71, 100–105 ou obras", () => {
    const draft = createKitReadyDraft();
    expect(getKitReadiness(draft)).toEqual({ ready: true, missing: [] });
  });

  it("bloqueia instrumento sem atividade e campos obrigatórios vazios", () => {
    const draft = createKitReadyDraft();
    draft.execution.selectedInstruments = ["q24-colaboracao"];
    draft.execution.answers["24"] = "";
    expect(getKitReadiness(draft).ready).toBe(false);
    expect(getKitReadiness(draft).missing.map((item) => item.kind)).toContain("instrument-answer");
  });

  it("exige texto não vazio (sem só espaços) para cada instrumento selecionado e aponta sua pergunta", () => {
    const draft = createKitReadyDraft();
    draft.execution.selectedInstruments = ["q24-colaboracao", "q7-subvencao", "q8-bonus"];
    draft.execution.answers["24"] = "Atividade da colaboração descrita.";
    draft.execution.answers["7"] = "   \n  ";
    delete draft.execution.answers["8"];

    const result = getKitReadiness(draft);
    expect(result.ready).toBe(false);
    const answerMissing = result.missing.filter((item) => item.kind === "instrument-answer");
    expect(answerMissing).toHaveLength(2);
    expect(answerMissing.map((item) => item.questionNumber)).toEqual([7, 8]);
    expect(answerMissing.map((item) => item.instrumentId)).toEqual(["q7-subvencao", "q8-bonus"]);
    expect(answerMissing.every((item) => item.message.length > 0)).toBe(true);
  });

  it.each([72, 73, 74, 76, 77, 78, 79])("exige a pergunta de conceituação %i preenchida", (question) => {
    const draft = createKitReadyDraft();
    draft.concept[`q${question}` as ConceptKey] = "  ";
    const result = getKitReadiness(draft);
    expect(result.ready).toBe(false);
    expect(questionNumbers(draft)).toContain(question);
  });

  it("exige 75 quando o local não está marcado como desconhecido", () => {
    const draft = createKitReadyDraft();
    draft.location.status = "known";
    draft.concept.q75 = "";
    expect(getKitReadiness(draft).ready).toBe(false);
    expect(questionNumbers(draft)).toContain(75);
  });

  it("exige q75 preenchido também em unknown, aceitando o texto 'Ainda não sei o local' composto (C2)", () => {
    const withUncertainty = createKitReadyDraft();
    withUncertainty.location = {
      ...withUncertainty.location,
      status: "unknown",
      text: "",
      address: "",
      point: null,
    };
    withUncertainty.concept.q75 = "Ainda não sei o local";
    expect(getKitReadiness(withUncertainty)).toEqual({ ready: true, missing: [] });

    const blankQ75 = {
      ...withUncertainty,
      location: { ...withUncertainty.location, text: "Talvez no centro" },
      concept: { ...withUncertainty.concept, q75: "" },
    };
    expect(getKitReadiness(blankQ75).ready).toBe(false);
    expect(questionNumbers(blankQ75)).toContain(75);
  });

  it("aceita q75 respondido em texto quando local é conhecido", () => {
    const draft = createKitReadyDraft();
    draft.location.status = "known";
    draft.location.text = "";
    draft.concept.q75 = "Nas praças do Jardim Novo, referência marcada no mapa.";
    expect(getKitReadiness(draft).ready).toBe(true);
  });

  it("exige todas as 20 perguntas 80–99 de divulgação, inclusive fronteiras 80 e 99", () => {
    const allBlank = createKitReadyDraft();
    for (let question = 80; question <= 99; question += 1) {
      allBlank.communication[`q${question}` as CommunicationKey] = "";
    }
    const allBlankResult = getKitReadiness(allBlank);
    expect(allBlankResult.ready).toBe(false);
    expect(allBlankResult.missing).toHaveLength(20);

    for (let question = 80; question <= 99; question += 1) {
      const draft = createKitReadyDraft();
      draft.communication[`q${question}` as CommunicationKey] = "   ";
      const result = getKitReadiness(draft);
      expect(result.ready).toBe(false);
      expect(result.missing.map((field) => field.questionNumber)).toContain(question);
    }

    const boundary = createKitReadyDraft();
    boundary.communication.q99 = "";
    expect(getKitReadiness(boundary).missing.map((field) => field.questionNumber)).toContain(99);
    boundary.communication.q99 = "Cartaz respondido";
    expect(getKitReadiness(boundary).ready).toBe(true);
  });

  it("mantém 71, 100–105, obras e instrumentos não selecionados opcionais", () => {
    const draft = createKitReadyDraft();
    draft.execution.answers["71"] = "";
    draft.execution.answers["30"] = "";
    draft.execution.answers["53"] = "";
    draft.execution.answers["7"] = "";
    draft.execution.hasWorks = false;
    for (let question = 100; question <= 105; question += 1) {
      draft.communication[`q${question}` as CommunicationKey] = "";
    }

    expect(getKitReadiness(draft)).toEqual({ ready: true, missing: [] });
  });

  it("bloqueia ausência de instrumento selecionado, inclusive quando só há slugs desconhecidos", () => {
    const emptySelection = createKitReadyDraft();
    emptySelection.execution.selectedInstruments = [];
    const emptyResult = getKitReadiness(emptySelection);
    expect(emptyResult.ready).toBe(false);
    expect(emptyResult.missing.map((item) => item.kind)).toContain("instrument-selection");
    expect(emptyResult.missing.map((item) => item.kind)).not.toContain("instrument-answer");

    const unknownOnly = createKitReadyDraft();
    unknownOnly.execution.selectedInstruments = ["q24-inexistente", "instrumento-livre"];
    unknownOnly.execution.answers["24"] = "Texto sem instrumento válido confirmado.";
    const unknownResult = getKitReadiness(unknownOnly);
    expect(unknownResult.ready).toBe(false);
    expect(unknownResult.missing.map((item) => item.kind)).toContain("instrument-selection");
  });

  it("envia perguntas de obra vazias para openQuestions sem bloquear o kit", () => {
    const draft = createKitReadyDraft();
    draft.execution.hasWorks = true;
    for (let question = 30; question <= 53; question += 1) {
      draft.execution.answers[String(question)] = `Obra detalhada ${question}`;
    }
    draft.execution.answers["30"] = "";
    draft.execution.answers["45"] = "   ";

    const result = getKitReadiness(draft);
    expect(result.ready).toBe(true);
    expect(result.missing).toEqual([]);
    expect(questionNumbers(draft).filter((n) => n >= 30 && n <= 53)).toEqual([]);

    const open = getOpenQuestions(draft);
    expect(open.map((item) => item.questionNumber)).toEqual([30, 45]);
    expect(open.every((item) => item.message.length > 0)).toBe(true);
  });

  it("não gera openQuestions de obra quando a ideia não envolve obra e preenche as respondidas", () => {
    const draft = createKitReadyDraft();
    draft.execution.hasWorks = false;
    expect(getOpenQuestions(draft)).toEqual([]);

    draft.execution.hasWorks = true;
    for (let question = 30; question <= 53; question += 1) {
      draft.execution.answers[String(question)] = `Obra ${question} definida`;
    }
    expect(getOpenQuestions(draft)).toEqual([]);
    expect(getKitReadiness(draft).ready).toBe(true);
  });

  it("é puro (não muta o rascunho) e mantém ready consistente com missing", () => {
    const draft = createKitReadyDraft();
    draft.concept.q73 = "";
    draft.communication.q85 = "";
    draft.execution.selectedInstruments = ["q24-colaboracao"];
    draft.execution.answers["24"] = "";
    const snapshot = structuredClone(draft);

    const result = getKitReadiness(draft);
    expect(draft).toEqual(snapshot);
    expect(result.ready).toBe(result.missing.length === 0);
    expect(result.missing.length).toBe(3);

    const q73Missing = result.missing.find((item) => item.questionNumber === 73);
    const q85Missing = result.missing.find((item) => item.questionNumber === 85);
    expect(q73Missing?.message).toContain(model.questions["73"].prompt);
    expect(q85Missing?.message).toContain(model.questions["85"].prompt);

    draft.concept.q73 = "Problema respondido novamente";
    draft.communication.q85 = "Mensagem principal respondida";
    draft.execution.answers["24"] = "Atividade respondida novamente";
    expect(getKitReadiness(draft)).toEqual({ ready: true, missing: [] });
  });
});

describe("createKitReadyDraft", () => {
  it("retorna instâncias independentes e aplica overrides parciais aninhados", () => {
    const first = createKitReadyDraft();
    first.concept.q73 = "Alterado fora da fixture";
    first.execution.answers["24"] = "";

    const fresh = createKitReadyDraft();
    expect(fresh.concept.q73).not.toBe("Alterado fora da fixture");
    expect(getKitReadiness(fresh).ready).toBe(true);

    const overridden = createKitReadyDraft({
      proposalId: "99999999-8888-4777-8666-555555555555",
      execution: {
        ...fresh.execution,
        selectedInstruments: ["q7-subvencao", "q8-bonus"],
        answers: { "7": "Atividade da subvenção", "8": "Atividade do bônus" },
      },
    });
    expect(overridden.proposalId).toBe("99999999-8888-4777-8666-555555555555");
    expect(overridden.concept.q73).toBe(fresh.concept.q73);
    expect(getKitReadiness(overridden).ready).toBe(true);
    expect(overridden.files.map((file) => file.name)).toContain("anexo_III_caderno_documentos_14_a_17.docx");
  });
});
