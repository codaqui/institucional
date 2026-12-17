<!-- AGENT-INDEX
purpose: Desenho e futuro plano da solicitação de mentoria com login incentivado, alternativa para convidados e acompanhamento pelo participante.
audience: Mantenedores, implementers, revisores de produto, privacidade e UX.
status: Implementação concluída na branch feat/711-mentorship-account-journey em 2026-12-17; E2E PostgreSQL e gates aprovados; revisão final e homologação pendentes; sem nova versão.
sections:
  - Cabeçalho de execução
  - Intenção
  - Evidências do fluxo atual
  - Objetivos e limites
  - Abordagens
  - Desenho da experiência
  - Contratos e autorização
  - Proteção do fluxo de convidado
  - Privacidade e segurança
  - Erros e estados
  - Verificação e rollout
  - Decisões do implementer
  - Mapa de arquivos
  - Tasks de implementação
related-docs:
  - ../../adrs/009-mentorship.md — ciclo de vida, autorização, convidados e retenção atuais.
  - ../../../frontend/src/components/islands/mentorship/MentorDirectoryIsland.tsx — solicitação pública atual.
  - ../../../frontend/src/components/islands/mentorship/MenteeSessionIsland.tsx — acompanhamento por token.
  - ../../../backend/src/members/members.service.ts — vínculo posterior por e-mails verificados.
agent-protocol:
  - Executar somente após revisão humana do plano e em branch própria; os checkboxes não autorizam deploy.
  - Não atribuir número de versão neste documento; a release será decidida quando o trabalho for integrado.
  - Preservar o fluxo por token e nunca vincular sessões por e-mail apenas informado ou não verificado.
-->

# Mentoria — solicitação com conta e continuidade do participante Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Permitir solicitar mentoria com a conta GitHub ou como convidado e oferecer ao participante autenticado acompanhamento, cancelamento e avaliação em `/membro/mentoria`.

**Architecture:** Reutilizar a reserva opcionalmente autenticada, o OAuth com `returnTo`, o token de convidado, o vínculo por e-mail verificado e as transições atuais. Acrescentar Turnstile somente para convidados, capacidade explícita de mentor do programa e rotas JWT escopadas por `menteeMemberId`, sem migration ou nova infraestrutura.

**Tech Stack:** NestJS 11, TypeORM, PostgreSQL, class-validator, Cloudflare Turnstile, Astro 7, React 19, MUI v9, Vitest/Jest e Supertest.

**Spec:** Este documento; o desenho aprovado e suas evidências precedem as tasks e fazem parte do contrato de implementação.

## Global Constraints

- Node 24+, sem nova dependência, migration, backfill, provedor de autenticação ou fila SMTP.
- Não atribuir número de versão neste trabalho; versionamento e changelog pertencem à release decidida na integração.
- Preservar `POST /mentorship/sessions` para membro e convidado e todas as rotas por token; nunca vincular por e-mail não verificado.
- Usar `resolveApiUrl(import.meta.env.SITE)`, `useAuth`/`authFetch`, `TurnstileField`, `PaginationControls` e o envelope paginado do backend.
- MUI v9 com `slotProps`/`sx`, Grid com `size`, tokens/tema existentes e zero hex solto.
- Rotas `/membro/mentoria` e `/mentoria/sessao` permanecem `noindex` e fora do sitemap; `/mentorship/` já está na allow-list do proxy e não precisa de prefixo novo.
- Nome, e-mail, temas, consentimento e tokens não entram em URLs novas, snapshots, logs ou analytics.
- Persistir antes de notificar; falha de e-mail não reverte a sessão. Mentor/admin e participante continuam com autorizações disjuntas.
- A issue #708 é relacionada, não bloqueadora; revalidar arquivos compartilhados e a jornada se a ordem de integração mudar.

## Review Focus

- **Role genérica de mentor:** um mentor somente de projeto de extensão deve receber `canMentor=false` e nunca disparar as rotas do painel de mentoria; teste na Task 2 e composição na Task 6.
- **Retorno OAuth com horário:** colons percent-encoded devem atravessar o callback atual, enquanto slot ocupado ou query adulterada deve obrigar nova escolha sem enviar a seleção diretamente à reserva; testes na Task 5.
- **Propriedade por UUID:** conta autenticada com ID de sessão alheia ou inexistente recebe 404 e nenhum dado/mutação; testes nas Tasks 3, 4 e 7.
- **Convidado sem desafio válido:** requisição sem usuário e sem Turnstile válido não reserva nem envia e-mail; membro autenticado não recebe esse bloqueio; testes nas Tasks 1 e 7.
- **Calendário sem token:** o detalhe autenticado usa `/membro/mentoria?session=<id>`, oferece retorno ao login quando deslogado e não vaza token; testes na Task 6.

---

## Intenção

A pessoa que escolheu um mentor e um horário deve ser incentivada a entrar com sua conta GitHub para preencher a solicitação e acompanhar suas mentorias na área do membro. Quem não tiver ou não quiser usar uma conta poderá continuar como convidado, com consentimento, verificação antiabuso e o link de acompanhamento por token já existente.

A entrega busca aumentar a continuidade e reduzir a digitação sem transformar a conta em requisito de acesso ao programa. Não é uma nova versão planejada: o escopo poderá ser antecipado em branch e PR próprios, com a versão definida somente na integração.

