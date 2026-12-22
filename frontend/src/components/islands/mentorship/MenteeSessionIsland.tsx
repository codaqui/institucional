import { useCallback, useEffect, useState } from "react";
import { Alert, Box, Button, Stack, TextField, Typography } from "@mui/material";
import MuiIslandProvider from "../MuiIslandProvider";
import { resolveApiUrl } from "../../../lib/api-url";
import { useAuth } from "../../../lib/use-auth";
import { extractErrorMessage } from "../../../lib/auth-fetch-helpers";
import {
  buildMemberMentorshipSessionUrl,
  buildMentorshipCalendarUrl,
  buildMentorshipSessionUrl,
  formatMentorshipDate,
  MENTORSHIP_STATUS_LABEL,
} from "../../../lib/mentorship";

interface BaseSession {
  id?: string;
  scheduledAt: string;
  durationMin: number;
  timeZone: string;
  status: "requested" | "confirmed" | "completed" | "canceled" | "no_show";
  meetLink: string | null;
  topicTags: string[];
  rating: number | null;
  feedback: string | null;
  cancelReason: string | null;
}

interface TokenSession extends BaseSession {
  menteeName: string;
  menteeEmail: string;
}

interface MemberSession extends BaseSession {
  id: string;
  mentor: { name: string; handle: string; avatarUrl: string | null };
}

type SessionDetails = TokenSession | MemberSession;
type MenteeSessionProps = Readonly<
  | { mode: "token"; token: string; onChange?: () => void }
  | { mode: "member"; sessionId: string; onChange?: () => void }
>;

