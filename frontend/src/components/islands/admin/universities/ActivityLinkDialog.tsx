import { useEffect, useMemo, useState } from "react";
import Alert from "@mui/material/Alert";
import Box from "@mui/material/Box";
import Button from "@mui/material/Button";
import Checkbox from "@mui/material/Checkbox";
import CircularProgress from "@mui/material/CircularProgress";
import Dialog from "@mui/material/Dialog";
import DialogActions from "@mui/material/DialogActions";
import DialogContent from "@mui/material/DialogContent";
import DialogTitle from "@mui/material/DialogTitle";
import FormControlLabel from "@mui/material/FormControlLabel";
import MenuItem from "@mui/material/MenuItem";
import Stack from "@mui/material/Stack";
import TextField from "@mui/material/TextField";
import Typography from "@mui/material/Typography";
import { extractErrorMessage, parseAuthJson } from "../../../../lib/auth-fetch-helpers";
import { EVENTS_MANIFEST_URL } from "../../../../lib/events-manifest";
import type { EventIndexFile, EventSummary } from "../../../../lib/events";
import type { UniversityActivityRelationType } from "../../../../data/universities";

export interface ActivityOptionCommunity {
  id: string;
  slug: string;
  name: string;
  level: string;
}

export interface ActivityOptionInternalEvent {
  id: string;
  slug: string;
  title: string;
  startAt: string;
  status: string;
  location: string;
  institutionId: string | null;
}

export interface ActivityOptionsPayload {
  communities: ActivityOptionCommunity[];
  internalEvents: ActivityOptionInternalEvent[];
}

export interface ActivityLinkDialogInstitution {
  id: string;
  name: string;
  isActive?: boolean;
  city: { name: string; uf: string } | null;
}

export const RELATION_TYPE_LABELS: Record<UniversityActivityRelationType, string> = {
  partner: "Parceria",
  host: "Anfitriã",
  sponsor: "Patrocínio",
};

const INTERNAL_SOURCE_KEY = "internal:codaqui";
const SOURCE_KEY_REGEX = /^[a-z0-9-]+:[a-z0-9-]+$/;

const EVENT_STATUS_LABELS: Record<string, string> = {
  draft: "Rascunho",
  published: "Publicado",
  completed: "Concluído",
  scheduled: "Agendado",
  active: "Em andamento",
};

interface EventOption {
  key: string;
  sourceKey: string;
  eventId: string;
  title: string;
  location: string;
  startAt: string;
  badge: string;
  isInternal: boolean;
}

const dateFormatter = new Intl.DateTimeFormat("pt-BR", {
  day: "2-digit",
  month: "2-digit",
  year: "numeric",
  timeZone: "America/Sao_Paulo",
});

function formatShortDate(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "";
  return dateFormatter.format(date);
}

function formatCommunityLabel(community: ActivityOptionCommunity): string {
  const levelLabel = community.level === "integrada" ? "Integrada" : "Parceira";
  return `${community.name} (${levelLabel})`;
}

function matchesEventSearch(option: EventOption, normalizedQuery: string): boolean {
  if (!normalizedQuery) return true;
  return (
    option.title.toLowerCase().includes(normalizedQuery) ||
    option.sourceKey.toLowerCase().includes(normalizedQuery) ||
    option.eventId.toLowerCase().includes(normalizedQuery) ||
    option.location.toLowerCase().includes(normalizedQuery)
  );
}

interface ActivityLinkDialogProps {
  readonly open: boolean;
  readonly institutions: ReadonlyArray<ActivityLinkDialogInstitution>;
  readonly authFetch: (path: string, init?: RequestInit) => Promise<Response>;
  readonly onClose: () => void;
  readonly onSaved: () => void | Promise<void>;
}

