import Box from "@mui/material/Box";
import Typography from "@mui/material/Typography";

import type { DraftWarning } from "../../../lib/escritores-futuro/draft";
import type {
  KitDocumentKind,
  KitDocumentRef,
} from "../../../lib/escritores-futuro/types";
import { RAIL_STICKY_MAX_HEIGHT, RAIL_STICKY_TOP } from "./ChapterNav";

export interface KitSummaryProps {
  kitDocuments: KitDocumentRef[];
  storageWarning?: DraftWarning | null;
}

export const KIT_SUMMARY_HEADING_ID = "onboarding-kit-heading";

const FIXED_KIT_FORMATS = [
  { title: "Conceituação da ideia", format: "Markdown e JSON" },
  { title: "Anexo I preenchido", format: "DOCX editável" },
  { title: "Local da proposta", format: "GeoJSON e dados municipais" },
  { title: "Guia para a IA", format: "Instruções jurídicas neutras" },
] as const;

const KIND_LABEL: Record<KitDocumentKind, string> = {
  "anexo-i": "Anexo I (base)",
  "anexo-ii": "Anexo II — procedimentos legais",
  "regras-comuns": "Anexo III — regras comuns",
  caderno: "Caderno do Anexo III",
};

function uniqueByName(documents: KitDocumentRef[]): KitDocumentRef[] {
  const seen = new Set<string>();
  return documents.filter((document) => {
    if (seen.has(document.name)) return false;
    seen.add(document.name);
    return true;
  });
}

export function KitSummary({ kitDocuments, storageWarning = null }: KitSummaryProps) {
  const documents = uniqueByName(kitDocuments);

  return (
    <Box
      component="aside"
      aria-labelledby={KIT_SUMMARY_HEADING_ID}
      sx={{
        alignSelf: "stretch",
        bgcolor: "var(--cq-bg-surface)",
        color: "text.primary",
        p: { xs: 3, lg: 0 },
        borderLeft: { xs: 0, lg: "1px solid var(--cq-border-default)" },
        borderTop: { xs: "1px solid var(--cq-border-default)", lg: 0 },
      }}
    >
      <Box
        sx={{
          position: { lg: "sticky" },
          top: { lg: RAIL_STICKY_TOP },
          maxHeight: { lg: RAIL_STICKY_MAX_HEIGHT },
          overflowY: { lg: "auto" },
          bgcolor: "inherit",
          p: { xs: 0, lg: "38px 28px" },
          scrollbarWidth: { lg: "thin" },
        }}
      >
        <Typography
          component="h2"
          id={KIT_SUMMARY_HEADING_ID}
          sx={{
            m: 0,
            mb: 1,
            fontSize: "1.375rem",
            fontWeight: 700,
            lineHeight: 1.25,
          }}
        >
          Seu kit de continuação
        </Typography>
        <Typography
          component="p"
          variant="body2"
          color="text.secondary"
          sx={{ m: 0, mb: 2.5 }}
        >
          Ao final, você baixa estes arquivos para levar à IA de sua escolha. Nada é enviado ao nosso servidor.
        </Typography>

        <Box component="ul" role="list" sx={{ listStyle: "none", p: 0, m: 0 }}>
          {FIXED_KIT_FORMATS.map((item) => (
            <Box
              component="li"
              role="listitem"
              key={item.title}
              sx={{
                listStyle: "none",
                py: 1.5,
                borderTop: "1px solid var(--cq-border-default)",
              }}
            >
              <Typography
                component="strong"
                sx={{
                  display: "block",
                  fontSize: "var(--cq-font-size-sm)",
                  fontWeight: 700,
                }}
              >
                {item.title}
              </Typography>
              <Typography
                component="p"
                sx={{
                  m: 0,
                  fontSize: "0.8125rem",
                  color: "text.secondary",
                }}
              >
                {item.format}
              </Typography>
            </Box>
          ))}
        </Box>

        <Typography
          component="h3"
          variant="h6"
          sx={{ mt: 3, mb: 1.5, fontSize: "var(--cq-font-size-base)" }}
        >
          {`Anexos selecionados (${documents.length})`}
        </Typography>

        {documents.length > 0 ? (
          <Box component="ul" role="list" sx={{ listStyle: "none", p: 0, m: 0 }}>
            {documents.map((document) => (
              <Box
                component="li"
                role="listitem"
                key={document.name}
                sx={{
                  listStyle: "none",
                  py: 1.25,
                  borderTop: "1px solid var(--cq-border-default)",
                }}
              >
                <Typography
                  component="strong"
                  sx={{
                    display: "block",
                    fontSize: "var(--cq-font-size-xs)",
                    fontWeight: 700,
                  }}
                >
                  {KIND_LABEL[document.kind] ?? "Documento do Anexo III"}
                </Typography>
                <Typography
                  component="p"
                  sx={{
                    m: 0,
                    fontSize: "var(--cq-font-size-xs)",
                    color: "text.secondary",
                  }}
                >
                  {`DOCX · ${document.required ? "Obrigatório" : "Conforme os instrumentos"}`}
                </Typography>
                <Typography
                  component="p"
                  sx={{
                    m: 0,
                    mt: 0.5,
                    fontSize: "0.75rem",
                    fontFamily: "var(--cq-font-family-mono)",
                    overflowWrap: "anywhere",
                    color: "text.secondary",
                  }}
                >
                  {document.name}
                </Typography>
              </Box>
            ))}
          </Box>
        ) : (
          <Typography component="p" variant="body2" color="text.secondary" sx={{ m: 0 }}>
            Os cadernos aplicáveis entram aqui conforme os instrumentos confirmados.
          </Typography>
        )}

        {storageWarning ? (
          <Box
            sx={{
              mt: 3,
              display: "inline-block",
              px: 1.5,
              py: 1,
              borderRadius: "var(--cq-radius-sm)",
              bgcolor: "var(--cq-color-warning-bg)",
              color: "var(--cq-color-warning)",
              fontSize: "var(--cq-font-size-xs)",
              fontWeight: 700,
            }}
          >
            Rascunho mantido apenas nesta sessão
          </Box>
        ) : (
          <Box
            sx={{
              mt: 3,
              display: "inline-block",
              px: 1.5,
              py: 1,
              borderRadius: "var(--cq-radius-sm)",
              bgcolor: "var(--cq-color-primary-50)",
              color: "var(--cq-color-primary-900)",
              fontSize: "var(--cq-font-size-xs)",
              fontWeight: 700,
            }}
          >
            Rascunho salvo neste navegador
          </Box>
        )}
      </Box>
    </Box>
  );
}

export default KitSummary;
