import { useCallback, useEffect, useMemo, useReducer, useRef, useState, type ChangeEvent, type KeyboardEvent } from "react";
import Alert from "@mui/material/Alert";
import Box from "@mui/material/Box";
import Button from "@mui/material/Button";
import Typography from "@mui/material/Typography";

import municipalData from "../../../data/escritores-futuro/imoveis-municipais.generated.json";
import { selectKitDocuments } from "../../../lib/escritores-futuro/catalog";
import {
  DraftValidationError,
  MAX_DRAFT_CHARACTERS,
  clearDraft,
  loadDraft,
  parseDraft,
  saveDraft,
  serializeDraft,
  type DraftWarning,
} from "../../../lib/escritores-futuro/draft";
import { downloadBlob } from "../../../lib/escritores-futuro/download";
import type { MunicipalDataset } from "../../../lib/escritores-futuro/geojson";
import {
  KitAssetLoadError,
  buildKit,
  loadKitAssets,
  suggestKitFilename,
} from "../../../lib/escritores-futuro/kit";
import {
  composeLocationQ75,
  sanitizeLocationForStatus,
} from "../../../lib/escritores-futuro/location";
import {
  STEP_ORDER,
  createInitialOnboardingState,
  onboardingReducer,
} from "../../../lib/escritores-futuro/onboarding-state";
import { getKitReadiness } from "../../../lib/escritores-futuro/readiness";
import type { IdeaDraftV1 } from "../../../lib/escritores-futuro/types";
import MuiIslandProvider from "../MuiIslandProvider";
import { CommunicationStep } from "./CommunicationStep";
import { ConceptStep } from "./ConceptStep";
import { ExecutionStep } from "./ExecutionStep";
import { LocationStep } from "./LocationStep";
import { OnboardingShell } from "./OnboardingShell";
import { ReviewStep } from "./ReviewStep";

const MUNICIPAL_DATASET = municipalData as unknown as MunicipalDataset;

const ANEXO_I_WEB_PATH = "/escritores-do-futuro/anexos/02_anexo_I_rascunho_da_ideia.md";
const ANEXO_II_WEB_PATH =
  "/escritores-do-futuro/anexos/03_anexo_II_procedimentos_e_exigencias_legais.md";
const NEW_IDEA_CONFIRMATION_ID = "new-idea-confirmation";
const NEW_IDEA_CONFIRM_DESC_ID = "new-idea-confirm-desc";

const VISUALLY_HIDDEN_SX = {
  position: "absolute",
  width: "1px",
  height: "1px",
  padding: 0,
  margin: "-1px",
  overflow: "hidden",
  clip: "rect(0 0 0 0)",
  whiteSpace: "nowrap",
  border: 0,
} as const;

const LINK_SX = {
  color: "var(--cq-link)",
  fontWeight: 600,
  textDecoration: "underline",
  textUnderlineOffset: "3px",
  "&:hover": { color: "var(--cq-link-hover)" },
} as const;

const STANDALONE_LINK_SX = {
  ...LINK_SX,
  display: "inline-flex",
  alignItems: "center",
  minHeight: "48px",
} as const;

interface InitialWorkspace {
  state: ReturnType<typeof createInitialOnboardingState>;
  hasSavedDraft: boolean;
}

function getBrowserStorage(): Storage | null {
  if (typeof window === "undefined") return null;
  try {
    return window.localStorage ?? null;
  } catch {
    return null;
  }
}

function hasMeaningfulDraftContent(draft: IdeaDraftV1): boolean {
  const location = draft.location;
  return (
    Object.values(draft.concept).some((value) => value.trim().length > 0) ||
    location.status === "unknown" ||
    location.point !== null ||
    location.propertyId !== null ||
    [location.text, location.address, location.neighborhood, location.reference].some(
      (value) => value.trim().length > 0,
    ) ||
    draft.execution.actionTags.length > 0 ||
    draft.execution.participantTags.length > 0 ||
    draft.execution.hasWorks ||
    draft.execution.selectedInstruments.length > 0 ||
    Object.values(draft.execution.answers).some((value) => value.trim().length > 0) ||
    Object.values(draft.communication).some((value) => value.trim().length > 0)
  );
}

