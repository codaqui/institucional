// Runner temporário da migração DOCX -> Markdown do Escritores do Futuro.
// Converte os 33 DOCX para a área de staging escritores-do-futuro/migracao/,
// grava assets e o manifesto congelado, e falha ANTES de escrever qualquer
// arquivo quando existe divergência textual não autorizada.
// Ver docs/superpowers/specs/2026-12-18-escritores-do-futuro-markdown-design.md.

import { createHash } from "node:crypto";
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import {
  ADAPTATION_TABLE,
  convertDocxBuffer,
  DECRETO_FILENAME,
  detectPendingPhysicalPresentationRules,
} from "./lib/docx-to-markdown.mjs";

const REGRAS_COMUNS_DOCX_FILENAME = "anexo_III_regras_comuns.docx";

// Realocação literal dos links relativos de imagens ao ativar o Markdown
// canônico na raiz de escritores-do-futuro/: os caminhos de staging
// (relativos a migracao/markdown/) viram caminhos relativos ao diretório
// canônico, sem sair do repositório. A reescrita é por basename para ser
// independente da profundidade do diretório de staging. Ver ruling da
// revisão da Task 2.
export const LINK_RELOCATION_RULES = [
  {
    id: "extracted-assets",
    from: "](../assets/",
    to: "](./assets/",
    scope: "imagens extraídas referenciadas pelos anexos e pelo decreto",
  },
  {
    id: "decree-qr-codes",
    from: "](../../qr_",
    to: "](./qr_",
    scope: "QR codes da minuta no decreto",
  },
];

const PARENT_RELATIVE_IMAGE_LINK_RE = /(!\[[^\]]*\])\((\.{2}\/[^)\s]+)\)/g;

export function relocateCanonicalMarkdownLinks(markdown) {
  return markdown.replace(PARENT_RELATIVE_IMAGE_LINK_RE, (_match, alt, target) => {
    const basename = target.split("/").pop();
    const relocated = basename.startsWith("qr_") ? `./${basename}` : `./assets/${basename}`;
    return `${alt}(${relocated})`;
  });
}

function sha256Hex(buffer) {
  return createHash("sha256").update(buffer).digest("hex");
}

/**
 * Executa a migração completa.
 *
 * @param {{ sourceDir: string, markdownDir: string, assetsDir: string, manifestPath: string, qrDir?: string }} options
 * @returns {{ documents: number, unauthorizedDifferences: number, markdownDir: string, assetsDir: string, manifestPath: string }}
 */
