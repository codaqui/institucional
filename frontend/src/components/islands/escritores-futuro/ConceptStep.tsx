import { useEffect, useRef, useState, type SyntheticEvent } from "react";
import Alert from "@mui/material/Alert";
import Box from "@mui/material/Box";
import Button from "@mui/material/Button";
import TextField from "@mui/material/TextField";
import Typography from "@mui/material/Typography";

import model from "../../../data/escritores-futuro/anexo-i.generated.json";
import type { FieldError } from "../../../lib/escritores-futuro/onboarding-state";
import type { ConceptData } from "../../../lib/escritores-futuro/types";
import type { StepProps } from "./OnboardingShell";

export type { StepProps } from "./OnboardingShell";

export const CONCEPT_QUESTION_ORDER = [73, 74, 76, 77, 78, 79, 72] as const;

type ConceptStepFieldKey = `q${(typeof CONCEPT_QUESTION_ORDER)[number]}`;

interface ConceptFieldSpec {
  field: ConceptStepFieldKey;
  questionNumber: (typeof CONCEPT_QUESTION_ORDER)[number];
  label: string;
  multiline: boolean;
  minRows: number;
  example: string;
  privacy: string;
}

export const CONCEPT_FIELDS: readonly ConceptFieldSpec[] = [
  {
    field: "q73",
    questionNumber: 73,
    label: "O problema, com suas palavras",
    multiline: true,
    minRows: 4,
    example:
      "Crianças e famílias do meu bairro ficam sem atividades gratuitas de leitura aos sábados há alguns anos, porque a biblioteca mais próxima fica longe.",
    privacy: "Privacidade: não inclua nomes ou dados que identifiquem pessoas.",
  },
  {
    field: "q74",
    questionNumber: 74,
    label: "Público e prioridade de atendimento",
    multiline: true,
    minRows: 3,
    example:
      "Crianças de 6 a 12 anos e suas famílias, atendendo primeiro quem mora mais longe da biblioteca central.",
    privacy:
      "Privacidade: descreva grupos de pessoas, sem listar nomes, documentos ou contatos individuais.",
  },
  {
    field: "q76",
    questionNumber: 76,
    label: "Solução e funcionamento passo a passo",
    multiline: true,
    minRows: 4,
    example:
      "Montar pontos de leitura aos sábados nas praças, com empréstimo de livros, rodas de história e mediação de voluntários.",
    privacy:
      "Privacidade: conte como a atividade funciona sem citar dados pessoais de participantes ou responsáveis.",
  },
  {
    field: "q77",
    questionNumber: 77,
    label: "Mudança esperada e tempo percebido",
    multiline: true,
    minRows: 3,
    example:
      "Mais crianças lendo em grupo e convivendo no bairro já nos primeiros três meses de atividades.",
    privacy:
      "Privacidade: fale da mudança esperada sem incluir relatos identificáveis de pessoas específicas.",
  },
  {
    field: "q78",
    questionNumber: 78,
    label: "Benefício para a cidade",
    multiline: true,
    minRows: 3,
    example:
      "Aproxima os serviços culturais dos bairros e cria uma dinâmica que outras regiões da cidade também podem repetir.",
    privacy:
      "Privacidade: evite nomes de pessoas, endereços residenciais ou dados pessoais na justificativa.",
  },
  {
    field: "q79",
    questionNumber: 79,
    label: "Pessoas e organizações que podem ajudar",
    multiline: true,
    minRows: 3,
    example:
      "Moradores, professores aposentados, bibliotecários voluntários e associações comunitárias do bairro.",
    privacy:
      "Privacidade: cite grupos ou tipos de entidades, sem telefone, e-mail ou dados pessoais de contato.",
  },
  {
    field: "q72",
    questionNumber: 72,
    label: "Nome da ideia",
    multiline: false,
    minRows: 2,
    example: "Literatura nos bairros.",
    privacy:
      "Privacidade: escolha um nome público da proposta, sem incluir nome de pessoa física ou contato.",
  },
];

const OFFICIAL_PROMPT_BY_NUMBER = new Map<number, string>(
  Object.values(model.questions).map((question) => [question.number, question.prompt]),
);

function inputIdFor(field: ConceptStepFieldKey): string {
  return `concept-${field}`;
}

function findErrorForField(
  errors: readonly FieldError[],
  field: ConceptStepFieldKey,
  questionNumber: number,
): FieldError | undefined {
  return errors.find(
    (error) => error.field === field || error.questionNumber === questionNumber,
  );
}

