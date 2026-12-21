import model from "../../data/escritores-futuro/anexo-i.generated.json";
import { instrumentRules } from "./instrument-rules";
import { composeLocationQ75 } from "./location";
import type { CommunicationData, ConceptData, IdeaDraftV1 } from "./types";

const INSTRUMENT_QUESTION_NUMBERS: ReadonlySet<number> = new Set(
  model.instruments.map((instrument) => instrument.questionNumber),
);

const PLACEHOLDER_LINE = /^\[\[q(\d+)\]\]$/;

function toAnswerText(value: unknown): string {
  return typeof value === "string" ? value.replace(/\r\n?/g, "\n") : "";
}

export function buildAnexoIAnswers(draft: IdeaDraftV1): Record<string, string> {
  const answers: Record<string, string> = {};
  for (let question = 1; question <= 105; question += 1) {
    answers[`q${question}`] = "";
  }

  for (let question = 72; question <= 79; question += 1) {
    answers[`q${question}`] = toAnswerText(
      draft.concept?.[`q${question}` as keyof ConceptData],
    );
  }
  if (draft.location?.status === "unknown" && answers.q75.trim().length === 0) {
    answers.q75 = composeLocationQ75(draft.location);
  }

  for (let question = 80; question <= 105; question += 1) {
    answers[`q${question}`] = toAnswerText(
      draft.communication?.[`q${question}` as keyof CommunicationData],
    );
  }

  const executionAnswers = draft.execution?.answers ?? {};
  answers.q71 = toAnswerText(executionAnswers["71"]);

  if (draft.execution?.hasWorks === true) {
    for (let question = 30; question <= 53; question += 1) {
      answers[`q${question}`] = toAnswerText(executionAnswers[String(question)]);
    }
  }

  const selectedIds = new Set(
    Array.isArray(draft.execution?.selectedInstruments)
      ? draft.execution.selectedInstruments
      : [],
  );
  for (const rule of instrumentRules) {
    if (!selectedIds.has(rule.instrumentId)) continue;
    if (!INSTRUMENT_QUESTION_NUMBERS.has(rule.questionNumber)) continue;
    answers[`q${rule.questionNumber}`] = toAnswerText(
      executionAnswers[String(rule.questionNumber)],
    );
  }

  return answers;
}

// Uma linha da resposta idêntica ao marcador estrutural [[qN]] é escapada
// preservando o texto (o Markdown renderiza "\[\[qN]]" como "[[qN]]"), para o
// conteúdo digitado pelo cidadão não imitar um espaço de resposta não preenchido.
function escapeStructuralPlaceholderLines(answer: string): string {
  return answer
    .split("\n")
    .map((line) =>
      PLACEHOLDER_LINE.test(line.trim()) ? line.replace("[[", String.raw`\[\[`) : line,
    )
    .join("\n");
}

export function createFilledAnexoIMarkdown(
  template: string,
  draft: IdeaDraftV1,
): string {
  if (typeof template !== "string" || template.length === 0) {
    throw new Error("Modelo do Anexo I inválido ou vazio.");
  }

  const answers = buildAnexoIAnswers(draft);
  return template
    .split("\n")
    .map((line) => {
      const match = PLACEHOLDER_LINE.exec(line.trim());
      if (!match) return line;
      const question = Number(match[1]);
      if (question < 1 || question > 105) return line;
      const answer = answers[`q${question}`];
      return escapeStructuralPlaceholderLines(answer ?? "");
    })
    .join("\n");
}