export function runMigration(options) {
  const { sourceDir, markdownDir, assetsDir, manifestPath } = options;
  const qrDir = options.qrDir ?? sourceDir;
  const docxNames = readdirSync(sourceDir)
    .filter((name) => name.endsWith(".docx"))
    .sort((a, b) => a.localeCompare(b));

  // 1. Converter tudo em memória; nada é gravado nesta fase.
  const results = docxNames.map((name) => {
    const source = readFileSync(join(sourceDir, name));
    const result = convertDocxBuffer(source, {
      documentName: name,
      assetsDir,
      markdownDir,
      qrDir,
    });
    return { source, result };
  });

  // 2. Gate: qualquer divergência não autorizada aborta antes de escrever.
  const failures = results.filter(
    ({ result }) => result.textComparison.unauthorizedDifferences > 0,
  );
  if (failures.length > 0) {
    for (const { result } of failures) {
      console.error(
        ` Divergência não autorizada em ${result.documentName}: ` +
          `${result.textComparison.unauthorizedDifferences} — ` +
          JSON.stringify(result.textComparison.divergenceSamples.slice(0, 3)),
      );
    }
    throw new Error(
      `Migração abortada: ${failures.length} documento(s) com divergência não autorizada; nada foi gravado.`,
    );
  }

  // 3. Gravar staging.
  mkdirSync(markdownDir, { recursive: true });
  mkdirSync(assetsDir, { recursive: true });
  mkdirSync(dirname(manifestPath), { recursive: true });

  const writtenAssets = new Set();
  for (const { result } of results) {
    writeFileSync(join(markdownDir, result.markdownName), result.markdown, "utf8");
    for (const asset of result.assets) {
      if (asset.reusedQr || writtenAssets.has(asset.fileName)) continue;
      writeFileSync(join(assetsDir, asset.fileName), asset.bytes);
      writtenAssets.add(asset.fileName);
    }
  }

  const documents = results.map(({ source, result }) => {
    const canonicalMarkdown = relocateCanonicalMarkdownLinks(result.markdown);
    return {
      documentName: result.documentName,
      markdownName: result.markdownName,
      sourceSha256: sha256Hex(source),
      markdownSha256: sha256Hex(Buffer.from(result.markdown, "utf8")),
      canonicalMarkdownSha256: sha256Hex(Buffer.from(canonicalMarkdown, "utf8")),
      bytes: { source: source.length, markdown: Buffer.byteLength(result.markdown, "utf8") },
      counts: result.counts,
      textComparison: {
        unauthorizedDifferences: result.textComparison.unauthorizedDifferences,
        divergenceSamples: result.textComparison.divergenceSamples,
      },
      adaptations: result.adaptations,
      review: { status: "pending" },
    };
  });

  const regrasResult = results.find(
    ({ result }) => result.documentName === REGRAS_COMUNS_DOCX_FILENAME,
  )?.result;
  const pendingPhysicalPresentationRules = regrasResult
    ? detectPendingPhysicalPresentationRules(regrasResult.markdown)
    : [];

  const manifest = {
    schemaVersion: 1,
    generatedAt: new Date().toISOString(),
    sourceDir: "escritores-do-futuro",
    markdownDir: "escritores-do-futuro/migracao/markdown",
    assetsDir: "escritores-do-futuro/migracao/assets",
    humanReviewStatus: "pending",
    linkRelocation: {
      statement:
        "Ao ativar o Markdown canônico na raiz de escritores-do-futuro/, os links relativos de " +
        "imagens foram realocados literalmente dos caminhos de staging (relativos a " +
        "migracao/markdown/) para caminhos relativos ao diretório canônico. markdownSha256 " +
        "registra a conversão inicial (staging) e canonicalMarkdownSha256 os bytes canônicos " +
        "ativos; sourceSha256 preserva o hash do DOCX original. A revisão humana segue " +
        "pendente (humanReviewStatus: pending).",
      rules: LINK_RELOCATION_RULES,
    },
    normativeAdaptationDisclosure: {
      statement:
        "A tabela de adaptações normativas (adaptationTable) tem cobertura PARCIAL das instruções " +
        "de apresentação física. As regras listadas em pendingPhysicalPresentationRules, do grupo " +
        "[1.5.x]/[1.6.x] das regras comuns, ainda exigem página A4, fonte, corpo, margens, recuos, " +
        "centralização, cabeçalho, rodapé ou numeração de páginas. A revisão humana deve autorizar e " +
        "completar essas adaptações antes da remoção dos DOCX originais; este manifesto não registra " +
        "nenhuma aprovação (humanReviewStatus: pending).",
      scope: "anexo_III_regras_comuns.md — grupos [1.5.x] e [1.6.x] das regras comuns do Anexo III",
      detection: "regras cujo texto convertido ainda contém marcadores de apresentação física (PHYSICAL_PRESENTATION_RULE_RE)",
      pendingPhysicalPresentationRules,
      coveredByLiteralTable: ["[1.3.6]", "[1.5.12]", "[2.9.1]", "Anexo I — item 3. Formatação"],
    },
    review: {
      requiredCoverage: [
        "01_decreto_programa_escritores_do_futuro",
        "02_anexo_I_rascunho_da_ideia",
        "03_anexo_II_procedimentos_e_exigencias_legais",
        "anexo_III_regras_comuns",
        "amostra de cada forma de caderno agrupado",
        "tabela de adaptações normativas",
      ],
      log: [],
    },
    adaptationTable: ADAPTATION_TABLE,
    documents,
  };
  writeFileSync(manifestPath, JSON.stringify(manifest, null, 2) + "\n", "utf8");

  return {
    documents: documents.length,
    unauthorizedDifferences: 0,
    markdownDir,
    assetsDir,
    manifestPath,
  };
}

function main() {
  const scriptsDir = dirname(fileURLToPath(import.meta.url));
  const rootDir = resolve(scriptsDir, "..", "..");
  const canonicalDir = join(rootDir, "escritores-do-futuro");
  const sourceDir = join(canonicalDir, "migracao", "docx-original");
  const migracaoDir = join(canonicalDir, "migracao");
  const summary = runMigration({
    sourceDir,
    markdownDir: join(migracaoDir, "markdown"),
    assetsDir: join(migracaoDir, "assets"),
    manifestPath: join(migracaoDir, "document-manifest.json"),
    qrDir: canonicalDir,
  });
  console.log(
    `Migração concluída: ${summary.documents} documentos, 0 divergências não autorizadas.`,
  );
  console.log(`Markdowns: ${summary.markdownDir}`);
  console.log(`Assets:    ${summary.assetsDir}`);
  console.log(`Manifesto: ${summary.manifestPath}`);
  console.log(`Decreto preserva My Maps/QR originais: ${DECRETO_FILENAME}`);
}

const invokedDirectly =
  typeof process.argv[1] === "string" &&
  resolve(process.argv[1]) === fileURLToPath(import.meta.url);

if (invokedDirectly) {
  main();
}
