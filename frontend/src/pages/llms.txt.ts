import type { APIRoute } from "astro";

export const GET: APIRoute = () => {
  const lines = [
    "# Associação Codaqui",
    "",
    "> A Associação Codaqui reúne comunidades de tecnologia com estrutura institucional, atividades abertas, trilhas de aprendizado e prestação de contas pública.",
    "",
    "## Páginas principais",
    "",
    "- [Início](https://codaqui.dev/): Visão geral da Associação e das comunidades do ecossistema.",
    "- [Sobre a Associação](https://codaqui.dev/sobre/ong): Estrutura institucional e como integrar uma comunidade.",
    "- [Comunidades](https://codaqui.dev/comunidades): Ecossistema de comunidades integradas e parceiras.",
    "- [Trilhas de Estudo](https://codaqui.dev/trilhas): Conteúdos abertos de tecnologia para estudo autônomo.",
    "- [Trilha de Python](https://codaqui.dev/trilhas/python): Introdução e prática guiada em lógica e programação Python.",
    "- [Eventos](https://codaqui.dev/eventos): Encontros, meetups, oficinas e atividades abertas.",
    "- [Blog](https://codaqui.dev/blog): Notícias, cursos e prestações de contas da comunidade.",
    "- [Assembleias](https://codaqui.dev/assembleias): Pautas, discussões públicas e atas oficiais.",
    "- [Apoiar a Codaqui](https://codaqui.dev/participe/apoiar): Formas de apoio direto à Associação e comunidades parceiras.",
    "",
  ];

  return new Response(lines.join("\n"), {
    headers: { "Content-Type": "text/plain; charset=utf-8" },
  });
};
