import { createHash } from "node:crypto";
import { readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { useReducer } from "react";
import { fireEvent, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";

import model from "../../../data/escritores-futuro/anexo-i.generated.json";
import { createEmptyIdea, selectKitDocuments } from "../../../lib/escritores-futuro/catalog";
import { serializeDraft } from "../../../lib/escritores-futuro/draft";
import {
  createInitialOnboardingState,
  onboardingReducer,
  STEP_ORDER,
  type OnboardingState,
  type StepId,
} from "../../../lib/escritores-futuro/onboarding-state";
import { getKitReadiness, getOpenQuestions } from "../../../lib/escritores-futuro/readiness";
import type { IdeaDraftV1 } from "../../../lib/escritores-futuro/types";
import { createKitReadyDraft } from "../../../test/fixtures/escritores-futuro";
import { renderWithMui } from "../../../test/render-mui";
import CommunicationStep from "./CommunicationStep";
import ReviewStep, {
  KNOWN_ANNEX_BYTES,
  estimateKitSizes,
  type ReviewStepProps,
} from "./ReviewStep";

let user: ReturnType<typeof userEvent.setup>;
let onEdit: ReturnType<typeof vi.fn>;

beforeEach(() => {
  user = userEvent.setup();
  onEdit = vi.fn();
});

function renderReviewStep(
  draft: IdeaDraftV1 = createKitReadyDraft(),
  overrides: Partial<ReviewStepProps> = {},
) {
  const mocks = {
    onEdit: vi.fn(),
    onDownloadDraft: vi.fn(),
    onDownloadKit: vi.fn(),
    onClear: vi.fn(),
  };
  onEdit = mocks.onEdit;

  const props: ReviewStepProps = {
    draft,
    readiness: getKitReadiness(draft),
    documents: draft.files,
    ...mocks,
    ...overrides,
  };
  onEdit = props.onEdit as ReturnType<typeof vi.fn>;
  const result = renderWithMui(<ReviewStep {...props} />);
  return {
    ...result,
    props,
    onEdit: props.onEdit as ReturnType<typeof vi.fn>,
    onDownloadDraft: props.onDownloadDraft as ReturnType<typeof vi.fn>,
    onDownloadKit: props.onDownloadKit as ReturnType<typeof vi.fn>,
    onClear: props.onClear as ReturnType<typeof vi.fn>,
  };
}

function ReviewCommunicationRoundTrip({ initialDraft }: { initialDraft: IdeaDraftV1 }) {
  const [state, dispatch] = useReducer(
    onboardingReducer,
    {
      ...createInitialOnboardingState(initialDraft),
      currentStep: "review" as StepId,
      visitedSteps: [...STEP_ORDER],
      editingFromReview: false,
    } satisfies OnboardingState,
  );

  if (state.currentStep === "communication") {
    return (
      <CommunicationStep
        draft={state.draft}
        dispatch={dispatch}
        errors={state.errors}
        onContinue={() => dispatch({ type: "completeStep" })}
        onBack={() => dispatch({ type: "goToStep", step: "review" })}
      />
    );
  }

  if (state.currentStep !== "review") {
    return <h2 data-testid="other-chapter">Capítulo aberto</h2>;
  }

  return (
    <ReviewStep
      draft={state.draft}
      readiness={getKitReadiness(state.draft)}
      documents={selectKitDocuments(state.draft.execution)}
      onEdit={(step) => dispatch({ type: "goToStep", step, fromReview: true })}
      onDownloadDraft={vi.fn()}
      onDownloadKit={vi.fn()}
      onClear={vi.fn()}
    />
  );
}

describe("ReviewStep", () => {
  it("não renderiza kicker acima do h2 e preserva explicação da revisão", () => {
    renderReviewStep();
    expect(screen.queryByText("Revisão final · confira antes de gerar o pacote")).toBeNull();
    const heading = screen.getByRole("heading", { name: "Revisão e download" });
    expect(heading).toBeInTheDocument();
    expect(heading.previousElementSibling).toBeNull();
  });
  it("revisão lista arquivos e pendências e permite editar sem perder dados", async () => {
    renderReviewStep(createKitReadyDraft());
    expect(screen.getByText(/anexo_III_regras_comuns\.md/i)).toBeTruthy();
    await user.click(screen.getByRole("button", { name: /editar conceituação/i }));
    expect(onEdit).toHaveBeenCalledWith("concept");
  });

  it("apresenta conceituação, local, instrumentos e divulgação com respostas preservadas", () => {
    const draft = createKitReadyDraft({
      communication: {
        ...createKitReadyDraft().communication,
        q100: "A pessoa entra na página, preenche nome da atividade e recebe protocolo.",
      },
    });
    renderReviewStep(draft);

    expect(screen.getByText(draft.concept.q72)).toBeTruthy();
    expect(screen.getByText(draft.concept.q73)).toBeTruthy();
    expect(screen.getByText(draft.concept.q76)).toBeTruthy();

    expect(screen.getByText(draft.location.address)).toBeTruthy();
    expect(screen.getByText(draft.location.reference)).toBeTruthy();
    expect(screen.getByText(/-23\.4205|-23,4205/)).toBeTruthy();

    expect(screen.getByText(/termo de colaboração com organizações/i)).toBeTruthy();
    expect(screen.getByText(draft.execution.answers["24"])).toBeTruthy();

    expect(screen.getByText(draft.communication.q80)).toBeTruthy();
    expect(screen.getByText(draft.communication.q99)).toBeTruthy();
    expect(screen.getByText(draft.communication.q100)).toBeTruthy();
    expect(screen.getAllByText(/não preenchida \(opcional\)/i)).toHaveLength(5);

    expect(screen.getByText(/nenhuma pergunta em aberto|nenhum ponto em aberto/i)).toBeTruthy();
  });

  it("mostra campos obrigatórios em branco como não respondidos sem confundi-los com opcionais", () => {
    const draft = createKitReadyDraft({
      communication: { ...createKitReadyDraft().communication, q99: "  " },
      concept: { ...createKitReadyDraft().concept, q72: "" },
    });
    renderReviewStep(draft);

    expect(screen.getAllByText("Ainda não respondida").length).toBeGreaterThanOrEqual(2);
    expect(screen.getByRole("button", { name: /baixar kit completo/i })).toBeDisabled();
  });

  it("mostra local marcado como ainda não sei sem bloquear o ZIP", () => {
    const draft = createKitReadyDraft({
      concept: { ...createKitReadyDraft().concept, q75: "Ainda não sei o local" },
      location: {
        ...createKitReadyDraft().location,
        status: "unknown",
        text: "",
        address: "",
        neighborhood: "",
        reference: "",
        point: null,
        registration: "",
      },
    });
    const readiness = getKitReadiness(draft);
    expect(readiness.ready).toBe(true);

    renderReviewStep(draft, { readiness });

    expect(screen.getAllByText(/ainda não sei o local/i).length).toBeGreaterThan(0);
    expect(screen.getByRole("button", { name: /baixar kit completo/i })).toBeEnabled();
  });

  it("unknown em review nunca exibe matrícula, imóvel ou coordenadas residuais, mas mostra notas e q75 (C2/I2)", () => {
    const draft = createKitReadyDraft({
      concept: {
        ...createKitReadyDraft().concept,
        q75: "Ainda não sei o local. Perto da praça, a confirmar",
      },
      location: {
        ...createKitReadyDraft().location,
        status: "unknown",
        text: "Perto da praça, a confirmar",
        registration: "556677",
        propertyId: "imovel-residual-1",
        point: [-51.9386, -23.4205],
      },
    });
    renderReviewStep(draft, { readiness: getKitReadiness(draft) });

    expect(screen.getByText("Ainda não sei o local. Perto da praça, a confirmar")).toBeTruthy();
    expect(screen.queryByText(/556677/)).toBeNull();
    expect(screen.queryByText(/imovel-residual-1/)).toBeNull();
    expect(screen.queryByText(/Longitude -51\.9386/)).toBeNull();
    expect(screen.queryByText(/Matrícula ou inscrição informada/)).toBeNull();
  });

  it("exibe openQuestions sem bloquear o kit quando só há pontos de obra em aberto", () => {
    const base = createKitReadyDraft();
    const withWorks: IdeaDraftV1 = {
      ...base,
      execution: { ...base.execution, hasWorks: true, answers: { ...base.execution.answers, "30": "Reforma da quadra" } },
    };
    const openQuestions = getOpenQuestions(withWorks);
    expect(openQuestions.length).toBeGreaterThan(0);

    const draft: IdeaDraftV1 = { ...withWorks, openQuestions };
    renderReviewStep(draft);

    for (const item of openQuestions.slice(0, 5)) {
      expect(screen.getByText(item.message)).toBeTruthy();
    }
    expect(screen.getByRole("button", { name: /baixar kit completo/i })).toBeEnabled();
  });

  it("lista todas as pendências de readiness.missing e mantém botões de edição disponíveis", async () => {
    const draft = createKitReadyDraft({
      concept: { ...createKitReadyDraft().concept, q73: "" },
      communication: { ...createKitReadyDraft().communication, q90: "" },
      execution: { ...createKitReadyDraft().execution, selectedInstruments: [], answers: {} },
    });
    const readiness = getKitReadiness(draft);
    expect(readiness.ready).toBe(false);

    renderReviewStep(draft, { readiness });

    for (const item of readiness.missing) {
      expect(screen.getByText(item.message)).toBeTruthy();
    }

    const editLocation = screen.getByRole("button", { name: /editar local/i });
    expect(editLocation).toBeEnabled();
    await user.click(editLocation);
    expect(onEdit).toHaveBeenCalledWith("location");
  });

  it("permite editar todos os capítulos de conteúdo a partir da revisão", async () => {
    renderReviewStep(createKitReadyDraft());

    await user.click(screen.getByRole("button", { name: /editar conceituação/i }));
    await user.click(screen.getByRole("button", { name: /editar local/i }));
    await user.click(screen.getByRole("button", { name: /editar instrumentos/i }));
    await user.click(screen.getByRole("button", { name: /editar divulgação/i }));

    expect(onEdit.mock.calls.map(([step]) => step)).toEqual([
      "concept",
      "location",
      "execution",
      "communication",
    ]);
  });

  it("reducer preserva dados ao editar qualquer capítulo da revisão e voltar", () => {
    const base = createKitReadyDraft({
      openQuestions: [{ questionNumber: 30, message: "Confirmar tamanho da quadra." }],
    });

    const scenarios: Array<{ step: StepId; run(state: OnboardingState): OnboardingState }> = [
      {
        step: "concept",
        run: (state) => onboardingReducer(state, { type: "setConcept", field: "q72", value: "Nome revisado da ideia" }),
      },
      {
        step: "location",
        run: (state) => onboardingReducer(state, { type: "setLocation", value: { reference: "Portão lateral azul" } }),
      },
      {
        step: "execution",
        run: (state) =>
          onboardingReducer(state, {
            type: "setExecution",
            value: { answers: { "24": "Oficinas literárias semanais com mediadores locais revisados." } },
          }),
      },
      {
        step: "communication",
        run: (state) => onboardingReducer(state, { type: "setCommunication", field: "q85", value: "Leitura aberta para todas as famílias." }),
      },
    ];

    for (const scenario of scenarios) {
      let state: OnboardingState = {
        ...createInitialOnboardingState(base),
        currentStep: "review",
        visitedSteps: [...STEP_ORDER],
      };
      state = onboardingReducer(state, { type: "goToStep", step: scenario.step });
      expect(state.currentStep).toBe(scenario.step);
      expect(state.editingFromReview).toBe(true);

      state = scenario.run(state);
      state = onboardingReducer(state, { type: "completeStep" });

      expect(state.currentStep).toBe("review");
      expect(state.editingFromReview).toBe(false);
      expect(state.errors).toEqual([]);
      expect(state.draft.openQuestions).toEqual(
        scenario.step === "execution" ? getOpenQuestions(state.draft) : base.openQuestions,
      );
      if (scenario.step !== "concept") expect(state.draft.concept).toEqual(base.concept);
      if (scenario.step !== "location") expect(state.draft.location).toEqual(base.location);
      if (scenario.step !== "communication") {
        expect(state.draft.communication).toEqual(base.communication);
      }
    }
  });

  it("edita divulgação pela interface da revisão e retorna com os dados atualizados", async () => {
    const draft = createKitReadyDraft();
    renderWithMui(<ReviewCommunicationRoundTrip initialDraft={draft} />);

    await user.click(screen.getByRole("button", { name: /editar divulgação/i }));

    const q85 = document.getElementById("communication-q85") as HTMLTextAreaElement;
    expect(q85).not.toBeNull();
    expect(q85).toHaveValue(draft.communication.q85);

    await user.clear(q85);
    await user.type(q85, "Ler muda o bairro.");
    await user.click(screen.getByRole("button", { name: /salvar e continuar/i }));

    expect(screen.getByRole("heading", { level: 2, name: /revisão e download/i })).toBeTruthy();
    expect(screen.getByText("Ler muda o bairro.")).toBeTruthy();
    expect(screen.getByText(draft.concept.q73)).toBeTruthy();
    expect(screen.getByText(draft.communication.q86)).toBeTruthy();
  });

  it("mostra lista exata de arquivos do pacote e tamanhos conhecido e estimado", () => {
    const draft = createKitReadyDraft();
    const documents = draft.files;
    renderReviewStep(draft, { documents });

    const filesRegion = screen.getByRole("region", { name: /arquivos do kit/i });
    for (const generated of [
      "LEIA-PRIMEIRO.md",
      "conceituacao.md",
      "ideia.json",
      "anexo_I_preenchido.docx",
      "local.geojson",
      "manifest.json",
    ]) {
      expect(within(filesRegion).getByText(generated)).toBeTruthy();
    }

    const uniqueNames = new Set<string>();
    for (const doc of documents) {
      if (uniqueNames.has(doc.name)) continue;
      uniqueNames.add(doc.name);
      expect(within(filesRegion).getByText(`anexos/${doc.name}`)).toBeTruthy();
    }

    expect(within(filesRegion).getAllByRole("listitem")).toHaveLength(6 + uniqueNames.size);
    expect(within(filesRegion).queryByText(/caderno_documento_24\.(md|docx)/)).toBeNull();
    expect(within(filesRegion).getByText(/anexos\/anexo_III_caderno_documento_31\.md/)).toBeTruthy();

    const sizes = estimateKitSizes(draft, documents);
    expect(sizes.knownBytes).toBeGreaterThanOrEqual(new TextEncoder().encode(JSON.stringify(draft)).byteLength);
    expect(sizes.estimatedZipBytes).toBeGreaterThanOrEqual(sizes.knownBytes);

    expect(screen.getByText(/tamanho conhecido/i)).toHaveAttribute("data-known-bytes", String(sizes.knownBytes));
    expect(screen.getByText(/tamanho estimado/i)).toHaveAttribute("data-estimated-bytes", String(sizes.estimatedZipBytes));

    const longerDraft = createKitReadyDraft({
      communication: { ...draft.communication, q88: `${draft.communication.q88} ${"história longa ".repeat(200)}` },
    });
    expect(estimateKitSizes(longerDraft, documents).estimatedZipBytes).toBeGreaterThan(sizes.estimatedZipBytes);
    expect(estimateKitSizes(longerDraft, documents).knownBytes).toBeGreaterThan(sizes.knownBytes);
  });

  it("bloqueia ZIP quando ready=false, não oferece ZIP parcial e permite baixar JSON", async () => {
    const draft = createKitReadyDraft({
      communication: { ...createKitReadyDraft().communication, q99: "" },
    });
    const readiness = getKitReadiness(draft);
    const { onDownloadKit, onDownloadDraft, onClear } = renderReviewStep(draft, { readiness });

    const zipButton = screen.getByRole("button", { name: /baixar kit completo/i });
    expect(zipButton).toBeDisabled();
    fireEvent.click(zipButton);
    expect(onDownloadKit).not.toHaveBeenCalled();

    expect(screen.queryByRole("button", { name: /parcial/i })).toBeNull();
    expect(screen.queryByRole("link")).toBeNull();
    expect(screen.getByText(/não oferecemos.*zip parcial|zip parcial.*não/i)).toBeTruthy();

    const jsonButton = screen.getByRole("button", { name: /baixar rascunho.*json/i });
    expect(jsonButton).toBeEnabled();
    await user.click(jsonButton);
    expect(onDownloadDraft).toHaveBeenCalledTimes(1);
    expect(onDownloadKit).not.toHaveBeenCalled();
    expect(onClear).not.toHaveBeenCalled();
  });

  it("quando pronto baixa o kit e o rascunho por ações separadas sem apagar dados", async () => {
    const { onDownloadKit, onDownloadDraft, onClear } = renderReviewStep(createKitReadyDraft());

    await user.click(screen.getByRole("button", { name: /baixar kit completo/i }));
    expect(onDownloadKit).toHaveBeenCalledTimes(1);
    expect(onDownloadDraft).not.toHaveBeenCalled();

    await user.click(screen.getByRole("button", { name: /baixar rascunho/i }));
    expect(onDownloadDraft).toHaveBeenCalledTimes(1);
    expect(onDownloadKit).toHaveBeenCalledTimes(1);
    expect(onClear).not.toHaveBeenCalled();
  });

  it("exige confirmação explícita acessível antes de apagar o rascunho e suporta cancelar", async () => {
    const { onClear } = renderReviewStep(createKitReadyDraft());

    const trigger = screen.getByRole("button", { name: "Apagar rascunho deste navegador" });
    expect(screen.queryByRole("button", { name: /^confirmar/i })).toBeNull();

    await user.click(trigger);
    expect(onClear).not.toHaveBeenCalled();

    const confirmGroup = screen.getByRole("group", { name: /apagar|exclusão/i });
    expect(confirmGroup).toHaveTextContent(/permanente|não pode ser desfeita|não pode ser recuperado/i);
    expect(confirmGroup.contains(document.activeElement)).toBe(true);
    expect(screen.getAllByRole("button", { name: "Apagar rascunho deste navegador" })).toHaveLength(1);

    const cancelButton = within(confirmGroup).getByRole("button", { name: /cancelar/i });
    await user.click(cancelButton);
    expect(onClear).not.toHaveBeenCalled();
    expect(screen.queryByRole("group", { name: /apagar|exclusão/i })).toBeNull();
    expect(screen.getByRole("button", { name: "Apagar rascunho deste navegador" })).toHaveFocus();

    await user.click(screen.getByRole("button", { name: "Apagar rascunho deste navegador" }));
    const groupAgain = screen.getByRole("group", { name: /apagar|exclusão/i });
    await user.keyboard("{Escape}");
    expect(onClear).not.toHaveBeenCalled();
    expect(screen.queryByRole("group", { name: /apagar|exclusão/i })).toBeNull();
    expect(groupAgain.isConnected).toBe(false);

    await user.click(screen.getByRole("button", { name: "Apagar rascunho deste navegador" }));
    const lastGroup = screen.getByRole("group", { name: /apagar|exclusão/i });
    await user.click(within(lastGroup).getByRole("button", { name: /^confirmar/i }));
    expect(onClear).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole("group", { name: /apagar|exclusão/i })).toBeNull();
  });

  it("explica a sequência inicial na IA com revisão humana do Anexo II, sem fornecedor exclusivo", () => {
    renderReviewStep(createKitReadyDraft());

    expect(screen.getAllByText(/anexo ii/i).length).toBeGreaterThan(0);
    expect(screen.getByText(/revisão humana obrigatória: confira e revise/i)).toBeTruthy();
    expect(screen.getByText(/iniciar/i)).toBeTruthy();
    expect(screen.queryByRole("link", { name: /gemini|openai|chatgpt|claude/i })).toBeNull();
  });

  it("renderiza respostas como texto e usa headings e alvos acessíveis sem hex solto", () => {
    const payload = "<img src=x onerror=alert(1)><b>injeção</b>";
    const draft = createKitReadyDraft({
      concept: { ...createKitReadyDraft().concept, q73: payload },
    });
    const { container } = renderReviewStep(draft);

    expect(screen.getByText(payload)).toBeTruthy();
    expect(container.querySelector("img, script, b")).toBeNull();

    expect(screen.getByRole("heading", { level: 2 })).toHaveAttribute("tabindex", "-1");
    expect(screen.getAllByRole("heading", { level: 3 }).length).toBeGreaterThanOrEqual(6);

    for (const button of screen.getAllByRole("button")) {
      expect(Number.parseFloat(window.getComputedStyle(button).minHeight)).toBeGreaterThanOrEqual(48);
    }
    expect(container.innerHTML).not.toMatch(/#[0-9a-fA-F]{6}\b/);
  });

  it("cria rascunho vazio sem arquivos selecionados sem quebrar a revisão", () => {
    const empty = createEmptyIdea("2026-12-18T12:00:00.000Z", "3f6b2a90-4c7d-4e1a-9b2c-8d5e0f1a2b3c");
    const draft = { ...empty, files: selectKitDocuments(empty.execution) };
    const readiness = getKitReadiness(draft);
    expect(readiness.ready).toBe(false);

    renderReviewStep(draft, { readiness });

    expect(screen.getByRole("button", { name: /baixar kit completo/i })).toBeDisabled();
    expect(screen.getByRole("button", { name: /baixar rascunho/i })).toBeEnabled();
    expect(screen.getByText(/nenhum instrumento confirmado/i)).toBeTruthy();
  });

  it("mostra pergunta 71 de execution.answers['71'] e só usa justification legado como fallback", () => {
    const base = createKitReadyDraft();
    const modernDraft: IdeaDraftV1 = {
      ...base,
      execution: {
        ...base.execution,
        answers: {
          ...base.execution.answers,
          "71": "Regra comum: nenhum edital pode cobrar taxa de participação.",
        },
        justification: "Texto legado que não pode sobrepor a resposta atual.",
      },
    };
    const { unmount } = renderReviewStep(modernDraft);
    expect(screen.getByText("Regra comum: nenhum edital pode cobrar taxa de participação.")).toBeTruthy();
    expect(screen.queryByText("Texto legado que não pode sobrepor a resposta atual.")).toBeNull();
    unmount();

    const legacyWithoutKey: IdeaDraftV1 = {
      ...base,
      execution: {
        ...base.execution,
        answers: Object.fromEntries(
          Object.entries(base.execution.answers).filter(([key]) => key !== "71"),
        ),
        justification: "Justificativa importada de rascunho antigo.",
      },
    };
    const legacyRender = renderReviewStep(legacyWithoutKey);
    expect(screen.getByText("Justificativa importada de rascunho antigo.")).toBeTruthy();
    legacyRender.unmount();

    const blankModernDraft: IdeaDraftV1 = {
      ...base,
      execution: {
        ...base.execution,
        answers: { ...base.execution.answers, "71": "   " },
        justification: "Fallback quando answers 71 está só com espaços.",
      },
    };
    renderReviewStep(blankModernDraft);
    expect(screen.getByText("Fallback quando answers 71 está só com espaços.")).toBeTruthy();
  });

  it("confere tamanhos da tabela com statSync de public/publicPath e sha256 do catálogo atual", () => {
    expect(new Set(model.documents.map((doc) => doc.sha256)).size).toBe(model.documents.length);
    expect(Object.keys(KNOWN_ANNEX_BYTES)).toHaveLength(model.documents.length);

    for (const catalogDoc of model.documents) {
      const entry = KNOWN_ANNEX_BYTES[catalogDoc.sha256];
      expect(entry, `entrada ausente para ${catalogDoc.name}`).toBeDefined();
      expect(entry.name).toBe(catalogDoc.name);

      const diskPath = join(process.cwd(), "public", catalogDoc.publicPath);
      expect(statSync(diskPath).size).toBe(entry.bytes);
      expect(createHash("sha256").update(readFileSync(diskPath)).digest("hex")).toBe(catalogDoc.sha256);
    }
  });

  it("só conta bytes conhecidos com sha256 conferido e rotula bytes antes da compressão", () => {
    const draft = createKitReadyDraft();
    const documents = draft.files;
    const draftJsonBytes = new TextEncoder().encode(serializeDraft(draft)).byteLength;
    const baseSizes = estimateKitSizes(draft, documents);

    expect(baseSizes.knownBytes).toBe(draftJsonBytes + documents.reduce(
      (sum, doc) => sum + KNOWN_ANNEX_BYTES[doc.sha256].bytes,
      0,
    ));

    const lastIndex = documents.length - 1;
    const staleDoc = documents[lastIndex];
    const oneMismatch = documents.map((doc, index) =>
      index === lastIndex ? { ...doc, sha256: "0".repeat(64) } : doc,
    );
    const mismatchSizes = estimateKitSizes(draft, oneMismatch);
    expect(mismatchSizes.knownBytes).toBe(baseSizes.knownBytes - KNOWN_ANNEX_BYTES[staleDoc.sha256].bytes);
    expect(mismatchSizes.estimatedZipBytes).toBeGreaterThanOrEqual(mismatchSizes.knownBytes);

    const allStaleHashes = documents.map((doc) => ({ ...doc, sha256: "f".repeat(64) }));
    const allStaleSizes = estimateKitSizes(draft, allStaleHashes);
    expect(allStaleSizes.knownBytes).toBe(draftJsonBytes);
    expect(allStaleSizes.estimatedZipBytes).toBeGreaterThan(allStaleSizes.knownBytes);

    const wrongName = documents.map((doc, index) =>
      index === 0 ? { ...doc, name: "nome_divergente.docx" } : doc,
    );
    expect(estimateKitSizes(draft, wrongName).knownBytes).toBe(
      baseSizes.knownBytes - KNOWN_ANNEX_BYTES[documents[0].sha256].bytes,
    );

    renderReviewStep(draft, { documents });
    expect(screen.getByText(/tamanho conhecido/i)).toHaveTextContent(/antes da compressão do zip/i);
    expect(screen.getAllByText(/tamanho estimado do zip/i)).toHaveLength(1);
  });

  it("mantém dt/dd de obra dentro de dl e textos explicativos fora da lista", () => {
    const base = createKitReadyDraft();
    const draft: IdeaDraftV1 = {
      ...base,
      execution: {
        ...base.execution,
        hasWorks: true,
        answers: {
          ...base.execution.answers,
          "30": "Duas quadras poliesportivas",
          "31": "Quadra existente precisa de reforma",
        },
      },
    };
    const { container } = renderReviewStep(draft);

    const termsAndDefs = container.querySelectorAll("dt, dd");
    expect(termsAndDefs.length).toBeGreaterThan(0);
    for (const element of termsAndDefs) {
      expect(element.parentElement?.tagName).toBe("DL");
    }

    const workTerm = screen.getByText("Pergunta 30 (obra)");
    expect(workTerm.tagName).toBe("DT");
    expect(workTerm.parentElement?.tagName).toBe("DL");
    expect(workTerm.nextElementSibling).toHaveTextContent("Duas quadras poliesportivas");

    const explanation = screen.getByText(/atividades das perguntas de 30 a 53 ainda sem resposta/i);
    expect(explanation.closest("dl")).toBeNull();
  });
});
