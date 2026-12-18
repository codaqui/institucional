import { memo, useCallback, useEffect, useMemo, useRef, useState, type SyntheticEvent } from "react";
import Alert from "@mui/material/Alert";
import Box from "@mui/material/Box";
import Button from "@mui/material/Button";
import Checkbox from "@mui/material/Checkbox";
import FormControlLabel from "@mui/material/FormControlLabel";
import TextField from "@mui/material/TextField";
import Typography from "@mui/material/Typography";

import model from "../../../data/escritores-futuro/anexo-i.generated.json";
import {
  getInstrumentHighlights,
  instrumentCatalog,
  selectKitDocuments,
} from "../../../lib/escritores-futuro/catalog";
import {
  actionTagOptions,
  instrumentRules,
  participantTagOptions,
} from "../../../lib/escritores-futuro/instrument-rules";
import { getKitReadiness, getOpenQuestions } from "../../../lib/escritores-futuro/readiness";
import type {
  ActionTag,
  ExecutionData,
  InstrumentDefinition,
  ParticipantTag,
} from "../../../lib/escritores-futuro/types";
import type { FieldError } from "../../../lib/escritores-futuro/onboarding-state";
import InstrumentCard from "./InstrumentCard";
import type { StepProps } from "./OnboardingShell";

export type { StepProps } from "./OnboardingShell";

type AnexoQuestion = {
  number: number;
  prompt: string;
  group: string;
  inAnexoI: boolean;
};

const ANEXO_QUESTIONS: readonly AnexoQuestion[] = Object.values(model.questions).filter(
  (question) => question.inAnexoI,
);

const ANEXO_PROMPT_BY_NUMBER = new Map<number, string>(
  ANEXO_QUESTIONS.map((question) => [question.number, question.prompt]),
);

const WORK_QUESTIONS: readonly AnexoQuestion[] = ANEXO_QUESTIONS.filter(
  (question) => question.group === "works" && question.number >= 30 && question.number <= 53,
).sort((a, b) => a.number - b.number);

const COMMON_RULE_QUESTION =
  ANEXO_QUESTIONS.find((question) => question.group === "common-rule")?.number ?? 71;
const COMMON_RULE_KEY = String(COMMON_RULE_QUESTION);

const DEFINITION_BY_ID = new Map<string, InstrumentDefinition>(
  instrumentCatalog.map((definition) => [definition.instrumentId, definition]),
);

function questionNumberFromError(error: FieldError): number | undefined {
  if (typeof error.questionNumber === "number") return error.questionNumber;
  if (error.instrumentId) {
    const byInstrument = DEFINITION_BY_ID.get(error.instrumentId)?.questionNumber;
    if (byInstrument !== undefined) return byInstrument;
  }
  const rawField = error.field.startsWith("answers.")
    ? error.field.slice("answers.".length)
    : error.field;
  if (/^\d+$/.test(rawField)) {
    const numeric = Number(rawField);
    if (Number.isInteger(numeric)) return numeric;
  }
  return undefined;
}

type ExecutionIssue = {
  key: string;
  kind: "instrument-selection" | "instrument-answer";
  message: string;
  questionNumber?: number;
};

function toLocalIssue(missing: { kind: string; message: string; questionNumber?: number }): ExecutionIssue | null {
  if (missing.kind === "instrument-selection") {
    return { key: "instrument-selection", kind: "instrument-selection", message: missing.message };
  }
  if (missing.kind === "instrument-answer" && missing.questionNumber !== undefined) {
    return {
      key: `instrument-answer-${missing.questionNumber}`,
      kind: "instrument-answer",
      questionNumber: missing.questionNumber,
      message: missing.message,
    };
  }
  return null;
}

function issueFromFieldError(error: FieldError): ExecutionIssue | null {
  if (error.code === "instrument-selection" || error.field === "selectedInstruments") {
    return {
      key: "instrument-selection",
      kind: "instrument-selection",
      message: error.message,
    };
  }
  const isAnswerError =
    error.code === "instrument-answer" ||
    error.questionNumber !== undefined ||
    error.instrumentId !== undefined;
  if (!isAnswerError) return null;
  const questionNumber = questionNumberFromError(error);
  if (questionNumber === undefined) return null;
  return {
    key: `instrument-answer-${questionNumber}`,
    kind: "instrument-answer",
    questionNumber,
    message: error.message,
  };
}

