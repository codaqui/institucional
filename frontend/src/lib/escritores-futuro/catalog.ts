import model from "../../data/escritores-futuro/anexo-i.generated.json";
import { instrumentRules } from "./instrument-rules";
import { IDEA_SCHEMA_VERSION } from "./types";
import type {
  ActionTag,
  ExecutionData,
  IdeaDraftV1,
  InstrumentDefinition,
  InstrumentRule,
  KitDocumentRef,
  ParticipantTag,
} from "./types";

export { IDEA_SCHEMA_VERSION } from "./types";
export { instrumentRules } from "./instrument-rules";

type GeneratedInstrument = (typeof model.instruments)[number];
type GeneratedDocument = (typeof model.documents)[number];

const generatedInstrumentByQuestion = new Map<number, GeneratedInstrument>(
  model.instruments.map((instrument) => [instrument.questionNumber, instrument]),
);

function toInstrumentDefinition(rule: InstrumentRule): InstrumentDefinition | null {
  const generated = generatedInstrumentByQuestion.get(rule.questionNumber);
  if (!generated) return null;

  return {
    instrumentId: rule.instrumentId,
    questionNumber: rule.questionNumber,
    title: generated.title,
    prompt: generated.prompt,
    purpose: generated.purpose,
    participants: generated.participants,
    caderno: generated.caderno,
    cadernoLabel: generated.cadernoLabel,
    documentNumber: generated.documentNumber,
    anexoIIRef: generated.anexoIIRef,
    actionTags: [...rule.actionTags],
    participantTags: [...rule.participantTags],
  };
}

export const instrumentCatalog: InstrumentDefinition[] = instrumentRules.flatMap((rule) => {
  const definition = toInstrumentDefinition(rule);
  return definition ? [definition] : [];
});

export function getInstrumentDefinition(instrumentId: string): InstrumentDefinition | undefined {
  const rule = instrumentRules.find((item) => item.instrumentId === instrumentId);
  if (!rule) return undefined;
  return toInstrumentDefinition(rule) ?? undefined;
}

export function getInstrumentHighlights(
  actionTags: ActionTag[],
  participantTags: ParticipantTag[],
): InstrumentDefinition[] {
  if (actionTags.length === 0 && participantTags.length === 0) return [];

  return instrumentRules.flatMap((rule) => {
    const matchesAction =
      actionTags.length === 0 || rule.actionTags.some((tag) => actionTags.includes(tag));
    const matchesParticipant =
      participantTags.length === 0 || rule.participantTags.some((tag) => participantTags.includes(tag));

    if (!matchesAction || !matchesParticipant) return [];
    const definition = toInstrumentDefinition(rule);
    return definition ? [definition] : [];
  });
}

function toKitDocumentRef(document: GeneratedDocument): KitDocumentRef {
  return {
    name: document.name,
    publicPath: document.publicPath,
    sourceSha256: document.sourceSha256,
    sha256: document.sha256,
    kind: document.kind as KitDocumentRef["kind"],
    required: document.required,
  };
}

export function selectKitDocuments(execution: ExecutionData): KitDocumentRef[] {
  const selectedIds = new Set(execution.selectedInstruments);
  const selectedCadernos = new Set<string>();

  for (const rule of instrumentRules) {
    if (!selectedIds.has(rule.instrumentId)) continue;
    const caderno = generatedInstrumentByQuestion.get(rule.questionNumber)?.caderno;
    if (caderno) selectedCadernos.add(caderno);
  }

  return model.documents
    .filter(
      (document) =>
        document.kind === "anexo-ii" || document.required || selectedCadernos.has(document.name),
    )
    .map(toKitDocumentRef);
}

export function createEmptyIdea(now: string, id: string): IdeaDraftV1 {
  const execution: ExecutionData = {
    actionTags: [],
    participantTags: [],
    hasWorks: false,
    answers: {},
    selectedInstruments: [],
    justification: "",
  };

  return {
    schemaVersion: IDEA_SCHEMA_VERSION,
    proposalId: id,
    createdAt: now,
    updatedAt: now,
    sourceVersion: model.sourceVersion,
    concept: {
      q72: "",
      q73: "",
      q74: "",
      q75: "",
      q76: "",
      q77: "",
      q78: "",
      q79: "",
    },
    location: {
      status: "known",
      text: "",
      address: "",
      neighborhood: "",
      reference: "",
      point: null,
      registration: "",
      propertyId: null,
      geometry: null,
      source: null,
      sourceUpdatedAt: null,
    },
    execution,
    communication: {
      q80: "",
      q81: "",
      q82: "",
      q83: "",
      q84: "",
      q85: "",
      q86: "",
      q87: "",
      q88: "",
      q89: "",
      q90: "",
      q91: "",
      q92: "",
      q93: "",
      q94: "",
      q95: "",
      q96: "",
      q97: "",
      q98: "",
      q99: "",
      q100: "",
      q101: "",
      q102: "",
      q103: "",
      q104: "",
      q105: "",
    },
    openQuestions: [],
    files: selectKitDocuments(execution),
  };
}
