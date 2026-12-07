/**
 * Parser do subconjunto seguro de markdown do site, sem dependências:
 * parágrafos, quebras de linha, **negrito**, *itálico* / _itálico_,
 * [links](http|https), listas "- " e títulos ## / ###. Qualquer outra sintaxe
 * fica como texto literal (fail-safe).
 *
 * Dois consumidores leem a mesma estrutura, para a pré-visualização do admin e
 * a página pública nunca divergirem: a ilha `MarkdownLite` (React/MUI) e
 * `markdownLiteToHtml` (HTML estático das páginas Astro).
 */

// O parsing inline é uma varredura por delimitadores (indexOf/slice) em vez de
// uma regex com alternância de quantificadores (Sonar S8786 — sem regex no hot
// path). Mantém a semântica do regex original: posição mais à esquerda e, nela,
// prioridade `**` > `*` > `_` > `[texto](url)`; conteúdos não podem conter o
// próprio delimitador e o URL corta no primeiro `)` sem whitespace.
const SAFE_URL_RE = /^https?:\/\/\S+$/i;

export type MarkdownLiteInline =
  | string
  | { kind: "bold" | "em"; content: string }
  | { kind: "link"; label: string; url: string };

export type MarkdownLiteBlock =
  | { kind: "paragraph"; lines: MarkdownLiteInline[][] }
  | { kind: "list"; items: MarkdownLiteInline[][] }
  | { kind: "heading"; level: 2 | 3; content: MarkdownLiteInline[] };

type InlineToken = Exclude<MarkdownLiteInline, string> & { end: number };

/** `*itálico*` / `_itálico_`: fecha no próximo marcador; conteúdo precisa
 * ter 1+ caracteres (`[^*]+`/`[^_]+` do regex original). */
function parseEm(line: string, i: number, marker: "*" | "_"): InlineToken | null {
  const close = line.indexOf(marker, i + 1);
  if (close === -1 || close === i + 1) return null;
  return { kind: "em", content: line.slice(i + 1, close), end: close + 1 };
}

/** `**negrito**`: fecha no primeiro `**`; um `*` solto antes dele impede o
 * match (`[^*]+` não cruza o delimitador), como no regex original. */
function parseBold(line: string, i: number): InlineToken | null {
  const close = line.indexOf("*", i + 2);
  if (close === -1 || close === i + 2 || line[close + 1] !== "*") return null;
  return { kind: "bold", content: line.slice(i + 2, close), end: close + 2 };
}

/** `[texto](url)`: rótulo 1+, URL 1+ sem whitespace, corta no primeiro `)`. */
function parseLink(line: string, i: number): InlineToken | null {
  const bracketClose = line.indexOf("]", i + 1);
  if (bracketClose === -1 || bracketClose === i + 1) return null; // rótulo 1+
  if (line[bracketClose + 1] !== "(") return null;
  const parenClose = line.indexOf(")", bracketClose + 2);
  if (parenClose === -1 || parenClose === bracketClose + 2) return null; // URL 1+
  const url = line.slice(bracketClose + 2, parenClose);
  if (/\s/.test(url)) return null; // classe [^)\s] do regex original
  return {
    kind: "link",
    label: line.slice(i + 1, bracketClose),
    url,
    end: parenClose + 1,
  };
}

/** Tenta casar um token inline em `line[i]`; retorna null se não houver match. */
function parseInlineAt(line: string, i: number): InlineToken | null {
  const ch = line[i];
  if (ch === "*") {
    return line[i + 1] === "*" ? parseBold(line, i) : parseEm(line, i, "*");
  }
  if (ch === "_") return parseEm(line, i, "_");
  if (ch === "[") return parseLink(line, i);
  return null;
}

function parseInline(line: string): MarkdownLiteInline[] {
  const nodes: MarkdownLiteInline[] = [];
  let textStart = 0;
  let i = 0;

  while (i < line.length) {
    const token = parseInlineAt(line, i);
    if (token === null) {
      i += 1;
      continue;
    }
    if (token.kind === "link" && !SAFE_URL_RE.test(token.url)) {
      // URL fora do subconjunto seguro: a sintaxe inteira vira texto literal.
      i = token.end;
      continue;
    }
    if (i > textStart) {
      nodes.push(line.slice(textStart, i));
    }
    const { end, ...node } = token;
    nodes.push(node);
    i = end;
    textStart = i;
  }

  if (textStart < line.length) {
    nodes.push(line.slice(textStart));
  }
  return nodes;
}

function parseBlock(block: string): MarkdownLiteBlock {
  const lines = block.split("\n");

  if (lines.every((line) => line.startsWith("- "))) {
    return { kind: "list", items: lines.map((line) => parseInline(line.slice(2))) };
  }
  if (lines.length === 1 && block.startsWith("### ")) {
    return { kind: "heading", level: 3, content: parseInline(block.slice(4)) };
  }
  if (lines.length === 1 && block.startsWith("## ")) {
    return { kind: "heading", level: 2, content: parseInline(block.slice(3)) };
  }
  return { kind: "paragraph", lines: lines.map(parseInline) };
}

export function parseMarkdownLite(text: string): MarkdownLiteBlock[] {
  return text
    .split(/\n{2,}/)
    .filter((block) => block.trim().length > 0)
    .map(parseBlock);
}

const HTML_ESCAPES: Record<string, string> = {
  "&": "&amp;",
  "<": "&lt;",
  ">": "&gt;",
  '"': "&quot;",
  "'": "&#39;",
};

function escapeHtml(value: string): string {
  return value.replace(/[&<>"']/g, (char) => HTML_ESCAPES[char]);
}

function inlineToHtml(nodes: MarkdownLiteInline[]): string {
  return nodes
    .map((node) => {
      if (typeof node === "string") return escapeHtml(node);
      if (node.kind === "link") {
        return `<a href="${escapeHtml(node.url)}" target="_blank" rel="noopener noreferrer">${escapeHtml(node.label)}</a>`;
      }
      const tag = node.kind === "bold" ? "strong" : "em";
      return `<${tag}>${escapeHtml(node.content)}</${tag}>`;
    })
    .join("");
}

/**
 * HTML estático do subconjunto, para `set:html` em página Astro. Todo texto
 * que veio da descrição passa por `escapeHtml`; as únicas tags que saem daqui
 * são as escritas nesta função.
 *
 * Os títulos descem um nível (## vira h3): o HTML entra abaixo do h2 da seção
 * que o hospeda.
 */
export function markdownLiteToHtml(text: string): string {
  return parseMarkdownLite(text)
    .map((block) => {
      if (block.kind === "list") {
        const items = block.items.map((item) => `<li>${inlineToHtml(item)}</li>`);
        return `<ul>${items.join("")}</ul>`;
      }
      if (block.kind === "heading") {
        const tag = `h${block.level + 1}`;
        return `<${tag}>${inlineToHtml(block.content)}</${tag}>`;
      }
      return `<p>${block.lines.map(inlineToHtml).join("<br>")}</p>`;
    })
    .join("\n");
}
