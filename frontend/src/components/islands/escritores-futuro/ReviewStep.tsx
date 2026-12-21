import {
  useEffect,
  useRef,
  useState,
  type KeyboardEvent,
  type ReactNode,
} from "react";
import Alert from "@mui/material/Alert";
import Box from "@mui/material/Box";
import Button from "@mui/material/Button";
import Typography from "@mui/material/Typography";

import model from "../../../data/escritores-futuro/anexo-i.generated.json";
import { getInstrumentDefinition, instrumentCatalog } from "../../../lib/escritores-futuro/catalog";
import { serializeDraft } from "../../../lib/escritores-futuro/draft";
import { sanitizeLocationForStatus } from "../../../lib/escritores-futuro/location";
import {
  actionTagLabels,
  participantTagLabels,
} from "../../../lib/escritores-futuro/instrument-rules";
import type { StepId } from "../../../lib/escritores-futuro/onboarding-state";
import type { getKitReadiness } from "../../../lib/escritores-futuro/readiness";
import type {
  IdeaDraftV1,
  InstrumentDefinition,
  KitDocumentKind,
  KitDocumentRef,
} from "../../../lib/escritores-futuro/types";
import { COMMUNICATION_FIELDS, COMMUNICATION_GROUPS } from "./CommunicationStep";

export type KitReadiness = ReturnType<typeof getKitReadiness>;

export interface ReviewStepProps {
  draft: IdeaDraftV1;
  readiness: KitReadiness;
  documents: KitDocumentRef[];
  onEdit(step: StepId): void;
  onDownloadDraft(): void;
  onDownloadKit(): void;
  onClear(): void;
}

export interface KitSizeEstimate {
  knownBytes: number;
  estimatedZipBytes: number;
}

const CONCEPT_ITEMS: readonly { field: keyof IdeaDraftV1["concept"]; questionNumber: number; label: string }[] = [
  { field: "q72", questionNumber: 72, label: "Nome da ideia" },
  { field: "q73", questionNumber: 73, label: "O problema, com suas palavras" },
  { field: "q74", questionNumber: 74, label: "Público e prioridade de atendimento" },
  { field: "q75", questionNumber: 75, label: "Local da ideia" },
  { field: "q76", questionNumber: 76, label: "Solução passo a passo" },
  { field: "q77", questionNumber: 77, label: "Mudança esperada" },
  { field: "q78", questionNumber: 78, label: "Benefício para a cidade" },
  { field: "q79", questionNumber: 79, label: "Pessoas e organizações que podem ajudar" },
];

const GENERATED_KIT_FILES: readonly { name: string; description: string }[] = [
  {
    name: "LEIA-PRIMEIRO.md",
    description:
      "Guia humano de continuação: ordem das conversas e comandos literais. É para você ler, sem anexar às conversas.",
  },
  {
    name: "conceituacao.md",
    description: "Texto legível da ideia, local, público, resultado, parceiros e pontos em aberto para consulta.",
  },
  {
    name: "ideia.json",
    description: "Rascunho estruturado completo, usado também como backup e retomada futura.",
  },
  {
    name: "anexo_I_preenchido.docx",
    description:
      "Anexo I preenchido na ordem oficial, com instruções incorporadas para a IA e perguntas de protocolo em branco.",
  },
  {
    name: "local.geojson",
    description: "Seleção geográfica em WGS 84 com os dados públicos permitidos, fonte e data de atualização.",
  },
  {
    name: "manifest.json",
    description: "Manifesto com papel de cada arquivo, sequência de uso e hashes SHA-256 da entrega e da fonte.",
  },
];

const KIND_LABEL: Record<KitDocumentKind, string> = {
  "anexo-i": "Anexo I — edição web",
  "anexo-ii": "Anexo II — edição web",
  "regras-comuns": "Anexo III — regras comuns",
  caderno: "Anexo III — caderno",
};

export interface KnownAnnexSize {
  name: string;
  bytes: number;
}

