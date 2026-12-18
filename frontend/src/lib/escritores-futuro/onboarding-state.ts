import { createEmptyIdea, selectKitDocuments } from "./catalog";
import type { DraftWarning } from "./draft";
import { getKitReadiness, getOpenQuestions } from "./readiness";
import { composeLocationQ75, sanitizeLocationForStatus } from "./location";
import { instrumentRules } from "./instrument-rules";
import type {
  CommunicationData,
  ConceptData,
  ExecutionData,
  IdeaDraftV1,
  LocationData,
  MissingField,
} from "./types";

export type StepId =
  | "welcome"
  | "concept"
  | "location"
  | "execution"
  | "communication"
  | "review";

export const STEP_ORDER: readonly StepId[] = [
  "welcome",
  "concept",
  "location",
  "execution",
  "communication",
  "review",
];

export type FieldErrorCode = "required" | "instrument-selection" | "instrument-answer";

export interface FieldError {
  field: string;
  message: string;
  code?: FieldErrorCode;
  questionNumber?: number;
  instrumentId?: string;
}

export interface OnboardingState {
  draft: IdeaDraftV1;
  currentStep: StepId;
  visitedSteps: StepId[];
  errors: FieldError[];
  storageWarning: DraftWarning;
  editingFromReview?: boolean;
}

export type OnboardingAction =
  | { type: "setConcept"; field: keyof ConceptData; value: string }
  | { type: "setLocation"; value: Partial<LocationData> }
  | { type: "setExecution"; value: Partial<ExecutionData> }
  | { type: "setCommunication"; field: keyof CommunicationData; value: string }
  | { type: "completeStep" }
  | { type: "goToStep"; step: StepId; fromReview?: boolean }
  | { type: "reset"; draft?: IdeaDraftV1 }
  | { type: "setStorageWarning"; warning: DraftWarning };

const CONCEPT_STEP_QUESTIONS: readonly number[] = [73, 74, 76, 77, 78, 79, 72];
const COMMUNICATION_REQUIRED_QUESTIONS: readonly number[] = Array.from(
  { length: 20 },
  (_, index) => 80 + index,
);
const LOCATION_TEXT_FIELD = "location.text";
const LOCATION_ERROR_FIELDS: ReadonlySet<string> = new Set([
  "q75",
  "location",
  LOCATION_TEXT_FIELD,
]);

function isStepId(value: unknown): value is StepId {
  return typeof value === "string" && (STEP_ORDER as readonly string[]).includes(value);
}

function createLocalDraftId(): string {
  if (typeof globalThis.crypto?.randomUUID === "function") {
    return globalThis.crypto.randomUUID();
  }
  return "xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx".replace(/[xy]/g, (char) => {
    const random = Math.floor(Math.random() * 16);
    const value = char === "x" ? random : (random & 0x3) | 0x8;
    return value.toString(16);
  });
}

export function createInitialOnboardingState(
  draft?: IdeaDraftV1,
  storageWarning: DraftWarning = null,
): OnboardingState {
  return {
    draft: draft ?? createEmptyIdea(new Date().toISOString(), createLocalDraftId()),
    currentStep: "welcome",
    visitedSteps: ["welcome"],
    errors: [],
    storageWarning,
    editingFromReview: false,
  };
}

function selectedQuestionNumbersForInstruments(selectedIds: ReadonlySet<string>): ReadonlySet<number> {
  const numbers = new Set<number>();
  for (const rule of instrumentRules) {
    if (selectedIds.has(rule.instrumentId)) numbers.add(rule.questionNumber);
  }
  return numbers;
}

function definedPatch<T extends object>(patch: Partial<T>): Partial<T> {
  const result: Partial<T> = {};
  for (const [key, value] of Object.entries(patch)) {
    if (value !== undefined) {
      (result as Record<string, unknown>)[key] = value;
    }
  }
  return result;
}

function markVisited(visited: readonly StepId[], additions: readonly StepId[]): StepId[] {
  const present = new Set<StepId>([...visited, ...additions]);
  return STEP_ORDER.filter((step) => present.has(step));
}