function loadInitialWorkspace(): InitialWorkspace {
  const storage = getBrowserStorage();
  const loaded = storage
    ? loadDraft(storage)
    : { draft: null, warning: "unavailable" as DraftWarning };

  return {
    state: createInitialOnboardingState(loaded.draft ?? undefined, loaded.warning),
    hasSavedDraft: loaded.draft !== null && hasMeaningfulDraftContent(loaded.draft),
  };
}

function withCanonicalFiles(draft: IdeaDraftV1): IdeaDraftV1 {
  const location = sanitizeLocationForStatus(draft.location);
  return {
    ...draft,
    location,
    concept:
      location.status === "unknown" && !draft.concept.q75.trim()
        ? { ...draft.concept, q75: composeLocationQ75(location) }
        : draft.concept,
    files: selectKitDocuments(draft.execution),
  };
}

function importErrorMessage(error: unknown): string {
  if (error instanceof DraftValidationError) {
    if (error.code === "too-large") {
      return `O arquivo ultrapassa o limite de ${MAX_DRAFT_CHARACTERS.toLocaleString("pt-BR")} caracteres. Escolha um rascunho JSON menor.`;
    }
    if (error.code === "incompatible-version") {
      return "O rascunho usa uma versão incompatível com este formulário. Exporte um novo rascunho ou preencha a proposta manualmente.";
    }
    if (error.code === "invalid-json") {
      return "JSON de rascunho inválido ou incompleto. Escolha o arquivo .json exportado por esta ferramenta.";
    }
  }
  return "A estrutura do rascunho é inválida ou está incompleta. Confira o arquivo JSON e tente novamente.";
}

export function EscritoresFuturoOnboarding() {
  return (
    <MuiIslandProvider>
      <EscritoresFuturoOnboardingFlow />
    </MuiIslandProvider>
  );
}

