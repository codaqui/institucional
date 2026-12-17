import { useEffect, useRef, useState } from "react";
import {
  Alert,
  Avatar,
  Box,
  Button,
  Card,
  CardContent,
  Checkbox,
  Chip,
  CircularProgress,
  FormControlLabel,
  Grid,
  Stack,
  TextField,
  Typography,
} from "@mui/material";
import MuiIslandProvider from "../MuiIslandProvider";
import TurnstileField from "../ui/TurnstileField";
import { useAuth } from "../../../lib/use-auth";
import {
  extractErrorMessage,
  parseAuthJson,
} from "../../../lib/auth-fetch-helpers";
import type { PublicMentor } from "../../../data/mentors";
import { findMentorByQuery } from "../../../lib/mentor-query";
import { formatMentorshipDate } from "../../../lib/mentorship";
import {
  buildMentorshipReturnTo,
  parseMentorshipReturnTo,
  type MentorshipRequestSelection,
} from "../../../lib/mentorship-request";

interface AvailabilitySlot {
  scheduledAt: string;
  durationMin: number;
  timeZone: string;
}

function clearTransientSelection() {
  const url = new URL(window.location.href);
  url.searchParams.delete("slot");
  url.searchParams.delete("duration");
  window.history.replaceState({}, "", `${url.pathname}${url.search}`);
}