function toQuestionFieldError(item: MissingField): FieldError {
  const questionNumber = item.questionNumber ?? 0;
  return {
    field: `q${questionNumber}`,
    code: "required",
    message: item.message,
    questionNumber,
  };
}

function orderQuestionErrors(missing: MissingField[], questionOrder: readonly number[]): FieldError[] {
  const rank = new Map<number, number>(questionOrder.map((question, index) => [question, index]));
  return missing
    .filter(
      (item): item is MissingField & { questionNumber: number } =>
        item.kind === "question" &&
        typeof item.questionNumber === "number" &&
        rank.has(item.questionNumber),
    )
    .sort((a, b) => (rank.get(a.questionNumber) ?? 0) - (rank.get(b.questionNumber) ?? 0))
    .map(toQuestionFieldError);
}

function toInstrumentFieldError(item: MissingField): FieldError {
  if (item.kind === "instrument-selection") {
    return {
      field: "selectedInstruments",
      code: "instrument-selection",
      message: item.message,
    };
  }
  return {
    field: String(item.questionNumber ?? ""),
    code: "instrument-answer",
    message: item.message,
    ...(item.questionNumber !== undefined ? { questionNumber: item.questionNumber } : {}),
    ...(item.instrumentId !== undefined ? { instrumentId: item.instrumentId } : {}),
  };
}

function validateLocationStep(location: LocationData): FieldError[] {
  if (location.status === "unknown" || composeLocationQ75(location).trim().length > 0) return [];
  return [
    {
      field: LOCATION_TEXT_FIELD,
      code: "required",
      message:
        "Descreva o local, informe endereço, bairro, referência ou um ponto no mapa, ou marque que ainda não sabe o local.",
    },
  ];
}

function validateStep(draft: IdeaDraftV1, step: StepId): FieldError[] {
  switch (step) {
    case "concept":
      return orderQuestionErrors(getKitReadiness(draft).missing, CONCEPT_STEP_QUESTIONS);
    case "location":
      return validateLocationStep(draft.location);
    case "execution":
      return getKitReadiness(draft)
        .missing.filter(
          (item) => item.kind === "instrument-selection" || item.kind === "instrument-answer",
        )
        .map(toInstrumentFieldError);
    case "communication":
      return orderQuestionErrors(getKitReadiness(draft).missing, COMMUNICATION_REQUIRED_QUESTIONS);
    case "welcome":
    case "review":
      return [];
  }
}

function completeCurrentStep(state: OnboardingState): OnboardingState {
  const errors = validateStep(state.draft, state.currentStep);
  if (errors.length > 0) {
    return { ...state, errors };
  }

  if (state.currentStep === "review") {
    return {
      ...state,
      visitedSteps: markVisited(state.visitedSteps, ["review"]),
      errors: [],
      editingFromReview: false,
    };
  }

  if (state.editingFromReview) {
    return {
      ...state,
      currentStep: "review",
      visitedSteps: markVisited(state.visitedSteps, [state.currentStep, "review"]),
      errors: [],
      editingFromReview: false,
    };
  }

  const nextStep = STEP_ORDER[STEP_ORDER.indexOf(state.currentStep) + 1] ?? "review";
  return {
    ...state,
    currentStep: nextStep,
    visitedSteps: markVisited(state.visitedSteps, [state.currentStep, nextStep]),
    errors: [],
    editingFromReview: false,
  };
}

function goToStep(state: OnboardingState, action: Extract<OnboardingAction, { type: "goToStep" }>): OnboardingState {
  if (!isStepId(action.step) || action.step === state.currentStep) return state;

  const fromReview =
    action.fromReview === true ||
    state.currentStep === "review" ||
    state.editingFromReview === true;

  const allowed =
    fromReview ||
    action.step === "welcome" ||
    state.visitedSteps.includes(action.step) ||
    STEP_ORDER.indexOf(action.step) < STEP_ORDER.indexOf(state.currentStep);

  if (!allowed) return state;

  const editingFromReview =
    fromReview && action.step !== "review" && action.step !== "welcome";

  return {
    ...state,
    currentStep: action.step,
    visitedSteps: markVisited(state.visitedSteps, [action.step]),
    errors: [],
    editingFromReview,
  };
}