interface ExecutionQuestionFieldProps {
  questionNumber: number;
  value: string;
  hint: string;
  onAnswerChange(questionNumber: number, value: string): void;
}

const ExecutionQuestionField = memo(function ExecutionQuestionField({
  questionNumber,
  value,
  hint,
  onAnswerChange,
}: ExecutionQuestionFieldProps) {
  const inputId = `execution-answer-${questionNumber}`;
  const hintId = `${inputId}-hint`;
  return (
    <Box sx={{ mb: 3 }}>
      <Typography
        id={hintId}
        component="p"
        variant="body2"
        color="text.secondary"
        sx={{ mt: 0, mb: 1 }}
      >
        {hint}
      </Typography>
      <TextField
        id={inputId}
        name={inputId}
        label={`Pergunta ${questionNumber}`}
        fullWidth
        multiline
        minRows={3}
        value={value}
        onChange={(event) => onAnswerChange(questionNumber, event.target.value)}
        slotProps={{
          htmlInput: {
            "aria-describedby": hintId,
          },
          input: {
            sx: { fontSize: "16px", lineHeight: 1.5 },
          },
        }}
      />
    </Box>
  );
});

const fieldsetSx = {
  border: "1px solid var(--cq-border-default)",
  borderRadius: "var(--cq-radius-md)",
  px: { xs: 2, sm: 3 },
  py: 2,
  mb: 3,
  minWidth: 0,
  bgcolor: "var(--cq-bg-surface)",
} as const;

const legendSx = {
  px: 1,
  fontSize: "var(--cq-font-size-lg)",
  fontWeight: 700,
  color: "text.primary",
} as const;

