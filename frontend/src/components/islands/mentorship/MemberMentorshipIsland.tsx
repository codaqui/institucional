import { useEffect, useState } from "react";
import { Alert, Box, Button, CircularProgress, Stack, Typography } from "@mui/material";
import MuiIslandProvider from "../MuiIslandProvider";
import { useAuth } from "../../../lib/use-auth";
import MenteeSessionsIsland from "./MenteeSessionsIsland";
import MentorDashboardIsland from "./MentorDashboardIsland";

function MemberMentorship() {
  const { ready, isLoggedIn, login, authFetch } = useAuth();
  const [canMentor, setCanMentor] = useState(false);
  const [capabilityStatus, setCapabilityStatus] = useState<"loading" | "ready" | "error">("loading");

  useEffect(() => {
    if (!ready || !isLoggedIn) return;
    let active = true;
    setCapabilityStatus("loading");
    authFetch("/mentorship/capabilities")
      .then(async (response) => {
        if (!response.ok) throw new Error("capability request failed");
        const result = await response.json() as { canMentor?: boolean };
        if (!active) return;
        setCanMentor(result.canMentor === true);
        setCapabilityStatus("ready");
      })
      .catch(() => {
        if (!active) return;
        setCanMentor(false);
        setCapabilityStatus("error");
      });
    return () => { active = false; };
  }, [authFetch, isLoggedIn, ready]);

  if (!ready) return <CircularProgress aria-label="Carregando conta" />;
  if (!isLoggedIn) {
    return (
      <Stack spacing={2} sx={{ maxWidth: 560 }}>
        <Typography>
          Entre com o GitHub para acompanhar suas mentorias, cancelar e avaliar sessões.
        </Typography>
        <Button
          variant="contained"
          onClick={() => login({
            returnTo: `${window.location.pathname}${window.location.search}`,
          })}
        >
          Entrar com GitHub
        </Button>
      </Stack>
    );
  }

  return (
    <Stack spacing={4}>
      {capabilityStatus === "error" && (
        <Alert severity="warning">
          Não foi possível verificar sua capacidade de mentor. Suas mentorias continuam disponíveis.
        </Alert>
      )}
      <MenteeSessionsIsland />
      {capabilityStatus === "ready" && canMentor && (
        <Box component="section" aria-labelledby="mentor-panel-title">
          <Typography id="mentor-panel-title" variant="h4" component="h2" sx={{ mb: 2 }}>
            Painel do mentor
          </Typography>
          <MentorDashboardIsland />
        </Box>
      )}
    </Stack>
  );
}

export default function MemberMentorshipIsland() {
  return <MuiIslandProvider><MemberMentorship /></MuiIslandProvider>;
}
