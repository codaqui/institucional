import { useCallback, useEffect, useState } from "react";
import {
  Alert,
  Avatar,
  Box,
  Button,
  Card,
  CardContent,
  CircularProgress,
  Stack,
  Typography,
} from "@mui/material";
import MuiIslandProvider from "../MuiIslandProvider";
import PaginationControls from "../ui/PaginationControls";
import { useAuth } from "../../../lib/use-auth";
import { extractErrorMessage } from "../../../lib/auth-fetch-helpers";
import {
  formatMentorshipDate,
  MENTORSHIP_STATUS_LABEL,
  type MentorshipSessionStatus,
} from "../../../lib/mentorship";
import MenteeSessionIsland from "./MenteeSessionIsland";

interface MenteeSessionSummary {
  id: string;
  mentor: { name: string; handle: string; avatarUrl: string | null };
  topicTags: string[];
  scheduledAt: string;
  durationMin: number;
  timeZone: string;
  status: MentorshipSessionStatus;
}

interface MenteeSessionPage {
  data: MenteeSessionSummary[];
  total: number;
  page: number;
  totalPages: number;
  limit: number;
}

type Period = "upcoming" | "history";

function MenteeSessions() {
  const { authFetch } = useAuth();
  const [period, setPeriod] = useState<Period>("upcoming");
  const [page, setPage] = useState(1);
  const [result, setResult] = useState<MenteeSessionPage | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [selectedSessionId, setSelectedSessionId] = useState<string | null>(
    () => new URLSearchParams(window.location.search).get("session"),
  );

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const response = await authFetch(
        `/mentorship/sessions/mine?period=${period}&page=${page}&limit=10`,
      );
      if (!response.ok) {
        setError(await extractErrorMessage(response, "Não foi possível carregar suas mentorias."));
        return;
      }
      const next = await response.json() as MenteeSessionPage;
      setResult(next);
      if (page > 1 && next.totalPages < page) {
        setPage(Math.max(1, next.totalPages));
      }
    } catch {
      setError("Não foi possível carregar suas mentorias.");
    } finally {
      setLoading(false);
    }
  }, [authFetch, page, period]);

  useEffect(() => { void load(); }, [load]);

  const selectSession = (sessionId: string) => {
    setSelectedSessionId(sessionId);
    const url = new URL(window.location.href);
    url.searchParams.set("session", sessionId);
    window.history.replaceState({}, "", `${url.pathname}${url.search}`);
  };

  const closeSession = () => {
    setSelectedSessionId(null);
    const url = new URL(window.location.href);
    url.searchParams.delete("session");
    window.history.replaceState({}, "", `${url.pathname}${url.search}`);
  };

  if (selectedSessionId) {
    return (
      <Stack spacing={2}>
        <Button variant="text" onClick={closeSession} sx={{ alignSelf: "flex-start" }}>
          Voltar para minhas mentorias
        </Button>
        <MenteeSessionIsland
          mode="member"
          sessionId={selectedSessionId}
          onChange={() => void load()}
        />
      </Stack>
    );
  }

  return (
    <Stack spacing={2}>
      <Stack direction="row" spacing={1}>
        <Button
          variant={period === "upcoming" ? "contained" : "outlined"}
          aria-pressed={period === "upcoming"}
          onClick={() => { setPeriod("upcoming"); setPage(1); }}
        >
          Próximas
        </Button>
        <Button
          variant={period === "history" ? "contained" : "outlined"}
          aria-pressed={period === "history"}
          onClick={() => { setPeriod("history"); setPage(1); }}
        >
          Histórico
        </Button>
      </Stack>
      {error && (
        <Alert severity="error" action={<Button onClick={() => void load()}>Tentar novamente</Button>}>
          {error}
        </Alert>
      )}
      {loading && <CircularProgress aria-label="Carregando mentorias" />}
      {!loading && !error && result?.total === 0 && (
        <Box>
          <Typography color="text.secondary">
            {period === "upcoming"
              ? "Você ainda não tem nenhuma mentoria próxima."
              : "Nenhuma mentoria no histórico."}
          </Typography>
          <Button component="a" href="/participe/mentoria" variant="contained" sx={{ mt: 2 }}>
            Encontrar um mentor
          </Button>
        </Box>
      )}
      {!loading && result?.data.map((session) => (
        <Card key={session.id} variant="outlined">
          <CardContent>
            <Stack direction="row" spacing={2} sx={{ alignItems: "center" }}>
              <Avatar src={session.mentor.avatarUrl ?? undefined} alt="" />
              <Box>
                <Typography variant="h6" component="h3">
                  Sessão com {session.mentor.name}
                </Typography>
                <Typography color="text.secondary">@{session.mentor.handle}</Typography>
              </Box>
            </Stack>
            <Typography sx={{ mt: 2 }}>
              {formatMentorshipDate(session.scheduledAt, session.timeZone)} · {MENTORSHIP_STATUS_LABEL[session.status]}
            </Typography>
            <Typography color="text.secondary">Temas: {session.topicTags.join(", ")}</Typography>
            <Button variant="outlined" onClick={() => selectSession(session.id)} sx={{ mt: 2 }}>
              Ver detalhes
            </Button>
          </CardContent>
        </Card>
      ))}
      {result && (
        <PaginationControls
          page={page}
          totalPages={result.totalPages}
          onChange={setPage}
          itemLabel="mentorias"
        />
      )}
    </Stack>
  );
}

export default function MenteeSessionsIsland() {
  return <MuiIslandProvider><MenteeSessions /></MuiIslandProvider>;
}
