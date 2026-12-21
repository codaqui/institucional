import { useEffect, useRef, type Dispatch, type ReactNode } from "react";
import Alert from "@mui/material/Alert";
import Box from "@mui/material/Box";
import Typography from "@mui/material/Typography";

import type { DraftWarning } from "../../../lib/escritores-futuro/draft";
import type {
  FieldError,
  OnboardingAction,
  OnboardingState,
  StepId,
} from "../../../lib/escritores-futuro/onboarding-state";
import type { IdeaDraftV1, KitDocumentRef } from "../../../lib/escritores-futuro/types";
import { ChapterNav } from "./ChapterNav";
import { KitSummary } from "./KitSummary";

export type StepProps = {
  draft: IdeaDraftV1;
  dispatch: Dispatch<OnboardingAction>;
  errors: FieldError[];
  onContinue(): void;
  onBack(): void;
};

export interface OnboardingShellProps {
  state: OnboardingState;
  onNavigate(step: StepId): void;
  kitDocuments: KitDocumentRef[];
  children?: ReactNode;
}

const STORAGE_WARNING_MESSAGES: Record<Exclude<DraftWarning, null>, string> = {
  unavailable:
    "Não foi possível gravar o rascunho neste navegador. Suas respostas continuam nesta sessão e poderão ser baixadas em JSON na revisão.",
  invalid:
    "O rascunho anterior estava incompleto ou inválido e não foi carregado. Suas novas respostas continuam preservadas nesta sessão.",
  incompatible:
    "O rascunho salvo usa uma versão incompatível com este site e não foi carregado. Você pode continuar; suas respostas ficam nesta sessão.",
};

const HEADING_SELECTOR = "[data-step-heading], h1, h2, h3";

export function OnboardingShell({
  state,
  onNavigate,
  kitDocuments = [],
  children,
}: Readonly<OnboardingShellProps>) {
  const workSectionRef = useRef<HTMLElement | null>(null);
  const previousStepRef = useRef<StepId>(state.currentStep);

  useEffect(() => {
    if (previousStepRef.current === state.currentStep) return;
    previousStepRef.current = state.currentStep;

    const section = workSectionRef.current;
    if (!section) return;

    const heading = section.querySelector<HTMLElement>(HEADING_SELECTOR) ?? section;
    if (!heading.hasAttribute("tabindex")) {
      heading.setAttribute("tabindex", "-1");
    }
    heading.focus();
  }, [state.currentStep]);

  return (
    <Box sx={{ bgcolor: "var(--cq-bg-body)", color: "text.primary" }}>
      <Box
        component="header"
        sx={{
          minHeight: "72px",
          display: "flex",
          flexWrap: "wrap",
          alignItems: "center",
          justifyContent: "space-between",
          columnGap: 3,
          rowGap: 0.5,
          px: { xs: 2, md: "40px" },
          py: 1,
          bgcolor: "var(--cq-bg-surface)",
          borderBottom: "1px solid var(--cq-border-default)",
        }}
      >
        <Typography
          component="p"
          sx={{
            m: 0,
            fontSize: "1.3125rem",
            fontWeight: 800,
            lineHeight: 1.2,
            letterSpacing: "-0.01em",
            color: "text.primary",
          }}
        >
          Escritores do Futuro
        </Typography>
        <Typography
          component="p"
          variant="body2"
          color="text.secondary"
          sx={{ m: 0 }}
        >
          Sem cadastro · suas respostas ficam neste navegador
        </Typography>
      </Box>

      {state.storageWarning ? (
        <Box
          sx={{
            px: { xs: 2, md: "40px" },
            pt: 2,
            bgcolor: "var(--cq-bg-body)",
          }}
        >
          <Alert severity="warning" role="status" aria-live="polite">
            {STORAGE_WARNING_MESSAGES[state.storageWarning]}
          </Alert>
        </Box>
      ) : null}

      <Box
        sx={{
          display: "grid",
          gridTemplateColumns: {
            xs: "minmax(0, 1fr)",
            lg: "270px minmax(0, 1fr) 320px",
          },
          alignItems: "stretch",
          overflow: "visible",
        }}
      >
        <ChapterNav
          currentStep={state.currentStep}
          visitedSteps={state.visitedSteps}
          editingFromReview={state.editingFromReview}
          onNavigate={onNavigate}
        />

        <Box
          component="section"
          ref={workSectionRef}
          tabIndex={-1}
          aria-label="Trabalho do capítulo atual"
          sx={{
            minWidth: 0,
            px: { xs: 2, sm: 4, lg: 7 },
            py: { xs: 3, lg: 6 },
            bgcolor: "var(--cq-bg-body)",
            "&:focus": { outline: "none" },
          }}
        >
          {children}
        </Box>

        <KitSummary
          kitDocuments={kitDocuments}
          storageWarning={state.storageWarning}
        />
      </Box>
    </Box>
  );
}

export default OnboardingShell;
