import { useMemo, useState } from "react";
import Box from "@mui/material/Box";
import Button from "@mui/material/Button";
import Card from "@mui/material/Card";
import CardActions from "@mui/material/CardActions";
import CardContent from "@mui/material/CardContent";
import Chip from "@mui/material/Chip";
import Grid from "@mui/material/Grid";
import Stack from "@mui/material/Stack";
import Typography from "@mui/material/Typography";
import MuiIslandProvider from "../MuiIslandProvider";
import type {
  PublicInstitution,
  PublicUniversityActivity,
  PublicUniversityActivityRelation,
  UniversityActivityRelationType,
} from "../../../data/universities";

export interface UniversityActivitiesIslandProps {
  readonly activities: PublicUniversityActivity[];
  readonly institutions: PublicInstitution[];
}

const ASSOCIACAO_CODAQUI_FILTER = "__associacao_codaqui__";
const ASSOCIACAO_CODAQUI_LABEL = "Associação Codaqui";

const RELATION_LABELS: Record<UniversityActivityRelationType, string> = {
  partner: "Parceria",
  host: "Anfitriã",
  sponsor: "Patrocínio",
};

const RELATION_COLORS: Record<UniversityActivityRelationType, "primary" | "secondary" | "info"> = {
  host: "primary",
  partner: "info",
  sponsor: "secondary",
};

const SOURCE_LABELS: Record<string, string> = {
  meetup: "Meetup",
  sympla: "Sympla",
  doity: "Doity",
  discord: "Discord",
  ocgroups: "OCGroups",
};

const dateFormatter = new Intl.DateTimeFormat("pt-BR", {
  day: "2-digit",
  month: "2-digit",
  year: "numeric",
  hour: "2-digit",
  minute: "2-digit",
  timeZone: "America/Sao_Paulo",
});

function formatActivityDate(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return dateFormatter.format(date);
}

function formatActivitySource(activity: PublicUniversityActivity): string {
  if (!activity.isExternal || activity.sourceKey === "internal:codaqui") {
    return "Evento interno";
  }
  const [source = "", ...rest] = activity.sourceKey.split(":");
  const sourceId = rest.join(":");
  const sourceLabel = SOURCE_LABELS[source] ?? source;
  return sourceId ? `${sourceLabel} · ${sourceId}` : sourceLabel || "Evento externo";
}

function getRelations(activity: PublicUniversityActivity): PublicUniversityActivityRelation[] {
  if (Array.isArray(activity.relations) && activity.relations.length > 0) {
    return activity.relations;
  }
  return [{ community: activity.community ?? null, relationType: activity.relationType }];
}

function resolveSafeHref(rawHref: string): { href: string; externalUrl: boolean } | null {
  const trimmed = rawHref.trim();
  if (!trimmed) return null;
  if (trimmed.startsWith("/") && !trimmed.startsWith("//")) {
    return { href: trimmed, externalUrl: false };
  }
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol === "https:") {
      return { href: parsed.toString(), externalUrl: true };
    }
  } catch {
    return null;
  }
  return null;
}

const nativeSelectSx = {
  minHeight: 44,
  width: "100%",
  px: 1.5,
  border: 1,
  borderColor: "divider",
  borderRadius: 1,
  bgcolor: "background.paper",
  color: "text.primary",
  font: "inherit",
} as const;

