import { describe, expect, it } from "vitest";
import { markdownLiteToHtml, parseMarkdownLite } from "./markdown-lite";

/** Descrição publicada do evento `meetup-devpr-gpuava-25-11-26` (#687). */
const GPUAVA_DESCRIPTION =
  "🚀 **Meetup DevParaná Guarapuava!**\n\nNesta edição, vamos explorar a criatividade da inteligência artificial na produção audiovisual e como as limitações dos games impulsionaram soluções que transformaram o desenvolvimento de software.\n\n🤖 *Futuro da Produção Audiovisual com IA*— Marcell Freitas\n\n🎮 *O jogo por trás do jogo* — Leonardo Tosin\n\nDuas palestras, muito conteúdo, coffee break e aquele espaço para trocar ideias e compartilhar experiências com a comunidade.\n\n📅 *Quarta-feira, 25/11/2026, às 19h*\n\n📍 **SECIT – Secretaria de Ciência, Inovação e Tecnologia**\nR. Sen. Nereu Ramos, 1909 – Dos Estados, Guarapuava – PR.\n\n🎟️ *Evento gratuito e aberto ao público!*\n\nVem participar do Meetup DevParaná em Guarapuava! 🚀";

/** Trecho da descrição publicada do evento `esquenta-devpr-conf-2026`, que também usa link. */
const ESQUENTA_DESCRIPTION =
  "Seja oficialmente bem vindo ao **Esquenta DevPR Conf 2026**!\n\nEstamos felizes de anunciar uma agenda incrível para troca de experiências e preparar para o que teremos logo  no [DevPRConf 2026](https://codaqui.dev/eventos/doity/devpr/devpr-conf-26).\n\nApós isso teremos uma Mesa Redonda para um bate-papo sobre *Mulheres na Tecnologia*.";

const LINK_ATTRS = 'target="_blank" rel="noopener noreferrer"';

/** Texto que o visitante lê, separando tags caractere a caractere. */
const visibleText = (html: string) => {
  let text = "";
  let inTag = false;
  for (const char of html) {
    if (char === "<") inTag = true;
    else if (char === ">") inTag = false;
    else if (!inTag) text += char;
  }
  return text;
};

describe("markdownLiteToHtml", () => {
  it("renderiza o negrito e o itálico do evento meetup-devpr-gpuava-25-11-26", () => {
    const html = markdownLiteToHtml(GPUAVA_DESCRIPTION);

    expect(html).toContain("<p>🚀 <strong>Meetup DevParaná Guarapuava!</strong></p>");
    expect(html).toContain("<em>Futuro da Produção Audiovisual com IA</em>— Marcell Freitas");
    expect(html).toContain("<em>O jogo por trás do jogo</em> — Leonardo Tosin");
    expect(visibleText(html)).not.toContain("*");
  });

  it("preserva os parágrafos e a quebra de linha dentro de um parágrafo", () => {
    const html = markdownLiteToHtml(GPUAVA_DESCRIPTION);

    expect(html.match(/<p>/g)).toHaveLength(9);
    expect(html).toContain(
      "<strong>SECIT – Secretaria de Ciência, Inovação e Tecnologia</strong><br>R. Sen. Nereu Ramos, 1909",
    );
  });

  it("renderiza outra descrição com Markdown válido, com link", () => {
    const html = markdownLiteToHtml(ESQUENTA_DESCRIPTION);

    expect(html).toContain("<strong>Esquenta DevPR Conf 2026</strong>!");
    expect(html).toContain(
      `<a href="https://codaqui.dev/eventos/doity/devpr/devpr-conf-26" ${LINK_ATTRS}>DevPRConf 2026</a>`,
    );
    expect(html).toContain("<em>Mulheres na Tecnologia</em>");
    expect(visibleText(html)).not.toMatch(/[*[\]]/);
  });

  it("renderiza listas e põe os títulos abaixo do h2 da seção", () => {
    expect(
      markdownLiteToHtml("## Programação\n\n- 19h: **abertura**\n- 20h: palestra\n\n### Local"),
    ).toBe(
      "<h3>Programação</h3>\n<ul><li>19h: <strong>abertura</strong></li><li>20h: palestra</li></ul>\n<h4>Local</h4>",
    );
  });

  it.each([
    ["script", "<script>alert(1)</script>", "<p>&lt;script&gt;alert(1)&lt;/script&gt;</p>"],
    [
      "imagem com onerror",
      "<img src=x onerror=alert(1)>",
      "<p>&lt;img src=x onerror=alert(1)&gt;</p>",
    ],
    ["tag dentro de negrito", "**<b>x</b>**", "<p><strong>&lt;b&gt;x&lt;/b&gt;</strong></p>"],
    ["tag em item de lista", "- <i>x</i>", "<ul><li>&lt;i&gt;x&lt;/i&gt;</li></ul>"],
    ["tag em título", "## <i>x</i>", "<h3>&lt;i&gt;x&lt;/i&gt;</h3>"],
    [
      "tag no rótulo do link",
      "[<img src=x>](https://exemplo.example)",
      `<p><a href="https://exemplo.example" ${LINK_ATTRS}>&lt;img src=x&gt;</a></p>`,
    ],
    [
      "aspas na URL do link",
      '[site](https://exemplo.example/"onmouseover="alert(1))',
      `<p><a href="https://exemplo.example/&quot;onmouseover=&quot;alert(1" ${LINK_ATTRS}>site</a>)</p>`,
    ],
    ["link javascript:", "[clique](javascript:alert(1))", "<p>[clique](javascript:alert(1))</p>"],
    ["link JaVaScRiPt:", "[clique](JaVaScRiPt:alert(1))", "<p>[clique](JaVaScRiPt:alert(1))</p>"],
    ["link data:", "[clique](data:text/html,x)", "<p>[clique](data:text/html,x)</p>"],
    [
      "e comercial e aspas no texto",
      'vagas < 30 & "idade" > 16',
      "<p>vagas &lt; 30 &amp; &quot;idade&quot; &gt; 16</p>",
    ],
  ])("não deixa passar HTML perigoso: %s", (_caso, markdown, expected) => {
    expect(markdownLiteToHtml(markdown)).toBe(expected);
  });

  it("devolve vazio quando a descrição só tem espaços", () => {
    expect(markdownLiteToHtml(" \n\n  ")).toBe("");
  });
});

describe("parseMarkdownLite", () => {
  it("devolve a mesma estrutura que a pré-visualização do admin usa", () => {
    expect(parseMarkdownLite("## Título\n\ntexto _em itálico_\noutra linha\n\n- item")).toEqual([
      { kind: "heading", level: 2, content: ["Título"] },
      {
        kind: "paragraph",
        lines: [["texto ", { kind: "em", content: "em itálico" }], ["outra linha"]],
      },
      { kind: "list", items: [["item"]] },
    ]);
  });
});
