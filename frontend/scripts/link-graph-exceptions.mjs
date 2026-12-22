// Exceções documentadas do gate `link-graph.mjs`.
// Adicione uma entrada apenas com justificativa objetiva de arquitetura/produto.

/** @type {Array<{ pattern: RegExp, reason: string }>} */
export const ORPHAN_EXCEPTIONS = [
  {
    pattern: /^\/membros\/perfil$/,
    reason:
      "Fallback intencional de perfis dinâmicos (spec 2026-11-24): recebe tráfego do redirect client-side do 404 e de ilhas.",
  },
  {
    pattern: /^\/clube$/,
    reason:
      "Acessível via ilhas client-side (menu autenticado NavbarAuth 'Meu Clube', painel do membro e sorteios); não possui link estático no HTML.",
  },
];

/** @type {Array<{ pattern: RegExp, reason: string }>} */
export const BROKEN_EXCEPTIONS = [];