A issue aberta [#708](https://github.com/codaqui/institucional/issues/708) trata do aceite pelo mentor e do link da videochamada. Este desenho não a duplica nem depende funcionalmente dela; como ambos tocam `sessions.service.ts` e componentes de mentoria, a execução deve revalidar conflitos e a jornada completa caso uma seja integrada antes da outra.

## Evidências do fluxo atual

- `POST /mentorship/sessions` já usa `OptionalJwtAuthGuard`; `AvailabilityService.reserveSlot` já grava `menteeMemberId=actor.sub` quando há login e exige `guestConsentAt` quando não há (`backend/src/mentorship/mentorship.controller.ts:109-113`, `backend/src/mentorship/availability.service.ts:125-185`). Portanto, a reserva autenticada existe no backend.
- A página pública não oferece um CTA de login no agendamento. Mesmo autenticada, a pessoa digita nome e e-mail; o frontend apenas omite o consentimento quando reconhece a sessão (`frontend/src/components/islands/mentorship/MentorDirectoryIsland.tsx:34-53,230-290`).
- O sucesso entrega somente o link `/mentoria/sessao/<token>` no estado React. Recarregar a página remove esse atalho; a notificação por e-mail é tentada após persistir, mas sua falha não desfaz a reserva (`MentorDirectoryIsland.tsx:187-193`, `availability.service.ts:193-232`).
- `/membro/mentoria` carrega somente `MentorDashboardIsland`, que consulta rotas exclusivas de mentor ativo. Não existe listagem das sessões em que o membro é participante (`frontend/src/pages/membro/mentoria.astro`, `MentorDashboardIsland.tsx:191-220`).
- Consulta, cancelamento e avaliação do participante dependem do token. As rotas atuais não têm uma alternativa autenticada por ID e escopo de participante (`backend/src/mentorship/mentorship.controller.ts:147-195`).
- O login OAuth já persiste um destino em `sessionStorage`, valida o path no callback e possui allow-list de origens no backend. Não é necessário criar outro mecanismo de autenticação ou retorno (`frontend/src/lib/auth-client.ts:31-50`, `frontend/src/components/islands/AuthCallback.tsx:11-29`).
- A cada login, `MembersService.safeLinkMentorshipSessions` já vincula sessões ainda sem membro usando somente `secondaryEmails` verificados pelo GitHub. E-mail de exibição não autoriza vínculo (`backend/src/members/members.service.ts:98-150`).
- O projeto já possui `TurnstileGuard`, `TurnstileField` e rate limit global de 30 requisições por IP/minuto. A reserva pública de mentoria ainda não usa Turnstile (`backend/src/common/turnstile/`, `frontend/src/components/islands/ui/TurnstileField.tsx`, `backend/src/app.module.ts:60-64,99`).
- Nome, e-mail, temas, links e tokens não entram no snapshot público. Convidados sem membro vinculado têm nome/e-mail anonimizados após 365 dias (`docs/adrs/009-mentorship.md:91-99,129-133`).

## Objetivos e limites

### Objetivos

1. Incentivar o login no momento de conversão, depois que mentor e horário foram escolhidos, sem apagar essa seleção no retorno do OAuth.
2. Preencher nome e e-mail da conta como valores iniciais editáveis e associar a reserva ao membro autenticado.
3. Manter uma alternativa explícita “Continuar sem conta”, com o mesmo acesso aos horários e ao acompanhamento por token.
4. Dar ao participante autenticado uma área com próximas mentorias e histórico, detalhes, link da sessão quando autorizado, cancelamento e avaliação.
5. Reutilizar o vínculo posterior por e-mail verificado para que uma solicitação de convidado apareça na conta após um login elegível.
6. Reduzir abuso e spam no endpoint público sem adicionar atrito de CAPTCHA à conta já autenticada.
7. Tornar sucesso, conflito de horário, retorno do login, vazio e falhas de rede compreensíveis e acessíveis.

### Não objetivos

- Redesenhar a identidade visual da página ou criar um novo design system.
- Alterar disponibilidade, aprovação de mentores, horas, insights públicos ou regras de conclusão/no-show.
- Criar reagendamento direto; remarcação continua sendo cancelamento e nova solicitação.
- Implementar login por senha, outro provedor OAuth, Magic Link, Google Meet ou sincronização de calendário.
- Alterar o aceite do mentor e o link posterior da videochamada, cobertos pela #708.
- Criar migration, nova fila de e-mails ou nova dependência.
- Definir número de versão, data de release ou deploy neste documento.

### Anti-objetivos / condições de falha

- Esconder a opção de convidado ou impedir a solicitação de quem recusou o login.
- Vincular uma sessão a uma conta por igualdade com um e-mail apenas digitado ou não verificado.
- Colocar nome, e-mail, temas, consentimento ou token na URL de retorno, analytics, logs ou snapshot.
- Permitir que um membro consulte ou altere a sessão de outro por conhecer seu UUID.
- Exigir Turnstile de usuários autenticados ou contornar a validação quando a rota for pública em produção.
- Fazer o frontend confiar no papel exibido sem manter os guards e verificações de propriedade no backend.

## Abordagens

### 1. Jornada completa — escolhida

Login incentivado após a escolha do horário, preenchimento inicial pela conta, nova área do participante e ações autenticadas. O convidado preserva token, cancelamento e avaliação. É a única alternativa que resolve tanto a solicitação quanto a continuidade, aproveitando o vínculo por e-mail verificado já existente. Tem maior escopo de backend/frontend, mas evita entregar login sem benefício durável.

### 2. Somente facilitar a solicitação

Adicionaria CTA de login, retorno com o horário e prefill, mantendo todo acompanhamento por token. Seria menor, mas deixaria o membro sem lista de sessões e sem ações pela conta; não foi a escolha feita para esta entrega.

### 3. Login obrigatório

Simplificaria identidade e reduziria parte do fluxo público, mas contradiz o requisito de permitir convidados e excluiria quem não quer ou não pode usar GitHub. Rejeitada.

## Desenho da experiência

### Seleção e incentivo ao login

A página pública conserva a vitrine e os mentores. Depois que um visitante escolhe um horário, apresenta uma etapa curta, em painel na própria página ou Dialog MUI acessível:

```text
Solicitar mentoria com Ana
16/11/2026, 19:00 · America/Sao_Paulo

Entre com o GitHub para preencher seus dados e acompanhar esta e outras mentorias na sua conta.

[ Entrar com GitHub e continuar ]
[ Continuar sem conta ]
```

- Entrar é a ação primária; continuar sem conta é uma ação secundária visível, com texto claro.
- Quem já estiver autenticado não vê essa etapa. A ilha espera `useAuth().ready` antes de decidir qual variante apresentar.
- O retorno usa `login({ returnTo })` e o callback existentes. A URL relativa contém apenas `mentor` (UUID público), `slot` e `duration`, serializados com `URLSearchParams`; valores como `:` ficam percent-encoded e compatíveis com a validação atual do callback.
- Ao retornar, o frontend recarrega a disponibilidade e só restaura o slot se o mesmo mentor, `scheduledAt`, duração e fuso ainda estiverem disponíveis. Não confia na query para reservar.
- Nome, e-mail, temas e consentimento não são persistidos para o OAuth. A etapa de login aparece antes desses campos para evitar perda de dados pessoais digitados.
- Após restaurar a seleção ou concluir a reserva, parâmetros transitórios podem ser limpos com `history.replaceState`, mantendo `mentor` quando útil para o deep link já publicado.

### Formulário autenticado

- Nome e e-mail começam preenchidos com `user.name` e `user.email` quando disponíveis e continuam editáveis como dados de contato da sessão.
- Esse prefill é conveniência, não prova de verificação. A associação da nova sessão vem exclusivamente do JWT/`actor.sub`; o e-mail digitado não é usado para vincular outras sessões.
- O formulário mantém `autocomplete="name"` e `autocomplete="email"`, labels visíveis, constraints nativos e validação server-side.
- Não há checkbox de consentimento de convidado nem Turnstile para o membro autenticado, preservando as regras atuais de consentimento.
- Temas continuam obrigatórios. Erros não apagam os dados digitados.

### Formulário de convidado

- A pessoa informa nome, e-mail, temas, consentimento explícito e Turnstile.
- O consentimento explica o contato transacional e aponta para a página de privacidade; não cria opt-in de marketing nem vem pré-marcado.
- O token de acompanhamento continua sendo a credencial de posse do convidado.
- O sucesso mostra “Sessão solicitada”, o link de acompanhamento e uma ação “Copiar link”, com orientação para guardá-lo. A copy informa que a notificação foi solicitada, sem garantir entrega de e-mail.
- Se houver login posterior com e-mail verificado correspondente, a sessão passa a aparecer na área do membro pelo mecanismo já existente. O link por token continua válido.

### Sucesso e conflito

- O membro autenticado recebe atalhos para “Ver minhas mentorias” e para abrir a sessão recém-criada na área autenticada; o link por token pode permanecer como alternativa de recuperação, sem ser incluído em analytics.
- Em 409 por horário ocupado ou indisponível, a interface informa que o horário deixou de estar disponível, limpa somente a seleção do slot e recarrega os horários do mentor. Os demais campos permanecem.
- Falha de e-mail não muda o sucesso da reserva, pois a persistência já ocorreu. O acesso imediato pelo link de acompanhamento não depende da leitura do e-mail.

### Área do participante e do mentor

`/membro/mentoria` passa a ser a página “Minhas mentorias”, noindex e fora do sitemap:

```text
Minhas mentorias

[ Próximas ] [ Histórico ]

Sessão com @ana
16/11/2026, 19:00 · Solicitada
Temas: DevOps, carreira
[ Ver detalhes ]

Painel do mentor                 (somente para role mentor)
[perfil, disponibilidade e sessões atuais]
```

- Toda conta autenticada vê a área de participante, inclusive vazia, com CTA para `/participe/mentoria`.
- “Próximas” e “Histórico” usam dados paginados pelo backend e `PaginationControls`. Próximas contém sessões futuras `requested/confirmed`; histórico contém as demais e sessões passadas, com ordenação explícita.
- O detalhe autenticado usa `?session=<UUID>` na própria página, sem token. Reutiliza formatação de data, status, calendário e apresentação do acompanhamento atual sempre que possível.
- O Google Calendar do detalhe autenticado recebe `sessionUrl=/membro/mentoria?session=<UUID>`, não a URL por token. Se a pessoa abrir esse link sem sessão válida, a página oferece login com `returnTo` para o mesmo detalhe; somente a conta vinculada poderá ler os dados após autenticar.
- Cancelamento aparece apenas em `requested/confirmed`; avaliação apenas em `completed`. O backend continua validando estado e horário.
- O link da videochamada e o Google Calendar aparecem somente quando a sessão estiver `confirmed`, mantendo a semântica vigente e compatibilizando-se com a #708 se ela for integrada antes.
- Um wrapper de página consulta a capacidade específica de mentoria e carrega o painel do mentor somente quando `canMentor=true`. A role genérica `mentor` não basta, pois também pode derivar de projetos de extensão. Participantes sem essa capacidade não disparam `GET /mentorship/profile`, `/sessions` de mentor ou `/availability/mine`. Admin sem a capacidade vê sua área de participante e conserva os atalhos administrativos já existentes.
- O wrapper controla autenticação e composição; não se duplica o painel do mentor nem se flexibilizam suas rotas.

## Contratos e autorização

### Reserva existente

Manter `POST /mentorship/sessions` com `OptionalJwtAuthGuard`, adicionando verificação Turnstile somente quando `req.user` estiver ausente. O DTO aceita `turnstileToken` opcional para o fluxo de convidado; o guard exige e valida esse token antes do service em produção.

O service permanece responsável por mentor ativo, slot futuro, regra/fuso, exceções, lock, conflito e persistência antes das notificações. Nenhuma mudança de schema é necessária.

### Capacidade de mentor do programa

Adicionar `GET /mentorship/capabilities` com JWT, retornando somente `{canMentor:boolean}`. O valor é verdadeiro somente para membro ativo com perfil de mentoria ativo e designation `mentor @ program('mentoria')` ativa/vigente, reutilizando a mesma regra de elegibilidade do backend. Um mentor apenas de projeto de extensão recebe `false`, mesmo que sua lista de roles contenha `mentor`.

### Sessões do participante autenticado

Adicionar rotas JWT explícitas, registradas antes de `GET sessions/:token` para evitar captura de `mine` como token:

- `GET /mentorship/sessions/mine?period=upcoming|history&page=1&limit=10`: envelope `{data,total,page,totalPages,limit}` e DTO validado.
- `GET /mentorship/sessions/mine/:id`: detalhe da sessão vinculada ao membro.
- `POST /mentorship/sessions/mine/:id/cancel`: body `{reason}` existente.
- `POST /mentorship/sessions/mine/:id/rating`: body `{rating,feedback?}` existente.

As projeções incluem somente os campos necessários ao participante: `id`, resumo público do mentor, data, duração, fuso, status, temas, `meetLink`, motivo de cancelamento, avaliação e timestamps necessários à apresentação. Não retornam token, IDs internos de atores ou dados do mentor além do resumo já público. A lista pode omitir campos de detalhe até sua abertura.

Toda consulta/mutação filtra por `id` e `menteeMemberId=actor.sub`. Registro inexistente ou pertencente a outro membro retorna 404, sem confirmar propriedade. O e-mail salvo na sessão não autoriza acesso.

Cancelamento e avaliação autenticados compartilham as transições e notificações atuais com os caminhos por token, mas possuem autorização própria de participante. A extração deve preservar lock pós-commit, motivo 3–500, avaliação 1–5 somente após `completed`, tentativas independentes de e-mail e ausência de duplicidade em retry/concorrência. `POST /mentorship/sessions/:id/cancel` continua exclusivo de mentor/admin; as rotas de token continuam públicas e disjuntas.

## Proteção do fluxo de convidado

- Reutilizar `TurnstileField`, `TurnstileService`, allow-list de hostname e validação de ação. A ação proposta é `mentorship_request`, igual no widget e no decorator/guard.
- Um guard específico para convidado executa depois de `OptionalJwtAuthGuard`: com `req.user`, segue sem desafio; sem usuário, delega à verificação existente.
- Em produção, ausência de configuração ou falha da verificação mantém o comportamento fail-closed do Turnstile. Fora de produção, vale o comportamento existente documentado do guard.
- O rate limit global de 30 requisições/IP/minuto permanece. Esta entrega não cria um segundo limitador nem promete impedir todo abuso.
- Erros de Turnstile oferecem nova tentativa e mantêm a alternativa de login; não transformam falha temporária em perda do formulário.

## Privacidade e segurança

- Autorização da conta usa somente `actor.sub` e `menteeMemberId`; o vínculo retroativo usa somente e-mails verificados pelo GitHub, como hoje.
- `returnTo` carrega somente identificador público do mentor e dados do horário. O callback e a allow-list de origem continuam sendo a defesa contra open redirect; não se adiciona validação por prefixo ou substring.
- Nenhum token de sessão, JWT, nome, e-mail ou tema é adicionado a query strings novas, snapshots ou eventos de analytics.
- O detalhe autenticado não devolve o token; o convidado continua usando `/mentoria/sessao/<token>`, noindex e fora do sitemap.
- O novo acesso autenticado passa a fazer parte da descrição viva de privacidade, sem alterar retenção, exportação ou exclusão. `PrivacyExportService` já consulta `menteeMemberId` e deve continuar cobrindo essas sessões.
- Não há migration nem backfill novo: o vínculo de registros elegíveis já ocorre no login atual.

## Erros e estados

A implementação deve cobrir explicitamente:

- autenticação ainda carregando, usuário logado, visitante e sessão expirada;
- retorno OAuth com slot válido, slot ocupado, mentor inexistente e query adulterada;
- lista vazia, carregando, erro com retry e paginação;
- participante tentando abrir UUID próprio, de terceiro ou inexistente;
- mentor do programa, mentor somente de projeto de extensão, admin sem perfil de mentoria e participante sem papel adicional;
- cancelamento/avaliação em estado inválido e repetição da mesma ação;
- Turnstile ausente, recusado ou indisponível somente no caminho de convidado;
- 409 na reserva com recarga dos slots e preservação do formulário;
- falha parcial de notificação sem rollback da sessão;
- deep link de mentor já publicado e navegação por teclado/leitor de tela.

Mensagens dinâmicas de sucesso/erro usam live regions ou foco apropriado. Dialogs, se adotados, mantêm nome acessível, foco inicial, contenção e retorno ao acionador. Controles seguem a ordem visual/DOM e os alvos móveis atendem ao mínimo do design system.

## Verificação e rollout

O plano detalhado usará TDD e incluirá:

- testes de controller/service para reserva com e sem conta, Turnstile condicional, capacidade específica do programa, paginação, propriedade, estados, notificações e concorrência;
- testes do vínculo retroativo existente com e-mail verificado e não verificado;
- testes frontend para o prompt de login, retorno com slot, guest, prefill editável, sucesso/cópia, 409, lista/detalhe e ações;
- E2E PostgreSQL para convidado, membro, convidado que depois entra com e-mail verificado e isolamento entre contas;
- revisão visual desktop/mobile e claro/escuro, teclado, foco, leitor de tela e ausência de PII nas URLs;
- `cd backend && npm run build && npx jest --silent`, `cd frontend && npm run check && npm run test`, `make astro-verify` e o E2E isolado; gates tenant entram somente se código compartilhado de autenticação/proxy for alterado.

Rollout previsto: backend antes do frontend, sem migration. Conferir configuração Turnstile em homologação/produção e os overrides de templates somente se a implementação tocar suas chaves. Revalidar a #708 e executar uma solicitação controlada de cada modalidade antes de declarar a jornada publicada. Nenhuma versão ou deploy é autorizado por este documento.

## Decisões do implementer

O implementer pode escolher painel inline versus Dialog MUI, a extração mínima de componentes entre acompanhamento por token e por conta, e os helpers privados para compartilhar transições, desde que preservem os contratos, a acessibilidade e os limites acima.

A numeração de versão, commits, ordem de merge com a #708 e a data de publicação ficam para o fluxo normal de PR/release; nenhum número é pré-alocado neste plano.

## Critérios de aceite

- [x] Visitante que escolhe um horário vê login com GitHub como ação primária e “Continuar sem conta” como alternativa visível.
- [x] O retorno do OAuth restaura mentor e horário somente após nova consulta de disponibilidade; nome, e-mail, temas e consentimento não entram na URL.
- [x] Membro autenticado tem nome/e-mail preenchidos de forma editável, reserva vinculada pelo JWT e não passa por consentimento de convidado ou Turnstile.
- [x] Convidado informa consentimento e Turnstile válido, recebe o link por token e consegue copiá-lo antes de recarregar a página.
- [x] `/membro/mentoria` apresenta próximas sessões e histórico paginados, vazio, detalhes, cancelamento e avaliação para o participante autenticado.
- [x] Sessão de convidado aparece na conta somente após vínculo por e-mail verificado pelo GitHub; o token continua funcional.
- [x] Acesso ou mutação por ID de outra conta retorna 404 e não altera dados nem dispara notificações.
- [x] Mentor apenas de projeto de extensão não recebe o painel de mentoria nem chamadas às suas rotas exclusivas.
- [x] Calendário autenticado usa o detalhe da conta, sem token, e o fluxo deslogado oferece login com retorno ao detalhe.
- [x] Conflito de horário recarrega a disponibilidade sem apagar os demais campos; erros e sucessos são anunciados e operáveis por teclado.
- [x] Snapshot, logs e analytics continuam sem PII ou tokens; retenção, exportação e notificações atuais permanecem válidas.
- [ ] Não há migration ou número de versão prealocado; testes, gates e homologação controlada são concluídos antes de publicar.

## Mapa de arquivos

- `backend/src/mentorship/guest-turnstile.guard.ts`: executa o Turnstile existente apenas quando a reserva não tem usuário autenticado.
- `backend/src/mentorship/dto/mentorship.dto.ts`: token opcional de Turnstile e query paginada de sessões do participante.
- `backend/src/mentorship/mentorship.controller.ts`: ordem dos guards, capacidade e rotas `sessions/mine` antes do parâmetro `:token`.
- `backend/src/mentorship/mentorship.module.ts`: provider do novo guard e import do módulo Turnstile.
- `backend/src/mentorship/mentorship.service.ts`: capacidade real de mentor do programa, separada da role genérica.
- `backend/src/mentorship/sessions.service.ts`: projeções do participante, paginação e compartilhamento das transições de cancelamento/avaliação.
- `frontend/src/lib/mentorship-request.ts`: serialização e leitura segura da seleção transitória usada no retorno do OAuth.
- `frontend/src/components/islands/mentorship/MentorDirectoryIsland.tsx`: escolha entre conta e convidado, prefill, Turnstile, sucesso e conflito.
- `frontend/src/components/islands/mentorship/MemberMentorshipIsland.tsx`: autenticação, capacidade e composição entre participante e mentor.
- `frontend/src/components/islands/mentorship/MenteeSessionsIsland.tsx`: períodos, paginação, vazio e seleção do detalhe autenticado.
- `frontend/src/components/islands/mentorship/MenteeSessionIsland.tsx`: uma apresentação de detalhe com origem explícita `token` ou `member`, sem duplicar as ações.
- `frontend/src/lib/mentorship.ts`: URL do detalhe autenticado para o calendário.
- `backend/test/mentorship-account.e2e-spec.ts`: jornada PostgreSQL isolada de convidado, membro, vínculo retroativo e isolamento entre contas.
- `docs/adrs/009-mentorship.md` e `docs/modules/privacy/treatments.md`: comportamento vivo após a implementação.

### Task 1: Proteger somente a reserva de convidado com Turnstile

**Files:**
- Create: `backend/src/mentorship/guest-turnstile.guard.ts`, `backend/src/mentorship/guest-turnstile.guard.spec.ts`
- Modify: `backend/src/mentorship/mentorship.module.ts`, `backend/src/mentorship/mentorship.controller.ts`, `backend/src/mentorship/dto/mentorship.dto.ts`
- Test: `backend/src/mentorship/mentorship.controller.spec.ts`

**Interfaces:**
- Consumes: `TurnstileGuard.canActivate(context: ExecutionContext)`, exportado por `TurnstileModule`.
- Produces: `GuestTurnstileGuard implements CanActivate`, com bypass apenas quando `request.user` existe.
- Produces: `ReserveSlotDto.turnstileToken?: string`, máximo 2048 caracteres, e ação Turnstile `mentorship_request`.

- [x] **Step 1: Write failing tests** para: requisição sem `user` delegando uma vez ao `TurnstileGuard`; requisição com `user` retornando `true` sem chamar o serviço; metadata da reserva com `[OptionalJwtAuthGuard, GuestTurnstileGuard]` e ação `mentorship_request`; DTO aceitando token opcional e rejeitando valores não string ou acima de 2048.
- [x] **Step 2: Run RED** com `cd backend && npx jest src/mentorship/guest-turnstile.guard.spec.ts src/mentorship/mentorship.controller.spec.ts --runInBand`; deve falhar porque o guard, a ação e o campo ainda não existem.
- [x] **Step 3: Implement** `GuestTurnstileGuard` injetando o guard existente, registrar provider/import no módulo, compor `@UseGuards(OptionalJwtAuthGuard, GuestTurnstileGuard)` na reserva e adicionar `@TurnstileAction('mentorship_request')`. Manter a autorização e o service inalterados.
- [x] **Step 4: Run GREEN** repetindo o comando e executando `cd backend && npx jest src/common/turnstile/turnstile.guard.spec.ts src/mentorship/availability.service.spec.ts --runInBand && npm run build`; todos devem passar.
- [x] **Step 5: Commit** com `feat(mentoria): protege solicitação de convidado com turnstile`.

### Task 2: Expor a capacidade específica de mentor do programa

**Files:**
- Modify: `backend/src/mentorship/mentorship.service.ts`, `backend/src/mentorship/mentorship.controller.ts`
- Test: `backend/src/mentorship/mentorship.service.spec.ts`, `backend/src/mentorship/mentorship.controller.spec.ts`

**Interfaces:**
- Consumes: a elegibilidade atual de perfil ativo, membro ativo e `mentor @ program('mentoria')` ativa/vigente.
- Produces: `MentorshipService.getCapabilities(actor: JwtPayload): Promise<{canMentor: boolean}>`.
- Produces: `GET /mentorship/capabilities` com `JwtAuthGuard`, resposta `{canMentor: boolean}` e nenhum dado pessoal.

- [x] **Step 1: Write failing tests** para mentor elegível (`true`), role `mentor` sem perfil do programa (`false`), perfil inativo/membro inativo (`false`) e designation removida/expirada (`false`). No controller, verificar JWT e delegação do actor.
- [x] **Step 2: Run RED** com `cd backend && npx jest src/mentorship/mentorship.service.spec.ts src/mentorship/mentorship.controller.spec.ts --runInBand`; deve falhar pela ausência do método/rota.
- [x] **Step 3: Implement** `getCapabilities` reutilizando `listPubliclyEligibleProfiles` e comparando `profile.memberId === actor.sub`; não inferir capacidade por `actor.roles`. Declarar a rota estática antes das rotas com parâmetros.
- [x] **Step 4: Run GREEN** repetindo os dois specs e `cd backend && npm run build`.
- [x] **Step 5: Commit** com `feat(mentoria): expõe capacidade de mentor do programa`.

### Task 3: Listar e detalhar sessões do participante autenticado

**Files:**
- Modify: `backend/src/mentorship/dto/mentorship.dto.ts`, `backend/src/mentorship/sessions.service.ts`, `backend/src/mentorship/mentorship.controller.ts`
- Test: `backend/src/mentorship/sessions.service.spec.ts`, `backend/src/mentorship/mentorship.controller.spec.ts`

**Interfaces:**
- Consumes: `ListSessionsQueryDto`, `JwtPayload`, `MentorProfile` e `Member` já injetáveis no módulo.
- Produces: `ListMySessionsQueryDto extends ListSessionsQueryDto`, com `limit=10`, máximo 100 e `period: 'upcoming' | 'history' = 'upcoming'` validado por `IsIn`.
- Produces: `SessionsService.listForMentee(actor: JwtPayload, query: ListMySessionsQueryDto)` retornando `{data,total,page,totalPages,limit}`.
- Produces: `SessionsService.getForMentee(id: string, actor: JwtPayload)` retornando o detalhe do participante.
- Produces: `GET /mentorship/sessions/mine` e `GET /mentorship/sessions/mine/:id`, ambos JWT e declarados antes de `GET sessions/:token`.

Cada item projeta `id`, `mentor {name,handle,avatarUrl}`, `topicTags`, `scheduledAt`, `durationMin`, `timeZone`, `status`, `meetLink`, `rating`, `feedback`, `cancelReason`, `createdAt` e `updatedAt`. Não projeta `token`, `menteeMemberId`, e-mail ou IDs internos de atores. `upcoming` significa `scheduledAt > now` e status `requested/confirmed`, em ordem ascendente; `history` reúne sessões passadas ou status `completed/canceled/no_show`, em ordem descendente.

- [x] **Step 1: Write failing tests** para os dois períodos, ordenação, paginação, busca em lote dos mentores sem N+1, detalhe próprio, 404 para UUID alheio/inexistente, DTO inválido e ausência de `token`/PII no JSON. No controller, testar guards, argumentos e ordem antes de `getSession`.
- [x] **Step 2: Run RED** com `cd backend && npx jest src/mentorship/sessions.service.spec.ts src/mentorship/mentorship.controller.spec.ts --runInBand`; deve falhar porque DTO, métodos e rotas não existem.
- [x] **Step 3: Implement** o DTO, consultas `findAndCount` escopadas por `menteeMemberId=actor.sub`, ordenação/período, projeção e busca em lote de perfis/membros. Centralizar `getForMentee` em uma busca por ID e membro que lance `NotFoundException` para qualquer registro não pertencente ao actor.
- [x] **Step 4: Run GREEN** repetindo os specs, `cd backend && npx jest src/members/members.service.spec.ts --runInBand && npm run build`.
- [x] **Step 5: Commit** com `feat(mentoria): lista sessões do participante autenticado`.

### Task 4: Cancelar e avaliar pela conta sem enfraquecer token ou mentor

**Files:**
- Modify: `backend/src/mentorship/sessions.service.ts`, `backend/src/mentorship/mentorship.controller.ts`
- Test: `backend/src/mentorship/sessions.service.spec.ts`, `backend/src/mentorship/mentorship.controller.spec.ts`

**Interfaces:**
- Consumes: `getForMentee`/busca de propriedade da Task 3, `CancelSessionDto`, `RateSessionDto`, `notifyCancelled` e as regras atuais de status.
- Produces: `SessionsService.cancelByMentee(id: string, reason: string, actor: JwtPayload)`.
- Produces: `SessionsService.rateByMentee(id: string, rating: number, feedback: string | undefined, actor: JwtPayload)`.
- Produces: `POST /mentorship/sessions/mine/:id/cancel` e `/rating`, com JWT e resposta projetada sem token.

- [x] **Step 1: Write failing tests** para cancelamento próprio em `requested/confirmed`, avaliação própria somente em `completed`, 403/409 de estados inválidos preservados, 404 para outra conta, motivo 3–500, rating 1–5 e resposta sem token. Testar também que mentor/admin e token continuam chamando seus caminhos originais e que a falha de um destinatário não impede a tentativa do outro.
- [x] **Step 2: Run RED** com `cd backend && npx jest src/mentorship/sessions.service.spec.ts src/mentorship/mentorship.controller.spec.ts --runInBand`.
- [x] **Step 3: Implement** as autorizações e extrair uma transição privada de cancelamento que receba o callback de autorização apropriado, mantenha lock da linha, valide estado, salve antes de `notifyCancelled` e notifique uma única vez. Compartilhar a persistência da avaliação sem alterar sua regra temporal; os métodos públicos de mentor/token mantêm suas assinaturas.
- [x] **Step 4: Run GREEN** repetindo os specs e `cd backend && npm run build`.
- [x] **Step 5: Commit** com `feat(mentoria): permite participante gerenciar sessão pela conta`.

### Task 5: Criar a escolha de acesso e restaurar o horário após o login

**Files:**
- Create: `frontend/src/lib/mentorship-request.ts`, `frontend/src/lib/mentorship-request.test.ts`
- Modify: `frontend/src/components/islands/mentorship/MentorDirectoryIsland.tsx`
- Test: `frontend/src/components/islands/mentorship/MentorDirectoryIsland.test.tsx`, `frontend/src/components/islands/__tests__/AuthCallback.test.tsx`

**Interfaces:**
- Consumes: `useAuth().ready/user/login/authFetch`, `TurnstileField` com `action="mentorship_request"`, e a reserva existente da Task 1.
- Produces: `MentorshipRequestSelection {mentorId: string; scheduledAt: string; durationMin: number}`.
- Produces: `buildMentorshipReturnTo(selection: MentorshipRequestSelection): string`, retornando somente `/participe/mentoria?mentor=...&slot=...&duration=...` via `URLSearchParams`.
- Produces: `parseMentorshipReturnTo(search: string): MentorshipRequestSelection | null`, rejeitando campos ausentes, duração fora de 15–240 e valores que não possam ser confrontados com um slot retornado.

- [x] **Step 1: Write failing tests** no helper para round-trip, colons percent-encoded, parâmetros desconhecidos ignorados e payload inválido. Na ilha, testar espera por `ready`, prompt após escolher slot, CTA de login com o `returnTo` sem PII, opção de convidado, prefill editável, ausência de consentimento/Turnstile no login e presença no guest.
- [x] **Step 2: Write failing journey tests** para restaurar somente slot idêntico retornado pela API, mostrar nova escolha quando ocupado/adulterado, enviar `turnstileToken` somente no guest, preservar campos e recarregar slots após 409, e exibir/copiar o link no sucesso. Adicionar regressão no callback provando que o `returnTo` serializado não é rejeitado por conter horário.
- [x] **Step 3: Run RED** com `cd frontend && npx vitest run src/lib/mentorship-request.test.ts src/components/islands/mentorship/MentorDirectoryIsland.test.tsx src/components/islands/__tests__/AuthCallback.test.tsx`.
- [x] **Step 4: Implement** o helper e a máquina de estados mínima da ilha: seleção → escolha de acesso para visitante → formulário. Usar `login({returnTo})`, preencher apenas campos ainda vazios, renderizar `TurnstileField` apenas no modo guest, limpar parâmetros transitórios após sucesso e manter os valores nos erros. O sucesso autenticado aponta para `/membro/mentoria?session=<id>`; o guest mostra link visível/copiável e orientação para guardá-lo. O consentimento de convidado referencia `/sobre/privacidade`, sem opt-in de marketing.
- [x] **Step 5: Run GREEN** repetindo o Vitest e `cd frontend && npm run check`.
- [x] **Step 6: Commit** com `feat(mentoria): incentiva login sem bloquear convidados`.

### Task 6: Entregar “Minhas mentorias” e reutilizar o acompanhamento

**Files:**
- Create: `frontend/src/components/islands/mentorship/MemberMentorshipIsland.tsx`, `frontend/src/components/islands/mentorship/MemberMentorshipIsland.test.tsx`, `frontend/src/components/islands/mentorship/MenteeSessionsIsland.tsx`, `frontend/src/components/islands/mentorship/MenteeSessionsIsland.test.tsx`
- Modify: `frontend/src/components/islands/mentorship/MenteeSessionIsland.tsx`, `frontend/src/components/islands/mentorship/MenteeSessionRouteIsland.tsx`, `frontend/src/pages/membro/mentoria.astro`, `frontend/src/lib/mentorship.ts`
- Test: `frontend/src/components/islands/mentorship/MenteeSessionIsland.test.tsx`, `frontend/src/lib/mentorship.test.ts`

**Interfaces:**
- Consumes: `GET /mentorship/capabilities` da Task 2 e as quatro rotas do participante das Tasks 3–4.
- Produces: `buildMemberMentorshipSessionUrl(origin: string, sessionId: string): string`, retornando `/membro/mentoria?session=<UUID>` sem token.
- Produces: `MenteeSessionIsland` com união `{mode:'token'; token: string}` ou `{mode:'member'; sessionId: string}` e callback opcional `onChange?: () => void` após mutação.
- Produces: `/membro/mentoria` composta por `MemberMentorshipIsland`; a página e o título usam “Minhas mentorias”.

- [x] **Step 1: Write failing tests** para lista `upcoming/history`, paginação, vazio com CTA público, erro com retry, seleção por `?session=`, detalhe próprio e atualização após cancelar/avaliar. No detalhe, testar endpoints dos dois modos e Calendar com URL autenticada sem token.
- [x] **Step 2: Write failing composition tests** para visitante com login e `returnTo` ao detalhe, participante comum, `canMentor=true`, `canMentor=false` com role genérica `mentor` e erro de capacidade. Nos dois últimos casos, afirmar que `/mentorship/profile`, `/mentorship/sessions` de mentor e `/availability/mine` não são chamados.
- [x] **Step 3: Run RED** com `cd frontend && npx vitest run src/components/islands/mentorship/MemberMentorshipIsland.test.tsx src/components/islands/mentorship/MenteeSessionsIsland.test.tsx src/components/islands/mentorship/MenteeSessionIsland.test.tsx src/lib/mentorship.test.ts`.
- [x] **Step 4: Implement** a origem explícita no detalhe, usando `authFetch` e as rotas `mine` no modo membro; o modo token mantém as URLs públicas. Ajustar o tipo local para que `menteeName`/`menteeEmail` sejam necessários apenas no modo token; no calendário autenticado, usar `user.name`. Implementar lista com `PaginationControls`, wrapper com capacidade e CTA de login, e substituir a ilha da página Astro pelo wrapper. Não chamar o painel do mentor para participantes comuns.
- [x] **Step 5: Run GREEN** repetindo o Vitest, incluindo `MentorDashboardIsland.test.tsx`, e executando `cd frontend && npm run check`.
- [x] **Step 6: Commit** com `feat(mentoria): adiciona acompanhamento do participante na conta`.

### Task 7: Validar PostgreSQL, acessibilidade, documentação e homologação

**Files:**
- Create: `backend/test/mentorship-account.e2e-spec.ts`
- Modify: `docs/adrs/009-mentorship.md`, `docs/modules/privacy/treatments.md`, `docs/superpowers/plans/2026-12-15-mentorship-account-journey.md`
- Test: jornada PostgreSQL isolada, suites completas e inspeção browser; não alterar versões/changelog antes de uma release existir.

**Interfaces:**
- Consumes: todos os contratos das Tasks 1–6 e o `MembersService.upsertByGithub` já existente.
- Produces: evidência E2E das jornadas de convidado e membro, vínculo retroativo, cancelamento, avaliação e isolamento por conta.
- Produces: ADR e inventário de privacidade descrevendo o acesso autenticado sem alterar retenção ou snapshots.

- [x] **Step 1: Write the E2E regression journey** com banco descartável e provider SMTP mockado. Criar mentor do programa, disponibilidade, uma reserva autenticada e duas de convidado em slots distintos; confirmar/cancelar/concluir conforme cada estado, listar/detalhar pela conta, avaliar uma concluída e provar 404 para segunda conta. Vincular um convidado por `secondaryEmails` verificados, comprovar que aparece em `mine`, e provar que e-mail de exibição não verificado não vincula. Afirmar resposta sem token/PII indevida e snapshot sem sessões individuais.
- [x] **Step 2: Run the E2E** em PostgreSQL descartável: `cd backend && DB_NAME=mentorship_account_test npm run test:e2e -- --runInBand mentorship-account.e2e-spec.ts`; após as Tasks 1–6, o esperado é PASS. Qualquer falha deve ser reproduzida num teste unitário/frontend menor antes da correção.
- [x] **Step 3: Implement the remaining integration fixes** revelados pelo E2E, sem contornar Turnstile em produção, sem dados reais e sem migration. Atualizar ADR 009 e `treatments.md` com as rotas/capacidade e o acesso do participante; marcar no plano somente os checkboxes comprovados.
- [x] **Step 4: Run full verification:** `cd backend && npm run build && npx jest --silent`; `cd frontend && npm run check && npm run test`; `make astro-verify`; repetir `DB_NAME=mentorship_account_test npm run test:e2e -- --runInBand mentorship-account.e2e-spec.ts` no backend e remover o banco/artefatos descartáveis ao final.
- [ ] **Step 5: Manual browser review** em desktop/mobile e claro/escuro: visitante → guest → token; visitante → OAuth → slot restaurado → membro; membro → lista/detalhe/cancelamento/avaliação; convidado vinculado após login; mentor de extensão sem painel; 409 com recarga; Turnstile recusado; teclado, foco e live regions. Inspecionar URLs e rede para confirmar ausência de PII/token nos destinos proibidos. **Parcial em 2026-12-17:** jornadas principais, 409, temas e live regions verificados em Chromium; vínculo retroativo e recusa Turnstile cobertos por E2E/unitários, sem simulação visual da recusa.
- [ ] **Step 6: Homologation and final review:** publicar backend antes do frontend somente após merge autorizado, validar Turnstile com ação `mentorship_request` e hostnames permitidos, usar caixas SMTP controladas e revalidar a #708 se já integrada. Registrar evidências na PR; não criar tag, bump ou changelog até a release ser decidida.
- [x] **Step 7: Commit** com `test(mentoria): cobre jornadas de conta e convidado` para testes/documentação; a integração final segue o fluxo normal de PR para `develop`.
