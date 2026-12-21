import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

import { XMLValidator } from "fast-xml-parser";
import PizZip from "pizzip";
import { afterEach, describe, expect, it, vi } from "vitest";

import model from "../../data/escritores-futuro/anexo-i.generated.json";
import { createKitReadyDraft } from "../../test/fixtures/escritores-futuro";
import { IDEA_SCHEMA_VERSION } from "./types";
import type {
  CommunicationData,
  ConceptData,
  IdeaDraftV1,
  KitDocumentRef,
  LocationData,
} from "./types";
import { selectKitDocuments } from "./catalog";
import { getKitReadiness, getOpenQuestions } from "./readiness";
import { createFilledAnexoI } from "./docx";
import { buildConceptSummary, buildContinuationGuide } from "./guide";
import {
  ANEXO_I_TEMPLATE_PUBLIC_PATH,
  buildKit,
  buildLocationGeoJson,
  loadKitAssets,
  suggestKitFilename,
} from "./kit";
import type { KitAssets, KitAssetFetcher } from "./kit";
import { downloadBlob } from "./download";

const TEMPLATE_PATH = fileURLToPath(
  new URL("../../../public/escritores-do-futuro/modelos/anexo_I_modelo.docx", import.meta.url),
);
const PUBLIC_ROOT = fileURLToPath(new URL("../../../public", import.meta.url));

const ROOT_FILES = [
  "LEIA-PRIMEIRO.md",
  "conceituacao.md",
  "ideia.json",
  "anexo_I_preenchido.docx",
  "local.geojson",
  "manifest.json",
] as const;

const PASSAGE_SECTION_TITLES = [
  "I. CONJUNTOS",
  "II. DECISÕES",
  "III. FICHA ÚNICA DE DADOS",
  "IV. QUADRO DE CONTRATAÇÕES",
  "V. FONTES JÁ CONSULTADAS",
  "VI. LACUNAS",
  "VII. REMISSÕES ENTRE DOCUMENTOS",
  "VIII. ACRÉSCIMOS AO ANEXO DE CRITÉRIOS DO DECRETO",
  "IX. TEXTO DA LEI",
  "X. TEXTO DO DECRETO",
] as const;

const templateBytes = new Uint8Array(readFileSync(TEMPLATE_PATH));

let cachedRealAssets: KitAssets | null = null;

function diskBytesForPublicPath(publicPath: string): Uint8Array {
  return new Uint8Array(readFileSync(`${PUBLIC_ROOT}${publicPath}`));
}

function createRealAssets(keyBy: "name" | "publicPath" = "name"): KitAssets {
  if (keyBy === "name" && cachedRealAssets) return cachedRealAssets;
  const documents: Record<string, Uint8Array> = {};
  for (const doc of model.documents) {
    documents[keyBy === "name" ? doc.name : doc.publicPath] = diskBytesForPublicPath(doc.publicPath);
  }
  const assets: KitAssets = { template: templateBytes, documents };
  if (keyBy === "name") cachedRealAssets = assets;
  return assets;
}

function sha256Hex(bytes: Uint8Array): string {
  return createHash("sha256").update(bytes).digest("hex");
}

function readDocumentXml(docx: Uint8Array): string {
  const zip = new PizZip(docx);
  const entry = zip.file("word/document.xml");
  if (!entry) throw new Error("word/document.xml ausente no DOCX");
  return entry.asText();
}

function readAllText(xml: string): string {
  return xml
    .replace(/<w:tab\b[^>]*\/>/g, "\t")
    .replace(/<w:(br|cr)\b[^>]*\/>/g, "\n")
    .replace(/<[^>]+>/g, "")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&amp;/g, "&");
}

function paragraphTexts(xml: string): string[] {
  const result: string[] = [];
  const regex = /<w:p\b[^>]*\/>|<w:p\b[^>]*>([\s\S]*?)<\/w:p>/g;
  let match: RegExpExecArray | null;
  while ((match = regex.exec(xml)) !== null) {
    result.push(readAllText(match[1] ?? ""));
  }
  return result;
}

function getZipEntry(zipBytes: Uint8Array, entryPath: string): Uint8Array {
  const entry = new PizZip(zipBytes).file(entryPath);
  if (!entry) throw new Error(`Entrada ausente no ZIP: ${entryPath}`);
  return entry.asUint8Array();
}

function readZipText(zipBytes: Uint8Array, entryPath: string): string {
  const entry = new PizZip(zipBytes).file(entryPath);
  if (!entry) throw new Error(`Entrada ausente no ZIP: ${entryPath}`);
  return entry.asText();
}

function hasZipFile(zipBytes: Uint8Array, entryPath: string): boolean {
  return new PizZip(zipBytes).file(entryPath) !== null;
}

function extractSection(markdown: string, startHeading: string, endHeading?: string): string {
  const start = markdown.indexOf(startHeading);
  if (start < 0) throw new Error(`Seção não encontrada no texto: ${startHeading}`);
  const end = endHeading ? markdown.indexOf(endHeading, start + startHeading.length) : -1;
  return markdown.slice(start, end >= 0 ? end : undefined);
}

function containsKeyDeep(value: unknown, targetKey: string): boolean {
  if (Array.isArray(value)) return value.some((item) => containsKeyDeep(item, targetKey));
  if (value !== null && typeof value === "object") {
    for (const [key, child] of Object.entries(value)) {
      if (key === targetKey || containsKeyDeep(child, targetKey)) return true;
    }
  }
  return false;
}

interface KitManifestFileView {
  path: string;
  role: string;
  sha256: string;
  bytes: number;
  sourceSha256?: string;
}

interface KitManifestView {
  schemaVersion: string;
  sourceSha256?: string;
  sourceVersion?: string;
  sequence: unknown;
  files: KitManifestFileView[];
}

