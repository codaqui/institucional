import { useCallback, useEffect, useRef, useState } from "react";
import type { FormEvent } from "react";
import {
  Alert,
  Box,
  Button,
  Card,
  CardContent,
  Checkbox,
  FormControlLabel,
  Stack,
  TextField,
  Typography,
} from "@mui/material";
import {
  extractErrorMessage,
  parseAuthJson,
} from "../../../lib/auth-fetch-helpers";

interface AvailabilityException {
  id: string;
  startDate: string;
  endDate: string;
  startTime: string | null;
  endTime: string | null;
  timeZone: string;
  reason: string | null;
}

interface ExceptionDraft {
  startDate: string;
  endDate: string;
  allDay: boolean;
  startTime: string;
  endTime: string;
  timeZone: string;
  reason: string;
}

interface Notice {
  severity: "success" | "warning";
  text: string;
}

interface AvailabilityExceptionsCardProps {
  authFetch: (path: string, init?: RequestInit) => Promise<Response>;
  timeZones: string[];
  defaultTimeZone: string;
}

const EXCEPTIONS_PATH = "/mentorship/availability/exceptions";
const SAVE_ERROR = "Não foi possível salvar a indisponibilidade.";
const REMOVE_ERROR = "Não foi possível remover a indisponibilidade.";
const REASON_MAX_LENGTH = 200;

/** YYYY-MM-DD para DD/MM/YYYY, sem passar por `Date` (que mudaria o dia conforme o fuso). */
const formatDay = (date: string) => date.split("-").reverse().join("/");

function describePeriod(exception: AvailabilityException): string {
  const days =
    exception.startDate === exception.endDate
      ? formatDay(exception.startDate)
      : `${formatDay(exception.startDate)} a ${formatDay(exception.endDate)}`;
  const hours =
    exception.startTime && exception.endTime
      ? `das ${exception.startTime} às ${exception.endTime}`
      : "dia inteiro";
  return `${days}, ${hours}`;
}

function validateDraft(draft: ExceptionDraft): string {
  if (!draft.startDate) return "Informe o primeiro dia.";
  if (draft.endDate && draft.endDate < draft.startDate)
    return "O último dia deve ser igual ou posterior ao primeiro.";
  const validWindow =
    draft.startTime && draft.endTime && draft.startTime < draft.endTime;
  if (!draft.allDay && !validWindow)
    return "Informe o início e o fim do bloqueio, com o início antes do fim.";
  return "";
}

/** As sessões já marcadas continuam valendo: o aviso diz quantas são e o que fazer. */
function savedNotice(scheduledSessions: number): Notice {
  if (scheduledSessions === 0)
    return { severity: "success", text: "Indisponibilidade salva." };
  const sessions =
    scheduledSessions === 1
      ? "Há 1 sessão já marcada nesse período, e ela continua valendo."
      : `Há ${scheduledSessions} sessões já marcadas nesse período, e elas continuam valendo.`;
  return {
    severity: "warning",
    text: `Indisponibilidade salva. ${sessions} Para desmarcar, cancele na lista de sessões abaixo.`,
  };
}

/**
 * Indisponibilidades pontuais do mentor (feriado, evento, compromisso). Valem
 * por cima da disponibilidade semanal, que continua como está.
 */
