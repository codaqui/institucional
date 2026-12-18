import Box from "@mui/material/Box";
import Button from "@mui/material/Button";
import LinearProgress from "@mui/material/LinearProgress";
import Typography from "@mui/material/Typography";
import useMediaQuery from "@mui/material/useMediaQuery";
import { useTheme } from "@mui/material/styles";

import {
  STEP_ORDER,
  type StepId,
} from "../../../lib/escritores-futuro/onboarding-state";

export interface ChapterNavProps {
  currentStep: StepId;
  visitedSteps: readonly StepId[];
  onNavigate(step: StepId): void;
  editingFromReview?: boolean;
}

export const RAIL_STICKY_TOP = "80px";
export const RAIL_STICKY_MAX_HEIGHT = "calc(100vh - 96px)";

export const CHAPTER_INFO: Record<StepId, { title: string; subtitle: string }> = {
  welcome: {
    title: "Boas-vindas",
    subtitle: "Você já sabe como funciona",
  },
  concept: {
    title: "Conceituação",
    subtitle: "Problema, pessoas e solução",
  },
  location: {
    title: "Onde acontece",
    subtitle: "OpenStreetMap e imóveis públicos",
  },
  execution: {
    title: "Como pode acontecer",
    subtitle: "Instrumentos em linguagem simples",
  },
  communication: {
    title: "Como contar à cidade",
    subtitle: "Divulgação e mensagem",
  },
  review: {
    title: "Revisão e download",
    subtitle: "Seu kit para qualquer IA",
  },
};

const navButtonSx = {
  minHeight: "48px",
  px: 1,
  py: 0.5,
  justifyContent: "flex-start",
  textAlign: "left",
  textTransform: "none",
  fontWeight: 600,
  lineHeight: 1.35,
  color: "var(--cq-color-neutral-50)",
  "&:hover": {
    bgcolor: "var(--cq-color-neutral-700)",
    color: "var(--cq-color-primary-200)",
  },
  "&:focus-visible": {
    outline: "3px solid var(--cq-color-primary-300)",
    outlineOffset: "2px",
  },
};

function canOpenChapter(
  step: StepId,
  index: number,
  currentStep: StepId,
  currentIndex: number,
  visitedSteps: readonly StepId[],
  allowAnyStep: boolean,
): boolean {
  if (step === currentStep) return false;
  return (
    allowAnyStep ||
    step === "welcome" ||
    index < currentIndex ||
    visitedSteps.includes(step)
  );
}

function ChapterRow({
  step,
  index,
  currentStep,
  currentIndex,
  visitedSteps,
  allowAnyStep,
  onNavigate,
}: {
  step: StepId;
  index: number;
  currentStep: StepId;
  currentIndex: number;
  visitedSteps: readonly StepId[];
  allowAnyStep: boolean;
  onNavigate(step: StepId): void;
}) {
  const info = CHAPTER_INFO[step];
  const isCurrent = step === currentStep;
  const navigable = canOpenChapter(
    step,
    index,
    currentStep,
    currentIndex,
    visitedSteps,
    allowAnyStep,
  );
  const statusText = isCurrent
    ? "Etapa atual"
    : navigable
      ? "Visitado"
      : "Ainda não visitado";

  return (
    <Box
      component="li"
      role="listitem"
      aria-current={isCurrent ? "step" : undefined}
      sx={{
        display: "flex",
        alignItems: "flex-start",
        gap: 1.75,
        pb: 2.5,
        listStyle: "none",
        "&:last-child": { pb: 0 },
      }}
    >
      <Box
        aria-hidden="true"
        sx={{
          width: "20px",
          height: "20px",
          mt: "14px",
          flexShrink: 0,
          borderRadius: "50%",
          ...(isCurrent
            ? {
                border: "4px solid var(--cq-color-primary-300)",
                bgcolor: "var(--cq-color-neutral-50)",
                boxSizing: "border-box",
              }
            : navigable
              ? {
                  border: "2px solid var(--cq-color-primary-400)",
                  bgcolor: "var(--cq-color-primary-500)",
                  boxSizing: "border-box",
                }
              : {
                  border: "1px solid var(--cq-color-neutral-400)",
                  bgcolor: "transparent",
                  boxSizing: "border-box",
                }),
        }}
      />
      <Box sx={{ flex: 1, minWidth: 0 }}>
        {isCurrent || !navigable ? (
          <Typography
            component="p"
            sx={{
              m: 0,
              minHeight: "48px",
              display: "flex",
              alignItems: "center",
              fontWeight: isCurrent ? 700 : 500,
              lineHeight: 1.35,
              color: isCurrent ? "var(--cq-color-neutral-50)" : "var(--cq-color-neutral-200)",
            }}
          >
            {info.title}
          </Typography>
        ) : (
          <Button
            type="button"
            color="inherit"
            fullWidth
            onClick={() => onNavigate(step)}
            sx={navButtonSx}
          >
            {info.title}
          </Button>
        )}
        <Typography
          component="p"
          sx={{
            m: 0,
            fontSize: "var(--cq-font-size-xs)",
            lineHeight: 1.4,
            color: "var(--cq-color-neutral-200)",
          }}
        >
          {info.subtitle}
        </Typography>
        <Typography
          component="p"
          sx={{
            m: 0,
            mt: 0.25,
            fontSize: "var(--cq-font-size-xs)",
            fontWeight: isCurrent ? 700 : 500,
            lineHeight: 1.4,
            color: isCurrent
              ? "var(--cq-color-primary-200)"
              : "var(--cq-color-neutral-300)",
          }}
        >
          {statusText}
        </Typography>
      </Box>
    </Box>
  );
}

