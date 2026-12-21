import { describe, expect, it } from "vitest";
import { createKitReadyDraft } from "../../test/fixtures/escritores-futuro";
import { createEmptyIdea } from "./catalog";
import {
  DRAFT_KEY,
  DraftIncompatibleError,
  DraftStorageError,
  DraftValidationError,
  MAX_DRAFT_CHARACTERS,
  clearDraft,
  loadDraft,
  parseDraft,
  saveDraft,
  serializeDraft,
} from "./draft";
import type { IdeaDraftV1 } from "./types";

const SENTINEL_SECRET = "SEGREDO_RESPOSTA_CPF_123.456.789-00_NAO_PODE_VAZAR";

class FakeStorage implements Storage {
  private readonly data = new Map<string, string>();
  failGet = false;
  failSet = false;
  failRemove = false;
  readonly setItemCalls: Array<[string, string]> = [];
  readonly removeItemCalls: string[] = [];

  get length(): number {
    return this.data.size;
  }

  clear(): void {
    this.data.clear();
  }

  getItem(key: string): string | null {
    if (this.failGet) {
      throw new DOMException("Leitura bloqueada", "SecurityError");
    }
    return this.data.get(key) ?? null;
  }

  key(index: number): string | null {
    return Array.from(this.data.keys())[index] ?? null;
  }

  removeItem(key: string): void {
    this.removeItemCalls.push(key);
    if (this.failRemove) {
      throw new DOMException("Remoção bloqueada", "SecurityError");
    }
    this.data.delete(key);
  }

  setItem(key: string, value: string): void {
    this.setItemCalls.push([key, value]);
    if (this.failSet) {
      throw new DOMException("Quota excedida", "QuotaExceededError");
    }
    this.data.set(key, String(value));
  }

  seed(key: string, value: string): void {
    this.data.set(key, value);
  }
}

function expectSourceUntouched(storage: FakeStorage, expectedRaw: string): void {
  expect(storage.getItem(DRAFT_KEY)).toBe(expectedRaw);
  expect(storage.removeItemCalls).toEqual([]);
  expect(storage.setItemCalls).toEqual([]);
}

function buildDraftOfExactLength(length: number): { draft: IdeaDraftV1; raw: string } {
  const base = createKitReadyDraft();
  const baseLength = serializeDraft(base).length;
  const padding = length - baseLength;
  if (padding < 0) throw new Error("Comprimento base maior que o alvo no teste.");
  const draft: IdeaDraftV1 = {
    ...base,
    concept: { ...base.concept, q72: `${base.concept.q72}${"a".repeat(padding)}` },
  };
  const raw = serializeDraft(draft);
  expect(raw).toHaveLength(length);
  return { draft, raw };
}

describe("constantes do rascunho", () => {
  it("expõe a chave versionada e o limite exato de 2.000.000 caracteres", () => {
    expect(DRAFT_KEY).toBe("codaqui:escritores-do-futuro:draft:v1");
    expect(MAX_DRAFT_CHARACTERS).toBe(2_000_000);
  });
});

