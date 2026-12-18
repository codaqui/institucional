import { actionTagOptions, participantTagOptions } from "./instrument-rules";
import { IDEA_SCHEMA_VERSION } from "./types";
import type {
  CommunicationData,
  ConceptData,
  IdeaDraftV1,
  KitDocumentKind,
} from "./types";

export const DRAFT_KEY = "codaqui:escritores-do-futuro:draft:v1";

export const MAX_DRAFT_CHARACTERS = 2_000_000;

export type DraftWarning = "invalid" | "incompatible" | "unavailable" | null;

export interface DraftLoadResult {
  draft: IdeaDraftV1 | null;
  warning: DraftWarning;
}

export type DraftValidationErrorCode =
  | "too-large"
  | "invalid-json"
  | "incompatible-version"
  | "invalid-schema";

export class DraftValidationError extends Error {
  readonly code: DraftValidationErrorCode;

  constructor(message: string, code: DraftValidationErrorCode = "invalid-schema") {
    super(message);
    this.name = "DraftValidationError";
    this.code = code;
  }
}

export class DraftIncompatibleError extends DraftValidationError {
  constructor(message = "Versão do rascunho incompatível com este esquema.") {
    super(message, "incompatible-version");
    this.name = "DraftIncompatibleError";
  }
}

export class DraftStorageError extends Error {
  readonly cause?: unknown;

  constructor(message = "Não foi possível acessar o armazenamento local.", cause?: unknown) {
    super(message);
    this.name = "DraftStorageError";
    this.cause = cause;
  }
}

const CONCEPT_KEYS: readonly (keyof ConceptData)[] = [
  "q72",
  "q73",
  "q74",
  "q75",
  "q76",
  "q77",
  "q78",
  "q79",
];

const COMMUNICATION_KEYS: readonly (keyof CommunicationData)[] = [
  "q80",
  "q81",
  "q82",
  "q83",
  "q84",
  "q85",
  "q86",
  "q87",
  "q88",
  "q89",
  "q90",
  "q91",
  "q92",
  "q93",
  "q94",
  "q95",
  "q96",
  "q97",
  "q98",
  "q99",
  "q100",
  "q101",
  "q102",
  "q103",
  "q104",
  "q105",
];

const ACTION_TAG_VALUES: ReadonlySet<string> = new Set(
  actionTagOptions.map((option) => option.value),
);
const PARTICIPANT_TAG_VALUES: ReadonlySet<string> = new Set(
  participantTagOptions.map((option) => option.value),
);
const KIT_DOCUMENT_KINDS: readonly KitDocumentKind[] = [
  "anexo-i",
  "anexo-ii",
  "regras-comuns",
  "caderno",
];

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isNonEmptyString(value: unknown): value is string {
  return typeof value === "string" && value.trim().length > 0;
}

function isFiniteNumber(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value);
}

function hasStringFields(record: Record<string, unknown>, keys: readonly string[]): boolean {
  return keys.every((key) => typeof record[key] === "string");
}

function isStringArray(value: unknown): value is string[] {
  return Array.isArray(value) && value.every((item) => typeof item === "string");
}

function isTagArray(value: unknown, allowed: ReadonlySet<string>): boolean {
  return isStringArray(value) && value.every((item) => allowed.has(item));
}

function isAnswersMap(value: unknown): value is Record<string, string> {
  return isRecord(value) && Object.values(value).every((item) => typeof item === "string");
}

function isLocationPoint(value: unknown): value is [number, number] {
  return (
    Array.isArray(value) &&
    value.length === 2 &&
    value.every(isFiniteNumber)
  );
}

function isLocationGeometry(value: unknown): boolean {
  if (value === null) return true;
  if (!isRecord(value)) return false;
  const typeOk =
    value.type === "Point" || value.type === "Polygon" || value.type === "MultiPolygon";
  return typeOk && Array.isArray(value.coordinates);
}

function isLocationData(value: unknown): boolean {
  if (!isRecord(value)) return false;
  if (value.status !== "known" && value.status !== "unknown") return false;
  if (
    !hasStringFields(value, ["text", "address", "neighborhood", "reference", "registration"])
  ) {
    return false;
  }
  if (value.point !== null && !isLocationPoint(value.point)) return false;
  if (value.propertyId !== null && typeof value.propertyId !== "string") return false;
  if (!isLocationGeometry(value.geometry)) return false;
  if (
    value.source !== null &&
    value.source !== "manual" &&
    value.source !== "osm" &&
    value.source !== "municipal"
  ) {
    return false;
  }
  return value.sourceUpdatedAt === null || typeof value.sourceUpdatedAt === "string";
}