function MentorDirectory({ mentors }: Readonly<{ mentors: PublicMentor[] }>) {
  const { authFetch, isLoggedIn, ready, user, login } = useAuth();
  const initializedFromQuery = useRef(false);
  const [selectedMentor, setSelectedMentor] = useState<PublicMentor | null>(null);
  const [slots, setSlots] = useState<AvailabilitySlot[]>([]);
  const [selectedSlot, setSelectedSlot] = useState<AvailabilitySlot | null>(null);
  const [guestMode, setGuestMode] = useState(false);
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [token, setToken] = useState("");
  const [createdSessionId, setCreatedSessionId] = useState("");
  const [turnstileToken, setTurnstileToken] = useState("");
  const [turnstileResetKey, setTurnstileResetKey] = useState(0);
  const [copyStatus, setCopyStatus] = useState("");
  const [form, setForm] = useState({
    menteeName: "",
    menteeEmail: "",
    topics: "",
    consent: false,
  });

  const loadSlots = async (
    mentor: PublicMentor,
    requestedSelection?: MentorshipRequestSelection | null,
  ) => {
    setSelectedMentor(mentor);
    setSelectedSlot(null);
    setGuestMode(false);
    setSlots([]);
    setToken("");
    setCreatedSessionId("");
    setTurnstileToken("");
    setCopyStatus("");
    setLoading(true);
    setError("");
    try {
      const response = await authFetch(
        `/mentorship/availability?mentorId=${encodeURIComponent(mentor.id)}&from=${encodeURIComponent(new Date().toISOString())}`,
      );
      const result = await parseAuthJson<AvailabilitySlot[]>(response, setError);
      if (!result) return;
      setSlots(result);
      if (requestedSelection) {
        const restored = requestedSelection.mentorId === mentor.id
          ? result.find(
              (slot) =>
                slot.scheduledAt === requestedSelection.scheduledAt &&
                slot.durationMin === requestedSelection.durationMin,
            )
          : undefined;
        if (restored) setSelectedSlot(restored);
        clearTransientSelection();
      }
    } catch {
      setError("Não foi possível carregar os horários.");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (initializedFromQuery.current) return;
    initializedFromQuery.current = true;
    const selection = parseMentorshipReturnTo(window.location.search);
    const value = selection?.mentorId ?? new URLSearchParams(window.location.search).get("mentor");
    const mentor = findMentorByQuery(mentors, value);
    if (mentor) void loadSlots(mentor, selection);
  }, [mentors]);

  useEffect(() => {
    if (!user) return;
    setForm((current) => ({
      ...current,
      menteeName: current.menteeName || user.name || "",
      menteeEmail: current.menteeEmail || user.email || "",
    }));
  }, [user]);

  const loginWithSelection = () => {
    if (!selectedMentor || !selectedSlot) return;
    login({
      returnTo: buildMentorshipReturnTo({
        mentorId: selectedMentor.id,
        scheduledAt: selectedSlot.scheduledAt,
        durationMin: selectedSlot.durationMin,
      }),
    });
  };

  const resetGuestTurnstile = () => {
    setTurnstileToken("");
    setTurnstileResetKey((current) => current + 1);
  };

  const reserve = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!selectedMentor || !selectedSlot) return;
    if (!isLoggedIn && !turnstileToken) {
      setError("Complete a verificação de segurança para continuar.");
      return;
    }
    setSaving(true);
    setError("");
    try {
      const response = await authFetch("/mentorship/sessions", {
        method: "POST",
        body: JSON.stringify({
          mentorId: selectedMentor.id,
          scheduledAt: selectedSlot.scheduledAt,
          durationMin: selectedSlot.durationMin,
          menteeName: form.menteeName,
          menteeEmail: form.menteeEmail,
          topicTags: form.topics
            .split(",")
            .map((topic) => topic.trim())
            .filter(Boolean),
          ...(isLoggedIn
            ? {}
            : {
                guestConsentAt: new Date().toISOString(),
                turnstileToken,
              }),
        }),
      });
      if (response.status === 409) {
        if (!isLoggedIn) resetGuestTurnstile();
        await loadSlots(selectedMentor);
        setError("Este horário não está mais disponível. Escolha outro horário.");
        return;
      }
      if (!response.ok) {
        if (!isLoggedIn) resetGuestTurnstile();
        setError(
          await extractErrorMessage(
            response,
            "Não foi possível solicitar a sessão.",
          ),
        );
        return;
      }
      const result = (await response.json()) as { id: string; token: string };
      setToken(result.token);
      setCreatedSessionId(result.id);
      setSelectedSlot(null);
      clearTransientSelection();
    } catch {
      if (!isLoggedIn) resetGuestTurnstile();
      setError("Não foi possível solicitar a sessão.");
    } finally {
      setSaving(false);
    }
  };

  const copySessionLink = async () => {
    const link = new URL(`/mentoria/sessao/${token}`, window.location.origin).toString();
    try {
      await navigator.clipboard.writeText(link);
      setCopyStatus("Link copiado.");
    } catch {
      setCopyStatus("Não foi possível copiar o link. Selecione e copie o endereço manualmente.");
    }
  };

  return (
    <Stack spacing={3}>
      <Grid container spacing={2}>
        {mentors.map((mentor) => (
          <Grid key={mentor.id} size={{ xs: 12, md: 6 }}>
            <Card variant="outlined" sx={{ height: "100%" }}>
              <CardContent>
                <Stack
                  direction="row"
                  spacing={2}
                  sx={{ alignItems: "center", mb: 2 }}
                >
                  <Avatar src={mentor.avatarUrl} alt={`Avatar de ${mentor.name}`} />
                  <Box>
                    <Typography variant="h6" component="h3">
                      {mentor.name}
                    </Typography>
                    <Typography variant="body2" color="text.secondary">
                      @{mentor.handle}
                    </Typography>
                  </Box>
                </Stack>
                <Stack
                  direction="row"
                  spacing={0.5}
                  useFlexGap
                  sx={{ flexWrap: "wrap", mb: 1 }}
                >
                  {mentor.areas.map((area) => (
                    <Chip key={area} size="small" label={area} />
                  ))}
                </Stack>
                <Typography variant="body2" color="text.secondary" sx={{ mb: 2 }}>
                  {mentor.focus}
                </Typography>
                {mentor.availability.length === 0 && (
                  <Typography
                    variant="caption"
                    color="text.secondary"
                    sx={{ display: "block", mb: 1 }}
                  >
                    Disponibilidade não cadastrada
                  </Typography>
                )}
                <Button variant="outlined" onClick={() => void loadSlots(mentor)}>
                  Ver horários de {mentor.name}
                </Button>
              </CardContent>
            </Card>
          </Grid>
        ))}
      </Grid>
      {error && <Alert severity="error">{error}</Alert>}
      {token && (
        <Alert severity="success">
          <Stack spacing={1}>
            <Typography>
              Sessão solicitada. A notificação foi solicitada; guarde o link de acompanhamento.
            </Typography>
            <Stack direction="row" spacing={1} useFlexGap sx={{ flexWrap: "wrap" }}>
              {isLoggedIn && createdSessionId ? (
                <>
                  <Button component="a" href="/membro/mentoria">
                    Ver minhas mentorias
                  </Button>
                  <Button
                    component="a"
                    href={`/membro/mentoria?session=${encodeURIComponent(createdSessionId)}`}
                  >
                    Abrir sessão
                  </Button>
                </>
              ) : (
                <>
                  <Button component="a" href={`/mentoria/sessao/${token}`}>
                    Acompanhar sessão
                  </Button>
                  <Button type="button" variant="outlined" onClick={() => void copySessionLink()}>
                    Copiar link
                  </Button>
                </>
              )}
            </Stack>
            <Typography role="status" variant="body2">
              {copyStatus}
            </Typography>
          </Stack>
        </Alert>
      )}
      {loading && <CircularProgress aria-label="Carregando horários" />}
      {selectedMentor && !loading && !selectedSlot && !token && (
        <Box>
          <Typography variant="h5" component="h3" sx={{ mb: 2 }}>
            Horários de {selectedMentor.name}
          </Typography>
          {slots.length === 0 ? (
            <Typography color="text.secondary">
              {selectedMentor.availability.length === 0
                ? "O mentor ainda não cadastrou disponibilidade semanal. Não há horários para solicitar."
                : "Nenhum horário disponível nas próximas quatro semanas."}
            </Typography>
          ) : (
            <Stack direction="row" spacing={1} useFlexGap sx={{ flexWrap: "wrap" }}>
              {slots.map((slot) => (
                <Button
                  key={`${slot.scheduledAt}-${slot.durationMin}`}
                  variant="outlined"
                  onClick={() => {
                    setSelectedSlot(slot);
                    setGuestMode(false);
                    setTurnstileToken("");
                    setToken("");
                    setCreatedSessionId("");
                    setError("");
                  }}
                >
                  Agendar {formatMentorshipDate(slot.scheduledAt, slot.timeZone)}
                </Button>
              ))}
            </Stack>
          )}
        </Box>
      )}
      {selectedSlot && !ready && (
        <CircularProgress aria-label="Carregando conta" />
      )}
      {selectedSlot && ready && !isLoggedIn && !guestMode && (
        <Box aria-labelledby="access-choice-title" sx={{ maxWidth: 560 }}>
          <Stack spacing={2}>
            <Typography id="access-choice-title" variant="h5" component="h3">
              Solicitar mentoria com {selectedMentor?.name}
            </Typography>
            <Typography color="text.secondary">
              {formatMentorshipDate(selectedSlot.scheduledAt, selectedSlot.timeZone)} ({selectedSlot.timeZone})
            </Typography>
            <Typography>
              Entre com o GitHub para preencher seus dados e acompanhar esta e outras mentorias na sua conta.
            </Typography>
            <Button
              type="button"
              variant="contained"
              onClick={loginWithSelection}
            >
              Entrar com GitHub e continuar
            </Button>
            <Button type="button" variant="outlined" onClick={() => setGuestMode(true)}>
              Continuar sem conta
            </Button>
          </Stack>
        </Box>
      )}
      {selectedSlot && ready && (isLoggedIn || guestMode) && (
        <Box
          component="form"
          action="/participe/mentoria"
          method="post"
          aria-labelledby="mentorship-request-title"
          onSubmit={(event) => void reserve(event)}
          sx={{ maxWidth: 560 }}
        >
          <Stack spacing={2}>
            <Typography id="mentorship-request-title" variant="h5" component="h3">
              Solicitar mentoria
            </Typography>
            <Typography color="text.secondary">
              {formatMentorshipDate(selectedSlot.scheduledAt, selectedSlot.timeZone)} ({selectedSlot.timeZone})
            </Typography>
            <TextField
              label="Nome"
              name="name"
              autoComplete="name"
              required
              value={form.menteeName}
              onChange={(event) => setForm({ ...form, menteeName: event.target.value })}
            />
            <TextField
              label="E-mail"
              name="email"
              type="email"
              autoComplete="email"
              required
              value={form.menteeEmail}
              onChange={(event) => setForm({ ...form, menteeEmail: event.target.value })}
            />
            <TextField
              label="Temas"
              name="topics"
              required
              value={form.topics}
              onChange={(event) => setForm({ ...form, topics: event.target.value })}
              helperText="Separe os temas por vírgula."
            />
            {!isLoggedIn && (
              <>
                <FormControlLabel
                  control={
                    <Checkbox
                      required
                      checked={form.consent}
                      onChange={(event) => setForm({ ...form, consent: event.target.checked })}
                    />
                  }
                  label={
                    <span>
                      Concordo com o contato transacional sobre esta sessão e li a{" "}
                      <a href="/sobre/privacidade">política de privacidade</a>.
                    </span>
                  }
                />
                <TurnstileField
                  action="mentorship_request"
                  onTokenChange={setTurnstileToken}
                  resetKey={turnstileResetKey}
                />
                <Button type="button" variant="text" onClick={loginWithSelection}>
                  Entrar com GitHub
                </Button>
              </>
            )}
            <Button type="submit" variant="contained" disabled={saving}>
              {saving ? "Solicitando…" : "Solicitar sessão"}
            </Button>
          </Stack>
        </Box>
      )}
    </Stack>
  );
}

export default function MentorDirectoryIsland(
  props: Readonly<{ mentors: PublicMentor[] }>,
) {
  return (
    <MuiIslandProvider>
      <MentorDirectory {...props} />
    </MuiIslandProvider>
  );
}