function EscritoresFuturoOnboardingFlow() {
  const [initialWorkspace] = useState(loadInitialWorkspace);
  const [state, dispatch] = useReducer(onboardingReducer, initialWorkspace.state);
  const [hasSavedDraft, setHasSavedDraft] = useState(initialWorkspace.hasSavedDraft);
  const [confirmingNewIdea, setConfirmingNewIdea] = useState(false);
  const [importFeedback, setImportFeedback] = useState<{
    kind: "success" | "error";
    text: string;
  } | null>(null);
  const [kitFeedback, setKitFeedback] = useState<{
    kind: "progress" | "success" | "error";
    text: string;
  } | null>(null);
  const [saveAnnouncement, setSaveAnnouncement] = useState("");

  const documents = useMemo(() => selectKitDocuments(state.draft.execution), [state.draft.execution]);
  const canonicalDraft = useMemo(
    () => ({ ...state.draft, files: documents }),
    [state.draft, documents],
  );
  const readiness = useMemo(() => getKitReadiness(canonicalDraft), [canonicalDraft]);

  const skipNextSaveRef = useRef(false);
  const awaitingFirstAnswerRef = useRef(false);
  const lastPersistedRef = useRef(canonicalDraft);
  const buildingKitRef = useRef(false);
  const startButtonRef = useRef<HTMLButtonElement | null>(null);
  const confirmationRef = useRef<HTMLFieldSetElement | null>(null);
  const confirmMessageRef = useRef<HTMLParagraphElement | null>(null);
  const confirmButtonRef = useRef<HTMLButtonElement | null>(null);
  const cancelButtonRef = useRef<HTMLButtonElement | null>(null);
  const restoreStartFocusRef = useRef(false);
  const storageWarningRef = useRef<DraftWarning>(state.storageWarning);
  storageWarningRef.current = state.storageWarning;
  const latestRef = useRef({ draft: canonicalDraft, documents });
  latestRef.current = { draft: canonicalDraft, documents };

  const persistDraft = useCallback((draft: IdeaDraftV1) => {
    const storage = getBrowserStorage();
    try {
      if (!storage) throw new Error("storage unavailable");
      saveDraft(storage, draft);
      awaitingFirstAnswerRef.current = false;
      lastPersistedRef.current = draft;
      setHasSavedDraft(hasMeaningfulDraftContent(draft));
      setSaveAnnouncement("Rascunho salvo neste navegador.");
      if (storageWarningRef.current !== null) {
        dispatch({ type: "setStorageWarning", warning: null });
      }
    } catch {
      if (storageWarningRef.current !== "unavailable") {
        dispatch({ type: "setStorageWarning", warning: "unavailable" });
      }
      setSaveAnnouncement("Não foi possível gravar o rascunho; ele continua mantido nesta sessão.");
    }
  }, []);

  useEffect(() => {
    if (skipNextSaveRef.current) {
      skipNextSaveRef.current = false;
      lastPersistedRef.current = canonicalDraft;
      return;
    }
    if (lastPersistedRef.current === canonicalDraft) return;
    persistDraft(canonicalDraft);
  }, [canonicalDraft, persistDraft]);

  useEffect(() => {
    function flushBeforeLeave() {
      if (skipNextSaveRef.current || awaitingFirstAnswerRef.current) return;
      const current = latestRef.current.draft;
      if (lastPersistedRef.current !== current) persistDraft(current);
    }
    function handleVisibilityChange() {
      if (document.visibilityState === "hidden") flushBeforeLeave();
    }
    window.addEventListener("pagehide", flushBeforeLeave);
    document.addEventListener("visibilitychange", handleVisibilityChange);
    return () => {
      window.removeEventListener("pagehide", flushBeforeLeave);
      document.removeEventListener("visibilitychange", handleVisibilityChange);
    };
  }, [persistDraft]);

  const openReview = useCallback(() => {
    dispatch({ type: "goToStep", step: "review", fromReview: true });
  }, []);

  const handleContinue = useCallback(() => {
    dispatch({ type: "completeStep" });
  }, []);

  const handleBack = useCallback(() => {
    if (state.editingFromReview) {
      dispatch({ type: "goToStep", step: "review" });
      return;
    }
    const index = STEP_ORDER.indexOf(state.currentStep);
    const previousStep = STEP_ORDER[Math.max(0, index - 1)] ?? "welcome";
    dispatch({ type: "goToStep", step: previousStep });
  }, [state.currentStep, state.editingFromReview]);

  useEffect(() => {
    if (confirmingNewIdea) {
      confirmMessageRef.current?.focus();
    } else if (restoreStartFocusRef.current) {
      restoreStartFocusRef.current = false;
      startButtonRef.current?.focus();
    }
  }, [confirmingNewIdea]);

  function requestNewIdea() {
    if (hasSavedDraft) {
      setConfirmingNewIdea(true);
      return;
    }
    handleContinue();
  }

  function confirmNewIdea() {
    if (!confirmingNewIdea) return;
    skipNextSaveRef.current = true;
    awaitingFirstAnswerRef.current = true;
    restoreStartFocusRef.current = false;
    setConfirmingNewIdea(false);
    setHasSavedDraft(false);
    setImportFeedback(null);
    setKitFeedback(null);
    dispatch({ type: "reset" });
    dispatch({ type: "completeStep" });
  }

  function cancelNewIdeaConfirmation() {
    restoreStartFocusRef.current = true;
    setConfirmingNewIdea(false);
  }

  useEffect(() => {
    if (!confirmingNewIdea) return;

    function preventOutsideFocusOnMouseDown(event: MouseEvent) {
      const fieldset = confirmationRef.current;
      const target = event.target as Node | null;
      if (fieldset && target && !fieldset.contains(target)) {
        event.preventDefault();
      }
    }

    document.addEventListener("mousedown", preventOutsideFocusOnMouseDown, true);
    return () => document.removeEventListener("mousedown", preventOutsideFocusOnMouseDown, true);
  }, [confirmingNewIdea]);

  useEffect(() => {
    if (!confirmingNewIdea) return;

    function handleGlobalConfirmationKeyDown(event: globalThis.KeyboardEvent) {
      if (event.key === "Escape") {
        event.preventDefault();
        cancelNewIdeaConfirmation();
        return;
      }
      if (event.key === "Tab") {
        const fieldset = confirmationRef.current;
        if (fieldset && !fieldset.contains(document.activeElement)) {
          event.preventDefault();
          confirmButtonRef.current?.focus();
        }
      }
    }

    window.addEventListener("keydown", handleGlobalConfirmationKeyDown);
    return () => window.removeEventListener("keydown", handleGlobalConfirmationKeyDown);
  }, [confirmingNewIdea]);

  function handleNewIdeaConfirmationKeyDown(event: KeyboardEvent<HTMLFieldSetElement>) {
    if (event.key !== "Tab") return;

    const active = document.activeElement;
    if (event.shiftKey) {
      if (active === confirmMessageRef.current || active === confirmButtonRef.current) {
        event.preventDefault();
        cancelButtonRef.current?.focus();
      }
      return;
    }
    if (active === confirmMessageRef.current) {
      event.preventDefault();
      confirmButtonRef.current?.focus();
    } else if (active === cancelButtonRef.current) {
      event.preventDefault();
      confirmButtonRef.current?.focus();
    }
  }

  async function handleImportFile(event: ChangeEvent<HTMLInputElement>) {
    const input = event.currentTarget;
    const file = input.files?.[0];
    if (!file) return;

    try {
      const text = await file.text();
      if (text.length > MAX_DRAFT_CHARACTERS) {
        throw new DraftValidationError(
          "O arquivo excede o limite permitido.",
          "too-large",
        );
      }
      const parsed = parseDraft(text);
      const imported = withCanonicalFiles(parsed);
      setImportFeedback({
        kind: "success",
        text: "Rascunho importado com sucesso. Suas respostas estão disponíveis neste navegador para retomar.",
      });
      setKitFeedback(null);
      setConfirmingNewIdea(false);
      awaitingFirstAnswerRef.current = false;
      setHasSavedDraft(true);
      dispatch({ type: "reset", draft: imported });
    } catch (error) {
      setImportFeedback({ kind: "error", text: importErrorMessage(error) });
    } finally {
      input.value = "";
    }
  }

  function handleDownloadDraft() {
    const current = latestRef.current.draft;
    const json = serializeDraft(current);
    downloadBlob(
      new TextEncoder().encode(json),
      suggestKitFilename(current).replace(/\.zip$/, ".json"),
      "application/json",
    );
  }

  async function handleDownloadKit() {
    const startedDraftSnapshot = latestRef.current.draft;
    const current = withCanonicalFiles(startedDraftSnapshot);
    const currentDocuments = selectKitDocuments(current.execution);
    if (!getKitReadiness(current).ready) {
      setKitFeedback({
        kind: "error",
        text: "O kit completo ainda tem pendências obrigatórias. Revise a lista acima ou baixe o rascunho em JSON.",
      });
      return;
    }

    if (buildingKitRef.current) return;
    buildingKitRef.current = true;
    const startedProposalId = current.proposalId;
    const startedUpdatedAt = current.updatedAt;
    setKitFeedback({
      kind: "progress",
      text: "Gerando o kit completo localmente no seu navegador. Aguarde um instante.",
    });

    try {
      const assets = await loadKitAssets(currentDocuments);
      const zipBytes = await buildKit(current, assets);
      const latestDraft = latestRef.current.draft;
      if (
        latestDraft !== startedDraftSnapshot ||
        latestDraft.updatedAt !== startedUpdatedAt ||
        latestDraft.proposalId !== startedProposalId
      ) {
        if (latestDraft.proposalId === startedProposalId) {
          setKitFeedback({
            kind: "error",
            text: "O rascunho foi alterado durante a geração do kit. Por segurança, nada foi baixado: revise a versão atual e clique novamente em Baixar kit completo.",
          });
        }
        return;
      }

      downloadBlob(zipBytes, suggestKitFilename(current), "application/zip");
      setKitFeedback({
        kind: "success",
        text: "Kit baixado. Seu rascunho continua salvo neste navegador.",
      });
    } catch (error) {
      if (latestRef.current.draft.proposalId !== startedProposalId) return;
      const isAssetFetchFailure =
        error instanceof KitAssetLoadError ||
        (error instanceof Error && error.name === "KitAssetLoadError");
      if (isAssetFetchFailure) {
        setKitFeedback({
          kind: "error",
          text: "Não foi possível carregar os arquivos públicos do kit pela rede. Confira sua conexão e tente novamente, ou baixe o rascunho em JSON para continuar.",
        });
      } else {
        setKitFeedback({
          kind: "error",
          text: "Não foi possível montar o kit com os dados atuais do rascunho. Revise as informações do local e dos instrumentos ou baixe o rascunho em JSON para continuar.",
        });
      }
    } finally {
      buildingKitRef.current = false;
    }
  }

  function handleClearDraft() {
    skipNextSaveRef.current = true;
    awaitingFirstAnswerRef.current = false;
    setImportFeedback(null);
    setKitFeedback(null);
    setSaveAnnouncement("");
    setHasSavedDraft(false);
    setConfirmingNewIdea(false);
    dispatch({ type: "reset" });

    try {
      const storage = getBrowserStorage();
      if (!storage) throw new Error("storage unavailable");
      clearDraft(storage);
    } catch {
      dispatch({ type: "setStorageWarning", warning: "unavailable" });
    }
  }

  function renderUtilityBar() {
    return (
      <Box
        sx={{
          display: "flex",
          flexWrap: "wrap",
          alignItems: "center",
          justifyContent: "space-between",
          gap: 2,
          pb: 3,
          mb: 3,
          borderBottom: "1px solid var(--cq-border-default)",
        }}
      >
        <Box component="a" href="/escritores-do-futuro/mapa/" sx={LINK_SX}>
          Ver mapa público de imóveis
        </Box>
        <Button
          type="button"
          variant="outlined"
          onClick={openReview}
          sx={{ minHeight: "48px", px: 2.5, color: "var(--cq-link)" }}
        >
          Revisar proposta
        </Button>
      </Box>
    );
  }

  function renderWelcome() {
    return (
      <Box>
        <Box id="onboarding-thesis" sx={{ mb: confirmingNewIdea ? 2 : 3.5 }}>
          <Typography
            component="h2"
            id="welcome-step-heading"
            variant="h4"
            tabIndex={-1}
            sx={{
              mb: 2,
              fontSize: { xs: "1.75rem", md: "2.25rem" },
              lineHeight: 1.16,
              letterSpacing: "-0.02em",
            }}
          >
            Conte sua ideia
          </Typography>

          <Box sx={{ display: "flex", flexWrap: "wrap", gap: 1.5, mb: 2 }}>
            <Button
              id="welcome-start-button"
              ref={startButtonRef}
              type="button"
              variant={hasSavedDraft ? "outlined" : "contained"}
              disabled={confirmingNewIdea}
              aria-expanded={hasSavedDraft ? confirmingNewIdea : undefined}
              aria-controls={hasSavedDraft ? NEW_IDEA_CONFIRMATION_ID : undefined}
              onClick={requestNewIdea}
              sx={{ minHeight: "48px", px: 3 }}
            >
              Começar minha ideia
            </Button>
            {hasSavedDraft ? (
              <Button
                id="welcome-resume-button"
                type="button"
                variant="contained"
                onClick={handleContinue}
                sx={{ minHeight: "48px", px: 3 }}
              >
                Retomar rascunho
              </Button>
            ) : null}
            <Button
              type="button"
              variant="outlined"
              onClick={openReview}
              sx={{ minHeight: "48px", px: 2.5, color: "var(--cq-link)" }}
            >
              Revisar proposta
            </Button>
          </Box>

          <Typography
            component="p"
            sx={{ fontSize: { xs: "1rem", md: "var(--cq-font-size-lg)" }, maxWidth: "62ch", m: 0, color: "text.primary" }}
          >
            Conte sua ideia. No final, você recebe os documentos para continuar na IA de sua escolha.
          </Typography>
        </Box>

        {confirmingNewIdea ? (
          <Box
            id={NEW_IDEA_CONFIRMATION_ID}
            ref={confirmationRef}
            component="fieldset"
            aria-describedby={NEW_IDEA_CONFIRM_DESC_ID}
            onKeyDown={handleNewIdeaConfirmationKeyDown}
            sx={{
              m: 0,
              mb: 3.5,
              p: 2.5,
              border: "2px solid var(--cq-border-strong)",
              borderRadius: "var(--cq-radius-md)",
              bgcolor: "var(--cq-bg-surface)",
            }}
          >
            <Box component="legend" sx={{ px: 1, fontWeight: 700, color: "text.primary" }}>
              Começar uma ideia nova
            </Box>
            <Typography
              ref={confirmMessageRef}
              id={NEW_IDEA_CONFIRM_DESC_ID}
              component="p"
              tabIndex={-1}
              color="text.secondary"
              sx={{
                mt: 0,
                mb: 2,
                outline: "none",
                "&:focus-visible": {
                  outline: "3px solid var(--cq-focus-ring)",
                  outlineOffset: "2px",
                },
              }}
            >
              Já existe um rascunho salvo neste navegador. Começar do zero substitui esse rascunho quando a nova resposta for salva. Se preferir manter o trabalho atual, escolha Retomar rascunho ou baixe o JSON antes.
            </Typography>
            <Box sx={{ display: "flex", flexWrap: "wrap", gap: 2 }}>
              <Button
                ref={confirmButtonRef}
                type="button"
                variant="contained"
                onClick={confirmNewIdea}
                aria-describedby={NEW_IDEA_CONFIRM_DESC_ID}
                sx={{ minHeight: "48px" }}
              >
                Confirmar ideia nova
              </Button>
              <Button
                ref={cancelButtonRef}
                type="button"
                variant="outlined"
                onClick={cancelNewIdeaConfirmation}
                sx={{ minHeight: "48px" }}
              >
                Cancelar
              </Button>
            </Box>
          </Box>
        ) : null}

        {importFeedback ? (
          <Alert
            severity={importFeedback.kind === "success" ? "success" : "error"}
            role={importFeedback.kind === "success" ? "status" : "alert"}
            sx={{ mb: 3 }}
          >
            {importFeedback.text}
          </Alert>
        ) : null}

        <Box component="section" aria-labelledby="welcome-chapters-heading" sx={{ mb: 4 }}>
          <Typography
            component="h3"
            id="welcome-chapters-heading"
            variant="h6"
            sx={{ mb: 1.5, fontWeight: 700, color: "text.primary" }}
          >
            As cinco etapas de trabalho
          </Typography>
          <Box component="ol" sx={{ m: 0, pl: 3, maxWidth: "68ch", "& li": { mb: 1 } }}>
            <Box component="li">
              <strong>Conceituação:</strong> problema, público, solução e nome da ideia.
            </Box>
            <Box component="li">
              <strong>Onde acontece:</strong> endereço, ponto no mapa, imóvel público quando disponível ou “ainda não sei o local”.
            </Box>
            <Box component="li">
              <strong>Como pode acontecer:</strong> tipos de ação, instrumentos e atividades descritas por você.
            </Box>
            <Box component="li">
              <strong>Como contar à cidade:</strong> divulgação e mensagem do programa proposto.
            </Box>
            <Box component="li">
              <strong>Revisão e download:</strong> confira tudo, corrija capítulos e baixe o kit ou o rascunho em JSON.
            </Box>
          </Box>
          <Typography component="p" variant="body2" color="text.secondary" sx={{ mt: 1.5, mb: 0, maxWidth: "66ch" }}>
            O tempo de preenchimento depende da sua ideia e do detalhamento de cada capítulo; ainda não publicamos um número de minutos antes da medição em homologação. Você pode salvar e retomar quando quiser.
          </Typography>
        </Box>

        <Box
          component="section"
          aria-labelledby="welcome-privacy-heading"
          sx={{
            p: { xs: 2, sm: 2.5 },
            mb: 4,
            bgcolor: "var(--cq-bg-surface)",
            border: "1px solid var(--cq-border-default)",
            borderRadius: "var(--cq-radius-md)",
          }}
        >
          <Typography
            component="h3"
            id="welcome-privacy-heading"
            variant="h6"
            sx={{ mt: 0, mb: 1.5, fontWeight: 700, color: "text.primary" }}
          >
            Privacidade e limites desta ferramenta
          </Typography>
          <Box component="ul" sx={{ m: 0, pl: 2.5, "& li": { mb: 1 } }}>
            <Box component="li">
              Não há cadastro nem login. Suas respostas ficam no armazenamento local deste navegador e não são enviadas ao backend da Codaqui, a analytics ou a fornecedores de IA.
            </Box>
            <Box component="li">
              Não escreva dados pessoais (seus ou de terceiros) nas respostas. As perguntas 993–999, de contato e protocolo, ficam em branco: o protocolo não acontece nesta página.
            </Box>
            <Box component="li">
              Em computador compartilhado, baixe o rascunho em JSON e use <strong>Apagar rascunho deste navegador</strong> na revisão antes de sair.
            </Box>
            <Box component="li">
              O programa está em minuta. Esta ferramenta organiza uma proposta cidadã, não é canal oficial da Prefeitura de Maringá nem emite validação jurídica.
            </Box>
          </Box>
        </Box>

        <Box
          component="section"
          aria-labelledby="welcome-import-heading"
          sx={{
            p: { xs: 2, sm: 2.5 },
            mb: 4,
            bgcolor: "var(--cq-bg-surface)",
            border: "1px solid var(--cq-border-default)",
            borderRadius: "var(--cq-radius-md)",
          }}
        >
          <Typography
            component="h3"
            id="welcome-import-heading"
            variant="h6"
            sx={{ mt: 0, mb: 1, fontWeight: 700, color: "text.primary" }}
          >
            Importar rascunho salvo em outro computador
          </Typography>
          <label
            htmlFor="onboarding-import-input"
            style={{
              display: "block",
              fontWeight: 700,
              marginBottom: "8px",
              fontSize: "16px",
              color: "var(--cq-text-primary)",
            }}
          >
            Importar rascunho em JSON
          </label>
          <Typography
            id="onboarding-import-hint"
            component="p"
            variant="body2"
            color="text.secondary"
            sx={{ mt: 0, mb: 1.5 }}
          >
            Limite de 2.000.000 caracteres por arquivo. A leitura acontece só no navegador, sem enviar o arquivo pela rede. Um rascunho importado com sucesso substitui o rascunho atual em memória e no armazenamento local.
          </Typography>
          <input
            id="onboarding-import-input"
            name="importedDraft"
            type="file"
            accept=".json,application/json"
            aria-describedby="onboarding-import-hint"
            onChange={(event) => void handleImportFile(event)}
            style={{
              display: "block",
              boxSizing: "border-box",
              width: "100%",
              minHeight: "48px",
              padding: "10px 12px",
              fontSize: "16px",
              fontFamily: "inherit",
              color: "var(--cq-text-primary)",
              backgroundColor: "var(--cq-bg-body)",
              border: "1px solid var(--cq-border-strong)",
              borderRadius: "var(--cq-radius-sm)",
            }}
          />
        </Box>

        <Box component="section" aria-labelledby="welcome-annex-links-heading">
          <Typography
            component="h3"
            id="welcome-annex-links-heading"
            variant="h6"
            sx={{ mt: 0, mb: 1, fontWeight: 700, color: "text.primary" }}
          >
            Edições web, mapa e preenchimento manual
          </Typography>
          <Typography component="p" variant="body2" color="text.secondary" sx={{ mt: 0, mb: 1 }}>
            Você também pode baixar os arquivos diretamente e preencher sem usar o gerador:
          </Typography>
          <Box component="ul" sx={{ listStyle: "none", p: 0, m: 0 }}>
            <Box component="li">
              <Box component="a" href={ANEXO_I_WEB_PATH} download sx={STANDALONE_LINK_SX}>
                Baixar edição web do Anexo I (Markdown)
              </Box>
            </Box>
            <Box component="li">
              <Box component="a" href={ANEXO_II_WEB_PATH} download sx={STANDALONE_LINK_SX}>
                Baixar edição web do Anexo II (Markdown)
              </Box>
            </Box>
            <Box component="li">
              <Box component="a" href="#documentos-e-minuta" sx={STANDALONE_LINK_SX}>
                Ver todos os anexos e a sequência manual na página
              </Box>
            </Box>
            <Box component="li">
              <Box component="a" href="/escritores-do-futuro/mapa/" sx={STANDALONE_LINK_SX}>
                Ver mapa público de imóveis
              </Box>
            </Box>
          </Box>
        </Box>
      </Box>
    );
  }

  function renderCurrentStep() {
    switch (state.currentStep) {
      case "welcome":
        return renderWelcome();
      case "concept":
        return (
          <>
            {renderUtilityBar()}
            <ConceptStep
              draft={canonicalDraft}
              dispatch={dispatch}
              errors={state.errors}
              onContinue={handleContinue}
              onBack={handleBack}
            />
          </>
        );
      case "location":
        return (
          <>
            {renderUtilityBar()}
            <LocationStep
              draft={canonicalDraft}
              dispatch={dispatch}
              errors={state.errors}
              onContinue={handleContinue}
              onBack={handleBack}
              features={MUNICIPAL_DATASET.features}
              updatedAt={MUNICIPAL_DATASET.updatedAt}
              status={MUNICIPAL_DATASET.status}
              notice={MUNICIPAL_DATASET.notice}
            />
          </>
        );
      case "execution":
        return (
          <>
            {renderUtilityBar()}
            <ExecutionStep
              draft={canonicalDraft}
              dispatch={dispatch}
              errors={state.errors}
              onContinue={handleContinue}
              onBack={handleBack}
            />
          </>
        );
      case "communication":
        return (
          <>
            {renderUtilityBar()}
            <CommunicationStep
              draft={canonicalDraft}
              dispatch={dispatch}
              errors={state.errors}
              onContinue={handleContinue}
              onBack={handleBack}
            />
          </>
        );
      case "review":
        return (
          <ReviewStep
            draft={canonicalDraft}
            readiness={readiness}
            documents={documents}
            onEdit={(step) => dispatch({ type: "goToStep", step })}
            onDownloadDraft={handleDownloadDraft}
            onDownloadKit={() => {
              void handleDownloadKit();
            }}
            onClear={handleClearDraft}
          />
        );
      default:
        return renderWelcome();
    }
  }

  return (
    <Box
      sx={{
        "& .MuiButton-root.MuiButton-outlined.MuiButton-colorPrimary": {
          color: "var(--cq-link)",
        },
        "& .MuiButton-root.MuiButton-outlined.MuiButton-colorPrimary:hover": {
          color: "var(--cq-link-hover)",
        },
      }}
    >
      <Box component="span" role="status" aria-live="polite" sx={VISUALLY_HIDDEN_SX}>
        {saveAnnouncement}
      </Box>
      <OnboardingShell
        state={state}
        onNavigate={(step) => dispatch({ type: "goToStep", step })}
        kitDocuments={documents}
      >
        {kitFeedback ? (
          <Alert
            severity={
              kitFeedback.kind === "success"
                ? "success"
                : kitFeedback.kind === "error"
                  ? "error"
                  : "info"
            }
            role={kitFeedback.kind === "error" ? "alert" : "status"}
            aria-live="polite"
            sx={{ mb: 3 }}
          >
            {kitFeedback.text}
          </Alert>
        ) : null}
        {renderCurrentStep()}
      </OnboardingShell>
    </Box>
  );
}

export default EscritoresFuturoOnboarding;
