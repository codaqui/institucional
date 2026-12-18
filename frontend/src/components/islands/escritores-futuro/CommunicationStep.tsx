import {
  memo,
  useCallback,
  useEffect,
  useRef,
  useState,
  type SyntheticEvent,
} from "react";
import Alert from "@mui/material/Alert";
import Box from "@mui/material/Box";
import Button from "@mui/material/Button";
import TextField from "@mui/material/TextField";
import Typography from "@mui/material/Typography";

import model from "../../../data/escritores-futuro/anexo-i.generated.json";
import type { FieldError } from "../../../lib/escritores-futuro/onboarding-state";
import { getKitReadiness } from "../../../lib/escritores-futuro/readiness";
import type {
  CommunicationData,
  IdeaDraftV1,
  MissingField,
} from "../../../lib/escritores-futuro/types";
import type { StepProps } from "./OnboardingShell";

export type { StepProps } from "./OnboardingShell";

export interface CommunicationFieldSpec {
  field: keyof CommunicationData;
  questionNumber: number;
  groupId: string;
  required: boolean;
  label: string;
  minRows: number;
  whyUsed: string;
}

export interface CommunicationGroupSpec {
  id: string;
  title: string;
  required: boolean;
  purpose: string;
  questionNumbers: readonly number[];
}

export const COMMUNICATION_GROUPS: readonly CommunicationGroupSpec[] = [
  {
    id: "audiences",
    title: "Públicos",
    required: true,
    purpose:
      "Define quem precisa conhecer a ideia e como alcançar cada grupo. No Anexo I, estas respostas orientam para quem o programa será apresentado e por qual canal.",
    questionNumbers: [80, 81, 83],
  },
  {
    id: "message",
    title: "Mensagem",
    required: true,
    purpose:
      "Organiza a explicação curta, a frase principal e a história que representam a ideia. Essas respostas viram o texto-base de discursos, apresentações e materiais do programa.",
    questionNumbers: [84, 85, 86, 87, 88],
  },
  {
    id: "doubts",
    title: "Dúvidas e perguntas frequentes",
    required: true,
    purpose:
      "Antecipa receios, explica palavras difíceis e prepara respostas prontas. Serão usadas na comunicação transparente do programa e no atendimento ao cidadão.",
    questionNumbers: [82, 90, 91],
  },
  {
    id: "numbers",
    title: "Números e dados do problema",
    required: true,
    purpose:
      "Reúne dados com fonte para dar respaldo público à divulgação do programa. O enunciado começa com “se souber”, mas o Anexo I precisa de uma resposta neste campo: informe os números que você conhece com a origem ou registre quais dados ainda serão apurados.",
    questionNumbers: [89],
  },
  {
    id: "pieces",
    title: "Peças de divulgação",
    required: true,
    purpose:
      "Transforma a mensagem em peças concretas para imprensa, redes, vídeo, rádio e material impresso. Cada peça preenche sua pergunta correspondente no Anexo I e orienta a produção da campanha do programa.",
    questionNumbers: [92, 93, 94, 95, 96, 97, 98, 99],
  },
  {
    id: "journey",
    title: "Jornada do site do programa proposto",
    required: false,
    purpose:
      "Seção opcional: não impede o download do kit. Quando preenchidas, estas respostas descrevem no Anexo I como funciona a jornada da pessoa no site do programa proposto, do acesso e da inscrição ao acompanhamento e às páginas públicas.",
    questionNumbers: [100, 101, 102, 103, 104, 105],
  },
];

type FieldDraftSpec = {
  questionNumber: number;
  label: string;
  whyUsed: string;
};

