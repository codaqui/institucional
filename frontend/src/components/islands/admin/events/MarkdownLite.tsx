// Port de `src/components/MarkdownLite` (Docusaurus) — renderer markdown
// próprio, SEM dependências, com sanitização fail-safe: qualquer sintaxe fora
// do subconjunto é renderizada como texto literal.
import type { JSX, ReactNode } from "react";
import Box from "@mui/material/Box";
import Link from "@mui/material/Link";
import Typography from "@mui/material/Typography";
import {
  parseMarkdownLite,
  type MarkdownLiteBlock,
  type MarkdownLiteInline,
} from "../../../../lib/markdown-lite";

interface MarkdownLiteProps {
  readonly text: string;
}

// A gramática (subconjunto seguro, fail-safe) mora em `lib/markdown-lite`, que
// a página pública do evento também lê: o que o admin pré-visualiza aqui é o
// que o visitante vê.

function renderInline(nodes: MarkdownLiteInline[], keyPrefix: string): ReactNode[] {
  return nodes.map((node, i) => {
    if (typeof node === "string") return node;
    const key = `${keyPrefix}-${i}`;
    if (node.kind === "link") {
      return (
        <Link key={key} href={node.url} target="_blank" rel="noopener noreferrer" color="primary">
          {node.label}
        </Link>
      );
    }
    if (node.kind === "bold") return <strong key={key}>{node.content}</strong>;
    return <em key={key}>{node.content}</em>;
  });
}

function renderParagraph(lines: MarkdownLiteInline[][], key: string): JSX.Element {
  return (
    <Typography
      key={key}
      variant="body1"
      component="p"
      sx={{ mb: 1.5, "&:last-child": { mb: 0 } }}
    >
      {lines.flatMap((line, i) => [
        ...(i > 0 ? [<br key={`${key}-br-${i}`} />] : []),
        ...renderInline(line, `${key}-l${i}`),
      ])}
    </Typography>
  );
}

function renderBlock(block: MarkdownLiteBlock, index: number): JSX.Element {
  const key = `b${index}`;

  if (block.kind === "list") {
    return (
      <Box
        key={key}
        component="ul"
        sx={{ pl: 3, my: 0, mb: 1.5, "&:last-child": { mb: 0 } }}
      >
        {block.items.map((item, i) => (
          <Box key={`${key}-li-${i}`} component="li" sx={{ mb: 0.5 }}>
            {renderInline(item, `${key}-li-${i}`)}
          </Box>
        ))}
      </Box>
    );
  }

  if (block.kind === "heading" && block.level === 3) {
    return (
      <Typography
        key={key}
        variant="subtitle1"
        component="h3"
        sx={{ mb: 1.5, fontWeight: 700, "&:last-child": { mb: 0 } }}
      >
        {renderInline(block.content, key)}
      </Typography>
    );
  }

  if (block.kind === "heading") {
    return (
      <Typography
        key={key}
        variant="h6"
        component="h2"
        sx={{ mb: 1.5, "&:last-child": { mb: 0 } }}
      >
        {renderInline(block.content, key)}
      </Typography>
    );
  }

  return renderParagraph(block.lines, key);
}

export default function MarkdownLite({
  text,
}: Readonly<MarkdownLiteProps>): JSX.Element {
  return (
    <Box sx={{ color: "text.secondary" }}>
      {parseMarkdownLite(text).map((block, index) => renderBlock(block, index))}
    </Box>
  );
}