export default function AvailabilityExceptionsCard({
  authFetch,
  timeZones,
  defaultTimeZone,
}: Readonly<AvailabilityExceptionsCardProps>) {
  const emptyDraft = (): ExceptionDraft => ({
    startDate: "",
    endDate: "",
    allDay: true,
    startTime: "",
    endTime: "",
    timeZone: defaultTimeZone,
    reason: "",
  });
  const [exceptions, setExceptions] = useState<AvailabilityException[] | null>(
    null,
  );
  const [loadFailed, setLoadFailed] = useState(false);
  const [draft, setDraft] = useState<ExceptionDraft>(emptyDraft);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState<Notice | null>(null);
  const [busy, setBusy] = useState(false);
  const errorRef = useRef<HTMLDivElement | null>(null);

  const load = useCallback(async () => {
    try {
      const result = await parseAuthJson<AvailabilityException[]>(
        await authFetch(`${EXCEPTIONS_PATH}/mine`),
        () => {},
      );
      setLoadFailed(!Array.isArray(result));
      if (Array.isArray(result)) setExceptions(result);
    } catch {
      setLoadFailed(true);
    }
  }, [authFetch]);

  useEffect(() => {
    void load();
  }, [load]);

  useEffect(() => {
    if (error) errorRef.current?.focus();
  }, [error]);

  const update = (changes: Partial<ExceptionDraft>) =>
    setDraft((current) => ({ ...current, ...changes }));

  const resetForm = () => {
    setEditingId(null);
    setDraft(emptyDraft());
  };

  const startEditing = (exception: AvailabilityException) => {
    setError("");
    setNotice(null);
    setEditingId(exception.id);
    setDraft({
      startDate: exception.startDate,
      endDate: exception.endDate,
      allDay: !exception.startTime,
      startTime: exception.startTime ?? "",
      endTime: exception.endTime ?? "",
      timeZone: exception.timeZone,
      reason: exception.reason ?? "",
    });
  };

  /** Envia a mudança e recarrega a lista; devolve a resposta só quando deu certo. */
  const send = async (path: string, init: RequestInit, fallback: string) => {
    setBusy(true);
    setError("");
    setNotice(null);
    try {
      const response = await authFetch(path, init);
      if (!response.ok) {
        setError(await extractErrorMessage(response, fallback));
        return null;
      }
      await load();
      return response;
    } catch {
      setError(fallback);
      return null;
    } finally {
      setBusy(false);
    }
  };

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const problem = validateDraft(draft);
    if (problem) {
      setNotice(null);
      setError(problem);
      return;
    }
    const response = await send(
      editingId ? `${EXCEPTIONS_PATH}/${editingId}` : EXCEPTIONS_PATH,
      {
        method: editingId ? "PUT" : "POST",
        body: JSON.stringify({
          startDate: draft.startDate,
          endDate: draft.endDate || draft.startDate,
          startTime: draft.allDay ? null : draft.startTime,
          endTime: draft.allDay ? null : draft.endTime,
          timeZone: draft.timeZone,
          reason: draft.reason.trim() || null,
        }),
      },
      SAVE_ERROR,
    );
    if (!response) return;
    const saved = (await response.json().catch(() => ({}))) as {
      scheduledSessions?: number;
    };
    setNotice(savedNotice(saved.scheduledSessions ?? 0));
    resetForm();
  };

  const remove = async (exception: AvailabilityException) => {
    const period = describePeriod(exception);
    if (!window.confirm(`Remover a indisponibilidade de ${period}?`)) return;
    const response = await send(
      `${EXCEPTIONS_PATH}/${exception.id}`,
      { method: "DELETE" },
      REMOVE_ERROR,
    );
    if (!response) return;
    setNotice({ severity: "success", text: "Indisponibilidade removida." });
    if (editingId === exception.id) resetForm();
  };

  return (
    <Card variant="outlined">
      <CardContent>
        <Stack spacing={2}>
          <Typography variant="h5" component="h3">
            Indisponibilidades
          </Typography>
          <Typography variant="body2" color="text.secondary">
            Feriado, evento ou compromisso: bloqueie um dia ou um intervalo sem
            mexer na disponibilidade semanal. O motivo fica só com você, e as
            sessões já marcadas continuam valendo.
          </Typography>

          {loadFailed && (
            <Alert
              severity="error"
              action={
                <Button color="inherit" size="small" onClick={() => void load()}>
                  Tentar de novo
                </Button>
              }
            >
              Não foi possível carregar as indisponibilidades.
            </Alert>
          )}
          {exceptions === null && !loadFailed && (
            <Typography color="text.secondary">
              Carregando indisponibilidades…
            </Typography>
          )}
          {exceptions?.length === 0 && (
            <Typography color="text.secondary">
              Nenhuma indisponibilidade cadastrada.
            </Typography>
          )}
          {exceptions && exceptions.length > 0 && (
            <Stack
              component="ul"
              spacing={1}
              aria-label="Indisponibilidades cadastradas"
              sx={{ listStyle: "none", p: 0, m: 0 }}
            >
              {exceptions.map((exception) => {
                const period = describePeriod(exception);
                return (
                  <Stack
                    component="li"
                    key={exception.id}
                    direction={{ xs: "column", sm: "row" }}
                    spacing={1}
                    sx={{
                      alignItems: { sm: "center" },
                      justifyContent: "space-between",
                    }}
                  >
                    <Box>
                      <Typography>{period}</Typography>
                      <Typography
                        variant="body2"
                        color="text.secondary"
                        sx={{ overflowWrap: "anywhere" }}
                      >
                        {exception.timeZone}
                        {exception.reason ? ` · ${exception.reason}` : ""}
                      </Typography>
                    </Box>
                    <Stack direction="row" spacing={1}>
                      <Button
                        type="button"
                        variant="outlined"
                        disabled={busy}
                        aria-label={`Editar indisponibilidade de ${period}`}
                        onClick={() => startEditing(exception)}
                      >
                        Editar
                      </Button>
                      <Button
                        type="button"
                        variant="outlined"
                        color="error"
                        disabled={busy}
                        aria-label={`Remover indisponibilidade de ${period}`}
                        onClick={() => void remove(exception)}
                      >
                        Remover
                      </Button>
                    </Stack>
                  </Stack>
                );
              })}
            </Stack>
          )}

          <Box
            component="form"
            noValidate
            aria-label="Editor de indisponibilidade"
            onSubmit={(event) => void handleSubmit(event)}
          >
            <Stack spacing={2}>
              <Stack direction={{ xs: "column", sm: "row" }} spacing={2}>
                <TextField
                  fullWidth
                  required
                  label="Primeiro dia"
                  type="date"
                  value={draft.startDate}
                  onChange={(event) => update({ startDate: event.target.value })}
                  slotProps={{ inputLabel: { shrink: true } }}
                />
                <TextField
                  fullWidth
                  label="Último dia"
                  type="date"
                  value={draft.endDate}
                  onChange={(event) => update({ endDate: event.target.value })}
                  helperText="Em branco, vale só o primeiro dia."
                  slotProps={{
                    inputLabel: { shrink: true },
                    htmlInput: { min: draft.startDate || undefined },
                  }}
                />
              </Stack>
              <FormControlLabel
                control={
                  <Checkbox
                    checked={draft.allDay}
                    onChange={(event) =>
                      update({ allDay: event.target.checked })
                    }
                  />
                }
                label="Dia inteiro"
              />
              {!draft.allDay && (
                <Stack direction={{ xs: "column", sm: "row" }} spacing={2}>
                  <TextField
                    fullWidth
                    label="Início do bloqueio"
                    type="time"
                    value={draft.startTime}
                    onChange={(event) =>
                      update({ startTime: event.target.value })
                    }
                    slotProps={{ inputLabel: { shrink: true } }}
                  />
                  <TextField
                    fullWidth
                    label="Fim do bloqueio"
                    type="time"
                    value={draft.endTime}
                    onChange={(event) => update({ endTime: event.target.value })}
                    slotProps={{ inputLabel: { shrink: true } }}
                  />
                </Stack>
              )}
              <TextField
                select
                fullWidth
                label="Fuso do bloqueio"
                value={draft.timeZone}
                onChange={(event) => update({ timeZone: event.target.value })}
                slotProps={{ select: { native: true } }}
              >
                {timeZones.map((timeZone) => (
                  <option key={timeZone} value={timeZone}>
                    {timeZone}
                  </option>
                ))}
              </TextField>
              <TextField
                fullWidth
                label="Motivo (opcional)"
                value={draft.reason}
                onChange={(event) => update({ reason: event.target.value })}
                helperText="Só você vê o motivo."
                slotProps={{ htmlInput: { maxLength: REASON_MAX_LENGTH } }}
              />

              {error && (
                <Alert severity="error" tabIndex={-1} ref={errorRef}>
                  {error}
                </Alert>
              )}
              {notice && <Alert severity={notice.severity}>{notice.text}</Alert>}

              <Stack direction="row" spacing={1}>
                <Button type="submit" variant="contained" disabled={busy}>
                  {editingId
                    ? "Salvar indisponibilidade"
                    : "Adicionar indisponibilidade"}
                </Button>
                {editingId && (
                  <Button type="button" disabled={busy} onClick={resetForm}>
                    Cancelar edição
                  </Button>
                )}
              </Stack>
            </Stack>
          </Box>
        </Stack>
      </CardContent>
    </Card>
  );
}