const FIELD_DRAFTS: readonly FieldDraftSpec[] = [
  {
    questionNumber: 80,
    label: "Quem precisa conhecer a ideia",
    whyUsed:
      "Define os públicos-alvo do plano de divulgação e orienta para quem cada peça será escrita no programa proposto.",
  },
  {
    questionNumber: 81,
    label: "O que cada grupo já sabe e precisa saber",
    whyUsed:
      "Ajusta o ponto de partida e o nível de detalhe das mensagens para cada público, evitando repetir o óbvio ou omitir informação essencial.",
  },
  {
    questionNumber: 82,
    label: "Dúvidas ou desconfianças e sua resposta",
    whyUsed:
      "Prepara respostas diretas para receios antes que virem obstáculo à participação e ao apoio ao programa.",
  },
  {
    questionNumber: 83,
    label: "O que cada grupo deve fazer e por onde",
    whyUsed:
      "Define a chamada prática de cada peça: o que a pessoa fará em seguida e onde ela clica, liga ou vai.",
  },
  {
    questionNumber: 84,
    label: "Explicação da ideia em até 150 palavras",
    whyUsed:
      "Serve como texto-base de apresentação do programa para moradores, imprensa e parceiros que nunca ouviram falar da ideia.",
  },
  {
    questionNumber: 85,
    label: "Mensagem mais importante em uma frase",
    whyUsed:
      "Vira a frase central do programa, mantida com consistência em campanhas, falas e materiais de divulgação.",
  },
  {
    questionNumber: 86,
    label: "Outras mensagens em ordem de importância",
    whyUsed:
      "Organiza os argumentos de apoio em ordem de prioridade para discursos, notícias e postagens do programa.",
  },
  {
    questionNumber: 87,
    label: "Frase curta para guardar na memória",
    whyUsed:
      "Cria o lembrete curto da campanha, repetido em peças, encerramentos e falas públicas do programa.",
  },
  {
    questionNumber: 88,
    label: "História curta da situação, problema e mudança",
    whyUsed:
      "Dá forma concreta e humana à mensagem em apresentações, discursos e vídeos, sem expor dados pessoais de participantes.",
  },
  {
    questionNumber: 89,
    label: "Números que mostram o tamanho do problema e fontes",
    whyUsed:
      "Dá respaldo factual à divulgação e à justificativa do programa, sempre indicando de onde vêm os dados.",
  },
  {
    questionNumber: 90,
    label: "Palavras difíceis explicadas de forma simples",
    whyUsed:
      "Garante linguagem simples no programa e na divulgação, traduzindo termos técnicos sem alterar o sentido.",
  },
  {
    questionNumber: 91,
    label: "Perguntas que as pessoas farão e suas respostas",
    whyUsed:
      "Alimenta as perguntas frequentes do programa e padroniza as respostas de voluntários, atendentes e canais oficiais.",
  },
  {
    questionNumber: 92,
    label: "Notícia sobre a ideia: título e parágrafo",
    whyUsed:
      "Texto pronto para imprensa, portais e boletins, já respondendo ao quê, quem, quando, onde, como e por quê.",
  },
  {
    questionNumber: 93,
    label: "Imagens que melhor descrevem a ideia",
    whyUsed:
      "Orienta a produção ou seleção de fotos e ilustrações para cartazes, postagens e vídeos do programa.",
  },
  {
    questionNumber: 94,
    label: "Roteiro do vídeo vertical de três minutos",
    whyUsed:
      "Roteiro da peça curta para vídeos verticais em redes sociais, com gancho inicial, blocos com tempo e chamada final.",
  },
  {
    questionNumber: 95,
    label: "Roteiro do vídeo horizontal de cinco minutos",
    whyUsed:
      "Roteiro do vídeo explicativo para site, reuniões comunitárias e apresentações, com falas por função e fontes dos números.",
  },
  {
    questionNumber: 96,
    label: "Roteiro do anúncio de televisão de um minuto",
    whyUsed:
      "Roteiro cena a cena para TV aberta, TV comunitária ou vídeo de um minuto, terminando com o endereço do programa.",
  },
  {
    questionNumber: 97,
    label: "Postagem com várias imagens e legenda",
    whyUsed:
      "Texto de cada imagem e legenda prontos para publicação em sequência nas redes sociais do programa.",
  },
  {
    questionNumber: 98,
    label: "Anúncio de rádio de 30 segundos",
    whyUsed:
      "Texto para locução em rádios comunitárias e comerciais dentro do tempo e do limite de palavras do enunciado.",
  },
  {
    questionNumber: 99,
    label: "Cartazes e folhetos: textos e imagem",
    whyUsed:
      "Conteúdo de título, imagem, frases e informações para impressão e afixação nos pontos de circulação dos públicos.",
  },
  {
    questionNumber: 100,
    label: "Jornada de quem quer participar no site",
    whyUsed:
      "Descreve no Anexo I os passos de quem quer participar pelo site do programa, da página inicial ao protocolo.",
  },
  {
    questionNumber: 101,
    label: "Jornadas para cada tipo de pessoa",
    whyUsed:
      "Detalha quais percursos e formulários cada público encontra no site do programa proposto.",
  },
  {
    questionNumber: 102,
    label: "O que acontece depois da inscrição",
    whyUsed:
      "Registra no Anexo I quem confere a inscrição, em que prazo e o que a pessoa vê em caso de aceite ou recusa.",
  },
  {
    questionNumber: 103,
    label: "Ordenação e votação de propostas no site",
    whyUsed:
      "Explica como o site do programa ordena e vota propostas, quando essa etapa fizer parte da regra escolhida.",
  },
  {
    questionNumber: 104,
    label: "Acompanhamento do resultado pela pessoa",
    whyUsed:
      "Descreve o fim da jornada: como a pessoa acompanha o resultado e recebe a resposta final.",
  },
  {
    questionNumber: 105,
    label: "Páginas públicas e página de doações",
    whyUsed:
      "Registra o que qualquer visitante encontra sem se inscrever, incluindo a página de doações prevista no Anexo I.",
  },
];