export function ConceptStep({ draft, dispatch, errors, onContinue, onBack }: StepProps) {
  const [localConcept, setLocalConcept] = useState<ConceptData>(draft.concept);
  const [lastDraftConcept, setLastDraftConcept] = useState<ConceptData>(draft.concept);
  if (lastDraftConcept !== draft.concept) {
    setLastDraftConcept(draft.concept);
    setLocalConcept(draft.concept);
  }

  const [submitAttempt, setSubmitAttempt] = useState(0);
  const formRef = useRef<HTMLFormElement | null>(null);
  const focusFirstErrorPendingRef = useRef(false);

  const fieldEntries = CONCEPT_FIELDS.map((spec) => ({
    spec,
    inputId: inputIdFor(spec.field),
    fieldError: findErrorForField(errors, spec.field, spec.questionNumber),
  }));
  const activeFieldErrors = fieldEntries.filter(
    (entry): entry is (typeof fieldEntries)[number] & { fieldError: FieldError } =>
      entry.fieldError !== undefined,
  );

  useEffect(() => {
    if (!focusFirstErrorPendingRef.current) return;
    if (activeFieldErrors.length === 0) {
      focusFirstErrorPendingRef.current = false;
      return;
    }
    const firstInputId = activeFieldErrors[0].inputId;
    const target = formRef.current?.querySelector<HTMLElement>(`#${firstInputId}`);
    if (target) {
      target.focus();
      focusFirstErrorPendingRef.current = false;
    }
  }, [submitAttempt, errors]);

  function handleChange(field: ConceptStepFieldKey, value: string) {
    focusFirstErrorPendingRef.current = false;
    setLocalConcept((current) => ({ ...current, [field]: value }));
    dispatch({ type: "setConcept", field, value });
  }

  function handleSubmit(event: SyntheticEvent<HTMLFormElement>) {
    event.preventDefault();
    focusFirstErrorPendingRef.current = true;
    setSubmitAttempt((count) => count + 1);
    onContinue();
  }

  return (
    <Box
      component="form"
      ref={formRef}
      onSubmit={handleSubmit}
      noValidate
      aria-labelledby="concept-step-heading"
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
        Conceituação · ideia em construção
      </Typography>

      <Typography
        component="h2"
        id="concept-step-heading"
        variant="h4"
        tabIndex={-1}
        sx={{
          mb: 2,
          fontSize: { xs: "1.75rem", md: "2.25rem" },
          lineHeight: 1.16,
          letterSpacing: "-0.02em",
        }}
      >
        Conceituação da ideia
      </Typography>

      <Typography
        component="p"
        color="text.secondary"
        sx={{ maxWidth: "66ch", mb: 3.5 }}
      >
        Conte com suas palavras, sem termos técnicos. Começamos pelo problema e deixamos o nome da ideia por último; a pergunta 75 (local) será respondida no capítulo Onde acontece. Todas estas respostas são necessárias para gerar o kit completo.
      </Typography>

      {activeFieldErrors.length > 0 ? (
        <Alert severity="error" role="alert" sx={{ mb: 3.5 }}>
          {`Revise ${activeFieldErrors.length} ${
            activeFieldErrors.length === 1
              ? "resposta pendente antes de continuar"
              : "respostas pendentes antes de continuar"
          }. Suas respostas já preenchidas foram mantidas.`}
        </Alert>
      ) : null}

      {fieldEntries.map(({ spec, inputId, fieldError }) => {
        const hintId = `${inputId}-hint`;
        const exampleId = `${inputId}-example`;
        const privacyId = `${inputId}-privacy`;
        const errorId = `${inputId}-error`;
        const describedBy = [
          hintId,
          exampleId,
          privacyId,
          ...(fieldError ? [errorId] : []),
        ].join(" ");
        const officialPrompt =
          OFFICIAL_PROMPT_BY_NUMBER.get(spec.questionNumber) ?? "";

        return (
          <Box
            key={spec.field}
            data-concept-question={spec.questionNumber}
            sx={{ mb: 4 }}
          >
            <TextField
              id={inputId}
              name={spec.field}
              label={spec.label}
              required
              fullWidth
              multiline={spec.multiline}
              minRows={spec.multiline ? spec.minRows : undefined}
              value={localConcept[spec.field]}
              onChange={(event) => handleChange(spec.field, event.target.value)}
              error={Boolean(fieldError)}
              slotProps={{
                htmlInput: {
                  "aria-describedby": describedBy,
                  ...(fieldError ? { "aria-errormessage": errorId } : {}),
                },
                input: {
                  sx: { fontSize: "16px", lineHeight: 1.5 },
                },
              }}
            />

            {fieldError ? (
              <Typography
                id={errorId}
                component="p"
                color="error"
                sx={{
                  mt: 1,
                  mb: 0,
                  fontSize: "var(--cq-font-size-sm)",
                  fontWeight: 600,
                }}
              >
                {fieldError.message}
              </Typography>
            ) : null}

            <Typography
              id={hintId}
              component="p"
              variant="body2"
              color="text.secondary"
              sx={{ mt: 1, mb: 1.5 }}
            >
              {`Pergunta ${spec.questionNumber} do Anexo I: ${officialPrompt}`}
            </Typography>

            <Box
              id={exampleId}
              sx={{
                p: 2,
                bgcolor: "var(--cq-bg-surface)",
                border: "1px solid var(--cq-border-default)",
                borderLeft: "4px solid var(--cq-color-primary-500)",
                borderRadius: "var(--cq-radius-md)",
              }}
            >
              <Typography
                component="p"
                variant="body2"
                sx={{ m: 0, color: "text.primary" }}
              >
                <Typography
                  component="strong"
                  sx={{ fontWeight: 700, color: "var(--cq-link)" }}
                >
                  Exemplo:
                </Typography>{" "}
                {spec.example}
              </Typography>
            </Box>

            <Typography
              id={privacyId}
              component="p"
              variant="body2"
              color="text.secondary"
              sx={{ mt: 1, mb: 0 }}
            >
              {spec.privacy}
            </Typography>
          </Box>
        );
      })}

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

export default ConceptStep;