function UniversityActivitiesInner({
  activities,
  institutions,
}: Readonly<UniversityActivitiesIslandProps>) {
  const [selectedInstitutionId, setSelectedInstitutionId] = useState("");
  const [selectedCommunitySlug, setSelectedCommunitySlug] = useState("");

  const institutionById = useMemo(
    () => new Map(institutions.map((institution) => [institution.id, institution])),
    [institutions],
  );

  const communityOptions = useMemo(() => {
    const bySlug = new Map<string, string>();
    let hasAssociacao = false;

    for (const activity of activities) {
      if (activity.community) {
        bySlug.set(activity.community.slug, activity.community.name);
      } else {
        hasAssociacao = true;
      }
      for (const relation of getRelations(activity)) {
        if (relation.community) {
          bySlug.set(relation.community.slug, relation.community.name);
        } else {
          hasAssociacao = true;
        }
      }
    }

    const sorted = Array.from(bySlug.entries())
      .map(([slug, name]) => ({ value: slug, label: name }))
      .sort((a, b) => a.label.localeCompare(b.label, "pt-BR"));

    if (hasAssociacao) {
      sorted.unshift({ value: ASSOCIACAO_CODAQUI_FILTER, label: ASSOCIACAO_CODAQUI_LABEL });
    }
    return sorted;
  }, [activities]);

  const filteredActivities = useMemo(() => {
    return activities.filter((activity) => {
      if (selectedInstitutionId && activity.institutionId !== selectedInstitutionId) {
        return false;
      }
      if (selectedCommunitySlug) {
        const relations = getRelations(activity);
        if (selectedCommunitySlug === ASSOCIACAO_CODAQUI_FILTER) {
          return relations.some((relation) => relation.community === null);
        }
        return relations.some((relation) => relation.community?.slug === selectedCommunitySlug);
      }
      return true;
    });
  }, [activities, selectedInstitutionId, selectedCommunitySlug]);

  const countLabel =
    filteredActivities.length === 1
      ? "1 atividade encontrada"
      : `${filteredActivities.length} atividades encontradas`;

  const clearFilters = () => {
    setSelectedInstitutionId("");
    setSelectedCommunitySlug("");
  };

  if (activities.length === 0) {
    return (
      <Typography color="text.secondary">
        Nenhuma atividade publicada nas instituições ainda.
      </Typography>
    );
  }

  return (
    <Box>
      <Grid container spacing={2} sx={{ mb: 2 }}>
        <Grid size={{ xs: 12, sm: 6 }}>
          <Stack spacing={0.75}>
            <Box
              component="label"
              htmlFor="university-activities-institution"
              sx={{ fontWeight: 600, fontSize: "0.875rem" }}
            >
              Filtrar por instituição
            </Box>
            <Box
              component="select"
              id="university-activities-institution"
              value={selectedInstitutionId}
              onChange={(event) => setSelectedInstitutionId(event.target.value)}
              sx={nativeSelectSx}
            >
              <option value="">Todas as instituições</option>
              {institutions.map((institution) => (
                <option key={institution.id} value={institution.id}>
                  {institution.name}
                  {institution.city ? ` — ${institution.city.name}/${institution.city.uf}` : ""}
                </option>
              ))}
            </Box>
          </Stack>
        </Grid>

        <Grid size={{ xs: 12, sm: 6 }}>
          <Stack spacing={0.75}>
            <Box
              component="label"
              htmlFor="university-activities-community"
              sx={{ fontWeight: 600, fontSize: "0.875rem" }}
            >
              Filtrar por comunidade
            </Box>
            <Box
              component="select"
              id="university-activities-community"
              value={selectedCommunitySlug}
              onChange={(event) => setSelectedCommunitySlug(event.target.value)}
              sx={nativeSelectSx}
            >
              <option value="">Todas as comunidades</option>
              {communityOptions.map((option) => (
                <option key={option.value} value={option.value}>
                  {option.label}
                </option>
              ))}
            </Box>
          </Stack>
        </Grid>
      </Grid>

      <Typography
        variant="body2"
        color="text.secondary"
        aria-live="polite"
        sx={{ mb: 3 }}
      >
        {countLabel}
      </Typography>

      {filteredActivities.length === 0 ? (
        <Card variant="outlined">
          <CardContent>
            <Stack spacing={2} sx={{ alignItems: "flex-start" }}>
              <Typography color="text.secondary">
                Nenhuma atividade encontrada para os filtros selecionados.
              </Typography>
              <Button variant="outlined" onClick={clearFilters}>
                Limpar filtros
              </Button>
            </Stack>
          </CardContent>
        </Card>
      ) : (
        <Grid container spacing={3}>
          {filteredActivities.map((activity) => {
            const institution = institutionById.get(activity.institutionId);
            const relations = getRelations(activity);
            const organizerName = activity.community?.name ?? ASSOCIACAO_CODAQUI_LABEL;
            const sourceLabel = formatActivitySource(activity);
            const safeLink = resolveSafeHref(activity.href);

            return (
              <Grid key={activity.id} size={{ xs: 12, md: 6 }}>
                <Card
                  component="article"
                  variant="outlined"
                  sx={{ height: "100%", display: "flex", flexDirection: "column" }}
                >
                  <CardContent sx={{ flexGrow: 1 }}>
                    <Typography
                      variant="overline"
                      color="primary"
                      sx={{ display: "block", fontWeight: 700, mb: 0.5 }}
                    >
                      {organizerName}
                    </Typography>

                    <Typography variant="h6" component="h3" sx={{ fontWeight: 700, mb: 1.5 }}>
                      {activity.title}
                    </Typography>

                    <Stack direction="row" spacing={1} useFlexGap sx={{ flexWrap: "wrap", mb: 2 }}>
                      <Chip
                        size="small"
                        variant="outlined"
                        label={sourceLabel}
                      />
                      {relations.map((relation, index) => {
                        const relationLabel = RELATION_LABELS[relation.relationType] ?? relation.relationType;
                        const label =
                          relations.length > 1
                            ? `${relationLabel} · ${relation.community?.name ?? ASSOCIACAO_CODAQUI_LABEL}`
                            : relationLabel;
                        return (
                          <Chip
                            key={`${relation.community?.slug ?? "codaqui"}-${relation.relationType}-${index}`}
                            size="small"
                            color={RELATION_COLORS[relation.relationType] ?? "info"}
                            label={label}
                          />
                        );
                      })}
                    </Stack>

                    <Stack spacing={0.5}>
                      <Typography variant="body2" color="text.secondary">
                        <strong>Instituição:</strong>{" "}
                        {institution ? institution.name : "Instituição de ensino"}
                        {institution?.city ? ` — ${institution.city.name}/${institution.city.uf}` : ""}
                      </Typography>
                      <Typography variant="body2" color="text.secondary">
                        <strong>Data:</strong> {formatActivityDate(activity.startAt)}
                      </Typography>
                      {activity.location && (
                        <Typography variant="body2" color="text.secondary">
                          <strong>Local:</strong> {activity.location}
                        </Typography>
                      )}
                    </Stack>
                  </CardContent>

                  {safeLink && (
                    <CardActions sx={{ px: 2, pb: 2, pt: 0 }}>
                      <Button
                        component="a"
                        href={safeLink.href}
                        target={safeLink.externalUrl ? "_blank" : undefined}
                        rel={safeLink.externalUrl ? "noopener noreferrer" : undefined}
                        aria-label={`Ver evento: ${activity.title}`}
                        size="small"
                        variant="outlined"
                      >
                        Ver evento
                      </Button>
                    </CardActions>
                  )}
                </Card>
              </Grid>
            );
          })}
        </Grid>
      )}
    </Box>
  );
}

export default function UniversityActivitiesIsland(
  props: Readonly<UniversityActivitiesIslandProps>,
) {
  return (
    <MuiIslandProvider>
      <UniversityActivitiesInner {...props} />
    </MuiIslandProvider>
  );
}
