import { describe, expect, it } from "vitest";
import model from "../../data/escritores-futuro/anexo-i.generated.json";
import { createKitReadyDraft } from "../../test/fixtures/escritores-futuro";
import {
  createEmptyIdea,
  getInstrumentDefinition,
  getInstrumentHighlights,
  selectKitDocuments,
} from "./catalog";
import { instrumentRules } from "./instrument-rules";
import type { ActionTag, ParticipantTag } from "./types";

const REQUIRED_ALWAYS_NAMES = [
  "anexo_III_regras_comuns.md",
  "anexo_III_caderno_documentos_01_a_05_e_07.md",
  "anexo_III_caderno_documento_06.md",
];

describe("instrumentRules", () => {
  it("cobre os 46 instrumentos com regras curadas e não usa palavras-chave", () => {
    expect(instrumentRules).toHaveLength(46);
    expect(new Set(instrumentRules.map((rule) => rule.instrumentId)).size).toBe(46);
  });

  it("vincula cada slug curado ao questionNumber dos 46 instrumentos gerados, sem depender do id gerado", () => {
    const ruleNumbers = instrumentRules.map((rule) => rule.questionNumber);
    const modelNumbers = model.instruments.map((instrument) => instrument.questionNumber);

    expect(new Set(ruleNumbers).size).toBe(46);
    expect([...ruleNumbers].sort((a, b) => a - b)).toEqual([...modelNumbers].sort((a, b) => a - b));

    const byId = new Map(instrumentRules.map((rule) => [rule.instrumentId, rule]));
    expect(byId.get("q24-colaboracao")?.questionNumber).toBe(24);
    expect(byId.get("q7-subvencao")?.questionNumber).toBe(7);
    expect(byId.get("q8-bonus")?.questionNumber).toBe(8);

    for (const rule of instrumentRules) {
      expect(rule.instrumentId.startsWith(`q${rule.questionNumber}-`)).toBe(true);
      expect(rule.actionTags.length).toBeGreaterThan(0);
      expect(rule.participantTags.length).toBeGreaterThan(0);
      const generated = model.instruments.find((item) => item.questionNumber === rule.questionNumber);
      expect(generated?.id).toBe(`q${rule.questionNumber}`);
      expect(generated?.caderno).toBeTruthy();
    }
  });

  it("mantém o mesmo questionNumber do instrumento curado no modelo, mesmo que o id do modelo seja outro", () => {
    const definition = getInstrumentDefinition("q24-colaboracao");
    expect(definition).toBeDefined();
    expect(definition?.instrumentId).toBe("q24-colaboracao");
    expect(definition?.questionNumber).toBe(24);
    expect(definition?.caderno).toBe("anexo_III_caderno_documento_31.md");
    expect(definition?.title).toContain("Termo de colaboração");
    expect(definition?.prompt.length).toBeGreaterThan(0);
    expect(definition?.prompt).not.toContain("Pergunta 106");
  });
});