export function ChapterNav({
  currentStep,
  visitedSteps,
  onNavigate,
  editingFromReview = false,
}: ChapterNavProps) {
  const theme = useTheme();
  const isCompact = useMediaQuery(theme.breakpoints.down("lg"), { noSsr: true });
  const currentIndex = Math.max(0, STEP_ORDER.indexOf(currentStep));
  const allowAnyStep = currentStep === "review" || editingFromReview === true;
  const progressValue = Math.round(((currentIndex + 1) / STEP_ORDER.length) * 100);
  const currentInfo = CHAPTER_INFO[currentStep] ?? CHAPTER_INFO.welcome;

  const navigableSteps = STEP_ORDER.filter((step, index) =>
    canOpenChapter(
      step,
      index,
      currentStep,
      currentIndex,
      visitedSteps,
      allowAnyStep,
    ),
  );

  return (
    <Box
      component="nav"
      aria-label="Capítulos da proposta"
      data-layout={isCompact ? "compact" : "full"}
      sx={{
        alignSelf: "stretch",
        bgcolor: "var(--cq-color-neutral-800)",
        color: "var(--cq-color-neutral-50)",
        p: { xs: 2.5, lg: 0 },
      }}
    >
      <Box
        sx={{
          position: { lg: "sticky" },
          top: { lg: RAIL_STICKY_TOP },
          maxHeight: { lg: RAIL_STICKY_MAX_HEIGHT },
          overflowY: { lg: "auto" },
          bgcolor: "inherit",
          p: { xs: 0, lg: "36px 26px" },
          scrollbarWidth: { lg: "thin" },
        }}
      >
        <Typography
          component="h2"
          sx={{
            m: 0,
            mb: isCompact ? 1.5 : 2.5,
            fontSize: "1.0625rem",
            fontWeight: 700,
            lineHeight: 1.3,
            color: "var(--cq-color-neutral-50)",
          }}
        >
          Sua proposta
        </Typography>

        <Typography
          component="p"
          sx={{
            m: 0,
            mb: 1,
            fontSize: "var(--cq-font-size-sm)",
            fontWeight: 700,
            color: "var(--cq-color-primary-200)",
          }}
        >
          {`Etapa ${currentIndex + 1} de ${STEP_ORDER.length}`}
        </Typography>
        <Box sx={{ mb: isCompact ? 1.5 : 3.5 }}>
          <LinearProgress
            variant="determinate"
            value={progressValue}
            aria-label="Progresso dos capítulos"
            aria-valuetext={`Etapa ${currentIndex + 1} de ${STEP_ORDER.length}`}
            sx={{
              height: "8px",
              borderRadius: "var(--cq-radius-pill)",
              bgcolor: "var(--cq-color-neutral-600)",
              "& .MuiLinearProgress-bar1, & .MuiLinearProgress-bar": {
                bgcolor: "var(--cq-color-primary-300)",
              },
            }}
          />
        </Box>

        {isCompact ? (
          <Box>
            <Typography
              component="p"
              aria-current="step"
              sx={{
                m: 0,
                fontSize: "var(--cq-font-size-sm)",
                fontWeight: 700,
                lineHeight: 1.45,
                color: "var(--cq-color-neutral-50)",
              }}
            >
              {`Capítulo atual: ${currentInfo.title} — ${currentInfo.subtitle}`}
            </Typography>

            {navigableSteps.length > 0 ? (
              <Box component="details" sx={{ mt: 1.5 }}>
                <Box
                  component="summary"
                  sx={{
                    minHeight: "48px",
                    display: "flex",
                    alignItems: "center",
                    cursor: "pointer",
                    fontWeight: 700,
                    fontSize: "var(--cq-font-size-sm)",
                    color: "var(--cq-color-primary-200)",
                    "&:focus-visible": {
                      outline: "3px solid var(--cq-color-primary-300)",
                      outlineOffset: "2px",
                    },
                  }}
                >
                  Escolher outro capítulo aberto
                </Box>
                <Box
                  component="ol"
                  role="list"
                  sx={{ listStyle: "none", p: 0, m: 0, pt: 1 }}
                >
                  {navigableSteps.map((step) => (
                    <Box
                      component="li"
                      role="listitem"
                      key={step}
                      sx={{ listStyle: "none", pb: 0.5 }}
                    >
                      <Button
                        type="button"
                        color="inherit"
                        fullWidth
                        onClick={() => onNavigate(step)}
                        sx={navButtonSx}
                      >
                        {CHAPTER_INFO[step].title}
                      </Button>
                    </Box>
                  ))}
                </Box>
              </Box>
            ) : null}
          </Box>
        ) : (
          <Box
            component="ol"
            role="list"
            aria-label="Lista de capítulos"
            sx={{ listStyle: "none", p: 0, m: 0 }}
          >
            {STEP_ORDER.map((step, index) => (
              <ChapterRow
                key={step}
                step={step}
                index={index}
                currentStep={currentStep}
                currentIndex={currentIndex}
                visitedSteps={visitedSteps}
                allowAnyStep={allowAnyStep}
                onNavigate={onNavigate}
              />
            ))}
          </Box>
        )}
      </Box>
    </Box>
  );
}

export default ChapterNav;