const PROMPT_BY_NUMBER = new Map<number, string>(
  Object.values(model.questions).map((question) => [question.number, question.prompt]),
);

const RESPONSE_LINES_BY_NUMBER = new Map<number, number | null>(
  Object.values(model.questions).map((question) => [question.number, question.responseLines]),
);

const GROUP_BY_QUESTION = new Map<number, CommunicationGroupSpec>(
  COMMUNICATION_GROUPS.flatMap((group) =>
    group.questionNumbers.map((questionNumber) => [questionNumber, group] as const),
  ),
);

export const COMMUNICATION_FIELDS: readonly CommunicationFieldSpec[] = FIELD_DRAFTS.map(
  (item) => {
    const group = GROUP_BY_QUESTION.get(item.questionNumber);
    if (!group) {
      throw new Error(`Pergunta ${item.questionNumber} sem grupo de divulgação.`);
    }
    const responseLines = RESPONSE_LINES_BY_NUMBER.get(item.questionNumber) ?? 3;
    return {
      field: `q${item.questionNumber}` as keyof CommunicationData,
      questionNumber: item.questionNumber,
      groupId: group.id,
      required: group.required,
      label: item.label,
      minRows: Math.min(6, Math.max(2, responseLines ?? 3)),
      whyUsed: item.whyUsed,
    };
  },
);

const FIELD_SPEC_BY_NUMBER = new Map<number, CommunicationFieldSpec>(
  COMMUNICATION_FIELDS.map((spec) => [spec.questionNumber, spec]),
);

const DISPLAY_INDEX_BY_NUMBER = new Map<number, number>(
  COMMUNICATION_FIELDS.map((spec, index) => [spec.questionNumber, index]),
);

function communicationQuestionFromError(error: FieldError): number | undefined {
  if (
    typeof error.questionNumber === "number" &&
    FIELD_SPEC_BY_NUMBER.has(error.questionNumber)
  ) {
    return error.questionNumber;
  }
  const match = /^(?:communication\.)?q(\d+)$/.exec(error.field);
  if (!match) return undefined;
  const numeric = Number(match[1]);
  return FIELD_SPEC_BY_NUMBER.has(numeric) ? numeric : undefined;
}

function localCommunicationErrors(
  draft: IdeaDraftV1,
  communication: CommunicationData,
): FieldError[] {
  const readiness = getKitReadiness({ ...draft, communication });
  return readiness.missing
    .filter(
      (item): item is MissingField & { questionNumber: number } =>
        item.kind === "question" &&
        typeof item.questionNumber === "number" &&
        item.questionNumber >= 80 &&
        item.questionNumber <= 99,
    )
    .map((item) => ({
      field: `q${item.questionNumber}`,
      questionNumber: item.questionNumber,
      code: "required",
      message: item.message,
    }));
}

const groupCardSx = {
  border: "1px solid var(--cq-border-default)",
  borderRadius: "var(--cq-radius-md)",
  px: { xs: 2, sm: 3 },
  pt: 2.5,
  pb: 3,
  mb: 3.5,
  bgcolor: "var(--cq-bg-surface)",
} as const;

const groupHeadingSx = {
  mt: 0,
  mb: 1.5,
  fontSize: "var(--cq-font-size-xl)",
  fontWeight: 700,
  lineHeight: 1.3,
  color: "text.primary",
} as const;

const FIELD_INPUT_SX = { fontSize: "16px", lineHeight: 1.5 } as const;

interface CommunicationQuestionFieldProps {
  spec: CommunicationFieldSpec;
  value: string;
  fieldError?: FieldError;
  onFieldChange(field: keyof CommunicationData, value: string): void;
}