describe("getInstrumentHighlights", () => {
  it("não destaca nada quando nenhuma tag é escolhida", () => {
    expect(getInstrumentHighlights([], [])).toEqual([]);
  });

  it("não infere instrumento por palavra-chave em texto livre passado como tag", () => {
    const keywordAsAction = "termo de colaboração" as ActionTag;
    const keywordAsParticipant = "organizações da sociedade civil" as ParticipantTag;
    const wrongCase = "Cultura" as ActionTag;

    expect(getInstrumentHighlights([keywordAsAction], [])).toEqual([]);
    expect(getInstrumentHighlights([], [keywordAsParticipant])).toEqual([]);
    expect(getInstrumentHighlights([wrongCase], [])).toEqual([]);
  });

  it("combina tags de ação por união dentro do grupo e por interseção entre grupos", () => {
    const culturaIds = getInstrumentHighlights(["cultura"], []).map((item) => item.instrumentId);
    expect(culturaIds).toEqual([
      "q20-execucao-cultural",
      "q21-premiacao-cultural",
      "q22-bolsa-cultural",
      "q23-artista-consagrado",
      "q24-colaboracao",
      "q61-concurso-artistico",
    ]);

    const culturaComOsc = getInstrumentHighlights(["cultura"], ["osc"]);
    expect(culturaComOsc.map((item) => item.instrumentId)).toEqual([
      "q20-execucao-cultural",
      "q21-premiacao-cultural",
      "q22-bolsa-cultural",
      "q24-colaboracao",
    ]);
    for (const item of culturaComOsc) {
      expect(item.actionTags).toContain("cultura");
      expect(item.participantTags).toContain("osc");
      expect(item.purpose.length).toBeGreaterThan(0);
      expect(item.participants.length).toBeGreaterThan(0);
    }
  });

  it("destaca por participante quando só participantes são informados e é determinístico", () => {
    const onlyOsc = getInstrumentHighlights([], ["osc"]);
    expect(onlyOsc.map((item) => item.instrumentId)).toContain("q24-colaboracao");
    expect(onlyOsc.map((item) => item.instrumentId)).toContain("q7-subvencao");
    expect(onlyOsc.every((item) => item.participantTags.includes("osc"))).toBe(true);

    const a = getInstrumentHighlights(["obra", "cultura"], ["osc", "empresa"]);
    const b = getInstrumentHighlights(["cultura", "obra", "cultura"], ["empresa", "osc"]);
    expect(a).toEqual(b);
    expect(a.map((item) => item.questionNumber)).toEqual(
      [...a.map((item) => item.questionNumber)].sort((x, y) => x - y),
    );

    if (a.length > 0) {
      a[0].actionTags.length = 0;
      expect(getInstrumentHighlights(["obra", "cultura"], ["osc", "empresa"])).toEqual(b);
    }
  });

  it("cobre todos os 46 instrumentos em destaques ao informar todas as tags de ação", () => {
    const allActions = [...new Set(instrumentRules.flatMap((rule) => rule.actionTags))];
    const highlighted = getInstrumentHighlights(allActions, []);
    expect(highlighted).toHaveLength(46);
    expect(new Set(highlighted.map((item) => item.instrumentId)).size).toBe(46);
  });
});

describe("selectKitDocuments", () => {
  it("inclui caderno agrupado uma única vez", () => {
    const draft = createKitReadyDraft();
    draft.execution.selectedInstruments = ["q7-subvencao", "q8-bonus"];
    expect(selectKitDocuments(draft.execution).map((file) => file.name)
      .filter((name) => name === "anexo_III_caderno_documentos_14_a_17.md")).toHaveLength(1);
  });

  it("inclui sempre os três obrigatórios do Anexo III e a edição web do Anexo II, sem o Anexo I em branco", () => {
    const execution = { ...createKitReadyDraft().execution, selectedInstruments: [] };
    const docs = selectKitDocuments(execution);
    const names = docs.map((file) => file.name);

    expect(names).toHaveLength(4);
    for (const name of [...REQUIRED_ALWAYS_NAMES, "03_anexo_II_procedimentos_e_exigencias_legais.md"]) {
      expect(names).toContain(name);
    }
    expect(names).not.toContain("02_anexo_I_rascunho_da_ideia.md");

    for (const requiredName of REQUIRED_ALWAYS_NAMES) {
      expect(docs.find((file) => file.name === requiredName)?.required).toBe(true);
    }
  });

  it("usa publicPath como caminho canônico e nunca propaga o alias path do modelo", () => {
    const draft = createKitReadyDraft();
    draft.execution.selectedInstruments = ["q24-colaboracao", "q7-subvencao", "q67-fornecedor-exclusivo"];
    const docs = selectKitDocuments(draft.execution);

    expect(docs.length).toBeGreaterThan(4);
    for (const doc of docs) {
      expect("path" in doc).toBe(false);
      expect(doc.publicPath).toBe(`/escritores-do-futuro/anexos/${doc.name}`);
      expect(doc.sha256).toMatch(/^[0-9a-f]{64}$/);
      expect(doc.sourceSha256).toMatch(/^[0-9a-f]{64}$/);
      const modelDoc = model.documents.find((item) => item.name === doc.name);
      expect(doc.publicPath).toBe(modelDoc?.publicPath);
    }
  });

  it("é determinística e independente da ordem, duplicatas e slugs desconhecidos em selectedInstruments", () => {
    const base = createKitReadyDraft().execution;
    const first = selectKitDocuments({
      ...base,
      selectedInstruments: ["q24-colaboracao", "q7-subvencao", "q67-fornecedor-exclusivo"],
    });
    const second = selectKitDocuments({
      ...base,
      selectedInstruments: ["q67-fornecedor-exclusivo", "q7-subvencao", "q24-colaboracao", "q7-subvencao", "slug-inexistente"],
    });

    expect(second).toEqual(first);
    const names = second.map((doc) => doc.name);
    expect(new Set(names).size).toBe(names.length);
    expect(names.filter((name) => name === "anexo_III_caderno_documentos_30_33_46_e_47.md")).toHaveLength(1);
  });

  it("não adiciona caderno para obras (30–53) ou regra comum (71)", () => {
    const execution = createKitReadyDraft().execution;
    execution.selectedInstruments = [];
    execution.hasWorks = true;
    execution.answers["71"] = "Regra comum a todos os editais.";
    for (let question = 30; question <= 53; question += 1) {
      execution.answers[String(question)] = `Detalhe da obra ${question}`;
    }
    expect(selectKitDocuments(execution)).toHaveLength(4);
  });
});

