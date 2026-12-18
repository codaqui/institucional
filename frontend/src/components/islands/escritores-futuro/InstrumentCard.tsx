import { memo } from "react";
import Box from "@mui/material/Box";
import Checkbox from "@mui/material/Checkbox";
import FormControlLabel from "@mui/material/FormControlLabel";
import Paper from "@mui/material/Paper";
import TextField from "@mui/material/TextField";
import Typography from "@mui/material/Typography";

import type { InstrumentDefinition } from "../../../lib/escritores-futuro/types";

export interface InstrumentCardProps {
  instrument: InstrumentDefinition;
  selected: boolean;
  highlighted: boolean;
  answer: string;
  errorMessage?: string;
  onToggle(instrumentId: string, selected: boolean): void;
  onAnswerChange(questionNumber: number, value: string): void;
}

export const InstrumentCard = memo(function InstrumentCard({
  instrument,
  selected,
  highlighted,
  answer,
  errorMessage,
  onToggle,
  onAnswerChange,
}: InstrumentCardProps) {
  const inputId = `execution-answer-${instrument.questionNumber}`;
  const promptId = `${inputId}-prompt`;
  const hintId = `${inputId}-hint`;
  const errorId = `${inputId}-error`;
  const checkboxId = `instrument-checkbox-${instrument.questionNumber}`;

  const [leadWord, ...restWords] = instrument.title.split(" ");
  const checkboxLabel = (
    <>
      <span>{`Usar ${leadWord}`}</span>
      {restWords.length > 0 ? ` ${restWords.join(" ")}` : ""}
    </>
  );

  const describedBy = [
    promptId,
    hintId,
    ...(errorMessage ? [errorId] : []),
  ].join(" ");

  return (
    <Paper
      variant="outlined"
      data-instrument-id={instrument.instrumentId}
      data-question-number={instrument.questionNumber}
      sx={{
        p: { xs: 2.5, sm: 3 },
        mb: 2.5,
        bgcolor: "var(--cq-bg-surface)",
        borderColor: selected ? "var(--cq-border-strong)" : "var(--cq-border-default)",
        borderLeft: selected
          ? "4px solid var(--cq-color-primary-500)"
          : "1px solid var(--cq-border-default)",
        borderRadius: "var(--cq-radius-md)",
      }}
    >
      <Typography
        component="p"
        sx={{
          m: 0,
          mb: 0.75,
          fontSize: "var(--cq-font-size-sm)",
          fontWeight: 700,
          color: "var(--cq-link)",
        }}
      >
        {`Pergunta ${instrument.questionNumber} do Anexo I`}
        {` · Documento ${instrument.documentNumber}`}
      </Typography>

      <Typography
        component="h4"
        sx={{
          m: 0,
          mb: highlighted ? 1.5 : 2,
          fontSize: "1.125rem",
          lineHeight: 1.35,
          fontWeight: 700,
          color: "text.primary",
        }}
      >
        {instrument.title}
        {highlighted ? (
          <>
            {" — "}
            <Box
              component="span"
              sx={{
                display: "inline-block",
                px: 1,
                py: 0.25,
                bgcolor: "var(--cq-color-success-bg)",
                color: "var(--cq-color-success)",
                border: "1px solid var(--cq-color-success)",
                borderRadius: "var(--cq-radius-sm)",
                fontSize: "var(--cq-font-size-sm)",
                fontWeight: 700,
                lineHeight: 1.3,
              }}
            >
              pode se aplicar; confirme com a orientação jurídica
            </Box>
          </>
        ) : null}
      </Typography>

      {selected && !highlighted ? (
        <Typography
          component="p"
          sx={{
            m: 0,
            mb: 2,
            fontSize: "var(--cq-font-size-sm)",
            fontWeight: 600,
            color: "text.secondary",
          }}
        >
          Confirmado por você neste capítulo.
        </Typography>
      ) : null}

      <Typography component="p" variant="body2" sx={{ mt: 0, mb: 1.5, color: "text.primary" }}>
        <Typography
          component="strong"
          sx={{ fontWeight: 700, color: "var(--cq-link)" }}
        >
          O que permite:
        </Typography>{" "}
        {instrument.purpose}
      </Typography>

      <Typography component="p" variant="body2" sx={{ mt: 0, mb: 1.5, color: "text.primary" }}>
        <Typography
          component="strong"
          sx={{ fontWeight: 700, color: "var(--cq-link)" }}
        >
          Quem participa:
        </Typography>{" "}
        {instrument.participants}
      </Typography>

      <Typography component="p" variant="body2" color="text.secondary" sx={{ mt: 0, mb: 1 }}>
        {`${instrument.cadernoLabel} · ${instrument.anexoIIRef}`}
      </Typography>

      <Box sx={{ mt: 2, pt: 2, borderTop: "1px solid var(--cq-border-default)" }}>
        <FormControlLabel
          control={
            <Checkbox
              id={checkboxId}
              name="selectedInstruments"
              value={instrument.instrumentId}
              checked={selected}
              onChange={(event) => onToggle(instrument.instrumentId, event.target.checked)}
              sx={{ p: 1.5, minHeight: "48px", minWidth: "48px" }}
            />
          }
          label={checkboxLabel}
          sx={{
            alignItems: "flex-start",
            m: 0,
            "& .MuiFormControlLabel-label": {
              pt: "12px",
              fontSize: "16px",
              lineHeight: 1.4,
              color: "text.primary",
            },
          }}
        />
      </Box>

      {selected ? (
        <Box sx={{ mt: 2.5, pt: 2.5, borderTop: "1px solid var(--cq-border-default)" }}>
          <Typography
            component="p"
            variant="body2"
            sx={{ m: 0, mb: 0.5, fontWeight: 700, color: "var(--cq-link)" }}
          >
            Enunciado original:
          </Typography>
          <Box
            id={promptId}
            component="p"
            sx={{
              m: 0,
              mb: 2,
              fontSize: "var(--cq-font-size-base)",
              lineHeight: 1.5,
              color: "text.primary",
            }}
          >
            {instrument.prompt}
          </Box>

          <TextField
            id={inputId}
            name={inputId}
            label={`Atividade desejada (pergunta ${instrument.questionNumber})`}
            required
            fullWidth
            multiline
            minRows={4}
            value={answer}
            onChange={(event) => onAnswerChange(instrument.questionNumber, event.target.value)}
            error={Boolean(errorMessage)}
            slotProps={{
              htmlInput: {
                "aria-describedby": describedBy,
                ...(errorMessage ? { "aria-errormessage": errorId } : {}),
              },
              input: {
                sx: { fontSize: "16px", lineHeight: 1.5 },
              },
            }}
          />

          {errorMessage ? (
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
              {errorMessage}
            </Typography>
          ) : null}

          <Typography
            id={hintId}
            component="p"
            variant="body2"
            color="text.secondary"
            sx={{ mt: 1, mb: 0 }}
          >
            Obrigatório para o instrumento confirmado. Escreva a atividade com suas palavras; privacidade: não inclua nomes, documentos ou contatos pessoais.
          </Typography>
        </Box>
      ) : (
        <Typography
          component="p"
          variant="body2"
          color="text.secondary"
          sx={{ mt: 1.5, mb: 0, ml: 6 }}
        >
          Confirme para abrir o enunciado original e a área de atividade. Enquanto não for confirmado, este instrumento fica em branco no Anexo I.
        </Typography>
      )}
    </Paper>
  );
});

export default InstrumentCard;