function readManifest(zipBytes: Uint8Array): KitManifestView {
  return JSON.parse(readZipText(zipBytes, "manifest.json")) as KitManifestView;
}

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("createFilledAnexoI", () => {
  it("preserva Unicode, quebras e XML sem apagar instruções ou perguntas de protocolo", () => {
    const draft = createKitReadyDraft();
    draft.concept.q73 = "Leitura & cultura <bairro>\nLinha 2 😀";
    const docx = createFilledAnexoI(templateBytes, draft);
    const xml = readDocumentXml(docx);
    expect(readAllText(xml)).toContain("Leitura & cultura <bairro>\nLinha 2 😀");
    expect(readAllText(xml)).toContain("Instruções para uma ferramenta");
    expect(readAllText(xml)).toContain("Pergunta 999.");
    expect(readAllText(xml)).not.toContain("[[q");
  });

  it("produz XML válido, escapa HTML como texto, mantém link OSM e é determinístico entre segundos", async () => {
    const draft = createKitReadyDraft();
    const payload = '<script>alert("x")</script><b>negrito</b> "aspas" & \'apos\' 😀\nLinha dois';
    draft.concept.q72 = payload;
    const first = createFilledAnexoI(templateBytes, draft);
    await new Promise((resolve) => setTimeout(resolve, 1050));
    const second = createFilledAnexoI(templateBytes, draft);
    const xml = readDocumentXml(first);

    expect(XMLValidator.validate(xml)).toBe(true);
    expect(xml).not.toContain("<script>");
    expect(xml).not.toContain("<b>negrito</b>");
    expect(xml).toContain("&lt;b&gt;negrito&lt;/b&gt;");
    expect(paragraphTexts(xml)).toContain(payload);
    expect(readAllText(xml)).toContain("https://codaqui.dev/escritores-do-futuro/mapa/");
    expect(readAllText(xml)).not.toMatch(/google\.com\/maps|mymaps\.google/i);
    expect(sha256Hex(first)).toBe(sha256Hex(second));

    const kitFirst = await buildKit(draft, createRealAssets());
    await new Promise((resolve) => setTimeout(resolve, 1050));
    const kitSecond = await buildKit(draft, createRealAssets());
    expect(sha256Hex(kitFirst)).toBe(sha256Hex(kitSecond));
  });

  it("insere todas as respostas aplicáveis em q1–q105 nos espaços oficiais e preserva parágrafos não-resposta", () => {
    const base = createKitReadyDraft();
    const concept = { ...base.concept } as ConceptData;
    for (let n = 72; n <= 79; n += 1) {
      concept[`q${n}` as keyof ConceptData] = `Conceito marcador ${n} & <lugar>\nlinha final ${n} 😀`;
    }
    const communication = { ...base.communication } as CommunicationData;
    for (let n = 80; n <= 99; n += 1) {
      communication[`q${n}` as keyof CommunicationData] = `Divulgação marcador ${n} <p> & texto`;
    }
    communication.q100 = "Jornada opcional 100 preenchida";
    communication.q101 = "Jornada opcional 101 preenchida\ncom duas linhas";
    const unselectedMarker = "RESPOSTA DE INSTRUMENTO NAO SELECIONADO Q2";
    const contactMarker = "DADO DE CONTATO 993 QUE NAO ENTRA NO KIT";

    const draft: IdeaDraftV1 = {
      ...base,
      concept,
      communication,
      execution: {
        ...base.execution,
        selectedInstruments: ["q24-colaboracao", "q1-auxilio-pesquisa"],
        hasWorks: false,
        answers: {
          "1": "Atividade escolhida da pergunta 1 & <detalhe>\nsegunda linha",
          "2": unselectedMarker,
          "24": base.execution.answers["24"],
          "30": "OBRA NAO DEVE SAIR COM hasWorks FALSO",
          "71": "Regra comum opcional respondida na pergunta 71",
          "993": contactMarker,
        },
        justification: "Justificativa antiga que nao substitui a resposta 71",
      },
    };

    const rendered = createFilledAnexoI(templateBytes, draft);
    const xml = readDocumentXml(rendered);
    expect(XMLValidator.validate(xml)).toBe(true);

    const templateParagraphs = paragraphTexts(readDocumentXml(templateBytes));
    const renderedParagraphs = paragraphTexts(xml);
    expect(renderedParagraphs).toHaveLength(templateParagraphs.length);

    const selectedQuestions = new Set([1, 24]);

    let tagCount = 0;
    for (let index = 0; index < templateParagraphs.length; index += 1) {
      const tagMatch = templateParagraphs[index].match(/^\[\[q(\d+)\]\]$/);
      if (!tagMatch) {
        expect(renderedParagraphs[index]).toBe(templateParagraphs[index]);
        continue;
      }
      tagCount += 1;
      const n = Number(tagMatch[1]);
      let expected = "";
      if (n >= 72 && n <= 79) {
        expected = concept[`q${n}` as keyof ConceptData];
      } else if (n >= 80 && n <= 105) {
        expected = communication[`q${n}` as keyof CommunicationData];
      } else if (n === 71) {
        expected = "Regra comum opcional respondida na pergunta 71";
      } else if (selectedQuestions.has(n)) {
        expected = draft.execution.answers[String(n)];
      }
      expect(renderedParagraphs[index]).toBe(expected);
      expect(renderedParagraphs[index - 1]).toBe(templateParagraphs[index - 1]);
    }
    expect(tagCount).toBe(105);

    const allText = readAllText(xml);
    expect(allText).not.toContain(unselectedMarker);
    expect(allText).not.toContain(contactMarker);
    expect(allText).not.toContain("OBRA NAO DEVE SAIR COM hasWorks FALSO");
    expect(allText).not.toContain("[[q");
    expect(allText).toContain("Pergunta 999.");

    for (let n = 993; n <= 999; n += 1) {
      const headingIndex = renderedParagraphs.findIndex((p) => p.startsWith(`Pergunta ${n}.`));
      expect(headingIndex).toBeGreaterThanOrEqual(0);
      expect(renderedParagraphs[headingIndex + 1]).toMatch(/^_{5,}$/);
    }
    expect(Object.keys(model.questions)).toHaveLength(999);
  });

  it("preenche q30–53 somente quando hasWorks === true e usa string vazia para não respondidas", () => {
    const answers: Record<string, string> = { "30": "Reforma da praça coberta", "53": "Manutenção mensal" };
    const withWorks = createKitReadyDraft({
      execution: {
        ...createKitReadyDraft().execution,
        hasWorks: true,
        answers: { ...createKitReadyDraft().execution.answers, ...answers },
      },
    });
    const xmlWithWorks = readDocumentXml(createFilledAnexoI(templateBytes, withWorks));
    const parasWithWorks = paragraphTexts(xmlWithWorks);

    for (let n = 30; n <= 53; n += 1) {
      const headingIndex = parasWithWorks.findIndex((p) => p.startsWith(`Pergunta ${n}.`));
      expect(headingIndex).toBeGreaterThanOrEqual(0);
      expect(parasWithWorks[headingIndex + 1]).toBe(answers[String(n)] ?? "");
    }

    const withoutWorks = createKitReadyDraft({
      execution: {
        ...createKitReadyDraft().execution,
        hasWorks: false,
        answers: { ...createKitReadyDraft().execution.answers, ...answers },
      },
    });
    const parasWithoutWorks = paragraphTexts(readDocumentXml(createFilledAnexoI(templateBytes, withoutWorks)));
    for (let n = 30; n <= 53; n += 1) {
      const headingIndex = parasWithoutWorks.findIndex((p) => p.startsWith(`Pergunta ${n}.`));
      expect(parasWithoutWorks[headingIndex + 1]).toBe("");
    }
  });

  it("usa q71 somente de execution.answers['71'] sem recorrer à justification legada", () => {
    const base = createKitReadyDraft();
    const draft = createKitReadyDraft({
      execution: {
        ...base.execution,
        answers: { ...base.execution.answers, "71": "" },
        justification: "Justificativa legada que nao e a resposta da pergunta 71",
      },
    });
    const paras = paragraphTexts(readDocumentXml(createFilledAnexoI(templateBytes, draft)));
    const idx71 = paras.findIndex((p) => p.startsWith("Pergunta 71."));
    expect(paras[idx71 + 1]).toBe("");
    expect(paras.join("\n")).not.toContain("Justificativa legada que nao e a resposta da pergunta 71");
  });

  it("falha com erro genérico sem conteúdo das respostas quando o modelo é inválido", () => {
    const draft = createKitReadyDraft();
    const secretAnswer = draft.concept.q73;
    let caught: unknown;
    try {
      createFilledAnexoI(new Uint8Array([1, 2, 3, 4]), draft);
    } catch (error) {
      caught = error;
    }
    expect(caught).toBeInstanceOf(Error);
    expect((caught as Error).message.length).toBeGreaterThan(0);
    expect((caught as Error).message).not.toContain(secretAnswer);
    expect((caught as Error).message).not.toContain(draft.proposalId);
  });
});