describe("catálogo de documentos Markdown", () => {
  it("publica 32 anexos .md com bytes, hashes iguais à fonte e assetPaths dos assets referenciados", () => {
    expect(model.documents).toHaveLength(32);
    for (const doc of model.documents) {
      expect(doc.name).toMatch(/\.md$/);
      expect(doc.publicPath).toBe(`/escritores-do-futuro/anexos/${doc.name}`);
      expect(doc.bytes).toBeGreaterThan(0);
      expect(doc.sourceSha256).toBe(doc.sha256);
      for (const ref of doc.assetPaths ?? []) {
        expect(ref).toMatch(/^\.\/assets\/[^/]+$/);
      }
    }
    const regras = model.documents.find((doc) => doc.name === "anexo_III_regras_comuns.md");
    expect(regras?.assetPaths.length).toBeGreaterThan(0);
    expect(regras?.assetPaths).toEqual([
      "./assets/anexo_III_regras_comuns_image1.jpeg",
      "./assets/anexo_III_regras_comuns_image2.png",
      "./assets/anexo_III_regras_comuns_image3.png",
    ]);
  });
});

describe("createEmptyIdea", () => {
  it("cria rascunho vazio versionado com timestamps, UUID local, sourceVersion e listas próprias", () => {
    const now = "2026-12-18T15:30:00.000Z";
    const id = "11111111-2222-4333-8444-555555555555";
    const draft = createEmptyIdea(now, id);

    expect(draft.schemaVersion).toBe("escritores-do-futuro/ideia-v1");
    expect(draft.proposalId).toBe(id);
    expect(draft.createdAt).toBe(now);
    expect(draft.updatedAt).toBe(now);
    expect(draft.sourceVersion).toBe(model.sourceVersion);
    expect(draft.concept).toEqual({
      q72: "", q73: "", q74: "", q75: "", q76: "", q77: "", q78: "", q79: "",
    });
    for (let question = 80; question <= 105; question += 1) {
      const key = `q${question}` as keyof typeof draft.communication;
      expect(draft.communication[key]).toBe("");
    }
    expect(draft.execution).toMatchObject({
      actionTags: [],
      participantTags: [],
      hasWorks: false,
      answers: {},
      selectedInstruments: [],
    });
    expect(draft.location.status).toBe("known");
    expect(draft.location.point).toBeNull();
    expect(draft.openQuestions).toEqual([]);
    expect(draft.files.map((file) => file.name).sort()).toEqual(
      [...REQUIRED_ALWAYS_NAMES, "03_anexo_II_procedimentos_e_exigencias_legais.md"].sort(),
    );

    draft.concept.q72 = "Mutado";
    draft.execution.actionTags.push("cultura");
    expect(createEmptyIdea(now, id).concept.q72).toBe("");
    expect(createEmptyIdea(now, id).execution.actionTags).toEqual([]);
  });
});
