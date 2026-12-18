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

export const KNOWN_ANNEX_BYTES: Readonly<Record<string, KnownAnnexSize>> = {
  "20204adc94f04126b41aa972d8f5c49cc54e797ff27b66779f9f7d097e2897e4": { name: "02_anexo_I_rascunho_da_ideia.docx", bytes: 99959 },
  "3f13ca5b60345c43acf6f98cc1ecab1aefb1a87b575e29fb98b9d04560b0768b": { name: "03_anexo_II_procedimentos_e_exigencias_legais.docx", bytes: 183923 },
  "c4a8891a080ac4b89c9f331e223e664df803f8e4cc2385d95e3653564996296e": { name: "anexo_III_caderno_documento_06.docx", bytes: 122394 },
  "daf5ce818ba2179c1697816b32f0300ab120b45422e878a9cbe64043524f67ca": { name: "anexo_III_caderno_documento_10.docx", bytes: 78501 },
  "367c42dea49397fb9faef49482f2553930b6ed14bf0a3ae69ac1227d1897d9f1": { name: "anexo_III_caderno_documento_11.docx", bytes: 22439 },
  "2561219d351ca16fd6b3f9e85ce2e9132c5a95eb3297bdffed3a86aa2c6fdc38": { name: "anexo_III_caderno_documento_12.docx", bytes: 20099 },
  "9f4cc1c8e2da9095b809eee26caf02773d273a4b8e5870c5af4e026c0c655292": { name: "anexo_III_caderno_documento_13.docx", bytes: 32539 },
  "ef820d803814d2a3d68a96e3046ac8b6d89dd1115516d6e0c485ac92d74145e1": { name: "anexo_III_caderno_documento_18.docx", bytes: 87117 },
  "87468410bb46eb3d1088d6da6752c1502f35d10d27660d2539dd769a3af6d580": { name: "anexo_III_caderno_documento_21.docx", bytes: 29527 },
  "b84688784566da8fe230b56ab9c7f3538780ba5f18fb7a783e26aa601f8362fb": { name: "anexo_III_caderno_documento_24.docx", bytes: 110901 },
  "6139a82762a42e69af1138a3c28727b7faa535cef394a00c84c4dbd441a965f6": { name: "anexo_III_caderno_documento_31.docx", bytes: 94023 },
  "9a518efe8ec44912a6748be07a95b43ec177fe3e5ef15ee26871a30033ada8f3": { name: "anexo_III_caderno_documento_32.docx", bytes: 31463 },
  "3138b279549623da8d68977f9550ae21e763eb940c2a52416db7dca4132ac8c4": { name: "anexo_III_caderno_documento_36.docx", bytes: 83141 },
  "b9251784deded326aadaa47b698a45fe7abed91cb1443dbb36b6a25bea1eb2ec": { name: "anexo_III_caderno_documento_37.docx", bytes: 92694 },
  "7442ce339119b68b5a6bee130d47b0c7b33c33c6e0c299a4cb5b111a389b6ec4": { name: "anexo_III_caderno_documento_48.docx", bytes: 119264 },
  "d4be86545f472f4a3bfcacf2caad62f572862292fedc9d6e625e458641da86f8": { name: "anexo_III_caderno_documento_49.docx", bytes: 130927 },
  "d2c42d82666d1435649b81c8b27f1dc9370986684320ea16cb86460f4b394ae4": { name: "anexo_III_caderno_documento_50.docx", bytes: 104919 },
  "dfe4f8f67217776c442df1560e9453d9a07bc52f7d70a7adc13602731615bce3": { name: "anexo_III_caderno_documento_51.docx", bytes: 116362 },
  "86b3d14c373fcd5656655a510ded83eaf6d076c13d5b1753d4fe0e31dfef8db8": { name: "anexo_III_caderno_documento_52.docx", bytes: 23648 },
  "cc1e9241368fe59227b67e253e5289a83c849c51216fab4b5779e43eb4f62e1b": { name: "anexo_III_caderno_documento_53.docx", bytes: 23266 },
  "af4f178600100504e17dcdc6f5af0cc0667917953763d6b4945b55c514d793c2": { name: "anexo_III_caderno_documentos_01_a_05_e_07.docx", bytes: 136388 },
  "a834bc2f5b7dd82bee845ab42b54628b0af9cc058d9e0499b9cc23f0c7fcf1c2": { name: "anexo_III_caderno_documentos_08_e_09.docx", bytes: 53227 },
  "f01c4cd2fd9121bbe9268b53a11c6801c4f1ed6ec6a9487ace8f32c61cc701ac": { name: "anexo_III_caderno_documentos_14_a_17.docx", bytes: 47562 },
  "1ba78bd2376a579320cb4675d5517b41ab5ce2c28a82df3bcca913690d7edad6": { name: "anexo_III_caderno_documentos_19_e_20.docx", bytes: 83833 },
  "ba9e084b885f2370010c58b33367dc65834dc29b2a4ac2d049526b20c9ecf2db": { name: "anexo_III_caderno_documentos_22_e_23.docx", bytes: 146887 },
  "b8705c67c6b78af5ab3377236a289679a5c9238d1534a59aca0c2475b053ea12": { name: "anexo_III_caderno_documentos_25_e_26.docx", bytes: 107125 },
  "17b3d05bf75a99bc2d9072dd05e7440f705cb8130142159e4a15b5e7992b64a7": { name: "anexo_III_caderno_documentos_27_a_29.docx", bytes: 44432 },
  "c77082091ad808530f6838220807a5b2e7c5b2c92d1fa5952aa828140d77a323": { name: "anexo_III_caderno_documentos_30_33_46_e_47.docx", bytes: 82269 },
  "8c67e50ed0bb10b17f014fd08a381eabb5fcbfa90261601224515b0efe268bf9": { name: "anexo_III_caderno_documentos_34_e_35.docx", bytes: 33041 },
  "dc54df1b1d57d1137c0d01d8a5d7810948d818b19fc3553fec2eab7e9f1ee612": { name: "anexo_III_caderno_documentos_38_a_41.docx", bytes: 191993 },
  "c769ed5e94eabbefab71f5b8189c0920e5a3f2284f52e40af8164dc63e3b6b29": { name: "anexo_III_caderno_documentos_42_a_45.docx", bytes: 86136 },
  "140721f059a28be1eefddd6f375a993054fe4bff2098f5fba97d8302c84f6983": { name: "anexo_III_regras_comuns.docx", bytes: 629490 },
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
  const location = draft.location;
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
        component="p"
        sx={{
          m: 0,
          mb: 1.5,
          fontSize: "var(--cq-font-size-sm)",
          fontWeight: 700,
          color: "var(--cq-link)",
        }}
      >
        Revisão final · confira antes de gerar o pacote
      </Typography>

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
                ? "Local ainda não informado (não bloqueia o kit)"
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