export function onboardingReducer(
  state: OnboardingState,
  action: OnboardingAction,
): OnboardingState {
  switch (action.type) {
    case "setConcept": {
      const draft: IdeaDraftV1 = {
        ...state.draft,
        concept: { ...state.draft.concept, [action.field]: action.value },
        updatedAt: new Date().toISOString(),
      };
      return {
        ...state,
        draft,
        errors: state.errors.filter((error) => error.field !== action.field),
      };
    }

    case "setCommunication": {
      const draft: IdeaDraftV1 = {
        ...state.draft,
        communication: { ...state.draft.communication, [action.field]: action.value },
        updatedAt: new Date().toISOString(),
      };
      return {
        ...state,
        draft,
        errors: state.errors.filter((error) => error.field !== action.field),
      };
    }

    case "setLocation": {
      const patch = definedPatch(action.value);
      const location: LocationData = sanitizeLocationForStatus({
        ...state.draft.location,
        ...patch,
      });
      const draft: IdeaDraftV1 = {
        ...state.draft,
        location,
        updatedAt: new Date().toISOString(),
      };
      const clearLocationErrors =
        patch.status !== undefined ||
        patch.text !== undefined ||
        patch.address !== undefined ||
        patch.neighborhood !== undefined ||
        patch.reference !== undefined ||
        patch.point !== undefined;
      return {
        ...state,
        draft,
        errors: clearLocationErrors
          ? state.errors.filter((error) => !LOCATION_ERROR_FIELDS.has(error.field))
          : state.errors,
      };
    }

    case "setExecution": {
      const patch = definedPatch(action.value);
      const execution: ExecutionData = {
        ...state.draft.execution,
        ...patch,
        actionTags: patch.actionTags ? [...patch.actionTags] : [...state.draft.execution.actionTags],
        participantTags: patch.participantTags
          ? [...patch.participantTags]
          : [...state.draft.execution.participantTags],
        selectedInstruments: patch.selectedInstruments
          ? [...patch.selectedInstruments]
          : [...state.draft.execution.selectedInstruments],
        answers: patch.answers
          ? { ...state.draft.execution.answers, ...patch.answers }
          : { ...state.draft.execution.answers },
      };
      const nextBase: IdeaDraftV1 = {
        ...state.draft,
        execution,
        updatedAt: new Date().toISOString(),
      };
      const draft: IdeaDraftV1 = {
        ...nextBase,
        files: selectKitDocuments(execution),
        openQuestions: getOpenQuestions(nextBase),
      };

      const answerKeys = new Set(patch.answers ? Object.keys(patch.answers) : []);
      const selectionChanged = patch.selectedInstruments !== undefined;
      const selectedIdSet = new Set(patch.selectedInstruments ?? []);
      const errors = state.errors.filter((error) => {
        if (selectionChanged && error.code === "instrument-selection") return false;
        if (
          selectionChanged &&
          error.code === "instrument-answer" &&
          ((error.instrumentId !== undefined && !selectedIdSet.has(error.instrumentId)) ||
            (error.instrumentId === undefined &&
              error.questionNumber !== undefined &&
              !selectedQuestionNumbersForInstruments(selectedIdSet).has(error.questionNumber)))
        ) {
          return false;
        }
        if (
          error.code === "instrument-answer" &&
          error.questionNumber !== undefined &&
          answerKeys.has(String(error.questionNumber))
        ) {
          return false;
        }
        return true;
      });

      return { ...state, draft, errors };
    }

    case "completeStep":
      return completeCurrentStep(state);

    case "goToStep":
      return goToStep(state, action);

    case "reset":
      return createInitialOnboardingState(action.draft);

    case "setStorageWarning":
      return { ...state, storageWarning: action.warning };

    default:
      return state;
  }
}
