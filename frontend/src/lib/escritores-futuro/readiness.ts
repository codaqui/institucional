import model from "../../data/escritores-futuro/anexo-i.generated.json";
import { instrumentRules } from "./instrument-rules";
import type {
  CommunicationData,
  ConceptQuestionNumber,
  IdeaDraftV1,
  MissingField,
  OpenQuestion,
} from "./types";

const CONCEPT_REQUIRED_QUESTIONS: readonly ConceptQuestionNumber[] = [
  72, 73, 74, 75, 76, 77, 78, 79,
];

const anexoIPromptByQuestion = new Map<number, string>(
  Object.values(model.questions)
    .filter((question) => question.inAnexoI)
    .map((question) => [question.number, question.prompt]),
);

function isBlank(value: unknown): boolean {
  return typeof value !== "string" || value.trim().length === 0;
}

function anexoIPrompt(questionNumber: number): string {
  return anexoIPromptByQuestion.get(questionNumber) ?? "";
}

export function getOpenQuestions(draft: IdeaDraftV1): OpenQuestion[] {
  if (!draft.execution.hasWorks) return [];

  const open: OpenQuestion[] = [];
  for (let question = 30; question <= 53; question += 1) {
    if (isBlank(draft.execution.answers?.[String(question)])) {
      open.push({
        questionNumber: question,
        message: `Pergunta ${question} (obra) ainda sem resposta: ${anexoIPrompt(question)}`,
      });
    }
  }
  return open;
}

export function getKitReadiness(draft: IdeaDraftV1): { ready: boolean; missing: MissingField[] } {
  const missing: MissingField[] = [];

  for (const question of CONCEPT_REQUIRED_QUESTIONS) {
    if (question === 75 && draft.location.status === "unknown") continue;
    const value = draft.concept?.[`q${question}`];
    if (isBlank(value)) {
      missing.push({
        kind: "question",
        questionNumber: question,
        message: `Responda à pergunta ${question}: ${anexoIPrompt(question)}`,
      });
    }
  }

  const selectedIds = new Set(draft.execution.selectedInstruments ?? []);
  const selectedRules = instrumentRules.filter((rule) => selectedIds.has(rule.instrumentId));

  if (selectedRules.length === 0) {
    missing.push({
      kind: "instrument-selection",
      message: "Escolha pelo menos um instrumento do Anexo I para a proposta.",
    });
  }

  for (const rule of selectedRules) {
    if (isBlank(draft.execution.answers?.[String(rule.questionNumber)])) {
      missing.push({
        kind: "instrument-answer",
        questionNumber: rule.questionNumber,
        instrumentId: rule.instrumentId,
        message: `Descreva a atividade desejada para o instrumento selecionado (pergunta ${rule.questionNumber}).`,
      });
    }
  }

  for (let question = 80; question <= 99; question += 1) {
    const value = draft.communication?.[`q${question}` as keyof CommunicationData];
    if (isBlank(value)) {
      missing.push({
        kind: "question",
        questionNumber: question,
        message: `Responda à pergunta ${question} da divulgação: ${anexoIPrompt(question)}`,
      });
    }
  }

  return { ready: missing.length === 0, missing };
}