describe("buildContinuationGuide", () => {
  it("guia separa preenchimento, revisão e Iniciar sem criar passagem JSON", async () => {
    const kit = await buildKit(createKitReadyDraft(), createRealAssets());
    const guide = readZipText(kit, "LEIA-PRIMEIRO.md");
    expect(guide).toMatch(/somente.*anexo_I_preenchido\.docx.*03_anexo_II/is);
    expect(guide).toMatch(/sem comando/i);
    expect(guide).toMatch(/confira.*Anexo II/i);
    expect(guide).toMatch(/Iniciar/);
    expect(guide).toMatch(/arquivo_de_passagem_01\.txt/);
    expect(hasZipFile(kit, "passagem-inicial.json")).toBe(false);
  });

  it("reproduz literalmente contratos de anexos, comandos, revisão, passagem TXT e requisitos das anexações", async () => {
    const draft = createKitReadyDraft();
    const documents = selectKitDocuments(draft.execution);
    const guide = buildContinuationGuide(draft, documents);

    expect(guide).not.toContain("passagem-inicial.json");
    expect(guide).not.toContain("passagem-inicial");

    const headings = [
      "## Etapa 1",
      "## Etapa 2",
      "## Etapa 3",
      "## Etapa 4",
      "## Etapa 5",
      "## Etapa 6",
    ];
    const positions = headings.map((heading) => guide.indexOf(heading));
    for (const position of positions) expect(position).toBeGreaterThanOrEqual(0);
    for (let i = 1; i < positions.length; i += 1) {
      expect(positions[i]).toBeGreaterThan(positions[i - 1]);
    }

    const stage1 = extractSection(guide, "## Etapa 1", "## Etapa 2");
    expect(stage1).toContain("anexo_I_preenchido.docx");
    expect(stage1).toContain("03_anexo_II_procedimentos_e_exigencias_legais.md");
    expect(stage1).toMatch(/somente.*anexo_I_preenchido\.docx.*03_anexo_II/is);
    expect(stage1).toMatch(/sem comando/i);
    expect(stage1).toMatch(/Anexo III/);
    expect(stage1).toMatch(/não anexe[^.\n]*LEIA-PRIMEIRO\.md|LEIA-PRIMEIRO\.md[^.\n]*não (é|seja) anex/i);
    expect(stage1).not.toContain("`Iniciar`");
    expect(stage1).not.toContain("`Continuar`");
    expect(stage1).toMatch(/entrega única/i);
    expect(stage1).toMatch(/relatório do preenchimento/i);

    const stage2 = extractSection(guide, "## Etapa 2", "## Etapa 3");
    expect(stage2).toMatch(/confira.*Anexo II/i);
    expect(stage2).toMatch(/relatório do preenchimento/i);
    expect(stage2).toContain("Dados assumidos");
    expect(stage2).toContain("Pontos de atenção");
    expect(stage2).toContain("Decisões pendentes");
    expect(stage2).toMatch(/revis/i);
    expect(stage2).toMatch(/antes de qualquer montagem/i);

    const stage3 = extractSection(guide, "## Etapa 3", "## Etapa 4");
    expect(stage3).toContain("Iniciar");
    expect(stage3).toContain("anexo_I_preenchido.docx");
    expect(stage3).toMatch(/Anexo II (revisado|já revisado)/i);
    expect(stage3).toContain("anexo_III_regras_comuns.md");
    expect(stage3).toContain("anexo_III_caderno_documentos_01_a_05_e_07.md");
    expect(stage3).toContain("um milhão de tokens");

    const stage4 = extractSection(guide, "## Etapa 4", "## Etapa 5");
    expect(stage4).toContain("Continuar");
    expect(stage4).toContain("arquivo_de_passagem_01.txt");

    const stage5 = extractSection(guide, "## Etapa 5", "## Etapa 6");
    expect(stage5).toContain("Continuar");
    expect(stage5).toContain("arquivo_de_passagem_01.txt");
    expect(stage5).toContain("arquivo_de_passagem_02.txt");
    expect(stage5).toMatch(/um Documento/i);
    expect(stage5).toMatch(/não (a um caderno inteiro|ao caderno inteiro)|não corresponde a um caderno inteiro|não é um caderno inteiro/i);
    expect(stage5).toContain("Iniciar");

    const stage6 = extractSection(guide, "## Etapa 6");
    expect(stage6).toContain("arquivo_de_passagem_01.txt");
    expect(stage6).toContain("arquivo_de_passagem_02.txt");
    expect(stage6).toContain("arquivo_de_passagem_XX.txt");
    expect(stage6).toMatch(/fora (dos|de) (arquivos )?ZIP/i);
    expect(stage6).toContain("Próximo conjunto:");
    expect(stage6).toContain("Próximo conjunto: nenhum");
    expect(stage6).toContain("Caderno:");
    expect(stage6).toContain("Retomar no item");
    expect(stage6).toContain("MONTAGEM CONCLUÍDA");

    let lastSectionPos = -1;
    for (const title of PASSAGE_SECTION_TITLES) {
      const pos = guide.indexOf(title);
      expect(pos, `título de seção da passagem ausente: ${title}`).toBeGreaterThan(lastSectionPos);
      lastSectionPos = pos;
    }

    expect(guide).toMatch(/um milhão de tokens/i);
    expect(guide).toMatch(/fontes oficiais/i);
    expect(guide).toMatch(/revisão humana/i);
    expect(guide).toMatch(/não[^.\n]*conversão automática de saídas parciais/i);
    expect(guide).not.toMatch(/funciona em qualquer (modelo|ferramenta|IA)|qualquer modelo serve|contexto pequeno (é suficiente|basta|serve)/i);
    expect(guide).toMatch(/não (anexe|é para anexar)|não deve ser anexado|Não anexe/);
  });

  it("lista documentos com nomes originais e cadernos agrupados uma única vez", () => {
    const draft = createKitReadyDraft({
      execution: {
        ...createKitReadyDraft().execution,
        selectedInstruments: ["q1-auxilio-pesquisa", "q2-bolsa-inovacao", "q24-colaboracao"],
        answers: {
          ...createKitReadyDraft().execution.answers,
          "1": "Pesquisa participativa sobre hábitos de leitura nos bairros.",
          "2": "Bolsas para mediação literária juvenil.",
        },
      },
    });
    const canonical = selectKitDocuments(draft.execution);
    const guide = buildContinuationGuide(draft, canonical);
    const fileListLines = guide.split("\n").filter((line) => line.startsWith("- `anexos/"));

    const expectedNames = canonical.map((doc) => `anexos/${doc.name}`).sort();
    const listedNames = fileListLines
      .map((line) => line.match(/^- `([^`]+)`/)?.[1] ?? "")
      .sort();

    expect(listedNames).toEqual(expectedNames);
    expect(new Set(listedNames).size).toBe(listedNames.length);
    expect(
      fileListLines.filter((line) =>
        line.startsWith("- `anexos/anexo_III_caderno_documentos_08_e_09.md`"),
      ),
    ).toHaveLength(1);
    expect(canonical.filter((doc) => doc.name === "anexo_III_caderno_documentos_08_e_09.md")).toHaveLength(1);
  });
});

describe("buildKit", () => {
  it("monta ZIP com entradas exatas, nomes originais, cadernos únicos e anexos byte-idênticos às edições web", async () => {
    const base = createKitReadyDraft();
    const draft: IdeaDraftV1 = {
      ...base,
      execution: {
        ...base.execution,
        selectedInstruments: ["q1-auxilio-pesquisa", "q2-bolsa-inovacao", "q24-colaboracao"],
        answers: {
          ...base.execution.answers,
          "1": "Oficinas de leitura e pesquisa com estudantes.",
          "2": "Bolsas de estímulo à formação de mediadores.",
        },
      },
      files: [
        {
          name: "anexo_falso_importado.docx",
          publicPath: "https://evil.example/anexo_falso_importado.docx",
          sourceSha256: "0".repeat(64),
          sha256: "0".repeat(64),
          kind: "caderno",
          required: false,
        },
      ],
    };

    const kit = await buildKit(draft, createRealAssets());
    expect(kit).toBeInstanceOf(Uint8Array);
    expect(kit.byteLength).toBeGreaterThan(100_000);

    const zip = new PizZip(kit);
    const names = Object.keys(zip.files);
    expect(names.filter((name) => name.endsWith("/") || zip.files[name].dir)).toEqual([]);

    const documents = selectKitDocuments(draft.execution);
    const expectedNames = [
      ...ROOT_FILES,
      ...documents.map((doc) => `anexos/${doc.name}`),
    ];
    expect(new Set(names)).toEqual(new Set(expectedNames));
    expect(names).toHaveLength(expectedNames.length);
    expect(names.slice(0, ROOT_FILES.length)).toEqual([...ROOT_FILES]);

    expect(hasZipFile(kit, "passagem-inicial.json")).toBe(false);
    expect(hasZipFile(kit, "anexos/caderno_falso.docx")).toBe(false);
    expect(hasZipFile(kit, "anexos/anexo_falso_importado.docx")).toBe(false);
    expect(hasZipFile(kit, "anexos/02_anexo_I_rascunho_da_ideia.docx")).toBe(false);

    for (const doc of documents) {
      const entryPath = `anexos/${doc.name}`;
      const delivered = getZipEntry(kit, entryPath);
      const originalOnDisk = diskBytesForPublicPath(doc.publicPath);
      expect(Buffer.from(delivered).equals(Buffer.from(originalOnDisk))).toBe(true);
      expect(sha256Hex(delivered)).toBe(doc.sha256);
    }

    expect(names.filter((name) => name === "anexos/anexo_III_caderno_documentos_08_e_09.md")).toHaveLength(1);
    expect(names.some((name) => name.endsWith("08_e_09.md"))).toBe(true);

    const filledDocxXml = readDocumentXml(getZipEntry(kit, "anexo_I_preenchido.docx"));
    expect(XMLValidator.validate(filledDocxXml)).toBe(true);
    expect(readAllText(filledDocxXml)).toContain(draft.concept.q72);
    expect(readAllText(filledDocxXml)).not.toContain("[[q");

    const ideaJson = JSON.parse(readZipText(kit, "ideia.json")) as IdeaDraftV1;
    expect(ideaJson.schemaVersion).toBe(IDEA_SCHEMA_VERSION);
    expect(ideaJson.proposalId).toBe(draft.proposalId);
    expect(ideaJson.concept).toEqual(draft.concept);
    expect(ideaJson.files).toEqual(documents);

    const guideFromKit = readZipText(kit, "LEIA-PRIMEIRO.md");
    expect(guideFromKit).toBe(buildContinuationGuide(draft, documents));
    expect(guideFromKit).not.toContain("anexo_falso_importado.docx");
    expect(guideFromKit).not.toContain("evil.example");
  });

  it("aceita assets indexados por publicPath ou por Map", async () => {
    const draft = createKitReadyDraft();
    const byPublicPath = await buildKit(draft, createRealAssets("publicPath"));
    expect(hasZipFile(byPublicPath, "anexo_I_preenchido.docx")).toBe(true);

    const mapAssets: KitAssets = {
      template: templateBytes,
      documents: new Map<string, Uint8Array>(Object.entries(createRealAssets("name").documents as Record<string, Uint8Array>)),
    };
    const fromMap = await buildKit(draft, mapAssets);
    expect(readZipText(fromMap, "LEIA-PRIMEIRO.md")).toBe(readZipText(byPublicPath, "LEIA-PRIMEIRO.md"));
  });

  it("manifest.json traz versão, papéis, sequência de uso, sourceSha256 e hashes SHA-256 da entrega conferíveis", async () => {
    const draft = createKitReadyDraft({
      execution: {
        ...createKitReadyDraft().execution,
        selectedInstruments: ["q24-colaboracao", "q1-auxilio-pesquisa"],
        answers: { ...createKitReadyDraft().execution.answers, "1": "Pesquisa com moradores sobre leitura." },
      },
    });
    const kit = await buildKit(draft, createRealAssets());
    const zip = new PizZip(kit);
    const manifest = readManifest(kit);

    expect(manifest.schemaVersion).toBe(IDEA_SCHEMA_VERSION);
    expect(manifest.sourceVersion).toBe(draft.sourceVersion);
    expect(manifest.sourceSha256).toBe(model.sourceSha256);
    expect(Array.isArray(manifest.sequence)).toBe(true);
    const sequenceText = (manifest.sequence as unknown[]).join("\n");
    expect(sequenceText).toContain("anexo_I_preenchido.docx");
    expect(sequenceText).toContain("Iniciar");
    expect(sequenceText).toContain("Continuar");
    expect(sequenceText).toContain("arquivo_de_passagem");

    const zipEntryNames = Object.keys(zip.files);
    expect(manifest.files).toHaveLength(zipEntryNames.length - 1);
    expect(manifest.files.some((entry) => entry.path === "manifest.json")).toBe(false);

    const manifestPaths = manifest.files.map((entry) => entry.path).sort();
    expect(manifestPaths).toEqual(zipEntryNames.filter((name) => name !== "manifest.json").sort());
    expect(new Set(manifestPaths).size).toBe(manifestPaths.length);

    for (const entry of manifest.files) {
      expect(typeof entry.role).toBe("string");
      expect(entry.role.length).toBeGreaterThan(0);
      const bytes = getZipEntry(kit, entry.path);
      expect(entry.bytes).toBe(bytes.byteLength);
      expect(entry.sha256).toMatch(/^[0-9a-f]{64}$/);
      expect(entry.sha256).toBe(sha256Hex(bytes));
    }

    const documents = selectKitDocuments(draft.execution);
    for (const doc of documents) {
      const entry = manifest.files.find((item) => item.path === `anexos/${doc.name}`);
      expect(entry).toBeDefined();
      expect(entry?.sourceSha256).toBe(doc.sourceSha256);
      expect(entry?.sha256).toBe(doc.sha256);
    }

    const anexoIIEntry = manifest.files.find(
      (item) => item.path === "anexos/03_anexo_II_procedimentos_e_exigencias_legais.md",
    );
    const anexoIICatalog = model.documents.find(
      (doc) => doc.name === "03_anexo_II_procedimentos_e_exigencias_legais.md",
    );
    expect(anexoIIEntry?.sourceSha256).toBe(anexoIICatalog?.sourceSha256);
    // Transição Markdown: o sync copia a fonte byte a byte, então a entrega
    // pública tem o mesmo SHA-256 da canônica (o patch de mapa já está no .md).
    expect(anexoIIEntry?.sourceSha256).toBe(anexoIIEntry?.sha256);
  });

  it("conceituacao.md reúne ideia, público, local, resultado, parceiros e pontos em aberto como texto", async () => {
    const base = createKitReadyDraft();
    const draft = createKitReadyDraft({
      concept: {
        ...base.concept,
        q73: "Problema com XML <tag> & acento çã e emoji 😀\nem duas linhas",
      },
      location: {
        ...base.location,
        sourceUpdatedAt: "2026-10-01",
      },
      execution: {
        ...base.execution,
        hasWorks: true,
        answers: {
          ...base.execution.answers,
          "30": "Cobertura leve para proteger os livros",
          "71": "Regra comum opcional na conceituação",
        },
      },
      openQuestions: [{ questionNumber: 200, message: "Decisão adiada sobre parceria futura" }],
    });

    const kit = await buildKit(draft, createRealAssets());
    const summary = readZipText(kit, "conceituacao.md");

    expect(summary).toMatch(/não substitui o Anexo I/i);
    expect(summary).toContain(draft.concept.q72);
    expect(summary).toContain(draft.concept.q73);
    expect(summary).toContain(draft.concept.q74);
    expect(summary).toContain(draft.concept.q76);
    expect(summary).toContain(draft.concept.q77);
    expect(summary).toContain(draft.concept.q78);
    expect(summary).toContain(draft.concept.q79);
    expect(summary).toContain(draft.location.text);
    expect(summary).toContain("2026-10-01");
    expect(summary).toContain(draft.execution.answers["24"]);
    expect(summary).toContain("Regra comum opcional na conceituação");
    expect(summary).toContain("Cobertura leve para proteger os livros");

    expect(summary).toMatch(/público/i);
    expect(summary).toMatch(/local/i);
    expect(summary).toMatch(/resultado/i);
    expect(summary).toMatch(/parceiros/i);
    expect(summary).toMatch(/pontos em aberto/i);

    const openSection = extractSection(summary, "## Pontos em aberto");
    for (const open of getOpenQuestions(draft)) {
      expect(openSection).toContain(`Pergunta ${open.questionNumber}`);
    }
    expect(openSection).toContain("- Pergunta 31:");
    expect(openSection).not.toContain("- Pergunta 30:");
    expect(openSection).toContain("Decisão adiada sobre parceria futura");
  });

  it("local.geojson segue RFC 7946/WGS 84 sem membro crs, com fonte, sourceCrs e data de atualização", () => {
    const knownDraft = createKitReadyDraft({
      location: {
        ...createKitReadyDraft().location,
        registration: "12345",
        sourceUpdatedAt: "2026-11-20",
      },
    });
    const knownGeo = buildLocationGeoJson(knownDraft);
    expect(knownGeo.type).toBe("FeatureCollection");
    expect(containsKeyDeep(knownGeo, "crs")).toBe(false);
    expect(knownGeo).toMatchObject({
      sourceCrs: "EPSG:4326",
      source: "manual",
      status: "known",
    });
    expect(knownGeo.features).toHaveLength(1);
    expect(knownGeo.features[0].geometry).toEqual({
      type: "Point",
      coordinates: [-51.9386, -23.4205],
    });
    expect(knownGeo.features[0].properties).toMatchObject({
      matricula: "12345",
      endereco: knownDraft.location.address,
    });

    const ring = [
      [-51.94, -23.42],
      [-51.93, -23.42],
      [-51.93, -23.41],
      [-51.94, -23.41],
    ];
    const municipalDraft = createKitReadyDraft({
      location: {
        ...municipalDraftLocationBase(),
        geometry: { type: "Polygon", coordinates: [ring] },
        point: null,
        propertyId: "imovel-77",
        source: "municipal",
        sourceUpdatedAt: "2026-09-15",
        registration: "777",
      },
    });
    const municipalGeo = buildLocationGeoJson(municipalDraft);
    expect(containsKeyDeep(municipalGeo, "crs")).toBe(false);
    expect(municipalGeo.features[0].geometry.type).toBe("Polygon");
    const outRing = (municipalGeo.features[0].geometry as { type: "Polygon"; coordinates: number[][][] }).coordinates[0];
    expect(outRing[0]).toEqual(outRing[outRing.length - 1]);
    expect(outRing.length).toBe(5);
    expect(containsKeyDeep(municipalGeo, "matricula")).toBe(true);

    const unknownGeo = buildLocationGeoJson(
      createKitReadyDraft({
        concept: { ...createKitReadyDraft().concept, q75: "" },
        location: {
          ...createKitReadyDraft().location,
          status: "unknown",
          point: null,
          geometry: null,
        },
      }),
    );
    expect(unknownGeo.type).toBe("FeatureCollection");
    expect(unknownGeo.status).toBe("unknown");
    expect(unknownGeo.features).toEqual([]);
    expect(containsKeyDeep(unknownGeo, "crs")).toBe(false);
  });

  it("inclui local.geojson válido no ZIP inclusive com local ainda desconhecido", async () => {
    const draft = createKitReadyDraft({
      concept: { ...createKitReadyDraft().concept, q75: "" },
      location: {
        ...createKitReadyDraft().location,
        status: "unknown",
        point: null,
        geometry: null,
        text: "Ainda vou escolher entre duas praças",
      },
    });
    const kit = await buildKit(draft, createRealAssets());
    const geo = JSON.parse(readZipText(kit, "local.geojson")) as Record<string, unknown>;
    expect(geo.type).toBe("FeatureCollection");
    expect(geo.status).toBe("unknown");
    expect("crs" in geo).toBe(false);

    const anexoXml = readDocumentXml(getZipEntry(kit, "anexo_I_preenchido.docx"));
    const idx75 = paragraphTexts(anexoXml).findIndex((p) => p.startsWith("Pergunta 75."));
    expect(paragraphTexts(anexoXml)[idx75 + 1]).toContain("Ainda não sei o local");
    expect(paragraphTexts(anexoXml)[idx75 + 1]).toContain("Ainda vou escolher entre duas praças");
  });

  it("unknown limpa geometry/point/matrícula/imóvel em local.geojson e review summary preservando notas no q75 (I2/C2)", () => {
    const ring = [
      [-51.94, -23.42],
      [-51.93, -23.42],
      [-51.93, -23.41],
      [-51.94, -23.41],
    ];
    const draft = createKitReadyDraft({
      location: {
        ...createKitReadyDraft().location,
        status: "unknown",
        text: "Região perto da estação, a confirmar",
        address: "Avenida XV de Novembro, trecho inicial",
        neighborhood: "Centro",
        reference: "Próximo ao terminal",
        point: [-51.9386, -23.4205],
        geometry: { type: "Polygon", coordinates: [ring] },
        registration: "99887",
        propertyId: "imovel-oficial-99",
        source: "municipal",
        sourceUpdatedAt: "2026-11-01",
      },
      concept: {
        ...createKitReadyDraft().concept,
        q75: "Ainda não sei o local. Região perto da estação, a confirmar",
      },
    });

    const geo = buildLocationGeoJson(draft);
    expect(geo.status).toBe("unknown");
    expect(geo.features).toEqual([]);
    expect(containsKeyDeep(geo, "matricula")).toBe(false);
    expect(containsKeyDeep(geo, "registration")).toBe(false);
    expect(containsKeyDeep(geo, "propertyId")).toBe(false);
    expect(containsKeyDeep(geo, "geometry")).toBe(false);
    expect(JSON.stringify(geo)).not.toContain("-51.9386");

    const summary = buildConceptSummary(draft);
    expect(summary).toContain("Ainda não sei o local");
    expect(summary).toContain("Região perto da estação, a confirmar");
    expect(summary).not.toContain("99887");
    expect(summary).not.toContain("imovel-oficial-99");
    expect(summary).not.toContain("-51.9386");
  });

  it("DOCX q75 em unknown com q75 já composto carrega incerteza e todas as notas parciais deduplicadas (C2)", async () => {
    const location = {
      ...createKitReadyDraft().location,
      status: "unknown" as const,
      text: "Entre o centro e a zona leste",
      address: "Rua das Flores",
      neighborhood: "Zona Leste",
      reference: "Perto do mercado municipal",
      point: null,
      geometry: null,
      registration: "",
      propertyId: null,
    };
    const q75 = [
      "Ainda não sei o local",
      location.text,
      location.address,
      `bairro ${location.neighborhood}`,
      `Referência: ${location.reference}`,
    ].join(". ");
    const draft = createKitReadyDraft({
      location,
      concept: { ...createKitReadyDraft().concept, q75 },
    });
    expect(getKitReadiness(draft).ready).toBe(true);
    const kit = await buildKit(draft, createRealAssets());
    const anexoXml = readDocumentXml(getZipEntry(kit, "anexo_I_preenchido.docx"));
    const texts = paragraphTexts(anexoXml);
    const idx75 = texts.findIndex((p) => p.startsWith("Pergunta 75."));
    const answer75 = texts[idx75 + 1];
    expect(answer75).toContain("Ainda não sei o local");
    expect(answer75).toContain("Entre o centro e a zona leste");
    expect(answer75).toContain("Rua das Flores");
    expect(answer75).toContain("Zona Leste");
    expect(answer75).toContain("Perto do mercado municipal");
    expect(answer75.split("Ainda não sei o local")).toHaveLength(2);
  });

  it("loadKitAssets lança erro identificável de fetch de asset (name KitAssetLoadError) diferente de erro local (I4)", async () => {
    const documents = selectKitDocuments(createKitReadyDraft().execution);
    let networkError: unknown;
    try {
      await loadKitAssets(documents, async () => {
        throw new TypeError("network down");
      });
    } catch (error) {
      networkError = error;
    }
    expect(networkError).toBeInstanceOf(Error);
    expect((networkError as Error).name).toBe("KitAssetLoadError");

    let httpError: unknown;
    try {
      await loadKitAssets(documents, async () => ({
        ok: false,
        status: 503,
        arrayBuffer: async () => new Uint8Array(0).buffer,
      }));
    } catch (error) {
      httpError = error;
    }
    expect(httpError).toBeInstanceOf(Error);
    expect((httpError as Error).name).toBe("KitAssetLoadError");

    let localBuildError: unknown;
    try {
      await buildKit(createKitReadyDraft(), { template: new Uint8Array([1, 2, 3]), documents: {} });
    } catch (error) {
      localBuildError = error;
    }
    expect(localBuildError).toBeInstanceOf(Error);
    expect((localBuildError as Error).name).not.toBe("KitAssetLoadError");
  });

  it("rejeita coordenadas fora do domínio WGS 84 sem vazar respostas no erro", async () => {
    const draft = createKitReadyDraft({
      location: { ...createKitReadyDraft().location, point: [-51.93, 95] },
    });
    let caught: unknown;
    try {
      await buildKit(draft, createRealAssets());
    } catch (error) {
      caught = error;
    }
    expect(caught).toBeInstanceOf(Error);
    expect((caught as Error).message).toMatch(/WGS 84|coordenada/i);
    expect((caught as Error).message).not.toContain(draft.concept.q73);
  });

  it("falha com mensagem limpa quando falta um DOCX nos assets carregados, sem buscar URLs do rascunho", async () => {
    const draft = createKitReadyDraft();
    const partialAssets: KitAssets = { template: templateBytes, documents: {} };
    const fetchSpy = vi.fn();
    vi.stubGlobal("fetch", fetchSpy);

    await expect(buildKit(draft, partialAssets)).rejects.toThrow(/ausente|carregad|anexo/i);
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it("buildKit não faz fetch, não gera object URL e não registra respostas em logs", async () => {
    const fetchSpy = vi.fn();
    const createObjectUrlSpy = vi.spyOn(URL, "createObjectURL");
    const logSpy = vi.spyOn(console, "log").mockImplementation(() => {});
    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    const warnSpy = vi.spyOn(console, "warn").mockImplementation(() => {});
    vi.stubGlobal("fetch", fetchSpy);

    const draft = createKitReadyDraft();
    await buildKit(draft, createRealAssets());

    expect(fetchSpy).not.toHaveBeenCalled();
    expect(createObjectUrlSpy).not.toHaveBeenCalled();
    expect(logSpy).not.toHaveBeenCalled();
    expect(errorSpy).not.toHaveBeenCalled();
    expect(warnSpy).not.toHaveBeenCalled();
  });
});

function municipalDraftLocationBase(): LocationData {
  return { ...createKitReadyDraft().location };
}

describe("loadKitAssets", () => {
  it("carrega modelo e DOCX somente pelos caminhos públicos canônicos do manifesto, com deduplicação", async () => {
    const docs = selectKitDocuments(createKitReadyDraft().execution);
    const inputDocs: KitDocumentRef[] = [
      { ...docs[0], publicPath: "https://evil.example/nao-usar.docx" },
      docs[0],
      ...docs.slice(1),
    ];

    const fetchedUrls: string[] = [];
    const fetcher: KitAssetFetcher = async (url) => {
      fetchedUrls.push(url);
      const publicPath = url.startsWith("/") ? url : `/${url}`;
      return {
        ok: true,
        status: 200,
        arrayBuffer: async () => diskBytesForPublicPath(publicPath),
      };
    };

    const assets = await loadKitAssets(inputDocs, fetcher);
    expect(fetchedUrls[0]).toBe(ANEXO_I_TEMPLATE_PUBLIC_PATH);
    expect(new Set(fetchedUrls).size).toBe(fetchedUrls.length);
    expect(fetchedUrls).toHaveLength(docs.length + 1);
    for (const url of fetchedUrls) {
      expect(url.startsWith("/escritores-do-futuro/")).toBe(true);
      expect(url).not.toContain("evil.example");
    }

    const draft = createKitReadyDraft();
    const kit = await buildKit(draft, assets);
    expect(hasZipFile(kit, "anexo_I_preenchido.docx")).toBe(true);
    expect(readZipText(kit, "LEIA-PRIMEIRO.md")).toContain("anexo_III_regras_comuns.docx");
  });

  it("rejeita nome fora do catálogo antes de qualquer fetch e nunca usa publicPath fornecido", async () => {
    const fetcher = vi.fn<KitAssetFetcher>();
    const forged: KitDocumentRef = {
      name: "../fora-do-catalogo.docx",
      publicPath: "https://evil.example/forged.docx",
      sourceSha256: "0".repeat(64),
      sha256: "0".repeat(64),
      kind: "caderno",
      required: false,
    };

    await expect(loadKitAssets([forged], fetcher)).rejects.toThrow(/catálogo|manifesto|anexo/i);
    expect(fetcher).not.toHaveBeenCalled();
  });
});

describe("downloadBlob", () => {
  function setupBrowserMocks(url = "blob:kit-object-url") {
    const anchor = {
      href: "",
      download: "",
      click: vi.fn(),
      remove: vi.fn(),
    };
    const fakeDocument = {
      createElement: vi.fn(() => anchor),
      body: {
        appendChild: vi.fn(),
        removeChild: vi.fn(),
      },
    };
    vi.stubGlobal("document", fakeDocument);
    const createObjectURL = vi
      .spyOn(URL, "createObjectURL")
      .mockReturnValue(url);
    const revokeObjectURL = vi
      .spyOn(URL, "revokeObjectURL")
      .mockImplementation(() => {});
    return { anchor, fakeDocument, createObjectURL, revokeObjectURL, url };
  }

  it("cria Blob com tipo e dados exatos, aciona download e revoga o object URL após o clique", async () => {
    const { anchor, fakeDocument, createObjectURL, revokeObjectURL, url } = setupBrowserMocks();
    const data = new Uint8Array([80, 75, 3, 4, 10, 20, 30]);

    downloadBlob(data, "escritores-do-futuro-teste-2026-12-18.zip", "application/zip");

    expect(createObjectURL).toHaveBeenCalledTimes(1);
    const blob = createObjectURL.mock.calls[0]?.[0] as Blob;
    expect(blob).toBeInstanceOf(Blob);
    expect(blob.type).toBe("application/zip");
    expect(blob.size).toBe(data.byteLength);
    expect(new Uint8Array(await blob.arrayBuffer())).toEqual(data);

    expect(fakeDocument.createElement).toHaveBeenCalledWith("a");
    expect(anchor.href).toBe(url);
    expect(anchor.download).toBe("escritores-do-futuro-teste-2026-12-18.zip");
    expect(anchor.click).toHaveBeenCalledTimes(1);
    expect(anchor.remove).toHaveBeenCalledTimes(1);
    expect(revokeObjectURL).toHaveBeenCalledTimes(1);
    expect(revokeObjectURL).toHaveBeenCalledWith(url);

    const clickOrder = anchor.click.mock.invocationCallOrder[0];
    const revokeOrder = revokeObjectURL.mock.invocationCallOrder[0];
    expect(clickOrder).toBeLessThan(revokeOrder);
  });

  it("revoga o object URL e remove a âncora mesmo quando o clique falha", () => {
    const { anchor, revokeObjectURL, url } = setupBrowserMocks("blob:kit-erro");
    anchor.click.mockImplementation(() => {
      throw new Error("bloqueio de download no navegador");
    });

    expect(() =>
      downloadBlob(new Uint8Array([1]), "ideia.json", "application/json"),
    ).toThrow("bloqueio de download no navegador");

    expect(anchor.remove).toHaveBeenCalledTimes(1);
    expect(revokeObjectURL).toHaveBeenCalledTimes(1);
    expect(revokeObjectURL).toHaveBeenCalledWith(url);
  });

  it("suggestKitFilename segue padrão sugerido na spec sem caracteres especiais", () => {
    const filename = suggestKitFilename(createKitReadyDraft());
    expect(filename).toBe("escritores-do-futuro-literatura-nos-bairros-2026-12-18.zip");
  });
});