export function ExecutionStep({ draft, dispatch, errors, onContinue, onBack }: StepProps) {
  const [localExecution, setLocalExecution] = useState<ExecutionData>(draft.execution);
  const [lastDraftExecution, setLastDraftExecution] = useState<ExecutionData>(draft.execution);
  if (lastDraftExecution !== draft.execution) {
    setLastDraftExecution(draft.execution);
    setLocalExecution(draft.execution);
  }
  const executionRef = useRef<ExecutionData>(localExecution);
  executionRef.current = localExecution;

  const [showAllInstruments, setShowAllInstruments] = useState(false);
  const [localSubmitIssues, setLocalSubmitIssues] = useState<ExecutionIssue[]>([]);
  const [, setSubmitAttempt] = useState(0);
  const focusFirstErrorPendingRef = useRef(false);

  const actionTagsKey = localExecution.actionTags.join("|");
  const participantTagsKey = localExecution.participantTags.join("|");
  const selectedKey = localExecution.selectedInstruments.join("|");

  const highlights = useMemo(
    () => getInstrumentHighlights(localExecution.actionTags, localExecution.participantTags),
    [actionTagsKey, participantTagsKey],
  );
  const highlightIds = useMemo(
    () => new Set(highlights.map((definition) => definition.instrumentId)),
    [highlights],
  );

  const selectedIdSet = useMemo(() => new Set(localExecution.selectedInstruments), [selectedKey]);
  const validSelectedRules = instrumentRules.filter((rule) => selectedIdSet.has(rule.instrumentId));
  const selectedCount = validSelectedRules.length;

  const visibleInstruments = useMemo(() => {
    const map = new Map<string, InstrumentDefinition>();
    for (const definition of highlights) {
      map.set(definition.instrumentId, DEFINITION_BY_ID.get(definition.instrumentId) ?? definition);
    }
    for (const definition of instrumentCatalog) {
      if (selectedIdSet.has(definition.instrumentId)) {
        map.set(definition.instrumentId, definition);
      }
    }
    if (showAllInstruments) {
      for (const definition of instrumentCatalog) {
        map.set(definition.instrumentId, definition);
      }
    }
    return Array.from(map.values());
  }, [highlights, selectedIdSet, showAllInstruments]);

  const candidateIssues: ExecutionIssue[] = [];
  for (const error of errors) {
    const issue = issueFromFieldError(error);
    if (issue) candidateIssues.push(issue);
  }
  for (const issue of localSubmitIssues) {
    candidateIssues.push(issue);
  }

  const issueByKey = new Map<string, ExecutionIssue>();
  for (const issue of candidateIssues) {
    if (!issueByKey.has(issue.key)) {
      issueByKey.set(issue.key, issue);
    }
  }
  const activeIssues = Array.from(issueByKey.values()).sort((a, b) => {
    if (a.kind !== b.kind) return a.kind === "instrument-selection" ? -1 : 1;
    return (a.questionNumber ?? 0) - (b.questionNumber ?? 0);
  });
  const selectionIssue = activeIssues.find((issue) => issue.kind === "instrument-selection");
  const openWorkQuestions = localExecution.hasWorks
    ? getOpenQuestions({ ...draft, execution: localExecution })
    : [];

  useEffect(() => {
    if (!focusFirstErrorPendingRef.current) return;
    if (activeIssues.length === 0) {
      focusFirstErrorPendingRef.current = false;
      return;
    }
    const first = activeIssues[0];
    const targetId =
      first.kind === "instrument-answer" && first.questionNumber !== undefined
        ? `execution-answer-${first.questionNumber}`
        : visibleInstruments[0]
          ? `instrument-checkbox-${visibleInstruments[0].questionNumber}`
          : `action-tag-${actionTagOptions[0]?.value ?? "pesquisa"}`;
    const target = document.getElementById(targetId);
    if (target) {
      target.focus();
      focusFirstErrorPendingRef.current = false;
    }
  });

  const handleActionTagChange = useCallback((tag: ActionTag, checked: boolean) => {
    focusFirstErrorPendingRef.current = false;
    const current = executionRef.current;
    const nextTags = checked
      ? Array.from(new Set<ActionTag>([...current.actionTags, tag]))
      : current.actionTags.filter((item) => item !== tag);
    const nextExecution: ExecutionData = { ...current, actionTags: nextTags };
    executionRef.current = nextExecution;
    setLocalExecution(nextExecution);
    dispatch({ type: "setExecution", value: { actionTags: nextTags } });
  }, [dispatch]);

  const handleParticipantTagChange = useCallback((tag: ParticipantTag, checked: boolean) => {
    focusFirstErrorPendingRef.current = false;
    const current = executionRef.current;
    const nextTags = checked
      ? Array.from(new Set<ParticipantTag>([...current.participantTags, tag]))
      : current.participantTags.filter((item) => item !== tag);
    const nextExecution: ExecutionData = { ...current, participantTags: nextTags };
    executionRef.current = nextExecution;
    setLocalExecution(nextExecution);
    dispatch({ type: "setExecution", value: { participantTags: nextTags } });
  }, [dispatch]);

  const handleInstrumentToggle = useCallback((instrumentId: string, checked: boolean) => {
    focusFirstErrorPendingRef.current = false;
    const definition = DEFINITION_BY_ID.get(instrumentId);
    const current = executionRef.current;
    const nextSelected = checked
      ? Array.from(new Set([...current.selectedInstruments, instrumentId]))
      : current.selectedInstruments.filter((id) => id !== instrumentId);
    const nextAnswers =
      !checked && definition
        ? { ...current.answers, [String(definition.questionNumber)]: "" }
        : current.answers;
    const nextExecution: ExecutionData = {
      ...current,
      selectedInstruments: nextSelected,
      answers: nextAnswers,
    };
    executionRef.current = nextExecution;
    setLocalExecution(nextExecution);

    const nextSelectedQuestionNumbers = new Set(
      instrumentRules
        .filter((rule) => nextSelected.includes(rule.instrumentId))
        .map((rule) => rule.questionNumber),
    );
    setLocalSubmitIssues((issues) =>
      issues.filter((issue) => {
        if (issue.kind === "instrument-selection") return false;
        return issue.questionNumber !== undefined && nextSelectedQuestionNumbers.has(issue.questionNumber);
      }),
    );

    if (!checked && definition) {
      const key = String(definition.questionNumber);
      dispatch({
        type: "setExecution",
        value: {
          selectedInstruments: nextSelected,
          answers: { [key]: "" },
        },
      });
      return;
    }

    dispatch({
      type: "setExecution",
      value: { selectedInstruments: nextSelected },
    });
  }, [dispatch]);

  const handleAnswerChange = useCallback((questionNumber: number, value: string) => {
    focusFirstErrorPendingRef.current = false;
    const key = String(questionNumber);
    const current = executionRef.current;
    const nextExecution: ExecutionData = {
      ...current,
      answers: { ...current.answers, [key]: value },
    };
    executionRef.current = nextExecution;
    setLocalExecution(nextExecution);
    setLocalSubmitIssues((issues) =>
      issues.filter((issue) => issue.questionNumber !== questionNumber),
    );
    dispatch({ type: "setExecution", value: { answers: { [key]: value } } });
  }, [dispatch]);

  const handleHasWorksChange = useCallback((checked: boolean) => {
    focusFirstErrorPendingRef.current = false;
    const nextExecution: ExecutionData = { ...executionRef.current, hasWorks: checked };
    executionRef.current = nextExecution;
    setLocalExecution(nextExecution);
    dispatch({ type: "setExecution", value: { hasWorks: checked } });
  }, [dispatch]);

  function handleSubmit(event: SyntheticEvent<HTMLFormElement>) {
    event.preventDefault();
    const readiness = getKitReadiness({ ...draft, execution: executionRef.current });
    const issues = readiness.missing
      .filter(
        (item) => item.kind === "instrument-selection" || item.kind === "instrument-answer",
      )
      .map((item) => toLocalIssue(item))
      .filter((item): item is ExecutionIssue => item !== null);

    focusFirstErrorPendingRef.current = issues.length > 0;
    setLocalSubmitIssues(issues);
    setSubmitAttempt((count) => count + 1);
    onContinue();
  }

  const cadernoDocuments = selectKitDocuments(localExecution).filter(
    (document) => document.kind === "caderno",
  );

  return (
    <Box
      component="form"
      onSubmit={handleSubmit}
      noValidate
      aria-labelledby="execution-step-heading"
    >
      <Typography
        component="p"
        sx={{
          m: 0,
          mb: 1.5,
          fontSize: "var(--cq-font-size-sm)",
          fontWeight: 700,
          color: "var(--cq-link)",
        }}
      >
        Instrumentos, atividades e obras · ideia em construção
      </Typography>

      <Typography
        component="h2"
        id="execution-step-heading"
        variant="h4"
        tabIndex={-1}
        sx={{
          mb: 2,
          fontSize: { xs: "1.75rem", md: "2.25rem" },
          lineHeight: 1.16,
          letterSpacing: "-0.02em",
        }}
      >
        Como pode acontecer
      </Typography>

      <Typography
        component="p"
        color="text.secondary"
        sx={{ maxWidth: "66ch", mb: 3.5 }}
      >
        Escolha os caminhos práticos que combinam com a sua ideia. Os destaques usam somente as categorias marcadas abaixo e a tabela do Anexo I — o texto da sua ideia não é analisado para sugerir instrumentos, e nada substitui a orientação jurídica.
      </Typography>

      {activeIssues.length > 0 ? (
        <Alert severity="error" role="alert" sx={{ mb: 3.5 }}>
          <Typography component="p" sx={{ m: 0, fontWeight: 700 }}>
            {`Revise ${activeIssues.length} ${
              activeIssues.length === 1 ? "item pendente" : "itens pendentes"
            } antes de continuar. Suas respostas já preenchidas foram mantidas.`}
          </Typography>
          <Box component="ul" sx={{ m: 0, mt: 1, pl: 2.5 }}>
            {activeIssues.map((issue) => (
              <Box component="li" key={issue.key} sx={{ mt: 0.5 }}>
                {issue.message}
              </Box>
            ))}
          </Box>
        </Alert>
      ) : null}

      <Box component="section" aria-label="Categorias para destacar instrumentos" sx={{ mb: 4 }}>
        <Box component="fieldset" sx={fieldsetSx}>
          <Box component="legend" sx={legendSx}>
            Tipos de ação da ideia
          </Box>
          <Typography component="p" variant="body2" color="text.secondary" sx={{ mt: 0, mb: 2 }}>
            Marque o que a proposta pretende fazer (pode marcar mais de uma).
          </Typography>
          <Box sx={{ display: "grid", gridTemplateColumns: { xs: "1fr", md: "1fr 1fr" }, columnGap: 3 }}>
            {actionTagOptions.map((option) => (
              <FormControlLabel
                key={option.value}
                control={
                  <Checkbox
                    id={`action-tag-${option.value}`}
                    value={option.value}
                    checked={localExecution.actionTags.includes(option.value)}
                    onChange={(event) => handleActionTagChange(option.value, event.target.checked)}
                    sx={{ p: 1.5, minHeight: "48px", minWidth: "48px" }}
                  />
                }
                label={option.label}
                sx={{
                  alignItems: "flex-start",
                  m: 0,
                  mb: 0.5,
                  "& .MuiFormControlLabel-label": {
                    pt: "12px",
                    fontSize: "16px",
                    lineHeight: 1.4,
                  },
                }}
              />
            ))}
          </Box>
        </Box>

        <Box component="fieldset" sx={fieldsetSx}>
          <Box component="legend" sx={legendSx}>
            Quem participa da execução
          </Box>
          <Typography component="p" variant="body2" color="text.secondary" sx={{ mt: 0, mb: 2 }}>
            Marque quem pode participar ou ser beneficiado diretamente (pode marcar mais de um).
          </Typography>
          <Box sx={{ display: "grid", gridTemplateColumns: { xs: "1fr", md: "1fr 1fr" }, columnGap: 3 }}>
            {participantTagOptions.map((option) => (
              <FormControlLabel
                key={option.value}
                control={
                  <Checkbox
                    id={`participant-tag-${option.value}`}
                    value={option.value}
                    checked={localExecution.participantTags.includes(option.value)}
                    onChange={(event) => handleParticipantTagChange(option.value, event.target.checked)}
                    sx={{ p: 1.5, minHeight: "48px", minWidth: "48px" }}
                  />
                }
                label={option.label}
                sx={{
                  alignItems: "flex-start",
                  m: 0,
                  mb: 0.5,
                  "& .MuiFormControlLabel-label": {
                    pt: "12px",
                    fontSize: "16px",
                    lineHeight: 1.4,
                  },
                }}
              />
            ))}
          </Box>
        </Box>
      </Box>

      <Box component="section" aria-labelledby="execution-instruments-heading" sx={{ mb: 4 }}>
        <Typography
          component="h3"
          id="execution-instruments-heading"
          variant="h5"
          sx={{ mb: 1, fontSize: "var(--cq-font-size-xl)" }}
        >
          Instrumentos do Anexo I
        </Typography>
        <Typography component="p" variant="body2" color="text.secondary" sx={{ mt: 0, mb: 2 }}>
          Para o kit completo, confirme ao menos um instrumento e descreva a atividade desejada em cada um confirmado. Instrumentos apenas destacados ou não confirmados ficam em branco.
        </Typography>
        <Typography
          component="p"
          variant="body2"
          sx={{ mt: 0, mb: 2.5, fontWeight: 700, color: "var(--cq-link)" }}
        >
          {selectedCount === 1 ? "1 instrumento confirmado" : `${selectedCount} instrumentos confirmados`}
        </Typography>

        {selectionIssue ? (
          <Typography
            id="execution-selection-error"
            component="p"
            color="error"
            sx={{ mt: 0, mb: 2, fontSize: "var(--cq-font-size-sm)", fontWeight: 600 }}
          >
            {selectionIssue.message}
          </Typography>
        ) : null}

        {visibleInstruments.length === 0 ? (
          <Typography
            component="p"
            variant="body2"
            color="text.secondary"
            sx={{
              mb: 2.5,
              p: 2,
              bgcolor: "var(--cq-bg-surface)",
              border: "1px solid var(--cq-border-default)",
              borderRadius: "var(--cq-radius-md)",
            }}
          >
            Marque categorias de ação ou de participantes acima para destacar instrumentos do Anexo I que podem se aplicar, ou abra a lista completa abaixo.
          </Typography>
        ) : null}

        {visibleInstruments.map((instrument) => {
          const selected = selectedIdSet.has(instrument.instrumentId);
          const answerIssue = activeIssues.find(
            (issue) =>
              issue.kind === "instrument-answer" &&
              issue.questionNumber === instrument.questionNumber,
          );
          return (
            <InstrumentCard
              key={instrument.instrumentId}
              instrument={instrument}
              selected={selected}
              highlighted={highlightIds.has(instrument.instrumentId)}
              answer={selected ? (localExecution.answers[String(instrument.questionNumber)] ?? "") : ""}
              errorMessage={selected ? answerIssue?.message : undefined}
              onToggle={handleInstrumentToggle}
              onAnswerChange={handleAnswerChange}
            />
          );
        })}

        <Button
          type="button"
          variant="outlined"
          aria-expanded={showAllInstruments}
          onClick={() => setShowAllInstruments((current) => !current)}
          sx={{ minHeight: "48px", px: 3 }}
        >
          {showAllInstruments
            ? "Mostrar só destaques e confirmados"
            : `Ver todos os ${instrumentCatalog.length} instrumentos do Anexo I`}
        </Button>
      </Box>

      <Box
        component="section"
        aria-labelledby="execution-works-heading"
        sx={{
          mb: 4,
          p: { xs: 2, sm: 3 },
          bgcolor: "var(--cq-bg-surface)",
          border: "1px solid var(--cq-border-default)",
          borderRadius: "var(--cq-radius-md)",
        }}
      >
        <Typography
          component="h3"
          id="execution-works-heading"
          variant="h5"
          sx={{ mt: 0, mb: 1, fontSize: "var(--cq-font-size-xl)" }}
        >
          Obras e espaços físicos (perguntas 30 a 53)
        </Typography>
        <Typography component="p" variant="body2" color="text.secondary" sx={{ mt: 0, mb: 2 }}>
          Este bloco detalha obras e melhorias físicas; ele não é um instrumento jurídico e não entra na seleção de instrumentos acima.
        </Typography>

        <Box component="fieldset" sx={{ ...fieldsetSx, mb: 0, bgcolor: "var(--cq-bg-body)" }}>
          <Box component="legend" sx={legendSx}>
            A ideia inclui construção ou reforma?
          </Box>
          <FormControlLabel
            control={
              <Checkbox
                id="execution-has-works"
                value="hasWorks"
                checked={localExecution.hasWorks}
                onChange={(event) => handleHasWorksChange(event.target.checked)}
                sx={{ p: 1.5, minHeight: "48px", minWidth: "48px" }}
              />
            }
            label="A ideia envolve obra (construção, reforma ou ampliação de espaço)"
            sx={{
              alignItems: "flex-start",
              m: 0,
              "& .MuiFormControlLabel-label": {
                pt: "12px",
                fontSize: "16px",
                lineHeight: 1.4,
                fontWeight: 600,
              },
            }}
          />
          <Typography component="p" variant="body2" color="text.secondary" sx={{ mt: 1, mb: 0 }}>
            Ao confirmar, abrimos as perguntas 30 a 53 do Anexo I em campos próprios. Você pode deixar em branco o que ainda não sabe: esses itens entram nos pontos em aberto do rascunho e não impedem a prontidão do kit.
          </Typography>

          {localExecution.hasWorks ? (
            <Box sx={{ mt: 3 }}>
              <Typography component="p" variant="body2" sx={{ mt: 0, mb: 2.5, fontWeight: 600 }}>
                {openWorkQuestions.length === 0
                  ? "Todas as perguntas de obra foram preenchidas."
                  : `${openWorkQuestions.length} ${openWorkQuestions.length === 1 ? "pergunta de obra ainda em aberto" : "perguntas de obra ainda em aberto"} (ficam registradas para a continuação).`}
              </Typography>
              {WORK_QUESTIONS.map((question) => (
                <ExecutionQuestionField
                  key={question.number}
                  questionNumber={question.number}
                  hint={question.prompt}
                  value={localExecution.answers[String(question.number)] ?? ""}
                  onAnswerChange={handleAnswerChange}
                />
              ))}
            </Box>
          ) : null}
        </Box>
      </Box>

      <Box
        component="section"
        aria-labelledby="execution-common-rule-heading"
        sx={{
          mb: 4,
          p: { xs: 2, sm: 3 },
          bgcolor: "var(--cq-bg-surface)",
          border: "1px solid var(--cq-border-default)",
          borderRadius: "var(--cq-radius-md)",
        }}
      >
        <Typography
          component="h3"
          id="execution-common-rule-heading"
          variant="h5"
          sx={{ mt: 0, mb: 1, fontSize: "var(--cq-font-size-xl)" }}
        >
          Regra comum a todos os editais
        </Typography>
        <Typography component="p" variant="body2" color="text.secondary" sx={{ mt: 0, mb: 2 }}>
          Bloco opcional e separado dos instrumentos: vale para qualquer proposta e não precisa ser confirmado como instrumento.
        </Typography>

        <Box component="fieldset" sx={{ ...fieldsetSx, mb: 0 }}>
          <Box component="legend" sx={legendSx}>
            Regra comum opcional (Anexo I)
          </Box>
          <ExecutionQuestionField
            questionNumber={COMMON_RULE_QUESTION}
            hint={`Opcional. ${ANEXO_PROMPT_BY_NUMBER.get(COMMON_RULE_QUESTION) ?? ""} Se não houver uma regra geral que você queira propor, deixe em branco.`}
            value={localExecution.answers[COMMON_RULE_KEY] ?? ""}
            onAnswerChange={handleAnswerChange}
          />
        </Box>
      </Box>

      <Box component="section" aria-labelledby="execution-cadernos-heading" sx={{ mb: 4 }}>
        <Typography
          component="h3"
          id="execution-cadernos-heading"
          variant="h5"
          sx={{ mt: 0, mb: 1, fontSize: "var(--cq-font-size-xl)" }}
        >
          Cadernos do Anexo III no pacote
        </Typography>
        <Typography component="p" variant="body2" color="text.secondary" sx={{ mt: 0, mb: 2 }}>
          Os cadernos obrigatórios acompanham toda proposta e os demais entram conforme os instrumentos confirmados. Cadernos compartilhados por vários instrumentos são incluídos uma única vez.
        </Typography>
        <Box
          component="ul"
          aria-label="Cadernos do Anexo III selecionados"
          sx={{ listStyle: "none", p: 0, m: 0 }}
        >
          {cadernoDocuments.map((document) => (
            <Box
              component="li"
              key={document.name}
              sx={{
                py: 1.5,
                borderTop: "1px solid var(--cq-border-default)",
              }}
            >
              <Typography
                component="p"
                sx={{
                  m: 0,
                  fontSize: "var(--cq-font-size-sm)",
                  fontWeight: 600,
                  fontFamily: "var(--cq-font-family-mono)",
                  overflowWrap: "anywhere",
                }}
              >
                {document.name}
              </Typography>
              <Typography component="p" variant="body2" color="text.secondary" sx={{ m: 0 }}>
                {document.required
                  ? "Obrigatório — já entra em toda proposta"
                  : "Adicionado pelos instrumentos confirmados"}
              </Typography>
            </Box>
          ))}
        </Box>
      </Box>

      <Box
        sx={{
          display: "flex",
          flexDirection: { xs: "column", sm: "row" },
          justifyContent: "space-between",
          alignItems: { xs: "stretch", sm: "center" },
          gap: 2,
          mt: 4,
        }}
      >
        <Button
          type="button"
          variant="outlined"
          onClick={onBack}
          sx={{ minHeight: "48px", px: 3 }}
        >
          Voltar
        </Button>
        <Button
          type="submit"
          variant="contained"
          sx={{ minHeight: "48px", px: 3 }}
        >
          Salvar e continuar
        </Button>
      </Box>
    </Box>
  );
}

export default ExecutionStep;