describe("serializeDraft e parseDraft", () => {
  it("faz round-trip fiel preservando Unicode, quebras, XML e campos opcionais", () => {
    const original = createKitReadyDraft({
      proposalId: "3f6b2a90-4c7d-4e1a-9b2c-8d5e0f1a2b3c",
      location: {
        ...createKitReadyDraft().location,
        status: "unknown",
        geometry: { type: "Point", coordinates: [-51.9386, -23.4205] },
        sourceUpdatedAt: "2026-12-18T12:00:00.000Z",
        propertyId: null,
      },
      execution: {
        ...createKitReadyDraft().execution,
        hasWorks: true,
        justification: "Escolha por proximidade com associações & grupo local.\nLinha 2",
        answers: { "24": "Atividade <b>sem</b> HTML & \"aspas\"", "30": "Obra com çãõ 😀" },
      },
    });
    original.concept.q73 = "Leitura & cultura <bairro>\nLinha 2 😀";
    original.openQuestions = [{ questionNumber: 45, message: "Ponto em aberto sobre obra" }];

    const raw = serializeDraft(original);
    expect(typeof raw).toBe("string");
    const parsed = parseDraft(raw);
    expect(parsed).toStrictEqual(original);
    expect(parsed).not.toBe(original);

    parsed.concept.q73 = "Alterado depois do parse";
    expect(original.concept.q73).toBe("Leitura & cultura <bairro>\nLinha 2 😀");
  });

  it("preserva rascunho parcial (campos vazios e opcionais omitidos)", () => {
    const empty = createEmptyIdea("2026-12-18T12:00:00.000Z", "id-local-parcial");
    expect(parseDraft(serializeDraft(empty))).toStrictEqual(empty);
  });

  it("rejeita points finitos fora do domínio WGS 84 e geometrias com anéis vazios ou não numéricos (I4)", () => {
    const valid = createKitReadyDraft();
    const validRing = [
      [-51.94, -23.42],
      [-51.93, -23.42],
      [-51.93, -23.41],
      [-51.94, -23.41],
    ];
    const validGeometries = [
      { type: "Point" as const, coordinates: [-51.9386, -23.4205] },
      { type: "Polygon" as const, coordinates: [validRing] },
      { type: "MultiPolygon" as const, coordinates: [[validRing]] },
      null,
    ];
    for (const geometry of validGeometries) {
      const draft = createKitReadyDraft({ location: { ...valid.location, geometry, point: [-51.9386, -23.4205] } });
      expect(parseDraft(serializeDraft(draft)).location.geometry).toEqual(geometry);
    }

    const badPoints: unknown[] = [
      [999, 999],
      [500, 120],
      [-51.93, 95],
      [181, -23],
      ["-51.9", "-23.4"],
    ];
    for (const point of badPoints) {
      const raw = JSON.stringify({
        ...valid,
        location: { ...valid.location, point },
      });
      expect(() => parseDraft(raw)).toThrow(DraftValidationError);
      expect(() => parseDraft(raw)).toThrow(/inválid|estrutura/i);
    }

    const badGeometries: unknown[] = [
      { type: "Polygon", coordinates: [] },
      { type: "Polygon", coordinates: [[]] },
      { type: "Polygon", coordinates: [[["x", "y"], ["a", "b"], ["c", "d"]]] },
      {
        type: "Polygon",
        coordinates: [
          [
            [-51.9, -23.4],
            [-51.91, -23.41],
          ],
        ],
      },
      { type: "MultiPolygon", coordinates: [] },
      { type: "Point", coordinates: [500, 10] },
    ];
    for (const geometry of badGeometries) {
      const raw = JSON.stringify({
        ...valid,
        location: { ...valid.location, geometry, point: null },
      });
      expect(() => parseDraft(raw)).toThrow(DraftValidationError);
      const storage = new FakeStorage();
      storage.seed(DRAFT_KEY, raw);
      expect(loadDraft(storage)).toEqual({ draft: null, warning: "invalid" });
      expectSourceUntouched(storage, raw);
    }
  });

  it("rejeita JSON inválido ou versão desconhecida sem apagar o rascunho", () => {
    const storageComVersaoFutura = new FakeStorage();
    storageComVersaoFutura.seed(
      DRAFT_KEY,
      JSON.stringify({ schemaVersion: "escritores-do-futuro/ideia-v2", concept: { nova: 1 } }),
    );

    expect(() => parseDraft("{")).toThrow(DraftValidationError);
    expect(loadDraft(storageComVersaoFutura)).toMatchObject({ draft: null, warning: "incompatible" });
    expect(storageComVersaoFutura.getItem(DRAFT_KEY)).toContain("ideia-v2");
    expect(storageComVersaoFutura.removeItemCalls).toEqual([]);
    expect(storageComVersaoFutura.setItemCalls).toEqual([]);
  });

  it("rejeita texto truncado como inválido e nunca apaga nem sobrescreve a fonte no storage", () => {
    const raw = serializeDraft(createKitReadyDraft());
    const truncatedVariants = [raw.slice(0, 180), raw.slice(0, raw.length - 25), raw.slice(0, -1)];

    for (const truncated of truncatedVariants) {
      expect(() => parseDraft(truncated)).toThrow(DraftValidationError);
      const storage = new FakeStorage();
      storage.seed(DRAFT_KEY, truncated);

      expect(loadDraft(storage)).toEqual({ draft: null, warning: "invalid" });
      expectSourceUntouched(storage, truncated);
    }
  });

  it("rejeita JSON válido cujas raízes não são objetos de rascunho", () => {
    for (const raw of ["null", "[]", "42", '"texto"', "true", "{}", '{"schemaVersion":1}']) {
      expect(() => parseDraft(raw)).toThrow(DraftValidationError);
      const storage = new FakeStorage();
      storage.seed(DRAFT_KEY, raw);
      expect(loadDraft(storage)).toEqual({ draft: null, warning: "invalid" });
      expectSourceUntouched(storage, raw);
    }
  });

  it("rejeita quando campos obrigatórios do esquema faltam ou têm tipo inválido", () => {
    const valid = createKitReadyDraft();

    const missingConceptField = JSON.parse(serializeDraft(valid)) as Record<string, unknown>;
    delete (missingConceptField.concept as Record<string, unknown>).q77;

    const nonStringConcept = JSON.parse(serializeDraft(valid)) as {
      concept: Record<string, unknown>;
    };
    nonStringConcept.concept.q72 = 12345;

    const badStatus = JSON.parse(serializeDraft(valid)) as { location: Record<string, unknown> };
    badStatus.location.status = "sometimes";

    const badPointLength = JSON.parse(serializeDraft(valid)) as { location: Record<string, unknown> };
    badPointLength.location.point = [-51.93];

    const badPointType = JSON.parse(serializeDraft(valid)) as { location: Record<string, unknown> };
    badPointType.location.point = ["-51.93", -23.42];

    const badGeometry = JSON.parse(serializeDraft(valid)) as { location: Record<string, unknown> };
    badGeometry.location.geometry = { type: "Circle", coordinates: [1, 2] };

    const badSource = JSON.parse(serializeDraft(valid)) as { location: Record<string, unknown> };
    badSource.location.source = "google";

    const badHasWorks = JSON.parse(serializeDraft(valid)) as { execution: Record<string, unknown> };
    badHasWorks.execution.hasWorks = "sim";

    const badAnswerValue = JSON.parse(serializeDraft(valid)) as { execution: Record<string, unknown> };
    badAnswerValue.execution.answers = { "24": 99 };

    const badTags = JSON.parse(serializeDraft(valid)) as { execution: Record<string, unknown> };
    badTags.execution.actionTags = ["tag-inventada"];

    const badParticipantTags = JSON.parse(serializeDraft(valid)) as {
      execution: Record<string, unknown>;
    };
    badParticipantTags.execution.participantTags = ["alien"];

    const badSelected = JSON.parse(serializeDraft(valid)) as { execution: Record<string, unknown> };
    badSelected.execution.selectedInstruments = [123];

    const missingCommField = JSON.parse(serializeDraft(valid)) as {
      communication: Record<string, unknown>;
    };
    delete missingCommField.communication.q105;

    const badOpenQuestions = JSON.parse(serializeDraft(valid)) as {
      openQuestions: unknown[];
    };
    badOpenQuestions.openQuestions = [{ questionNumber: "45", message: 12 }];

    const badFiles = JSON.parse(serializeDraft(valid)) as { files: Array<Record<string, unknown>> };
    badFiles.files = [{ ...badFiles.files[0], kind: "pdf" }];

    const badRequiredFile = JSON.parse(serializeDraft(valid)) as {
      files: Array<Record<string, unknown>>;
    };
    badRequiredFile.files = [{ ...badRequiredFile.files[0], required: "yes" }];

    const badProposalId = JSON.parse(serializeDraft(valid)) as Record<string, unknown>;
    badProposalId.proposalId = "";

    const cases = [
      missingConceptField,
      nonStringConcept,
      badStatus,
      badPointLength,
      badPointType,
      badGeometry,
      badSource,
      badHasWorks,
      badAnswerValue,
      badTags,
      badParticipantTags,
      badSelected,
      missingCommField,
      badOpenQuestions,
      badFiles,
      badRequiredFile,
      badProposalId,
    ];

    for (const payload of cases) {
      const raw = JSON.stringify(payload);
      expect(() => parseDraft(raw)).toThrow(DraftValidationError);
      const storage = new FakeStorage();
      storage.seed(DRAFT_KEY, raw);
      expect(loadDraft(storage)).toEqual({ draft: null, warning: "invalid" });
      expectSourceUntouched(storage, raw);
    }
  });

  it("classifica qualquer string de schemaVersion diferente como incompatível antes de checar o resto", () => {
    for (const version of ["escritores-do-futuro/ideia-v0", "escritores-do-futuro/ideia-v3", "outro"]) {
      const raw = JSON.stringify({ schemaVersion: version, totalmente: "diferente" });
      expect(() => parseDraft(raw)).toThrow(DraftValidationError);
      expect(() => parseDraft(raw)).toThrow(DraftIncompatibleError);
      const storage = new FakeStorage();
      storage.seed(DRAFT_KEY, raw);
      expect(loadDraft(storage)).toEqual({ draft: null, warning: "incompatible" });
      expectSourceUntouched(storage, raw);
    }
  });

  it("aceita exatamente 2.000.000 caracteres e rejeita 2.000.001 preservando a fonte", () => {
    const { draft, raw } = buildDraftOfExactLength(MAX_DRAFT_CHARACTERS);
    const parsed = parseDraft(raw);
    expect(parsed.proposalId).toBe(draft.proposalId);
    expect(parsed.concept.q72).toHaveLength(draft.concept.q72.length);

    const storageOk = new FakeStorage();
    storageOk.seed(DRAFT_KEY, raw);
    expect(loadDraft(storageOk)).toEqual({ draft, warning: null });

    const overLimit = `${raw} `;
    expect(overLimit).toHaveLength(2_000_001);
    try {
      parseDraft(overLimit);
      expect.unreachable("Deveria rejeitar acima de 2.000.000 caracteres");
    } catch (error) {
      expect(error).toBeInstanceOf(DraftValidationError);
      expect((error as DraftValidationError).code).toBe("too-large");
    }

    const storageOver = new FakeStorage();
    storageOver.seed(DRAFT_KEY, overLimit);
    expect(loadDraft(storageOver)).toEqual({ draft: null, warning: "invalid" });
    expectSourceUntouched(storageOver, overLimit);
  });

  it("não inclui conteúdo das respostas nas mensagens de erro de validação", () => {
    const draft = createKitReadyDraft();
    draft.concept.q73 = SENTINEL_SECRET;

    const truncated = serializeDraft(draft).slice(0, -10);
    const invalidSchema = JSON.stringify({
      ...draft,
      location: { ...draft.location, status: SENTINEL_SECRET },
    });

    for (const raw of [truncated, invalidSchema]) {
      try {
        parseDraft(raw);
        expect.unreachable("Deveria lançar DraftValidationError");
      } catch (error) {
        expect(error).toBeInstanceOf(DraftValidationError);
        expect((error as Error).message).not.toContain(SENTINEL_SECRET);
        expect(String(error)).not.toContain(SENTINEL_SECRET);
      }
    }
  });
});