// Snapshot transitório dos bytes públicos atuais (Markdown canônico);
// a Task 3 passa a ler `bytes` do catálogo e remove esta tabela manual.
export const KNOWN_ANNEX_BYTES: Readonly<Record<string, KnownAnnexSize>> = {
"13cd799bf5fee61cd1761641c36fc626d387b33f803dcffa89110b898307df63": { name: "02_anexo_I_rascunho_da_ideia.md", bytes: 288746 },
  "9a23cdc8d6a87e12af1f99957a2bb84c4a597757596a59fc0b9dc16606cc007c": { name: "03_anexo_II_procedimentos_e_exigencias_legais.md", bytes: 537686 },
  "f0a05cb6a9f2f6061754658eec6b41b422fee56395978c95d51602c37d08dc47": { name: "anexo_III_caderno_documento_06.md", bytes: 246994 },
  "cc84c59217431f5bc19a1add439b8e2a02b72989e800866d8daa5b413de99a39": { name: "anexo_III_caderno_documento_10.md", bytes: 143803 },
  "f3b48cfd8d8917409caf89d00a1da6572ea8f032c46581e221d962cf377983c3": { name: "anexo_III_caderno_documento_11.md", bytes: 29223 },
  "2e53d7662ae0b02aec146ac17c1684a1e078c9576056ab920b9d6d41b0db7d2c": { name: "anexo_III_caderno_documento_12.md", bytes: 23798 },
  "bd73343f18670183afacda8fae66d3c0a72512e3f729198af2f90e1deadb2464": { name: "anexo_III_caderno_documento_13.md", bytes: 51276 },
  "b1ebf38e108a503ece50afe48e895e74f42be625b5462d2c996fc45537ae7c42": { name: "anexo_III_caderno_documento_18.md", bytes: 160049 },
  "c786bc1a54ed12e7e4733fddb8aa542fd81796c7b9a69f7870a232b5975aca29": { name: "anexo_III_caderno_documento_21.md", bytes: 43782 },
  "1fbe834f8f6039d621f986f866bb13283e648a8bb6e33a7cace810484babf7b1": { name: "anexo_III_caderno_documento_24.md", bytes: 237920 },
  "83f8ba3f3f45164ce7920a29bae4d7db9ea31aeb506490999fe89ba5070dbd7c": { name: "anexo_III_caderno_documento_31.md", bytes: 192240 },
  "62dd5ee2145dbe77fed0a7f1bdfa888a16070cb7fe9bfcb49eef3524a73301bb": { name: "anexo_III_caderno_documento_32.md", bytes: 46306 },
  "2422ea442602887ce72b8488c798135db8d497fdd33aaf6cd04813c61513e51d": { name: "anexo_III_caderno_documento_36.md", bytes: 172552 },
  "05be2a7458d998a176257491faea89a99bdaa4facc1335504847274a0622141f": { name: "anexo_III_caderno_documento_37.md", bytes: 170569 },
  "8cf1d488837627081d7734dbf8d7f9e6074b0bf90f9a8fa072a2fecab8bf08d0": { name: "anexo_III_caderno_documento_48.md", bytes: 255671 },
  "b675e9cf8fecab04c11caf099465881fdcd6130a6f9bdf94a727c0582728cf97": { name: "anexo_III_caderno_documento_49.md", bytes: 284601 },
  "2816d5b2277bbfc4414e62d76774e50ac460821d0c50458e64a9e397ae46cc24": { name: "anexo_III_caderno_documento_50.md", bytes: 198982 },
  "35b9a0ec57a04e6925f0f681effd1a6073f2f49d162214db9a6df83da39ed633": { name: "anexo_III_caderno_documento_51.md", bytes: 222343 },
  "a9fea123b0cb1fb90949abb73d3351b64fac768140da2cd59597e9c341737186": { name: "anexo_III_caderno_documento_52.md", bytes: 30972 },
  "3644a9eb55d5c5703ab6297cf9f8b343971a31bbc487ce6d371ff096455ddc4f": { name: "anexo_III_caderno_documento_53.md", bytes: 31680 },
  "b2b10b96224c393d3ff434db86bdbe999479bff21a4e2c4219cad52734998466": { name: "anexo_III_caderno_documentos_01_a_05_e_07.md", bytes: 302779 },
  "19eefc1d1d4d203d873a1bc331c294f824a1dbf3b46f33fbc3632581a5c8a7cf": { name: "anexo_III_caderno_documentos_08_e_09.md", bytes: 108886 },
  "ee836f0b524c9e0b823e30fd6a9b625cbe4cb83888a93f0a97d4b620836b10d4": { name: "anexo_III_caderno_documentos_14_a_17.md", bytes: 88988 },
  "676082738a61cc318746ad95369dd66e327d52843d2907b6e988b4305bc54998": { name: "anexo_III_caderno_documentos_19_e_20.md", bytes: 158523 },
  "ca14925f8df2d5da1aa85992b2657dfab743a1c6829e754fe78b3e7ca2c4e854": { name: "anexo_III_caderno_documentos_22_e_23.md", bytes: 346051 },
  "6d2870dac9257731604ed818207cb28f1facc4343073262fa0fd4c8f68cfe7e5": { name: "anexo_III_caderno_documentos_25_e_26.md", bytes: 211394 },
  "f4599842d2a8cc6b403f3949e3ea7e8f8795c175baef408d5b8d5781dbbb8a6a": { name: "anexo_III_caderno_documentos_27_a_29.md", bytes: 81413 },
  "31c55f214d6ac943f77cbb71260c37ca2c3af465e52dcb6080091d0bd35d3dc1": { name: "anexo_III_caderno_documentos_30_33_46_e_47.md", bytes: 157606 },
  "9bc3fcdd4ae889ac89f3c5cfe895cc52b6375751894c9a46f3a905182cb3e451": { name: "anexo_III_caderno_documentos_34_e_35.md", bytes: 49975 },
  "9a0cb8fa3c0fda4ec81d875983082ed5621ca64eaf5f081f8d0fd3d776396455": { name: "anexo_III_caderno_documentos_38_a_41.md", bytes: 392925 },
  "b7ac4c92b6bff8289519ed141d9501df1470fb8bf4d778b4bc731123814be84f": { name: "anexo_III_caderno_documentos_42_a_45.md", bytes: 173405 },
  "535096489136f3589f089d1fc72b952fbcb9ff4b9ababc22c8f59405e6b61872": { name: "anexo_III_regras_comuns.md", bytes: 306170 },
};

