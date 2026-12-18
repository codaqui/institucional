---
version: 1
slug: "frontend-src-pages-escritores-do-futuro-astro"
primary_target: "frontend/src/pages/escritores-do-futuro.astro"
related_targets: []
---

# Escritores do Futuro — superfície

- Escopo: onboarding público `/escritores-do-futuro/` e acesso ao mapa.
- Modo: Operate.
- Público: cidadãos sem conhecimento jurídico ou experiência prévia com o programa.
- Tarefa: conceituar uma ideia, escolher local e instrumentos, revisar e baixar o kit completo para o provedor de LLM escolhido.
- Conteúdo: documentos de `escritores-do-futuro/`; dados reais ou indisponibilidade explícita.
- Restrições: sem login, backend ou IA integrada; acessível, móvel, privado e com formatos abertos.
- Decisão escolhida: Capítulos da proposta, esboço `.impeccable/mocks/decision/capitulos.html`.

## Direction contract

THESIS: Uma trilha de capítulos transforma um formulário jurídico extenso em trabalho cívico compreensível, com a próxima entrega sempre visível.

OWN-WORLD: Ameixa da marca na navegação, verde Codaqui para progresso e ações, superfícies claras, tipografia do sistema e controles nativos. Densidade precisa, sem ornamentação concorrente.

STORY: A pessoa entende que começa por um problema conhecido, vê suas respostas formarem uma proposta e termina com arquivos que pode levar ao provedor de LLM escolhido.

FIRST VIEWPORT: Dentro do PublicLayout da Codaqui, abertura identifica a autoria de Matheus Barros e o apoio da Codaqui. A ferramenta tem cabeçalho de 72 px, coluna lateral de 270 px com capítulos, pergunta atual e ações no centro e coluna de 320 px com o kit. No mobile, progresso condensado, tarefa e kit em uma coluna. A mudança de capítulo atualiza o resumo sem apagar o trabalho.

FORM: Capítulos da proposta, posição 7 na lista ordenada; seed:3f2dafe7bd97096f.

FINISH: unreviewed and undocumented is unfinished; this build ends with the finish review, the verdict, DESIGN.md, and every shipping raster carrying its provenance
