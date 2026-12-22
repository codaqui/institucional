<!-- AGENT-INDEX
purpose: Registrar os follow-ups aprovados da auditoria de links e descoberta realizada em 2026-11-24.
audience: Mantenedores, presidência e AI agents planejando a próxima versão após 1.13.0.
status: Concluído na 1.18.0 (#678): entradas de descoberta criadas, /design-system mantido público (Caminho A), gate link-graph ativo, destinos externos reverificados, debounce determinístico e /universitario estável.
sections:
  - Contexto e evidências
  - Links externos quebrados
  - Páginas públicas órfãs
  - Robustez e verificações pendentes
  - Critérios de aceite
  - Itens descartados
related-docs:
  - README.md — índice de planos ativos.
  - ../../CHANGELOG.md — release 1.14.0 e classificação das versões.
agent-protocol:
  - Revalidar status e URLs antes de concluir os itens restantes; não reabrir correções já verificadas.
  - Preservar slugs publicados e conteúdo canônico; corrigir links em blog/ e trilhas/, nunca nas cópias geradas.
-->

# Follow-up de links, descoberta e robustez

## Contexto e evidências

A auditoria de 2026-11-24 percorreu 705 páginas geradas e 38.742 ocorrências de links entre portal e tenants, além de 736 destinos externos únicos. Não foram encontrados links internos quebrados nem redirects sem destino. Foram confirmados três links externos quebrados e nove páginas públicas órfãs no portal, com três equivalentes no tenant da T.I. Social.

## Links externos quebrados

1. **Resolvido na 1.14.0:** a linha de CTA para `https://devpr.org/media-kit` foi removida de `blog/2023-01-05-codaqui-na-conferencia-do-devpr-2023.md:35`.
2. **Resolvido na 1.14.0:** os links de `certificado-python` e `certificado-javascript` foram substituídos pela indicação de desenvolvimento no sistema interno em `blog/2022-10-14-hello-world.md`. O repositório Python permanece privado e não recebe link público.
3. **Resolvido na 1.14.0:** `trilhas/github/page-8.md` passou a usar `https://github.com/classroom-resources/github-starter-course`, confirmado ativo.

## Páginas públicas órfãs

Todas estão no sitemap e respondem, mas não recebem referências no HTML gerado. Definir e testar entradas nas jornadas correspondentes:

- **Resolvido na 1.14.0:** `/universitario` entra como Programa na base `/projetos`, com a migration 055 e o sync de projetos.
- **Resolvido na 1.18.0:** `/termos-de-compra` e `/sobre/pais-responsaveis` ligados no grupo “Conteúdo e contato” do rodapé (`FOOTER_NAVIGATION`).
- **Resolvido na 1.18.0:** `/blog/authors` e `/blog/category` ligados na nav “Índices do blog” das listagens do blog do portal (`/blog` e `/blog/page/[page]`).
- **Resolvido na 1.18.0:** `/comunidades/tisocial/blog/archive`, `/authors` e `/tags` ligados via `indexLinks` em `CommunityBlogListPage`, cobrindo portal e tenant da T.I. Social.
- **Resolvido na 1.18.0 (Caminho A):** decisão de produto aprovada para manter `/design-system` público e indexado, com entrada no grupo “Conteúdo e contato” do rodapé.

`/membros/perfil` não entra no trabalho: é fallback intencional para perfis dinâmicos.

## Robustez e verificações pendentes

- **Resolvido na 1.18.0:** auditoria reexecutada nos 4 builds via `frontend/scripts/external-links.mjs` (concorrência máx. 2 por host, decode de `&amp;`). Os 3 destinos corrigidos na 1.14.0 não reapareceram; `https://www.codaqui.dev/conduta/` (404) foi corrigido para `/sobre/conduta` em `blog/2022-10-14-hello-world.md` (8 ocorrências); inconclusivos (LinkedIn 999/429, WAF 403, exemplos e 4 DNS/timeout persistentes) foram classificados sem remoção automática.
- **Resolvido na 1.18.0:** `/universitario` monitorado em produção (`20/20 HTTP 200`, 68 ms–409 ms); nenhuma alteração de código necessária.
- **Resolvido na 1.18.0:** `ProjectMentorFields > debounces member search by 300 ms` reescrito com fake timers ponta a ponta (`20/20` no loop de estresse), mantendo o componente intacto.
- **Resolvido na 1.18.0:** gate `frontend/scripts/link-graph.mjs` (com `link-graph-exceptions.mjs`) ativo no `make astro-verify`, `make astro-verify-tenants`, `pr-check.yml` e `deploy-astro.yml`, cobrindo precedência de rotas estáticas, `[...handle].astro`, regras splat em `_redirects`, `noindex` e exceções documentadas (`/membros/perfil` e `/clube`).

## Critérios de aceite

- Os três destinos confirmados como quebrados deixam de aparecer na auditoria ou respondem sem 404/410.
- Toda página pública listada recebe ao menos uma entrada interna coerente, ou tem sua intenção de acesso direto/noindex documentada e testada.
- As três rotas da T.I. Social ficam descobríveis tanto no portal quanto no domínio próprio.
- A auditoria repete 200 nos links internos e não apresenta redirects sem destino.
- O teste de debounce permanece determinístico sob CPU lenta e toda a suíte de frontend e os gates multi-tenant passam.

## Itens descartados

- Não corrigir o suposto rodapé compartilhado dos tenants apontado na revisão da 1.12.1: a inspeção dos builds confirmou rodapés próprios e nenhum link interno quebrado. A observação anterior era um falso positivo.