const CommunicationQuestionField = memo(function CommunicationQuestionField({
  spec,
  value,
  fieldError,
  onFieldChange,
}: CommunicationQuestionFieldProps) {
  const inputId = `communication-${spec.field}`;
  const hintId = `${inputId}-hint`;
  const whyId = `${inputId}-why`;
  const errorId = `${inputId}-error`;
  const describedBy = [hintId, whyId, ...(fieldError ? [errorId] : [])].join(" ");
  const officialPrompt = PROMPT_BY_NUMBER.get(spec.questionNumber) ?? "";

  return (
    <Box
      data-communication-question={spec.questionNumber}
      sx={{ mb: 3.5, "&:last-of-type": { mb: 0 } }}
    >
      <TextField
        id={inputId}
        name={spec.field}
        label={`Pergunta ${spec.questionNumber}: ${spec.label}`}
        required={spec.required}
        fullWidth
        multiline
        minRows={spec.minRows}
        value={value}
        onChange={(event) => onFieldChange(spec.field, event.target.value)}
        error={Boolean(fieldError)}
        slotProps={{
          htmlInput: {
            "aria-describedby": describedBy,
          },
          input: {
            sx: FIELD_INPUT_SX,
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
        sx={{ mt: 1, mb: 1 }}
      >
        {spec.required ? "" : "Opcional · não impede o kit. "}
        {`Pergunta ${spec.questionNumber} do Anexo I: ${officialPrompt}`}
      </Typography>

      <Typography
        id={whyId}
        component="p"
        variant="body2"
        sx={{
          m: 0,
          color: "text.primary",
          p: 1.5,
          bgcolor: "var(--cq-color-primary-50)",
          borderRadius: "var(--cq-radius-sm)",
        }}
      >
        <Typography component="strong" sx={{ fontWeight: 700, color: "var(--cq-link)" }}>
          Onde será usada:
        </Typography>{" "}
        {spec.whyUsed}
      </Typography>
    </Box>
  );
});

export function CommunicationStep({ draft, dispatch, errors, onContinue, onBack }: StepProps) {
  const [localCommunication, setLocalCommunication] = useState<CommunicationData>(
    draft.communication,
  );
  const [lastDraftCommunication, setLastDraftCommunication] = useState<CommunicationData>(
    draft.communication,
  );
  if (lastDraftCommunication !== draft.communication) {
    setLastDraftCommunication(draft.communication);
    setLocalCommunication(draft.communication);
  }
  const communicationRef = useRef<CommunicationData>(localCommunication);
  communicationRef.current = localCommunication;

  const [localErrors, setLocalErrors] = useState<FieldError[]>([]);
  const [, setSubmitAttempt] = useState(0);
  const focusFirstErrorPendingRef = useRef(false);
  const formRef = useRef<HTMLFormElement | null>(null);

  useEffect(() => {
    setLocalErrors((current) => (current.length === 0 ? current : []));
    focusFirstErrorPendingRef.current = false;
  }, [draft.proposalId]);

  const errorByQuestion = new Map<number, FieldError>();
  for (const error of errors) {
    const questionNumber = communicationQuestionFromError(error);
    if (questionNumber !== undefined && !errorByQuestion.has(questionNumber)) {
      errorByQuestion.set(questionNumber, error);
    }
  }
  for (const error of localErrors) {
    const questionNumber = communicationQuestionFromError(error);
    if (questionNumber !== undefined && !errorByQuestion.has(questionNumber)) {
      errorByQuestion.set(questionNumber, error);
    }
  }

  const activeErrors = Array.from(errorByQuestion.values()).sort(
    (a, b) =>
      (DISPLAY_INDEX_BY_NUMBER.get(a.questionNumber ?? 0) ?? 999) -
      (DISPLAY_INDEX_BY_NUMBER.get(b.questionNumber ?? 0) ?? 999),
  );

  useEffect(() => {
    if (!focusFirstErrorPendingRef.current) return;
    if (activeErrors.length === 0) {
      focusFirstErrorPendingRef.current = false;
      return;
    }
    const firstQuestion = activeErrors[0].questionNumber;
    const targetId = `communication-q${firstQuestion}`;
    const target =
      formRef.current?.querySelector<HTMLElement>(`#${targetId}`) ??
      document.getElementById(targetId);
    if (target) {
      target.focus();
      focusFirstErrorPendingRef.current = false;
    }
  });

  const handleChange = useCallback(
    (field: keyof CommunicationData, value: string) => {
      focusFirstErrorPendingRef.current = false;
      const nextCommunication: CommunicationData = { ...communicationRef.current, [field]: value };
      communicationRef.current = nextCommunication;
      setLocalCommunication(nextCommunication);
      setLocalErrors((current) => current.filter((error) => error.field !== field));
      dispatch({ type: "setCommunication", field, value });
    },
    [dispatch],
  );

  function handleSubmit(event: SyntheticEvent<HTMLFormElement>) {
    event.preventDefault();
    const nextLocalErrors = localCommunicationErrors(draft, communicationRef.current);
    const nextQuestions = new Set<number>();
    for (const error of errors) {
      const questionNumber = communicationQuestionFromError(error);
      if (questionNumber !== undefined) nextQuestions.add(questionNumber);
    }
    for (const error of nextLocalErrors) {
      if (error.questionNumber !== undefined) nextQuestions.add(error.questionNumber);
    }
    focusFirstErrorPendingRef.current = nextQuestions.size > 0;
    setLocalErrors(nextLocalErrors);
    setSubmitAttempt((count) => count + 1);
    onContinue();
  }

  function renderField(spec: CommunicationFieldSpec) {
    return (
      <CommunicationQuestionField
        key={spec.field}
        spec={spec}
        value={localCommunication[spec.field]}
        fieldError={errorByQuestion.get(spec.questionNumber)}
        onFieldChange={handleChange}
      />
    );
  }

  return (
    <Box
      component="form"
      ref={formRef}
      onSubmit={handleSubmit}
      noValidate
      aria-labelledby="communication-step-heading"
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
        Divulgação e jornada do site · ideia em construção
      </Typography>

      <Typography
        component="h2"
        id="communication-step-heading"
        variant="h4"
        tabIndex={-1}
        sx={{
          mb: 2,
          fontSize: { xs: "1.75rem", md: "2.25rem" },
          lineHeight: 1.16,
          letterSpacing: "-0.02em",
        }}
      >
        Como contar à cidade
      </Typography>

      <Typography
        component="p"
        color="text.secondary"
        sx={{ maxWidth: "68ch", mb: 2 }}
      >
        Planeje como as pessoas vão conhecer o programa. As perguntas de 80 a 99 são necessárias para gerar o kit completo e estão reunidas em pequenos grupos; as de 100 a 105 formam uma seção opcional sobre o site do programa proposto.
      </Typography>

      <Typography
        component="p"
        color="text.secondary"
        sx={{ maxWidth: "68ch", mb: 3.5 }}
      >
        Escreva em linguagem simples e sem expor dados pessoais de terceiros. Não pedimos contato pessoal nem informações de protocolo neste capítulo: essas etapas pertencem à fase posterior e ficam em branco na exportação inicial. Suas respostas ficam neste navegador e não são enviadas a servidores nem a IAs.
      </Typography>

      {activeErrors.length > 0 ? (
        <Alert severity="error" role="alert" sx={{ mb: 3.5 }}>
          <Typography component="p" sx={{ m: 0, fontWeight: 700 }}>
            {`Revise ${activeErrors.length} ${
              activeErrors.length === 1
                ? "resposta pendente antes de continuar"
                : "respostas pendentes antes de continuar"
            }. Suas respostas já preenchidas foram mantidas.`}
          </Typography>
          <Typography component="p" variant="body2" sx={{ m: 0, mt: 0.5 }}>
            Preencha as perguntas de 80 a 99 indicadas abaixo. Você também pode baixar o rascunho em JSON na revisão antes de concluir tudo.
          </Typography>
        </Alert>
      ) : null}

      {COMMUNICATION_GROUPS.map((group) => {
        const headingId = `communication-group-${group.id}`;
        const purposeId = `${headingId}-purpose`;
        const specs = group.questionNumbers
          .map((questionNumber) => FIELD_SPEC_BY_NUMBER.get(questionNumber))
          .filter((spec): spec is CommunicationFieldSpec => spec !== undefined);

        return (
          <Box
            key={group.id}
            component="section"
            aria-labelledby={headingId}
            aria-describedby={purposeId}
            sx={groupCardSx}
          >
            <Typography component="h3" id={headingId} variant="h5" sx={groupHeadingSx}>
              {group.title}
            </Typography>
            <Typography
              id={purposeId}
              component="p"
              variant="body2"
              color="text.secondary"
              sx={{ mt: 0, mb: 3, maxWidth: "70ch" }}
            >
              {group.purpose}
            </Typography>
            {specs.map(renderField)}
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

export default CommunicationStep;