describe("loadDraft, saveDraft e clearDraft", () => {
  it("retorna draft null e warning null quando não há rascunho salvo", () => {
    const storage = new FakeStorage();
    expect(loadDraft(storage)).toEqual({ draft: null, warning: null });
  });

  it("salva sob DRAFT_KEY sem apagar outras chaves e recarrega com warning null", () => {
    const storage = new FakeStorage();
    storage.seed("outra-chave:codaqui", "preservar");
    const draft = createKitReadyDraft();

    saveDraft(storage, draft);
    expect(storage.setItemCalls).toEqual([[DRAFT_KEY, serializeDraft(draft)]]);
    expect(storage.getItem("outra-chave:codaqui")).toBe("preservar");
    expect(loadDraft(storage)).toEqual({ draft, warning: null });
  });

  it("lança DraftStorageError quando setItem falha, preserva estado em memória e valor anterior", () => {
    const storage = new FakeStorage();
    const previous = createKitReadyDraft();
    saveDraft(storage, previous);
    const previousRaw = storage.getItem(DRAFT_KEY);
    storage.failSet = true;

    const changed = createKitReadyDraft();
    changed.concept.q73 = SENTINEL_SECRET;

    try {
      saveDraft(storage, changed);
      expect.unreachable("Deveria lançar DraftStorageError");
    } catch (error) {
      expect(error).toBeInstanceOf(DraftStorageError);
      expect(error).not.toBeInstanceOf(DraftValidationError);
      expect((error as Error).message).not.toContain(SENTINEL_SECRET);
    }

    expect(storage.getItem(DRAFT_KEY)).toBe(previousRaw);
    expect(changed.concept.q73).toBe(SENTINEL_SECRET);
  });

  it("retorna warning unavailable quando getItem lança e nunca remove a fonte", () => {
    const storage = new FakeStorage();
    storage.seed(DRAFT_KEY, serializeDraft(createKitReadyDraft()));
    storage.failGet = true;

    expect(loadDraft(storage)).toEqual({ draft: null, warning: "unavailable" });
    expect(storage.removeItemCalls).toEqual([]);
    expect(storage.setItemCalls).toEqual([]);
  });

  it("trata storage nulo/indisponível de forma defensiva", () => {
    const nullStorage = null as unknown as Storage;
    expect(loadDraft(nullStorage)).toEqual({ draft: null, warning: "unavailable" });
    expect(() => saveDraft(nullStorage, createKitReadyDraft())).toThrow(DraftStorageError);
    expect(() => clearDraft(nullStorage)).toThrow(DraftStorageError);
  });

  it("clearDraft remove apenas DRAFT_KEY de forma explícita e permite nova leitura limpa", () => {
    const storage = new FakeStorage();
    saveDraft(storage, createKitReadyDraft());
    storage.seed("outra-chave:codaqui", "preservar");

    clearDraft(storage);
    expect(storage.removeItemCalls).toEqual([DRAFT_KEY]);
    expect(storage.getItem(DRAFT_KEY)).toBeNull();
    expect(storage.getItem("outra-chave:codaqui")).toBe("preservar");
    expect(loadDraft(storage)).toEqual({ draft: null, warning: null });
  });

  it("clearDraft lança DraftStorageError se removeItem falhar e mantém o rascunho salvo", () => {
    const storage = new FakeStorage();
    const draft = createKitReadyDraft();
    saveDraft(storage, draft);
    storage.failRemove = true;

    expect(() => clearDraft(storage)).toThrow(DraftStorageError);
    storage.failRemove = false;
    expect(loadDraft(storage)).toEqual({ draft, warning: null });
  });
});