function isExecutionData(value: unknown): boolean {
  if (!isRecord(value)) return false;
  return (
    isTagArray(value.actionTags, ACTION_TAG_VALUES) &&
    isTagArray(value.participantTags, PARTICIPANT_TAG_VALUES) &&
    typeof value.hasWorks === "boolean" &&
    isAnswersMap(value.answers) &&
    isStringArray(value.selectedInstruments) &&
    (value.justification === undefined || typeof value.justification === "string")
  );
}

function isOpenQuestions(value: unknown): boolean {
  return (
    Array.isArray(value) &&
    value.every(
      (item) =>
        isRecord(item) && Number.isInteger(item.questionNumber) && typeof item.message === "string",
    )
  );
}

function isKitDocuments(value: unknown): boolean {
  return (
    Array.isArray(value) &&
    value.every(
      (item) =>
        isRecord(item) &&
        typeof item.name === "string" &&
        typeof item.publicPath === "string" &&
        typeof item.sourceSha256 === "string" &&
        typeof item.sha256 === "string" &&
        typeof item.kind === "string" &&
        (KIT_DOCUMENT_KINDS as readonly string[]).includes(item.kind) &&
        typeof item.required === "boolean",
    )
  );
}

function isIdeaDraftV1(value: unknown): value is IdeaDraftV1 {
  if (!isRecord(value)) return false;
  return (
    value.schemaVersion === IDEA_SCHEMA_VERSION &&
    isNonEmptyString(value.proposalId) &&
    isNonEmptyString(value.createdAt) &&
    isNonEmptyString(value.updatedAt) &&
    isNonEmptyString(value.sourceVersion) &&
    isRecord(value.concept) &&
    hasStringFields(value.concept, CONCEPT_KEYS) &&
    isLocationData(value.location) &&
    isExecutionData(value.execution) &&
    isRecord(value.communication) &&
    hasStringFields(value.communication, COMMUNICATION_KEYS) &&
    isOpenQuestions(value.openQuestions) &&
    isKitDocuments(value.files)
  );
}

export function parseDraft(input: string): IdeaDraftV1 {
  if (typeof input !== "string") {
    throw new DraftValidationError("Entrada de rascunho inválida.", "invalid-schema");
  }
  if (input.length > MAX_DRAFT_CHARACTERS) {
    throw new DraftValidationError(
      "O arquivo de rascunho excede o limite permitido.",
      "too-large",
    );
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(input);
  } catch {
    throw new DraftValidationError("JSON de rascunho inválido ou incompleto.", "invalid-json");
  }

  if (isRecord(parsed) && typeof parsed.schemaVersion === "string" && parsed.schemaVersion !== IDEA_SCHEMA_VERSION) {
    throw new DraftIncompatibleError();
  }

  if (!isIdeaDraftV1(parsed)) {
    throw new DraftValidationError("Estrutura do rascunho inválida.", "invalid-schema");
  }

  return parsed;
}

export function serializeDraft(draft: IdeaDraftV1): string {
  return JSON.stringify(draft);
}

export function loadDraft(storage: Storage): DraftLoadResult {
  if (!storage || typeof storage.getItem !== "function") {
    return { draft: null, warning: "unavailable" };
  }

  let raw: string | null;
  try {
    raw = storage.getItem(DRAFT_KEY);
  } catch {
    return { draft: null, warning: "unavailable" };
  }

  if (raw === null) {
    return { draft: null, warning: null };
  }

  try {
    return { draft: parseDraft(raw), warning: null };
  } catch (error) {
    if (error instanceof DraftIncompatibleError) {
      return { draft: null, warning: "incompatible" };
    }
    return { draft: null, warning: "invalid" };
  }
}

export function saveDraft(storage: Storage, draft: IdeaDraftV1): void {
  if (!storage || typeof storage.setItem !== "function") {
    throw new DraftStorageError();
  }
  const serialized = serializeDraft(draft);
  try {
    storage.setItem(DRAFT_KEY, serialized);
  } catch (cause) {
    throw new DraftStorageError(undefined, cause);
  }
}

export function clearDraft(storage: Storage): void {
  if (!storage || typeof storage.removeItem !== "function") {
    throw new DraftStorageError();
  }
  try {
    storage.removeItem(DRAFT_KEY);
  } catch (cause) {
    throw new DraftStorageError(undefined, cause);
  }
}