function MenteeSession(props: MenteeSessionProps) {
  const apiUrl = resolveApiUrl(import.meta.env.SITE);
  const { authFetch, user } = useAuth();
  const mode = props.mode;
  const token = props.mode === "token" ? props.token : null;
  const sessionId = props.mode === "member" ? props.sessionId : null;
  const onChange = props.onChange;
  const [session, setSession] = useState<SessionDetails | null>(null);
  const [reason, setReason] = useState("");
  const [rating, setRating] = useState("5");
  const [feedback, setFeedback] = useState("");
  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");
  const [saving, setSaving] = useState(false);

  const load = useCallback(async () => {
    setError("");
    try {
      const response = mode === "member"
        ? await authFetch(`/mentorship/sessions/mine/${encodeURIComponent(sessionId!)}`)
        : await fetch(`${apiUrl}/mentorship/sessions/${encodeURIComponent(token!)}`, {
            credentials: "include",
            headers: { Accept: "application/json" },
          });
      if (!response.ok) {
        setError(await extractErrorMessage(response, "Sessão não encontrada."));
        return;
      }
      setSession(await response.json() as SessionDetails);
    } catch {
      setError("Não foi possível carregar a sessão.");
    }
  }, [apiUrl, authFetch, mode, sessionId, token]);

  useEffect(() => { void load(); }, [load]);

  const mutate = async (action: "cancel" | "rating", body: object, message: string) => {
    setSaving(true);
    setError("");
    setSuccess("");
    const path = mode === "member"
      ? `/mentorship/sessions/mine/${encodeURIComponent(sessionId!)}/${action === "cancel" ? "cancel" : "rating"}`
      : action === "cancel"
        ? `/mentorship/sessions/by-token/${encodeURIComponent(token!)}/cancel`
        : `/mentorship/sessions/${encodeURIComponent(token!)}/rating`;
    try {
      const response = mode === "member"
        ? await authFetch(path, { method: "POST", body: JSON.stringify(body) })
        : await fetch(`${apiUrl}${path}`, {
            method: "POST",
            credentials: "include",
            headers: { "Content-Type": "application/json", Accept: "application/json" },
            body: JSON.stringify(body),
          });
      if (!response.ok) {
        setError(await extractErrorMessage(response, "Não foi possível atualizar a sessão."));
        return;
      }
      setSession(await response.json() as SessionDetails);
      setSuccess(message);
      if (action === "cancel") setReason("");
      onChange?.();
    } catch {
      setError("Não foi possível atualizar a sessão.");
    } finally {
      setSaving(false);
    }
  };

  if (error && !session) return <Alert severity="error">{error}</Alert>;
  if (!session) return <Typography role="status">Carregando sessão…</Typography>;

  const calendarSessionUrl = mode === "member"
    ? buildMemberMentorshipSessionUrl(window.location.origin, sessionId!)
    : buildMentorshipSessionUrl(window.location.origin, token!);
  const menteeName = "menteeName" in session ? session.menteeName : user?.name;

  return (
    <Stack spacing={3} sx={{ maxWidth: 680 }}>
      <Box>
        <Typography variant="h4" component="h2">Sessão de mentoria</Typography>
        {"mentor" in session && <Typography>Mentor: {session.mentor.name} (@{session.mentor.handle})</Typography>}
        <Typography color="text.secondary">{formatMentorshipDate(session.scheduledAt, session.timeZone)} · {session.durationMin} min · {session.timeZone}</Typography>
        <Typography>Status: {MENTORSHIP_STATUS_LABEL[session.status]}</Typography>
        <Typography>Temas: {session.topicTags.join(", ")}</Typography>
        {session.status === "confirmed" && !session.meetLink && (
          <Alert severity="info" sx={{ mt: 2 }}>
            Sessão confirmada. O link da videochamada ainda está pendente e será enviado por e-mail assim que o mentor informá-lo; você também poderá acompanhar por esta página.
          </Alert>
        )}
        {session.status === "confirmed" && (
          <Stack direction={{ xs: "column", sm: "row" }} spacing={1} sx={{ mt: 2 }}>
            {session.meetLink && (
              <Button component="a" href={session.meetLink} target="_blank" rel="noopener noreferrer" variant="contained">Entrar na sessão</Button>
            )}
            <Button
              component="a"
              href={buildMentorshipCalendarUrl({
                scheduledAt: session.scheduledAt,
                durationMin: session.durationMin,
                sessionUrl: calendarSessionUrl,
                menteeName,
                meetLink: session.meetLink,
              })}
              target="_blank"
              rel="noopener noreferrer"
              variant="outlined"
            >
              Adicionar ao Google Calendar
            </Button>
          </Stack>
        )}
        {session.cancelReason && <Alert severity="info" sx={{ mt: 2 }}>Motivo: {session.cancelReason}</Alert>}
      </Box>
      {error && <Alert severity="error">{error}</Alert>}
      {success && <Alert severity="success">{success}</Alert>}
      {["requested", "confirmed"].includes(session.status) && (
        <Box component="form" onSubmit={(event) => { event.preventDefault(); void mutate("cancel", { reason }, "Sessão cancelada."); }}>
          <Stack spacing={2}>
            <TextField label="Motivo do cancelamento" required value={reason} onChange={(event) => setReason(event.target.value)} slotProps={{ htmlInput: { minLength: 3, maxLength: 500 } }} />
            <Button type="submit" color="error" variant="outlined" disabled={saving}>Cancelar sessão</Button>
          </Stack>
        </Box>
      )}
      {session.status === "completed" && (
        <Box component="form" onSubmit={(event) => { event.preventDefault(); void mutate("rating", { rating: Number(rating), feedback }, "Avaliação registrada. Obrigado!"); }}>
          <Stack spacing={2}>
            <TextField select label="Avaliação" value={rating} onChange={(event) => setRating(event.target.value)} slotProps={{ select: { native: true } }}>{[1, 2, 3, 4, 5].map((value) => <option key={value} value={value}>{value}</option>)}</TextField>
            <TextField label="Feedback" multiline minRows={3} value={feedback} onChange={(event) => setFeedback(event.target.value)} slotProps={{ htmlInput: { maxLength: 2000 } }} />
            <Button type="submit" variant="contained" disabled={saving}>Enviar avaliação</Button>
          </Stack>
        </Box>
      )}
    </Stack>
  );
}

export default function MenteeSessionIsland(props: MenteeSessionProps) {
  return <MuiIslandProvider><MenteeSession {...props} /></MuiIslandProvider>;
}
