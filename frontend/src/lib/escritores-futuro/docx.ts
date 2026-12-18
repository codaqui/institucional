import Docxtemplater from "docxtemplater";
import PizZip from "pizzip";

import model from "../../data/escritores-futuro/anexo-i.generated.json";
import { instrumentRules } from "./instrument-rules";
import { composeLocationQ75 } from "./location";
import type { CommunicationData, ConceptData, IdeaDraftV1 } from "./types";

const FIXED_ZIP_DATE = new Date("2000-01-01T00:00:00.000Z");

const INSTRUMENT_QUESTION_NUMBERS: ReadonlySet<number> = new Set(
  model.instruments.map((instrument) => instrument.questionNumber),
);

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

export function createFilledAnexoI(
  template: Uint8Array,
  draft: IdeaDraftV1,
): Uint8Array {
  if (!(template instanceof Uint8Array) || template.byteLength === 0) {
    throw new Error("Modelo do Anexo I inválido ou vazio.");
  }

  let zip: PizZip;
  try {
    zip = new PizZip(template);
  } catch {
    throw new Error("Modelo do Anexo I inválido: arquivo ZIP/DOCX corrompido.");
  }

  if (!zip.file("word/document.xml")) {
    throw new Error("Modelo do Anexo I inválido: word/document.xml ausente.");
  }

  try {
    const doc = new Docxtemplater(zip, {
      delimiters: { start: "[[", end: "]]" },
      linebreaks: true,
      stripInvalidXMLChars: true,
      nullGetter: () => "",
    });
    doc.render(buildAnexoIAnswers(draft));
    zip = doc.getZip();
  } catch {
    throw new Error("Não foi possível preencher o modelo do Anexo I.");
  }

  const entryNames = Object.keys(zip.files);
  for (const name of entryNames) {
    const entry = zip.files[name];
    if (entry.dir) continue;
    zip.file(name, entry.asUint8Array(), {
      date: FIXED_ZIP_DATE,
      createFolders: false,
      compression: "DEFLATE",
    });
  }
  for (const name of entryNames) {
    if (!zip.files[name]?.dir) continue;
    zip.file(name, "", {
      dir: true,
      date: FIXED_ZIP_DATE,
      createFolders: false,
    });
  }

  return zip.generate({
    type: "uint8array",
    compression: "DEFLATE",
    platform: "DOS",
  });
}