const CATALOG_DOCUMENT_BY_SHA256 = new Map(model.documents.map((doc) => [doc.sha256, doc]));

const ESTIMATED_SIZE_BY_NAME: ReadonlyMap<string, number> = new Map(
  Object.values(KNOWN_ANNEX_BYTES).map((entry) => [entry.name, entry.bytes]),
);

const TEMPLATE_ANEXO_I_BYTES = 100_139;
const ESTIMATED_UNMAPPED_DOCX_BYTES = 60_000;

const LOCATION_SOURCE_LABEL: Record<NonNullable<IdeaDraftV1["location"]["source"]>, string> = {
  manual: "Informado manualmente",
  osm: "Ponto selecionado no OpenStreetMap",
  municipal: "Imóvel selecionado na base municipal",
};

const READINESS_DISABLED_DESC_ID = "review-zip-disabled-reason";
const CLEAR_TRIGGER_ID = "review-clear-draft-trigger";

function isBlank(value: unknown): value is string {
  return typeof value !== "string" || value.trim().length === 0;
}

function utf8Bytes(text: string): number {
  return new TextEncoder().encode(text).length;
}

function uniqueByName(documents: readonly KitDocumentRef[]): KitDocumentRef[] {
  const seen = new Set<string>();
  const result: KitDocumentRef[] = [];
  for (const document of documents) {
    if (seen.has(document.name)) continue;
    seen.add(document.name);
    result.push(document);
  }
  return result;
}

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1).replace(".", ",")} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2).replace(".", ",")} MB`;
}

export function estimateKitSizes(
  draft: IdeaDraftV1,
  documents: readonly KitDocumentRef[],
): KitSizeEstimate {
  const knownJsonBytes = utf8Bytes(serializeDraft(draft));
  let knownAnnexBytes = 0;
  let estimatedExtraAnnexBytes = 0;

  for (const document of uniqueByName(documents)) {
    const knownEntry = KNOWN_ANNEX_BYTES[document.sha256];
    const catalogEntry = CATALOG_DOCUMENT_BY_SHA256.get(document.sha256);
    const isMeasured =
      knownEntry !== undefined &&
      knownEntry.name === document.name &&
      catalogEntry !== undefined &&
      catalogEntry.name === document.name;

    if (isMeasured && knownEntry) {
      knownAnnexBytes += knownEntry.bytes;
    } else {
      estimatedExtraAnnexBytes +=
        ESTIMATED_SIZE_BY_NAME.get(document.name) ?? ESTIMATED_UNMAPPED_DOCX_BYTES;
    }
  }

  const answerParts = [
    ...Object.values(draft.concept ?? {}),
    ...Object.values(draft.communication ?? {}),
    ...Object.values(draft.execution?.answers ?? {}),
  ].filter((value): value is string => typeof value === "string" && value.length > 0);
  const answerBytes = utf8Bytes(answerParts.join("\n"));
  const locationBytes = utf8Bytes(JSON.stringify(draft.location ?? {}));

  const estimatedGeneratedBytes =
    TEMPLATE_ANEXO_I_BYTES +
    answerBytes +
    Math.round(answerBytes * 0.4) +
    4096 +
    locationBytes +
    2048 +
    estimatedExtraAnnexBytes;

  const knownBytes = knownJsonBytes + knownAnnexBytes;
  return {
    knownBytes,
    estimatedZipBytes: knownBytes + estimatedGeneratedBytes,
  };
}

function slugifyIdeaName(value: string): string {
  return value
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 48);
}

function suggestedZipName(draft: IdeaDraftV1): string {
  const slug = slugifyIdeaName(draft.concept.q72) || "ideia";
  const datePart = draft.updatedAt.slice(0, 10) || draft.createdAt.slice(0, 10) || "rascunho";
  return `escritores-do-futuro-${slug}-${datePart}.zip`;
}

const sectionSx = {
  mb: 4,
  p: { xs: 2, sm: 3 },
  bgcolor: "var(--cq-bg-surface)",
  border: "1px solid var(--cq-border-default)",
  borderRadius: "var(--cq-radius-md)",
} as const;

const sectionHeaderRowSx = {
  display: "flex",
  flexWrap: "wrap",
  alignItems: "center",
  justifyContent: "space-between",
  gap: 1.5,
  mb: 2,
} as const;

const sectionHeadingSx = {
  m: 0,
  fontSize: "var(--cq-font-size-xl)",
  fontWeight: 700,
  lineHeight: 1.25,
  color: "text.primary",
} as const;

const editButtonSx = {
  minHeight: "48px",
  px: 2.5,
  py: 0.5,
  whiteSpace: "nowrap",
} as const;

const dtSx = {
  pt: 1.5,
  fontSize: "var(--cq-font-size-sm)",
  fontWeight: 700,
  color: "text.secondary",
} as const;

const ddSx = {
  m: 0,
  mt: 0.5,
  pb: 1.5,
  borderBottom: "1px solid var(--cq-border-default)",
  whiteSpace: "pre-wrap",
  overflowWrap: "anywhere",
  color: "text.primary",
} as const;

function DefinitionRow({ label, children }: { label: string; children: ReactNode }) {
  return (
    <>
      <Box component="dt" sx={dtSx}>
        {label}
      </Box>
      <Box component="dd" sx={ddSx}>
        {children}
      </Box>
    </>
  );
}

function resolveInstrumentDefinitions(selectedIds: readonly string[]): InstrumentDefinition[] {
  const byId = new Map(instrumentCatalog.map((item) => [item.instrumentId, item]));
  return selectedIds.map((id) => byId.get(id) ?? getInstrumentDefinition(id)).filter(
    (item): item is InstrumentDefinition => item !== undefined,
  );
}

export function ReviewStep({
  draft,
  readiness,
  documents,
  onEdit,
  onDownloadDraft,
  onDownloadKit,
  onClear,
}: ReviewStepProps) {
  const [confirmingClear, setConfirmingClear] = useState(false);
  const triggerRef = useRef<HTMLButtonElement | null>(null);
  const confirmMessageRef = useRef<HTMLParagraphElement | null>(null);

  useEffect(() => {
    if (confirmingClear) {
      confirmMessageRef.current?.focus();
    }
  }, [confirmingClear]);

  function handleCancelClear() {
    setConfirmingClear(false);
    triggerRef.current?.focus();
  }

  function handleConfirmClear() {
    setConfirmingClear(false);
    onClear();
  }

  function handleConfirmKeyDown(event: KeyboardEvent<HTMLElement>) {
    if (event.key === "Escape") {
      event.preventDefault();
      handleCancelClear();
    }
  }

  const uniqueDocuments = uniqueByName(documents);
  const sizes = estimateKitSizes(draft, uniqueDocuments);
  const zipFilename = suggestedZipName(draft);
  const selectedInstruments = draft.execution.selectedInstruments ?? [];
  const instrumentDefinitions = resolveInstrumentDefinitions(selectedInstruments);
  const location = sanitizeLocationForStatus(draft.location);
  const openQuestions = draft.openQuestions ?? [];
  const commonRuleAnswer = draft.execution.answers?.["71"];
  const commonRuleText = !isBlank(commonRuleAnswer)
    ? commonRuleAnswer
    : !isBlank(draft.execution.justification)
      ? draft.execution.justification
      : null;

  const communicationByGroup = COMMUNICATION_GROUPS.map((group) => ({
    group,
    fields: group.questionNumbers
      .map((questionNumber) =>
        COMMUNICATION_FIELDS.find((spec) => spec.questionNumber === questionNumber),
      )
      .filter((spec): spec is (typeof COMMUNICATION_FIELDS)[number] => spec !== undefined),
  }));

  return (
    <Box sx={{ minWidth: 0 }}>
      <Typography
        component="h2"
        id="review-step-heading"
        variant="h4"
        tabIndex={-1}
        sx={{
          mb: 2,
          fontSize: { xs: "1.75rem", md: "2.25rem" },
          lineHeight: 1.16,
          letterSpacing: "-0.02em",
        }}
      >
        Revisão e download
      </Typography>

      <Typography
        component="p"
        color="text.secondary"
        sx={{ maxWidth: "68ch", mb: 3.5 }}
      >
        Confira abaixo o que será colocado no pacote. Você pode abrir qualquer capítulo para corrigir e voltar à revisão sem perder respostas, mesmo que ainda haja campos pendentes. Nada é enviado a servidores nem a fornecedores de IA.
      </Typography>

      <Box component="section" aria-labelledby="review-readiness-heading" sx={sectionSx}>
        <Typography component="h3" id="review-readiness-heading" variant="h5" sx={{ ...sectionHeadingSx, mb: 2 }}>
          Prontidão do kit
        </Typography>

        {readiness.ready ? (
          <Alert severity="success" role="status">
            <Typography component="p" sx={{ m: 0 }}>
              O kit completo está liberado para download: conceituação, local, instrumentos e divulgação têm todas as respostas obrigatórias. Seus dados continuam salvos neste navegador após baixar.
            </Typography>
          </Alert>
        ) : (
          <Alert severity="warning" role="status" sx={{ mb: 2 }}>
            <Typography component="p" sx={{ m: 0, fontWeight: 700 }}>
              O kit completo ainda não está pronto. Conclua as pendências obrigatórias abaixo para liberar o pacote ZIP.
            </Typography>
            <Typography
              id={READINESS_DISABLED_DESC_ID}
              component="p"
              variant="body2"
              sx={{ m: 0, mt: 0.5 }}
            >
              Não oferecemos um ZIP parcial apresentado como pronto para a IA: o pacote só é gerado quando as respostas obrigatórias estiverem completas. Você pode baixar o rascunho em JSON agora e continuar depois.
            </Typography>
          </Alert>
        )}

        {readiness.missing.length > 0 ? (
          <Box sx={{ mt: 2 }}>
            <Typography component="p" sx={{ m: 0, mb: 1, fontWeight: 700 }}>
              Pendências obrigatórias para liberar o kit completo:
            </Typography>
            <Box component="ul" sx={{ m: 0, pl: 2.5 }}>
              {readiness.missing.map((item, index) => (
                <Box component="li" key={`${item.kind}-${item.questionNumber ?? item.instrumentId ?? index}`} sx={{ mb: 0.75 }}>
                  {item.message}
                </Box>
              ))}
            </Box>
          </Box>
        ) : null}
      </Box>

      <Box component="section" aria-labelledby="review-concept-heading" sx={sectionSx}>
        <Box sx={sectionHeaderRowSx}>
          <Typography component="h3" id="review-concept-heading" variant="h5" sx={sectionHeadingSx}>
            Conceituação
          </Typography>
          <Button
            type="button"
            variant="outlined"
            onClick={() => onEdit("concept")}
            sx={editButtonSx}
          >
            Editar conceituação
          </Button>
        </Box>
        <Box component="dl" sx={{ m: 0 }}>
          {CONCEPT_ITEMS.map((item) => {
            const value = draft.concept[item.field];
            const content = isBlank(value)
              ? item.questionNumber === 75 && location.status === "unknown"
                ? "Ainda não sei o local"
                : "Ainda não respondida"
              : value;
            return (
              <DefinitionRow key={item.field} label={`Pergunta ${item.questionNumber} · ${item.label}`}>
                {content}
              </DefinitionRow>
            );
          })}
        </Box>
      </Box>

      <Box component="section" aria-labelledby="review-location-heading" sx={sectionSx}>
        <Box sx={sectionHeaderRowSx}>
          <Typography component="h3" id="review-location-heading" variant="h5" sx={sectionHeadingSx}>
            Local
          </Typography>
          <Button
            type="button"
            variant="outlined"
            onClick={() => onEdit("location")}
            sx={editButtonSx}
          >
            Editar local
          </Button>
        </Box>
        <Box component="dl" sx={{ m: 0 }}>
          <DefinitionRow label="Status do local">
            {location.status === "unknown" ? "Ainda não sei o local" : "Local informado"}
          </DefinitionRow>
          {!isBlank(location.text) ? (
            <DefinitionRow label="Descrição do local">{location.text}</DefinitionRow>
          ) : null}
          {!isBlank(location.address) ? (
            <DefinitionRow label="Endereço">{location.address}</DefinitionRow>
          ) : null}
          {!isBlank(location.neighborhood) ? (
            <DefinitionRow label="Bairro">{location.neighborhood}</DefinitionRow>
          ) : null}
          {!isBlank(location.reference) ? (
            <DefinitionRow label="Ponto de referência">{location.reference}</DefinitionRow>
          ) : null}
          {location.point ? (
            <DefinitionRow label="Coordenadas (WGS 84)">
              {`Longitude ${location.point[0]}, latitude ${location.point[1]}`}
            </DefinitionRow>
          ) : null}
          {!isBlank(location.registration) ? (
            <DefinitionRow label="Matrícula ou inscrição informada">{location.registration}</DefinitionRow>
          ) : null}
          {location.propertyId !== null && location.propertyId !== undefined ? (
            <DefinitionRow label="Identificação do imóvel municipal">{location.propertyId}</DefinitionRow>
          ) : null}
          {location.source ? (
            <DefinitionRow label="Origem da informação geográfica">
              {LOCATION_SOURCE_LABEL[location.source]}
            </DefinitionRow>
          ) : null}
          {location.sourceUpdatedAt ? (
            <DefinitionRow label="Atualização da fonte">{location.sourceUpdatedAt}</DefinitionRow>
          ) : null}
        </Box>
      </Box>

      <Box component="section" aria-labelledby="review-execution-heading" sx={sectionSx}>
        <Box sx={sectionHeaderRowSx}>
          <Typography component="h3" id="review-execution-heading" variant="h5" sx={sectionHeadingSx}>
            Instrumentos e execução
          </Typography>
          <Button
            type="button"
            variant="outlined"
            onClick={() => onEdit("execution")}
            sx={editButtonSx}
          >
            Editar instrumentos
          </Button>
        </Box>

        <Box component="dl" sx={{ m: 0, mb: 2 }}>
          {draft.execution.actionTags.length > 0 ? (
            <DefinitionRow label="Tipos de ação marcados">
              {draft.execution.actionTags.map((tag) => actionTagLabels[tag] ?? tag).join(", ")}
            </DefinitionRow>
          ) : null}
          {draft.execution.participantTags.length > 0 ? (
            <DefinitionRow label="Pessoas e organizações que participam">
              {draft.execution.participantTags.map((tag) => participantTagLabels[tag] ?? tag).join(", ")}
            </DefinitionRow>
          ) : null}
          <DefinitionRow label="Envolve construção ou reforma?">
            {draft.execution.hasWorks ? "Sim" : "Não"}
          </DefinitionRow>
        </Box>

        {instrumentDefinitions.length === 0 ? (
          <Typography component="p" sx={{ my: 2 }}>
            Nenhum instrumento confirmado. Escolha ao menos um instrumento e descreva a atividade para liberar o kit.
          </Typography>
        ) : (
          <Box component="ul" role="list" sx={{ listStyle: "none", p: 0, m: 0 }}>
            {instrumentDefinitions.map((definition) => {
              const answer = draft.execution.answers?.[String(definition.questionNumber)] ?? "";
              return (
                <Box
                  component="li"
                  role="listitem"
                  key={definition.instrumentId}
                  sx={{
                    py: 2,
                    borderTop: "1px solid var(--cq-border-default)",
                    listStyle: "none",
                  }}
                >
                  <Typography component="strong" sx={{ display: "block", fontWeight: 700, mb: 0.5 }}>
                    {definition.title}
                  </Typography>
                  <Typography component="p" variant="body2" color="text.secondary" sx={{ m: 0, mb: 1 }}>
                    {`Pergunta ${definition.questionNumber} · ${definition.cadernoLabel}`}
                  </Typography>
                  <Typography component="p" sx={{ m: 0, whiteSpace: "pre-wrap", overflowWrap: "anywhere" }}>
                    {isBlank(answer) ? "Ainda não respondida" : answer}
                  </Typography>
                </Box>
              );
            })}
          </Box>
        )}

        {commonRuleText !== null ? (
          <Box component="dl" sx={{ m: 0, mt: 2 }}>
            <DefinitionRow label="Regra comum para todos os editais (pergunta 71, opcional)">
              {commonRuleText}
            </DefinitionRow>
          </Box>
        ) : null}

        {draft.execution.hasWorks ? (
          <Box sx={{ mt: 2 }}>
            <Typography component="p" sx={{ m: 0, mb: 1, fontWeight: 700 }}>
              Detalhamento de obra respondido
            </Typography>
            <Box component="dl" sx={{ m: 0 }}>
              {Object.entries(draft.execution.answers ?? {})
                .filter(([key, value]) => {
                  const number = Number(key);
                  return Number.isInteger(number) && number >= 30 && number <= 53 && !isBlank(value);
                })
                .sort(([a], [b]) => Number(a) - Number(b))
                .map(([key, value]) => (
                  <DefinitionRow key={key} label={`Pergunta ${key} (obra)`}>
                    {value}
                  </DefinitionRow>
                ))}
            </Box>
            <Typography component="p" variant="body2" color="text.secondary" sx={{ mt: 1.5, mb: 0 }}>
              {`Atividades das perguntas de 30 a 53 ainda sem resposta aparecem nos pontos em aberto e não bloqueiam o pacote.`}
            </Typography>
          </Box>
        ) : null}
      </Box>

      <Box component="section" aria-labelledby="review-communication-heading" sx={sectionSx}>
        <Box sx={sectionHeaderRowSx}>
          <Typography component="h3" id="review-communication-heading" variant="h5" sx={sectionHeadingSx}>
            Divulgação e comunicação
          </Typography>
          <Button
            type="button"
            variant="outlined"
            onClick={() => onEdit("communication")}
            sx={editButtonSx}
          >
            Editar divulgação
          </Button>
        </Box>

        {communicationByGroup.map(({ group, fields }) => (
          <Box key={group.id} sx={{ mt: 2 }}>
            <Typography component="p" sx={{ m: 0, mb: 1, fontWeight: 700, color: "var(--cq-link)" }}>
              {group.title}
            </Typography>
            <Box component="dl" sx={{ m: 0 }}>
              {fields.map((spec) => {
                const rawValue = draft.communication[spec.field] ?? "";
                const content = isBlank(rawValue)
                  ? spec.required
                    ? "Ainda não respondida"
                    : "Não preenchida (opcional)"
                  : rawValue;
                return (
                  <DefinitionRow
                    key={spec.field}
                    label={`Pergunta ${spec.questionNumber} · ${spec.label}`}
                  >
                    {content}
                  </DefinitionRow>
                );
              })}
            </Box>
          </Box>
        ))}
      </Box>

      <Box component="section" aria-labelledby="review-open-questions-heading" sx={sectionSx}>
        <Typography component="h3" id="review-open-questions-heading" variant="h5" sx={{ ...sectionHeadingSx, mb: 1 }}>
          Perguntas em aberto
        </Typography>
        <Typography component="p" variant="body2" color="text.secondary" sx={{ m: 0, mb: 2 }}>
          Decisões adiadas e detalhes ainda sem resposta, como perguntas de obra deixadas em aberto. Eles não impedem o kit e acompanham você na revisão com a IA.
        </Typography>
        {openQuestions.length > 0 ? (
          <Box component="ul" role="list" sx={{ listStyle: "none", p: 0, m: 0 }}>
            {openQuestions.map((item, index) => (
              <Box
                component="li"
                role="listitem"
                key={`${item.questionNumber}-${index}`}
                sx={{ py: 1.5, borderTop: "1px solid var(--cq-border-default)", listStyle: "none" }}
              >
                <Typography component="strong" sx={{ display: "block", fontWeight: 700, fontSize: "var(--cq-font-size-sm)" }}>
                  {`Pergunta ${item.questionNumber}`}
                </Typography>
                <Typography component="p" sx={{ m: 0, mt: 0.5, overflowWrap: "anywhere" }}>
                  {item.message}
                </Typography>
              </Box>
            ))}
          </Box>
        ) : (
          <Typography component="p" sx={{ m: 0 }}>
            Nenhuma pergunta em aberto registrada neste rascunho.
          </Typography>
        )}
      </Box>

      <Box component="section" aria-labelledby="review-files-heading" sx={sectionSx}>
        <Typography component="h3" id="review-files-heading" variant="h5" sx={{ ...sectionHeadingSx, mb: 1.5 }}>
          Arquivos do kit
        </Typography>
        <Typography component="p" variant="body2" color="text.secondary" sx={{ m: 0, mb: 2 }}>
          {`O pacote completo reúne ${GENERATED_KIT_FILES.length + uniqueDocuments.length} arquivos com estes caminhos exatos dentro do ZIP, incluindo os ${uniqueDocuments.length} anexos em edição web selecionados.`}
        </Typography>

        <Box component="ul" role="list" sx={{ listStyle: "none", p: 0, m: 0 }}>
          {GENERATED_KIT_FILES.map((file) => (
            <Box
              component="li"
              role="listitem"
              key={file.name}
              sx={{ py: 1.25, borderTop: "1px solid var(--cq-border-default)", listStyle: "none" }}
            >
              <Typography
                component="code"
                sx={{
                  display: "block",
                  fontFamily: "var(--cq-font-family-mono)",
                  fontSize: "var(--cq-font-size-sm)",
                  fontWeight: 700,
                  overflowWrap: "anywhere",
                }}
              >
                {file.name}
              </Typography>
              <Typography component="p" variant="body2" color="text.secondary" sx={{ m: 0, mt: 0.25 }}>
                {file.description}
              </Typography>
            </Box>
          ))}
          {uniqueDocuments.map((document) => (
            <Box
              component="li"
              role="listitem"
              key={document.name}
              sx={{ py: 1.25, borderTop: "1px solid var(--cq-border-default)", listStyle: "none" }}
            >
              <Typography
                component="code"
                sx={{
                  display: "block",
                  fontFamily: "var(--cq-font-family-mono)",
                  fontSize: "var(--cq-font-size-sm)",
                  fontWeight: 700,
                  overflowWrap: "anywhere",
                }}
              >
                {`anexos/${document.name}`}
              </Typography>
              <Typography component="p" variant="body2" color="text.secondary" sx={{ m: 0, mt: 0.25 }}>
                {`${KIND_LABEL[document.kind] ?? "Documento do Anexo III"} · ${document.required ? "Obrigatório" : "Conforme os instrumentos confirmados"}`}
              </Typography>
            </Box>
          ))}
        </Box>

        <Box sx={{ mt: 2.5, pt: 2, borderTop: "2px solid var(--cq-border-default)" }}>
          <Typography
            component="p"
            data-known-bytes={String(sizes.knownBytes)}
            sx={{ m: 0, mb: 0.75, fontWeight: 700 }}
          >
            {`Tamanho conhecido antes da compressão do ZIP (JSON e anexos com SHA-256 conferido): ${formatBytes(sizes.knownBytes)}`}
          </Typography>
          <Typography
            component="p"
            data-estimated-bytes={String(sizes.estimatedZipBytes)}
            sx={{ m: 0, mb: 1, fontWeight: 700, color: "var(--cq-link)" }}
          >
            {`Tamanho estimado do ZIP completo: aproximadamente ${formatBytes(sizes.estimatedZipBytes)}`}
          </Typography>
          <Typography component="p" variant="body2" color="text.secondary" sx={{ m: 0 }}>
            Os bytes com medida exata são de arquivos de origem antes de montar o pacote, contados somente quando o SHA-256 confere com a edição atual do catálogo. A estimativa única projeta o tamanho do arquivo ZIP final, já com o documento preenchido, o guia, o GeoJSON e o manifesto, e só pode ser confirmada depois de gerar o pacote.
          </Typography>
        </Box>
      </Box>

      <Box component="section" aria-labelledby="review-download-heading" sx={sectionSx}>
        <Typography component="h3" id="review-download-heading" variant="h5" sx={{ ...sectionHeadingSx, mb: 1.5 }}>
          Download e próximos passos
        </Typography>
        <Typography component="p" variant="body2" color="text.secondary" sx={{ m: 0, mb: 1 }}>
          {`Nome sugerido para o pacote: ${zipFilename}`}
        </Typography>
        <Typography component="p" variant="body2" color="text.secondary" sx={{ m: 0, mb: 2 }}>
          O pacote é para continuar em uma ferramenta de IA de sua escolha, desde que ela consiga ler os anexos e gerar arquivos nos formatos exigidos pelos anexos. O site não executa IA, não emite parecer jurídico e não substitui a revisão humana.
        </Typography>

        <Box component="ol" sx={{ m: 0, mb: 3, pl: 3 }}>
          <Box component="li" sx={{ mb: 1 }}>
            Primeira conversa: abra uma conversa nova na IA escolhida e anexe somente o Anexo I preenchido e a edição web do Anexo II. Não anexe cadernos do Anexo III, não anexe o guia humano e não escreva comando; as instruções incorporadas ao próprio documento orientam o início automático.
          </Box>
          <Box component="li" sx={{ mb: 1 }}>
            Revisão humana obrigatória: confira e revise o Anexo II produzido e o relatório de preenchimento, corrigindo dados assumidos e pontos de atenção diretamente no arquivo antes de prosseguir.
          </Box>
          <Box component="li" sx={{ mb: 1 }}>
            Nova conversa para o Anexo III: abra outra conversa, anexe o Anexo I, o Anexo II já revisado por você, as regras comuns e o primeiro caderno indicados no guia, e digite exatamente Iniciar.
          </Box>
          <Box component="li" sx={{ mb: 0 }}>
            Continuidade: nas conversas seguintes use Continuar e os cadernos indicados no guia; os arquivos de passagem em texto puro são produzidos pela IA ao longo do trabalho, fora do pacote inicial.
          </Box>
        </Box>

        {!readiness.ready ? (
          <Typography id="review-zip-disabled-note" component="p" variant="body2" color="text.secondary" sx={{ mb: 2 }}>
            O botão do kit completo permanece desativado até que as pendências obrigatórias sejam concluídas. O download do rascunho em JSON está sempre liberado.
          </Typography>
        ) : null}

        <Box
          sx={{
            display: "flex",
            flexDirection: { xs: "column", sm: "row" },
            flexWrap: "wrap",
            gap: 2,
            alignItems: { xs: "stretch", sm: "center" },
          }}
        >
          <Button
            type="button"
            variant="contained"
            disabled={!readiness.ready}
            onClick={() => onDownloadKit()}
            aria-describedby={
              !readiness.ready
                ? `${READINESS_DISABLED_DESC_ID} review-zip-disabled-note`
                : undefined
            }
            sx={{ minHeight: "48px", px: 3 }}
          >
            Baixar kit completo
          </Button>
          <Button
            type="button"
            variant="outlined"
            onClick={() => onDownloadDraft()}
            sx={{ minHeight: "48px", px: 3 }}
          >
            Baixar rascunho em JSON
          </Button>
        </Box>
        <Typography component="p" variant="body2" color="text.secondary" sx={{ mt: 2, mb: 0 }}>
          Fazer downloads não apaga nem substitui o rascunho deste navegador. Guarde o arquivo JSON se quiser retomar depois ou continuar em outro computador.
        </Typography>
      </Box>

      <Box component="section" aria-labelledby="review-privacy-heading" sx={{ ...sectionSx, mb: 0 }}>
        <Typography component="h3" id="review-privacy-heading" variant="h5" sx={{ ...sectionHeadingSx, mb: 1.5 }}>
          Privacidade e rascunho local
        </Typography>
        <Typography component="p" variant="body2" color="text.secondary" sx={{ m: 0, mb: 2 }}>
          Suas respostas ficam apenas neste navegador. Em computador compartilhado, baixe o rascunho em JSON antes de apagar o armazenamento local para não perder sua cópia de trabalho. O site nunca apaga o rascunho automaticamente após um download.
        </Typography>

        <Button
          id={CLEAR_TRIGGER_ID}
          ref={triggerRef}
          type="button"
          variant="outlined"
          color="error"
          onClick={() => setConfirmingClear(true)}
          sx={{ minHeight: "48px", px: 3 }}
        >
          Apagar rascunho deste navegador
        </Button>

        {confirmingClear ? (
          <Box
            component="fieldset"
            onKeyDown={handleConfirmKeyDown}
            sx={{
              mt: 2.5,
              mb: 0,
              mx: 0,
              p: { xs: 2, sm: 3 },
              minWidth: 0,
              border: "2px solid var(--cq-color-error)",
              borderRadius: "var(--cq-radius-md)",
              bgcolor: "var(--cq-color-error-bg)",
            }}
          >
            <Box component="legend" sx={{ px: 1, fontWeight: 700, color: "var(--cq-color-error)" }}>
              Exclusão do rascunho
            </Box>
            <Typography
              ref={confirmMessageRef}
              component="p"
              tabIndex={-1}
              id="review-clear-confirm-desc"
              sx={{
                m: 0,
                mb: 2,
                color: "text.primary",
                outline: "none",
                "&:focus-visible": {
                  outline: "3px solid var(--cq-focus-ring)",
                  outlineOffset: "2px",
                },
              }}
            >
              A exclusão é permanente e remove do armazenamento local todas as respostas deste rascunho. Ela não pode ser desfeita nem o rascunho recuperado sem um arquivo JSON já baixado. Confirme se deseja apagar agora.
            </Typography>
            <Box sx={{ display: "flex", flexWrap: "wrap", gap: 2 }}>
              <Button
                type="button"
                variant="contained"
                color="error"
                onClick={handleConfirmClear}
                aria-describedby="review-clear-confirm-desc"
                sx={{ minHeight: "48px", px: 3 }}
              >
                Confirmar exclusão do rascunho
              </Button>
              <Button
                type="button"
                variant="outlined"
                onClick={handleCancelClear}
                sx={{ minHeight: "48px", px: 3 }}
              >
                Cancelar
              </Button>
            </Box>
          </Box>
        ) : null}
      </Box>
    </Box>
  );
}

export default ReviewStep;