export default function ActivityLinkDialog({
  open,
  institutions,
  authFetch,
  onClose,
  onSaved,
}: Readonly<ActivityLinkDialogProps>) {
  const activeInstitutions = useMemo(
    () => institutions.filter((institution) => institution.isActive !== false),
    [institutions],
  );

  const [communities, setCommunities] = useState<ActivityOptionCommunity[]>([]);
  const [internalEvents, setInternalEvents] = useState<ActivityOptionInternalEvent[]>([]);
  const [externalEvents, setExternalEvents] = useState<EventSummary[]>([]);
  const [loadingOptions, setLoadingOptions] = useState(false);
  const [optionsError, setOptionsError] = useState("");
  const [externalError, setExternalError] = useState("");

  const [institutionId, setInstitutionId] = useState("");
  const [communityId, setCommunityId] = useState("");
  const [relationType, setRelationType] = useState<UniversityActivityRelationType>("partner");
  const [searchQuery, setSearchQuery] = useState("");
  const [selectedEventKey, setSelectedEventKey] = useState("");
  const [manualMode, setManualMode] = useState(false);
  const [sourceKey, setSourceKey] = useState("");
  const [eventId, setEventId] = useState("");

  const [submitError, setSubmitError] = useState("");
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!open) return;

    setInstitutionId("");
    setCommunityId("");
    setRelationType("partner");
    setSearchQuery("");
    setSelectedEventKey("");
    setManualMode(false);
    setSourceKey("");
    setEventId("");
    setOptionsError("");
    setExternalError("");
    setSubmitError("");
    setLoadingOptions(true);

    let cancelled = false;
    void (async () => {
      const optionsTask = (async () => {
        try {
          const response = await authFetch("/universities/activity-options");
          const data = await parseAuthJson<ActivityOptionsPayload>(response, (msg) => {
            if (!cancelled) setOptionsError(msg);
          });
          if (!cancelled && data) {
            setCommunities(Array.isArray(data.communities) ? data.communities : []);
            setInternalEvents(Array.isArray(data.internalEvents) ? data.internalEvents : []);
          }
        } catch {
          if (!cancelled) {
            setOptionsError("Não foi possível carregar comunidades e eventos internos.");
          }
        }
      })();

      const externalTask = (async () => {
        try {
          const response = await fetch(EVENTS_MANIFEST_URL);
          if (!response.ok) {
            if (!cancelled) {
              setExternalError(`Não foi possível carregar eventos externos (HTTP ${response.status}).`);
            }
            return;
          }
          const manifest = (await response.json()) as EventIndexFile;
          if (!cancelled) {
            const list = Array.isArray(manifest.events) ? manifest.events : [];
            setExternalEvents(
              list.filter(
                (event) =>
                  event.source !== "internal" &&
                  event.sourceKey !== INTERNAL_SOURCE_KEY &&
                  Boolean(event.sourceKey) &&
                  Boolean(event.id),
              ),
            );
          }
        } catch {
          if (!cancelled) {
            setExternalError("Não foi possível carregar a lista de eventos externos.");
          }
        }
      })();

      await Promise.all([optionsTask, externalTask]);
      if (!cancelled) setLoadingOptions(false);
    })();

    return () => {
      cancelled = true;
    };
  }, [open, authFetch]);

  useEffect(() => {
    if (open && !institutionId && activeInstitutions.length > 0) {
      setInstitutionId(activeInstitutions[0].id);
    }
  }, [open, institutionId, activeInstitutions]);

  const allEventOptions = useMemo<EventOption[]>(() => {
    const internals: EventOption[] = internalEvents.map((event) => {
      const statusLabel = EVENT_STATUS_LABELS[event.status] ?? event.status;
      const dateLabel = formatShortDate(event.startAt);
      const parts = ["Evento interno", statusLabel, dateLabel].filter(Boolean);
      return {
        key: `${INTERNAL_SOURCE_KEY}::${event.id}`,
        sourceKey: INTERNAL_SOURCE_KEY,
        eventId: event.id,
        title: event.title,
        location: event.location ?? "",
        startAt: event.startAt,
        badge: parts.join(" · "),
        isInternal: true,
      };
    });

    const externals: EventOption[] = externalEvents.map((event) => {
      const dateLabel = formatShortDate(event.startAt);
      const parts = [event.sourceKey, dateLabel].filter(Boolean);
      return {
        key: `${event.sourceKey}::${event.id}`,
        sourceKey: event.sourceKey,
        eventId: event.id,
        title: event.title,
        location: event.location ?? "",
        startAt: event.startAt,
        badge: parts.join(" · "),
        isInternal: false,
      };
    });

    return [...internals, ...externals];
  }, [internalEvents, externalEvents]);

  const filteredEventOptions = useMemo(() => {
    const normalized = searchQuery.trim().toLowerCase();
    if (!normalized) return allEventOptions;
    return allEventOptions.filter((option) => matchesEventSearch(option, normalized));
  }, [allEventOptions, searchQuery]);

  const selectValue = filteredEventOptions.some((option) => option.key === selectedEventKey)
    ? selectedEventKey
    : "";

  const handleSearchQueryChange = (nextQuery: string) => {
    setSearchQuery(nextQuery);
    if (!manualMode && selectedEventKey) {
      const normalized = nextQuery.trim().toLowerCase();
      const stillVisible = allEventOptions.some(
        (option) => option.key === selectedEventKey && matchesEventSearch(option, normalized),
      );
      if (!stillVisible) {
        setSelectedEventKey("");
        setSourceKey("");
        setEventId("");
      }
    }
  };

  const handleManualModeChange = (checked: boolean) => {
    setManualMode(checked);
    setSelectedEventKey("");
    setSourceKey("");
    setEventId("");
  };

  const handleSelectEvent = (key: string) => {
    setSelectedEventKey(key);
    const chosen = allEventOptions.find((option) => option.key === key);
    if (chosen) {
      setSourceKey(chosen.sourceKey);
      setEventId(chosen.eventId);
    } else {
      setSourceKey("");
      setEventId("");
    }
  };

  const handleSubmit = async () => {
    const trimmedSourceKey = sourceKey.trim();
    const trimmedEventId = eventId.trim();

    if (!institutionId) {
      setSubmitError("Selecione uma instituição.");
      return;
    }
    if (!communityId) {
      setSubmitError("Selecione uma comunidade realizadora.");
      return;
    }
    if (!trimmedSourceKey || !trimmedEventId) {
      setSubmitError("Selecione uma atividade ou informe sourceKey e eventId manualmente.");
      return;
    }
    if (!SOURCE_KEY_REGEX.test(trimmedSourceKey)) {
      setSubmitError("Informe sourceKey no formato fonte:identificador (ex.: meetup:devparana).");
      return;
    }

    setSaving(true);
    setSubmitError("");
    try {
      const response = await authFetch("/universities/activity-links", {
        method: "POST",
        body: JSON.stringify({
          institutionId,
          communityId,
          sourceKey: trimmedSourceKey,
          eventId: trimmedEventId,
          relationType,
        }),
      });
      if (!response.ok) {
        setSubmitError(
          await extractErrorMessage(
            response,
            response.status === 409
              ? "Este vínculo de atividade já está cadastrado."
              : "Não foi possível salvar o vínculo.",
          ),
        );
        return;
      }
      await onSaved();
      onClose();
    } catch {
      setSubmitError("Não foi possível salvar o vínculo.");
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog
      open={open}
      onClose={saving ? undefined : onClose}
      fullWidth
      maxWidth="sm"
    >
      <DialogTitle>Vincular atividade</DialogTitle>
      <DialogContent>
        <Stack spacing={2} sx={{ mt: 1 }}>
          {loadingOptions && (
            <Box sx={{ display: "flex", alignItems: "center", gap: 1 }}>
              <CircularProgress size={18} aria-label="Carregando opções de atividades" />
              <Typography variant="body2" color="text.secondary">
                Carregando comunidades e eventos…
              </Typography>
            </Box>
          )}
          {optionsError && <Alert severity="error">{optionsError}</Alert>}
          {externalError && <Alert severity="warning">{externalError}</Alert>}

          <TextField
            select
            label="Instituição"
            value={institutionId}
            onChange={(event) => setInstitutionId(event.target.value)}
            fullWidth
            slotProps={{
              inputLabel: { shrink: true },
              select: { displayEmpty: true },
            }}
          >
            {activeInstitutions.length === 0 ? (
              <MenuItem value="" disabled>
                Nenhuma IES ativa disponível
              </MenuItem>
            ) : (
              activeInstitutions.map((institution) => (
                <MenuItem key={institution.id} value={institution.id}>
                  {institution.name}
                  {institution.city ? ` — ${institution.city.name}/${institution.city.uf}` : ""}
                </MenuItem>
              ))
            )}
          </TextField>

          <TextField
            select
            label="Comunidade realizadora"
            value={communityId}
            onChange={(event) => setCommunityId(event.target.value)}
            fullWidth
            slotProps={{
              inputLabel: { shrink: true },
              select: { displayEmpty: true },
            }}
          >
            <MenuItem value="" disabled>
              {communities.length === 0
                ? "Nenhuma comunidade ativa disponível"
                : "Selecione uma comunidade"}
            </MenuItem>
            {communities.map((community) => (
              <MenuItem key={community.id} value={community.id}>
                {formatCommunityLabel(community)}
              </MenuItem>
            ))}
          </TextField>

          <TextField
            select
            label="Relação"
            value={relationType}
            onChange={(event) => setRelationType(event.target.value as UniversityActivityRelationType)}
            fullWidth
          >
            {(Object.keys(RELATION_TYPE_LABELS) as UniversityActivityRelationType[]).map((key) => (
              <MenuItem key={key} value={key}>
                {RELATION_TYPE_LABELS[key]}
              </MenuItem>
            ))}
          </TextField>

          <FormControlLabel
            control={
              <Checkbox
                checked={manualMode}
                onChange={(event) => handleManualModeChange(event.target.checked)}
              />
            }
            label="Informar sourceKey e eventId manualmente"
          />

          {manualMode ? (
            <>
              <TextField
                label="Fonte (sourceKey)"
                value={sourceKey}
                onChange={(event) => setSourceKey(event.target.value)}
                helperText="Ex.: meetup:devparana, sympla:elasnocodigo ou internal:codaqui"
                fullWidth
              />
              <TextField
                label="ID do evento (eventId)"
                value={eventId}
                onChange={(event) => setEventId(event.target.value)}
                helperText="ID externo do evento ou UUID do evento interno"
                fullWidth
              />
            </>
          ) : (
            <>
              <TextField
                label="Buscar evento"
                value={searchQuery}
                onChange={(event) => handleSearchQueryChange(event.target.value)}
                placeholder="Digite título, local, fonte ou ID"
                fullWidth
              />
              <TextField
                select
                label="Atividade"
                value={selectValue}
                onChange={(event) => handleSelectEvent(event.target.value)}
                fullWidth
                slotProps={{
                  inputLabel: { shrink: true },
                  select: { displayEmpty: true },
                }}
              >
                <MenuItem value="" disabled>
                  {filteredEventOptions.length === 0
                    ? "Nenhuma atividade encontrada"
                    : "Selecione uma atividade"}
                </MenuItem>
                {filteredEventOptions.map((option) => (
                  <MenuItem key={option.key} value={option.key}>
                    {option.title} ({option.badge})
                  </MenuItem>
                ))}
              </TextField>
            </>
          )}

          {submitError && <Alert severity="error">{submitError}</Alert>}
        </Stack>
      </DialogContent>
      <DialogActions>
        <Button onClick={onClose} disabled={saving}>
          Cancelar
        </Button>
        <Button
          variant="contained"
          disabled={saving}
          onClick={() => void handleSubmit()}
        >
          {saving ? "Salvando…" : "Salvar vínculo"}
        </Button>
      </DialogActions>
    </Dialog>
  );
}
