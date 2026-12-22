<!-- AGENT-INDEX
purpose: Changelog consolidado do produto Codaqui desde o marco 1.0.0, com releases, PRs, migrations e pendências operacionais verificáveis.
audience: Mantenedores, presidência, AI agents e operadores de release.
status: Atualizado até 1.18.0 em preparação na develop; 1.17.9 integrada em main.
sections:
  - Política de versão
  - 1.18.0
  - 1.17.9
  - 1.17.8
  - 1.17.7
  - 1.17.6
  - 1.17.5
  - 1.17.4
  - 1.17.3
  - 1.17.2
  - 1.17.1
  - 1.17.0
  - 1.16.1
  - 1.16.0
  - 1.15.0
  - 1.14.1
  - 1.14.0
  - 1.13.0
  - 1.12.1
  - 1.12.0
  - 1.11.0
  - 1.10.1
  - 1.10.0
  - 1.9.1
  - 1.9.0
  - 1.8.1
  - 1.8.0
  - 1.7.0
  - 1.6.0
  - 1.5.0
  - 1.4.0
  - 1.3.0
  - 1.2.0
  - 1.1.0
  - 1.0.2
  - 1.0.1
  - 1.0.0
  - Baseline do site e próximos marcos
related-docs:
  - AGENTS.md — regra de versionamento compartilhado e gates.
  - docs/plans/README.md — índice e classificação de todos os planos.
  - docs/plans/pos-1-0/README.md — roadmap posterior ao 1.0.0.
agent-protocol:
  - Atualizar este arquivo em toda release e manter frontend/package.json e backend/package.json na mesma versão.
  - Distinguir código publicado de acompanhamento operacional; não declarar validações reais sem evidência.
-->

# Changelog

As mudanças são ordenadas da mais recente para a mais antiga. Até 1.2.0, as tags públicas usam o sufixo histórico `-backend`; a partir desta consolidação, o número de versão representa o produto compartilhado por frontend e backend, ainda que uma mudança toque apenas uma camada.

## Política de versão

- `frontend/package.json` e `backend/package.json`, com seus lockfiles, devem permanecer na mesma versão.
- O `package.json` da raiz coordena scripts e não participa dessa regra.
- Toda release exige entrada neste changelog; features usam bump minor e correções usam bump patch.
- As tags e releases históricas não são reescritas para remover o sufixo `-backend`.

## [1.18.0] — 2026-12-22

**Estado:** implementada em `develop`; PR para `main` em preparação. **Migration:** nenhuma nesta entrega. Conclui o follow-up de links, descoberta de páginas públicas e robustez (#678).

### Descoberta de páginas públicas

- **Rodapé do portal (`FOOTER_NAVIGATION` — grupo “Conteúdo e contato”):** passa a ligar `Design System` (`/design-system`, decisão de produto Caminho A: manter público com entrada institucional), `Termos de compra` (`/termos-de-compra`) e `Pais e responsáveis` (`/sobre/pais-responsaveis`).
- **Blog do portal (`/blog` e `/blog/page/[page]`):** exibe nav visível em todos os viewports (`aria-label="Índices do blog"`) para `Autores` (`/blog/authors`) e `Etiquetas` (`/blog/category`).
- **Blog da T.I. Social:** `CommunityBlogListPage` ganha prop opcional `indexLinks`, ligada nas listagens do portal (`/comunidades/tisocial/blog`) e do tenant (`/blog`) apontando para `Arquivo`, `Autores` e `Etiquetas`.
- **Correção na home do DevParaná no portal (`devparana/HomePage.astro`):** `tenantExploreCardHref` passa a rodar apenas em builds tenant, preservando `/comunidades/devparana/*` nos cards do portal (corrigindo 4 links quebrados e o card de transparência).

### Gates e robustez

- **Gate `link-graph` (`frontend/scripts/link-graph.mjs` + `link-graph-exceptions.mjs`):** ligado ao `make astro-verify`, `make astro-verify-tenants`, `pr-check.yml` e `deploy-astro.yml`, validando links internos, precedência de rotas estáticas, `[...handle].astro` restrito a `/@handle`, regras splat em `_redirects` com checagem do destino final e páginas órfãs (exceções documentadas para `/membros/perfil` e `/clube`).
- **Verificador externo (`frontend/scripts/external-links.mjs`):** auditoria sob demanda com concorrência por host (máx. 2) e decode de `&amp;`. Nos 4 builds, os 3 destinos corrigidos na `1.14.0` não reapareceram; corrigido `https://www.codaqui.dev/conduta/` (404) → `/sobre/conduta` em `blog/2022-10-14-hello-world.md` (8 ocorrências); inconclusivos (LinkedIn 999/429, WAF 403, exemplos e 4 DNS/timeout persistentes) classificados sem remoção automática.
- **Debounce determinístico:** teste `ProjectMentorFields > debounces member search by 300 ms` reescrito com fake timers ponta a ponta (`20/20` no loop de estresse) sem alterar o componente.
- **`/universitario`:** monitorado em produção (`20/20 HTTP 200`, 68 ms–409 ms); nenhuma alteração de código necessária.

### Verificação e rollout

- `npm run test:scripts`: `121/121` aprovados.
- Backend: `npm run build` e `2.153` testes aprovados em 164 suítes (`11 skipped`, `37 skipped tests`).
- Frontend: `make astro-verify` aprovado (`astro check` 758 arquivos com `0` erros / `0` avisos, `1.932` testes aprovados em 201 arquivos + `1 skipped`, `tsc` da Pages Function, smoke, `diff-urls` `646/646` 100%, `link-graph (codaqui)` 683 páginas / 34.716 links / 0 quebrados / 0 órfãs) e `make astro-verify-tenants` aprovado nos 4 builds (`codaqui`, `tisocial`, `elasnocodigo`, `devparana`) com `link-graph` 0/0 em todos.
- Nenhuma migration ou dependência de ordem especial de rollout (mudança puramente de frontend/conteúdo/CI).

## [1.17.9] — 2026-12-22

**Estado:** integrada em `main` pela PR #719. **Migration:** 063 (`university_activity_links`). Patch antecipado a critério do mantenedor, mantendo as versões minor `1.18.0`–`1.22.0` reservadas nas issues abertas (#678–#682), cobrindo o vínculo de atividades das comunidades ao Codaqui Universitário (#691).

### Vínculo de atividades das comunidades ao Codaqui Universitário (#691)

- **Banco e auditoria:** entidade `UniversityActivityLink` e `Migration063_UniversityActivityLinks` criando a tabela `university_activity_links` com backfill idempotente a partir de `events.institutionId`, além das ações de auditoria `UNIVERSITY_ACTIVITY_LINK_CREATED` e `UNIVERSITY_ACTIVITY_LINK_REMOVED` classificadas em `governance`.
- **API e projeção pública:** endpoints administrativos `GET /universities/activity-options`, `GET/POST /universities/activity-links` (com normalização de UUID para `internal:codaqui` e prevenção de duplicidade `409`) e `DELETE /universities/activity-links/:id`; projeção pública enriquecida em `GET /universities/public` com `activityLinks` e fallback deduplicado para eventos legados, omitindo `draft`/`canceled` e campos privados.
- **Snapshot e sincronização:** `scripts/sync-universities.mjs` e `frontend/src/data/universities.ts` enriquecidos com `activities[]` e `relations[]`, preservando contrato público sem PII (`registeredById` bloqueado) e filtrando eventos inline `draft`/`canceled`.
- **Admin, portal e documentação:** curadoria de vínculos no `/admin/universitario` (`ActivityLinkDialog` e `UniversitiesAdminApp`), listagem filtrável de atividades das comunidades no portal `/universitario` (`UniversityActivitiesIsland` e `universitario/index.astro`, com rótulo de nível da comunidade e `aria-label` acessível) e atualização do ADR 015 (`docs/adrs/015-codaqui-universitario.md`).

### Verificação e rollout

- Gates completos na entrega: backend `npm run build` e `2.150` testes aprovados em 164 suítes (`11 skipped`); `npm run test:scripts` (`121/121`); `make astro-verify` (`astro check` sem erros/avisos, `1.902` testes em 198 arquivos + 1 skipped, `tsc` da Pages Function, smoke e `diff-urls` `646/646`). Após a onda de ajustes da revisão final (`75491f52f150`), revalidados `src/universities/` (`5/5` suítes, `49/49` testes) + `npm run build`, `scripts/sync-universities.test.mjs` (`8/8`), suítes frontend de universidades (`3/3` arquivos, `25/25`) e `astro check` (`0` erros / `0` avisos).
- **E2E PostgreSQL (Podman local):** `universities.e2e-spec.ts` (`3/3`) aprovado no banco descartável `universities_activities_test` (clonado de `codaqui_db` com migrations `055–061` e `063` aplicadas; `Migration062` não se aplica ao snapshot dev antigo), cobrindo CRUD de vínculos, deduplicação `409` inclusive com UUID em caixa alta, `GET /universities/activity-links`, projeção pública e auditoria. O banco descartável foi removido (`0 rows`) e o container parado ao final.
- **Ordem de rollout:** publicar backend e rodar a `Migration063` primeiro, executar `npm run sync:universities` para atualizar o snapshot e publicar o frontend em seguida.

## [1.17.8] — 2026-12-21

**Estado:** integrada em `main` pela PR #718. **Migration:** nenhuma nesta entrega. Patch antecipado a critério do mantenedor, mantendo as versões minor `1.18.0`–`1.22.0` reservadas nas issues abertas (#678–#682), cobrindo o aceite de mentoria com convite enviado antes do link da videochamada (#708).

### Aceite de mentoria com convite antecipado (#708)

- **Backend:** adicionado normalizador `normalizeMentorshipMeetLink` (`new URL`, protocolo `https:`, sem credenciais, sem espaços/quebras e até 2.000 caracteres). `POST /mentorship/sessions/:id/confirm` passa a aceitar `meetLink` opcional (rejeitando `null`/tipos inválidos), com lock `pessimistic_write` e envio pós-commit independente de convite e ICS sem `LOCATION:` quando o link está pendente.
- **Atualização posterior do link:** novo endpoint `PATCH /mentorship/sessions/:id/meet-link` (JWT, mentor dono ativo ou admin, apenas em sessões `confirmed`). Idempotente pela URL normalizada; quando há mudança, persiste antes de notificar ambos os participantes com novo ICS de mesmo `UID` (sem prometer atualização automática em evento já importado no Google Calendar).
- **Templates e lembretes:** adicionados `mentorship-confirmed-pending-link`, `mentorship-confirmed-pending-link-mentor`, `mentorship-meet-link-updated`, `mentorship-meet-link-updated-mentor` e `mentorship-reminder-d1-pending-link`. A copy de solicitação deixou de prometer confirmação “com o link” e o lembrete D-1 deixou de excluir sessões confirmadas sem link (mantendo apenas o destinatário atual).
- **Frontend e documentação:** no painel do mentor (`MentorDashboardIsland`), o campo de link fica opcional no aceite (“Aceitar e enviar convite”), sessões `confirmed` sem link exibem Google Calendar e aviso de pendência com formulário “Salvar link e notificar participantes” (preservando rascunho em erro); na página do mentorado (`MenteeSessionIsland`), o botão “Entrar na sessão” só aparece quando há link, sem expor edição. ADR 009 atualizado com o fluxo e o rewrite canônico `/mentoria/sessao/`.

### Verificação e rollout

- Backend: `npm run build` e `2.121` testes aprovados em 163 suítes (`11 skipped`). Frontend: `make astro-verify` aprovado (`astro check` sem erros/avisos, `1.893` testes aprovados em 197 arquivos + 1 skipped, `tsc` da Pages Function, smoke e `diff-urls` 100%).
- **E2E PostgreSQL (Podman local):** `mentorship.e2e-spec.ts` (3/3) e `mentorship-account.e2e-spec.ts` (1/1) aprovados no banco descartável `mentorship_calendar_test` (clonado de `codaqui_db` com migrations 055–061 aplicadas; `Migration062` não se aplicou ao snapshot dev antigo), cobrindo aceite sem link, ICS sem/com `LOCATION:` e mesmo `UID`, `PATCH` idempotente, conclusão, snapshot sem PII e reversão/reaplicação `Migration060`/`Migration044`. O banco descartável foi removido e o container parado ao final.
- **Pendências explícitas antes de declarar entrega real:** conferência de overrides `mentorship-*` em `email_templates`, homologação SMTP/UI controlada e validação dos logs em `/admin/emails`.
- Publicar o backend antes do frontend; não há migration nesta entrega.

## [1.17.7] — 2026-12-17

**Estado:** código integrado em `main` pela PR #715; registro de versão em preparação. **Migration:** nenhuma nesta entrega. Patch antecipado a critério do mantenedor, sem ocupar a 1.18.0 reservada pela issue #678, cobrindo a solicitação de mentoria com conta e continuidade do participante (#711) e a correção do link externo de eventos importados (#710, #712).

### Mentoria com conta e continuidade

- A solicitação pública incentiva login GitHub após a escolha do horário e mantém “Continuar sem conta”. O retorno OAuth restaura o slot somente após nova consulta de disponibilidade, sem PII na URL; a conta preenche nome/e-mail de forma editável.
- Convidados usam consentimento e Turnstile `mentorship_request`; membros autenticados não passam pelo desafio. Falhas renovam o widget sem reutilizar token nem apagar o formulário.
- `/membro/mentoria` oferece próximas sessões e histórico paginados, detalhe, cancelamento e avaliação. As rotas `sessions/mine` filtram por `menteeMemberId`, retornam 404 para terceiros e projetam respostas sem token, e-mail ou IDs internos.
- `GET /mentorship/capabilities` usa a elegibilidade real do programa. O painel do mentor só é carregado com `canMentor=true`, sem depender da role genérica; o calendário autenticado usa o ID da sessão, sem token.

### Link externo de eventos

- A página de detalhes exibe o CTA da fonte original para eventos importados com `href` HTTP(S), inclusive quando realizados ou cancelados. O rótulo usa `ctaLabel`, com fallback para “Ver página do evento”.
- Hrefs vazios, relativos ou com protocolos não permitidos não geram ação. O link usa HTML estático, `target="_blank"`, `rel="noopener noreferrer"` e aviso acessível de abertura em nova aba.
- A `EventRegistrationIsland` fica dedicada à inscrição de eventos internos; o link externo deixa de depender da ilha React e da condição de evento futuro.

### Verificação e rollout

- Resultado integrado: backend com build e 2.084 testes aprovados; frontend com `astro check` sem erros e 1.592 testes aprovados. `make astro-verify` foi aprovado durante a implementação.
- O E2E PostgreSQL de #711 cobriu conta, convidado, vínculo por e-mail verificado, isolamento 404, cancelamento e avaliação. A revisão browser cobriu as jornadas principais e o 409 com preservação do formulário.
- Nenhuma migration adicional nesta entrada. A homologação de Turnstile/SMTP permanece necessária antes de declarar a jornada publicada; nenhum rollout adicional foi executado nesta entrada.

## [1.17.6] — 2026-12-16

**Estado:** implementada em `develop`; release para `main` em preparação. **Migration:** nenhuma. Hotfix do catálogo TypeORM para permitir a inicialização do backend e a execução da reconciliation 1.17.5.

### Catálogo de migrations

- O módulo de dados da reconciliação sai de `src/migrations/` para `src/migrations/data/`. O glob `src/migrations/*.ts` deixa de interpretar `reconciliationUuid` como migration e carrega somente classes com timestamp, corrigindo o erro repetido durante `DataSource.runMigrations`.
- Um teste de regressão usa o `ConnectionMetadataBuilder` com o catálogo real de `AppDataSource`; ele reproduziu `reconciliationUuid` antes da correção e passou depois. Nenhum valor, conta ou transação financeira muda neste patch.

### Verificação e rollout

- `AppDataSource.initialize()` e `showMigrations()` concluíram sem erro no PostgreSQL local, carregando 60 classes sem executar migrations. Backend: build e 2.046 testes aprovados em 161 suítes.
- Publicar este hotfix pelo fluxo manual do backend antes de tentar novamente a migration 062. Se a 1.17.5 não concluiu a inicialização, aplicar primeiro esta correção de catálogo e depois executar as migrations pendentes. Nenhum deploy ou escrita em produção foi realizado nesta entrada.

## [1.17.5] — 2026-12-16

**Estado:** implementada em `develop`; release para `main` em preparação. **Migration:** 062. Patch de reconciliação financeira do ledger com o extrato Stone e as taxas Stripe.

### Reconciliação financeira

- A migration 062 cadastra DB1 Labs, Four Pixel, Meetup e Stone, registra retroativamente os patrocínios da DevPR Conf, 27 recebimentos Pix da TI Social e os pagamentos ausentes de D4Sign, Aurum e Meetup.
- Receitas de boletos ficam pelo valor bruto e suas cinco tarifas Stone são lançadas separadamente nas datas bancárias. O recebimento ECR passa a R$ 2.500,00 brutos, sem alterar seu efeito líquido.
- Dezessete taxas Stripe consultadas em modo somente leitura são registradas por `stripe-fee:<balanceTransactionId>`, totalizando R$ 69,88, sem recriar doações. A diferença histórica positiva de R$ 311,38 é classificada como rendimento do CDB Stone no tesouro geral.
- As divergências de Aurum, D4Sign e reembolsos são corrigidas na entidade e no ledger. Updates aceitam somente o valor original ou o valor já reconciliado; divergências posteriores abortam sem sobrescrever dados.

### Verificação e rollout

- Backend: build e 2.045 testes aprovados em 160 suítes. A integração PostgreSQL cobre idempotência, correções condicionais, saldos e reversão; duas restaurações descartáveis do dump confirmaram total virtual de R$ 25.283,95 e integridade entre entidades e ledger.
- O extrato encerrava em R$ 25.016,88. O residual de R$ 267,07 acima do banco permanece documentado para acompanhamento de repasses/saldos Stripe e histórico, sem ajuste automático adicional.
- Publicar o backend pelo fluxo manual no Coolify e aplicar a migration 062 junto das demais migrations pendentes. Conferir fornecedores, taxas e saldos após a execução. Nenhum deploy ou escrita em produção foi realizado nesta entrada.

## [1.17.4] — 2026-12-10

**Estado:** implementada em `develop`; release para `main` em preparação. **Migration:** nenhuma. Patch de conteúdo, tema e acessibilidade da T.I. Social (#706).

### Campanhas e identidade da comunidade

- O histórico de 2026 inclui Corrida Colorida do Hospital da Criança, Workshop de Segurança Digital, Campanha do Agasalho e as ações de Natal com chocotones e cartinhas.
- `theme.brandDesignTokens` é opt-in e, na T.I. Social, deriva links, chips e botões da verde da marca sem afetar os demais tenants. Autores do blog aceitam `image_url_dark`, usando a logo branca no tema escuro.
- O hero do blog volta a receber o fundo correto no modo claro; títulos e subtítulos não ficam brancos sobre a página clara.

### Contraste do tema

- Home e blog usam `contrast-color()` para escolher texto preto/branco sobre a cor dinâmica da marca, com fallback pelo token `--cq-text-primary`. O título do `PageHero` herda a cor em vez de forçar branco.
- O teste `community-contrast.test.mjs` verifica o HTML/CSS do build e roda no gate multi-tenant após o build da T.I. Social; no portal, os dois casos ficam explicitamente ignorados por não possuírem esse hero.
- Em Chromium, home e blog em claro/escuro e 1440/390 px apresentaram textos e CTAs entre 9,76:1 e 12,76:1, todos acima de WCAG AA.

### Revisão de release

- A recuperação de assinaturas e o cron usam locks na tracking e na wallet, com revalidação do estado antes de congelar. O e-mail de falha usa advisory lock por template, fatura e destinatário cobrindo checagem, envio e log; falhas de SMTP continuam permitindo retry.
- A conversão de horários locais valida o offset no instante resultante, incluindo a janela imediatamente após a virada de horário de verão. O chip da T.I. Social usa `bg-black/40` e texto branco para manter contraste próprio.
- A leitura do teste de contraste verifica a existência de `dist/` antes de importar artefatos e o helper de texto do Markdown deixou de usar remoção de tags por regex, resolvendo o alerta do CodeQL.

### Verificação e rollout

- Frontend: `astro check` sem erros, 1.549 testes aprovados e três casos de tenant ignorados no portal; `make astro-verify` e `make astro-verify-tenants` aprovados. Backend: build e 2.030 testes aprovados, incluindo novas provas de concorrência em PostgreSQL.
- Nenhuma migration ou mudança de API. Publicar o frontend pela promoção normal após revisar o conteúdo das campanhas com a comunidade; nenhum deploy de produção foi executado nesta entrada.

## [1.17.3] — 2026-12-10

**Estado:** implementada em `develop`; release para `main` em preparação. **Migrations:** 059 e 061. A homologação manual permanece pendente. Bump patch antecipado a critério do mantenedor, sem ocupar as minors planejadas pelas issues #678–#682.

### Projetos publicados e reembolsos com PIX

- Projetos `draft`, `proposed`, `active` e `finished` podem ser editados pelo mesmo ID, sem clonagem ou transição implícita de status; categoria e `canonicalUrl` permanecem protegidos (#698).
- Editar sem mudar o nome preserva slugs importados e suas URLs públicas. Somente uma renomeação efetiva recalcula `normalizedName` e `slug`, com teste específico para `tisocial-pascoa-2025`.
- Novas solicitações de reembolso exigem chave PIX validada, enquanto registros históricos permanecem válidos com campo nullable pela migration 059 (#703).
- A chave usa `select: false` e aparece somente na fila administrativa de revisão. Criação, lista do membro, página pública, exportação, logs, auditoria e notificações não a expõem; ledger e idempotência ficam intactos.
- A matriz E2E de permissões de eventos inclui uma chave fictícia e cobre os oito atores em PostgreSQL descartável.

### Falha e recuperação de assinaturas

- `invoice.payment_failed` grava o estado da assinatura e envia `subscription-payment-failed` uma vez por fatura ao endereço verificado, respeitando supressões transacionais e sem duplicar efeitos financeiros (#705).
- A migration 061 cria `member_subscription_tracking`. A carência de três dias cobre `past_due` e `unpaid` sem reiniciar na transição entre eles; cancelamento congela imediatamente e retorno a `active` descongela.
- A Área do Membro diferencia ativa, pagamento pendente e encerramento futuro. A regularização usa fatura hospedada da Stripe, entregue somente ao dono, com status pendente e fatura `open`.
- Webhooks com falha de persistência não recebem ACK indevido; a conciliação diária cobre `past_due`/`unpaid`, com paginação, idempotência e isolamento de erro por assinatura.

### Verificação

- Backend: build e 2.027 testes aprovados. Frontend: `astro check` sem erros e 1.547 testes em 177 arquivos; `make astro-verify` com Pages Function, smoke e paridade de URLs 100%.
- PostgreSQL descartável: oito atores da matriz de reembolso e quatro testes de carência, incluindo `past_due → unpaid`, congelamento após três dias, recuperação e cancelamento. Nenhum pagamento, webhook ou e-mail real foi executado.
- Ao habilitar todas as integrações, `designations.concurrency` e `members.concurrency` apresentaram falhas preexistentes por metadata ausente de `MentorProfile`, reproduzidas também na `develop`; nenhum código não relacionado foi alterado.

### Rollout

- Antes do frontend, publicar o backend pelo fluxo manual e aplicar as migrations pendentes 059, 060 e 061; se o rollout anterior ainda não ocorreu, incluir também a 056.
- Assinar `invoice.payment_failed` no endpoint Stripe e homologar falha, retry, recuperação, posse da fatura e congelamento em modo de teste antes de produção.
- Homologar edição de projeto sem renomeação, proteção de slugs e ausência da chave PIX fora da fila administrativa. Não há evidência de homologação manual registrada até esta entrada.

## [1.17.2] — 2026-12-10

**Estado:** implementada em `develop`; release para `main` em preparação. **Migration:** 060. A homologação manual das jornadas permanece pendente. Bump patch antecipado a critério do mantenedor, reunindo as correções e as indisponibilidades de mentoria sem ocupar a 1.18.0 planejada pela issue #678.

### Indisponibilidades de mentoria

- Mentores podem criar, editar, listar e remover exceções por data ou intervalo, com dia inteiro ou janela parcial e fuso IANA. As exceções prevalecem sobre a agenda semanal sem apagá-la, bloqueiam novas reservas e preservam sessões já agendadas (#704).
- A concorrência entre bloqueio e reserva é serializada por locks; o motivo da indisponibilidade aparece somente ao próprio mentor e na exportação de Meus dados, nunca na disponibilidade pública ou no snapshot.
- A migration 060 cria `mentor_availability_exceptions`; a entidade declara o mesmo índice `IDX_mentor_availability_exceptions_mentor` da migration, evitando um `DROP INDEX` espúrio em futuras gerações de migration (#707).

### Correções de navegação, conteúdo e Admin

- O carrossel de apoiadores mantém controles e indicadores estáveis entre perfis CPF/CNPJ e em telas estreitas, sem deslocar as setas ou criar rolagem horizontal (#699).
- A visão financeira “Tudo” separa doações avulsas e assinaturas recorrentes em regiões com títulos, contexto e paginação independente, sem alterar contratos de API (#700).
- A descrição pública de eventos renderiza o mesmo subconjunto de Markdown da prévia administrativa, com HTML escapado, links restritos a HTTP(S), headings ajustados e cobertura contra XSS (#701).
- A atribuição de responsável por comunidade oferece busca por nome ou GitHub handle, usa o UUID da opção selecionada, descarta respostas fora de ordem e preserva revogação/substituição e permissões (#702).

### Verificação

- Backend: build e 1.948 testes aprovados; 8 suítes e 29 testes ignorados pela configuração, sem ocultar falhas. Frontend: `astro check` sem erros, 1.505 testes em 174 arquivos, `make astro-verify` com Pages Function, smoke e paridade de URLs 100%.
- Os PRs de forks passaram nos checks funcionais, Trivy e SonarCloud. O job `Coverage Report` falhou somente ao publicar comentário com token read-only de fork; Backend CI e geração da cobertura passaram.
- Não houve homologação manual registrada nas issues nem validação com dados de produção. Os roteiros de aceite estão nos comentários das issues #687, #688, #689, #690 e #696.

### Rollout

- Publicar o backend pelo fluxo manual e validar a migration 060 antes do frontend. Se o rollout anterior ainda não tiver ocorrido, aplicar também a migration 056 da 1.16.1.
- Validar em homologação as cinco jornadas e a concorrência de mentoria antes de promover `develop` para `main`. Nenhuma sincronização de snapshot é exigida por estes PRs.

## [1.17.1] — 2026-11-30

**Estado:** implementada em `develop`; release para `main` em preparação. **Migration:** nenhuma nesta release — a migration 056 da 1.16.1 permanece parte obrigatória do rollout combinado.

### Sincronização de mentoria e Insights

- Novo `GET /mentorship/publication-status` (somente admin): retorna `{ latestMutationAt: string | null }` com a maior data de alteração entre perfis e disponibilidades atualmente públicos, sem expor dados pessoais. Perfis inativos, placeholders ou designations inválidas não mantêm um alerta de sincronização indevido.
- `SnapshotStatus` aceita `/mentors/index.json` e `latestMutationAt`: o Admin de mentoria distingue conteúdo publicado, alteração aguardando sync e snapshot ausente, sem inventar datas ou exibir estado prematuro. Desativações/remoções seguem o fluxo normal de sync e não ficam presas no alerta.
- A copy do slide empresarial na home passa a ser “Patrocínio que apoia educação, mentoria e comunidades.”, substituindo a lista de benefícios anterior; logo, tier, nome legal e site permanecem.
- Insights apresenta sessões de mentoria concluídas nos números principais e na linha do tempo de 2026, além de seção própria com mentores ativos, sessões por área, comparecimento quando há base de cálculo e CTA para agendar. Snapshot vazio não inventa taxa nem métricas.

### Verificação

- Backend: build e 1.887 testes aprovados. Frontend: `astro check` sem erros e 1.453 testes aprovados; 117 testes de scripts; `make astro-verify` e `make astro-verify-tenants` aprovados para o portal e os três tenants.
- Integração PostgreSQL descartável para a maior data de alteração, incluindo perfil/disponibilidade e casos não públicos. Browser em desktop/mobile e claro/escuro com dados sintéticos: indicador de publicação, copy de patrocínio, dados de mentoria e vazio sem comparecimento inventado.

### Rollout

- Publicar backend com migration 056 (redeploy manual no Coolify) e validar sua aplicação; em seguida publicar o frontend. Nenhuma migration adicional é necessária para esta release.

## [1.17.0] — 2026-11-30

**Estado:** implementada em `develop`; revisão final do range e release para `main` em preparação. **Migration:** nenhuma nesta release — a migration 056 da 1.16.1 permanece parte obrigatória do rollout combinado.

### Revogação operável e permissões frescas

- `GET /designations` administrativo (somente admin, mesmo escopo da revogação): listagem paginada com filtros por membro, alvo, designation e status, com envelope enriquecido por `memberHandle`/`memberName` — o admin passa a descobrir o vínculo ativo antes de revogar, sem chamada manual à API.
- No Admin, o hub de membros e as telas de Diretorias ganham o diálogo de designations: listagem do vínculo ativo, revogação com confirmação (`ModalConfirm`) e tratamento de 404 (já removida por outro admin) e 409; a revogação duplicada segue idempotente e auditada uma única vez, e as roles derivadas são recalculadas na mesma transação.
- Comunidades permite substituir o responsible pela UI: o diálogo mostra o titular atual, confirma e executa revoke → grant em sequência (o backend continua rejeitando dois titulares ativos com 409, exibido sem perder o formulário).
- `/auth/me` projeta os dados atuais do membro no mesmo shape público de sete campos — roles vêm do banco, não do JWT da sessão; membro inativo ou inexistente recebe 401 imediato na primeira request após revogação/desativação.
- O frontend revalida a sessão no foco da janela e após mutations de role/designation (`refreshUser`), então menus e papéis exibidos refletem a revogação sem novo login.

### Navegação de staff e cancelamento de mentoria

- A navegação passa a usar o escopo real de check-in (`GET /events/checkin-scope`): staff host/checker por evento e owner/ativador de evento externo veem "Check-in" na navegação e o atalho "Painel Admin" aponta para `/admin/eventos-checkin` em vez do hub admin-only, que os rejeitaria. Nenhuma role global nova foi criada.
- Staff `finance` (global ou por evento) não vê scanner nem link de Check-in vazio: o payload `managed` do escopo informa `canCheckin` e o seletor do Check-in filtra eventos sem nenhuma capacidade; `event_finance` global, sem página operacional que o aceite, deixa de receber o link morto "Painel Admin".
- A navegação do painel volta a abrir no mobile: o estado aberto do drawer (`:popover-open`) passa a zerar também a propriedade `translate` (Tailwind v4), que o override anterior via `transform` não anulava — o drawer ficava fora da tela e a rota de Check-in ficava inacessível em telas pequenas. Correção verificada em browser real (390px, claro/escuro).
- O cancelamento de mentoria notifica mentor e mentorado somente após o commit da transação (novo template `mentorship-cancelled-mentor`, espelhando as variantes de solicitação/confirmação), com transição serializada por lock: falha de envio não desfaz o cancelamento nem bloqueia o outro destinatário, e retry ou concorrência retorna 409 sem duplicar e-mails.

### Snapshot e feedback de Comunidades

- `SnapshotStatus` passa a aceitar `/communities/index.json`: o admin de Comunidades vê "Conteúdo público atualizado em…" a partir do `generatedAt` do snapshot (data de conteúdo, nunca alegação de execução de workflow), renderizado somente após o guard de acesso — quem não gerencia não dispara a busca.
- Todas as mensagens de sucesso de Comunidades (perfil, nível, saída/reativação, solicitação e concessão de selo e responsável) informam que as alterações vão ao site público na próxima sincronização do snapshot público: salvar não é publicar, e nenhum dispatch de sync é feito pelo Admin.

### Verificação

- Scripts: 117 testes aprovados. Backend: build e 1.878 testes aprovados (23 testes pulados, dentre eles 2 skips pré-existentes; as 6 suítes de integração PostgreSQL sem `TEST_POSTGRES_URL` permanecem como skips explícitos, sem ocultar falhas). Frontend: `astro check` sem erros (103 hints pré-existentes), build, 1.443 testes em 171 arquivos, Pages Function, smoke e paridade de URLs 100%; `make astro-verify` e `make astro-verify-tenants` aprovados para o portal e os três tenants (18/18 tisocial, 6/6 elasnocodigo, 8/8 devparana).
- PostgreSQL descartável (sem mutações em produção e sem SMTP real): grant → listagem → revogação com role derivada removida, auditoria única e idempotência; atores sem permissão negados (403) e anônimo (401); `/auth/me` com JWT antigo refletindo grant/revogação na mesma sessão e 401 imediato após desativação; substituição de responsible com conflito 409; cancelamento de mentoria pós-commit notificando mentor e mentorado, com falha de SMTP não desfazendo o cancelamento, retry 409 sem novos e-mails e concorrência com um único par de notificações.
- Browser (desktop 1440 e mobile 390, claro e escuro): staff host/checker veem "Check-in" e nunca o hub admin-only; staff finance sem link de Check-in vazio; admin lista, revoga com confirmação e substitui responsible; UI de autenticação refetchada após revogação; SnapshotStatus de Comunidades e mensagens de salvar-vs-sincronizar verificadas; drawer de navegação do painel abrindo no mobile após a correção.

### Rollout

- Nenhuma migration nova; a migration 056 (1.16.1) permanece obrigatória antes do código que grava centavos. Ordem do rollout combinado: publicar backend com migration 056 (redeploy manual no Coolify) e validar a aplicação da migration; não há sync de snapshot novo nesta release; então publicar o frontend.

## [1.16.1] — 2026-11-27

**Estado:** implementada em `develop`; release para `main` em preparação. **Migration:** 056.

### Autopreservação de contas e estados de privacidade

- `PATCH /admin/members/:id` rejeita com 409, antes de salvar ou auditar, a própria remoção da role `admin` e a própria desativação (`isActive=false`); administradores continuam podendo alterar qualquer outro membro e o bootstrap OAuth não é contornado.
- No Admin, o switch "Ativo" fica desabilitado para a própria conta com explicação em tooltip; o bloqueio visual da auto-remoção de admin no modal passa a ser coberto por teste.
- A fila administrativa de exclusão de conta anuncia separadamente solicitação pendente, cancelada e concluída, conforme ADR 019; falha de rede na fila é capturada com `finally`, exibida em Alert e recuperável por retry, sem perder a confirmação aberta nem repetir conclusão.

### Integridade de mentoria

- `confirmApplication` valida targetType/targetKey/designation e perfil do mentor antes de qualquer confirmação, sync de roles ou auditoria; designation pendente de outro target é rejeitada com 404 sem mutação.
- Cancelamento por token usa rota explícita (`POST /mentorship/sessions/by-token/:token/cancel`), sem heurística para distinguir UUID de token; o cancelamento autenticado por ID e o ownership existente são preservados.
- `replaceAvailability` executa delete+save em transação única e serializa substituições do mesmo mentor; rollback restaura as regras anteriores e concorrência não duplica nem sobrepõe regras.
- A transição `CONFIRMED→COMPLETED` e a gravação de horas ocorrem na mesma transação com lock da sessão: duas conclusões concorrentes produzem uma conclusão e uma entrada de horas, e retry sequencial permanece idempotente.

### Permissões de eventos e projeção pública de comunidades

- Acessos a registrations/orders/ledger/reimbursements alinhados à matriz de `docs/modules/events/ROLES.md`: `event_finance` global e staff `finance` perdem registrations; staff `checker` perde orders; staff host/checker/finance e `event_checker` global perdem o ledger; `event_finance` global e staff `checker`/`finance` perdem reembolsos.
- Concessão manual de certificado e convite em lote ficam restritos a organizer/admin/host; a UI de check-in não renderiza mais essas ações para quem não pode executá-las. Check-in manual/scanner e a idempotência existente ficam intactos.
- `sealNotes` e `sealGrantedById` saem da projeção pública de comunidades (`/communities/public` e snapshots) sem serem removidos de `/communities/manage`; nenhum outro campo público muda.

### Transferências e reembolsos atômicos

- Aprovação de transferência/reembolso roda em transação única: o `LedgerService` passa a aceitar o `EntityManager` da transação chamadora, com lock da solicitação e das contas (ordem fixa), verificação de saldo e gravação do lançamento atômicos; nenhum lançamento independente sobrevive a rollback.
- Migration 056 converte `account_transfer_requests.amount` de `integer` para `numeric(10,2)` sem alterar valores inteiros existentes; o `down` recusa-se a arredondar valores com centavos para não esconder perda de dados.
- DTO aceita no máximo duas casas decimais; valores `numeric` vindos da API são normalizados e comparações/cálculos usam centavos inteiros, sem float nem `.toFixed` em string.
- Lock e condições de status em approve/reject/delete impedem aprovação simultânea com rejeição e ressurreição por delete concorrente; self-approval e `referenceId` único permanecem.

### Estornos e webhooks exactly-once

- O estorno passa a usar referência determinística derivada do refund Stripe real, compartilhada pelos caminhos admin e webhook, preservando gap para reembolsos parciais e unique constraint; webhook-first e admin-first convergem para um único lançamento, e a violação `23505` vira retry que reconverge em vez de lançamento duplo.
- O refund administrativo é serializado com claim atômico/lock e idempotency key estável: dois refunds paralelos não chegam ao Stripe, e falha externa deixa o estado recuperável.
- O webhook de doação não é mais reconhecido como processado quando a escrita falha; o erro propaga para o mecanismo de retry do Stripe sem duplicar lançamentos já commitados.

### Verificação

- Scripts: 117 testes aprovados. Backend: build e 1.847 testes aprovados (23 testes pulados, dentre eles 2 skips pré-existentes; as 6 suítes de integração PostgreSQL sem `TEST_POSTGRES_URL` permanecem como skips explícitos, sem ocultar falhas). Frontend: `astro check` sem erros (101 hints pré-existentes), build, 1.403 testes em 168 arquivos, Pages Function, smoke e paridade de URLs 100%; `make astro-verify` e `make astro-verify-tenants` aprovados para o portal e os três tenants.
- PostgreSQL descartável (sem ações financeiras/privacidade reais): self-lockout negado e ciclo de privacidade; mentoria com rollback de disponibilidade e conclusão concorrente; matriz de permissões de eventos; rollback atômico, centavos e corridas de ciclo de vida de transferências/reembolsos; ordenação webhook/refund e retry `23505`. Nenhuma chamada Stripe real, exclusão real, emissão de certificado ou publicação foi executada.

### Rollout

- Migration 056 obrigatória antes do código que grava centavos. Ordem: publicar backend com migration 056 (redeploy manual no Coolify) e validar aplicação da migration; não há sync de snapshot novo nesta release; então publicar o frontend. Validar reversões da 056 apenas em banco descartável — o `down` recusa valores com centavos.
- Snapshots estáticos existentes de comunidades (`static/communities/`) ainda trazem os campos legados `sealNotes`/`sealGrantedById` e só os perdem no próximo sync de comunidades; nenhum sync foi executado nesta release e `static/` não foi editado.

## [1.16.0] — 2026-11-27

**Estado:** implementada em `develop`; release para `main` em preparação. **Migration:** nenhuma.

### Confirmações críticas padronizadas

- `ModalConfirm` substitui os `window.confirm` dos quatro módulos administrativos: Projetos (Ativar/Cancelar), Entidades (Encerrar Parceria), Eventos (Recalcular Vagas) e Universitário (Rejeitar Candidatura). Cancelar não executa mutação; confirmar executa a ação exatamente uma vez, com loading pelo estado já existente e variante coerente com a criticidade.

### Acesso a Anúncios

- `/admin/announcements` só carrega dados para administradores: usuário não autenticado é redirecionado para a home após o `ready` da sessão; usuário logado sem papel admin vê aviso de acesso restrito, sem botão "Novo anúncio" e sem qualquer chamada a `/announcements/admin`. Backend permanece admin-only em todas as rotas administrativas.

### Publicação por snapshots

- `SnapshotStatus` compartilhado em Projetos e Anúncios lê o snapshot estático same-origin e apresenta somente seu `generatedAt` como data do conteúdo público ("Conteúdo público atualizado em…"), omitindo o status em erro ou ausência em vez de inventar timestamp.
- O feedback de salvamento distingue "salvo" de "publicado": a atualização do portal ocorre na próxima sincronização do snapshot (manual ou diária); nenhum workflow é disparado pelo Admin.
- Empty state não renderiza junto com erro de carga nos dois módulos.
- Backend reutiliza a regra de resumo do create no update: campanha, programa ou open source em `draft→proposed` sem resumo é rejeitado antes de salvar, com a mesma mensagem do create; o resumo aceito no próprio PATCH ("Salvar proposta") continua válido.

### Verificação

- Scripts: 117 testes aprovados. Backend: build e 1.754 testes aprovados (2 skips preexistentes). Frontend: `astro check` sem erros (101 hints de deprecações pré-existentes), build e 1.392 testes aprovados; `make astro-verify` e `make astro-verify-tenants` aprovados para o portal e os três tenants, com paridade de URLs de 100%.
- PostgreSQL: campanha `draft→proposed` sem resumo rejeitada com o registro inalterado no banco e acesso de não admin a Anúncios negado (403 em todas as rotas administrativas). Browser: quatro confirmações, acesso negado e `SnapshotStatus` em Projetos e Anúncios, em 1440×900 e 390×844, claro e escuro, sem overflow.

### Rollout

- Migration: nenhuma. Publicar backend antes do frontend; após alterações no catálogo ou em anúncios, executar `npm run sync:projects` ou `npm run sync:announcements` (workflow manual/diário). Salvar no Admin não implica publicação imediata do portal; o snapshot continua sendo a fonte pública.

## [1.15.0] — 2026-11-27

**Estado:** implementada em `develop`; release para `main` em preparação. **Migration:** nenhuma.

### Admin unificado de Projetos

- `/admin/projetos` reúne Extensão, Programas, Campanhas comunitárias e Open Source com filtro por categoria, status e entidade, chips, `DataTable`, skeleton, retry e empty states orientados.
- `GET /projects?category=all` retorna o catálogo completo; omitir `category` preserva o comportamento anterior somente com Extensão. A categoria permanece imutável após a criação.
- Campanhas e demais categorias usam somente campos editoriais comuns e URL canônica; Extensão mantém mentores, encontros, ODS, orçamento e participantes. Participantes, horas e certificados continuam exclusivos de Extensão.
- Open Source é editado pelo mesmo ID, sem clonagem. A vitrine local e a ação “Importar da vitrine” foram removidas para eliminar a segunda fonte de dados.
- Entidades são carregadas em todas as páginas, evitando filtros e formulários incompletos.
- A tabela móvel usa linhas empilhadas e rótulos por campo, mantendo ativar, editar, cancelar e abrir destino acessíveis. O formatter de períodos foi isolado em módulo client-safe, sem built-ins de Node no bundle do Admin.

### Verificação

- Filtro administrativo: 80 testes de Projetos. Editor e listagem: 11 testes aprovados, incluindo criação de Campanha, edição de Open Source sem POST, retry, empty state e entidades em duas páginas.
- Scripts: 117 testes. Backend: build e 1.752 testes aprovados (2 skips preexistentes). Frontend: `astro check` sem erros, build e 1.377 testes aprovados; `make astro-verify` e `make astro-verify-tenants` aprovados para o portal e os três tenants.
- PostgreSQL: 3/3 jornadas de Projetos, incluindo Campanha, Open Source pelo mesmo ID e bloqueio de participantes/horas/certificados fora de Extensão. Browser: criação de Campanha e edição de Open Source em 1440×900 e 390×844, claro e escuro, sem overflow e com ações visíveis.

### Rollout

- Publicar backend antes do frontend e executar `npm run sync:projects` após alterações no catálogo. Salvar no Admin não implica atualização imediata do portal; o snapshot continua sendo a fonte pública.

## [1.14.1] — 2026-11-26

**Estado:** implementada em `develop`; release para `main` em preparação. **Migration:** nenhuma.

### Disponibilidade de mentoria

- O editor envia `weekday` somente na URL de `PUT /mentorship/availability/:weekday`, com `startTime`, `endTime` e `timeZone` no corpo. A leitura continua retornando `weekday` para montar a agenda.

### Rascunho de projetos

- Salvar e reabrir rascunho preserva todos os valores informados, inclusive sem mentor e com encontros, orçamento ou parceiros parcialmente preenchidos, sem converter campos vazios em `0`, `NaN`, `undefined` ou datas artificiais.
- O DTO aceita itens parciais em rascunho; criação e atualização de projetos `proposed` ou `active` em Extensão voltam a exigir `assertProjectComplete` antes de qualquer save.
- Períodos do Admin usam datas pt-BR e fallbacks “A definir”/“a partir de”/“até”, sem `null` ou timestamps ISO crus.

### Verificação

- Editor de disponibilidade: 18 testes aprovados; jornada real de mentoria e Projetos: 4/4 E2E com PostgreSQL, incluindo rascunho parcial persistido/reaberto e proposta incompleta bloqueada.
- Projetos: 79 testes backend e 19 testes focados de payload/Admin aprovados; demais gates registrados após a execução final.
- Scripts: 117 testes. Backend: build e 1.751 testes aprovados (2 skips preexistentes). Frontend: `astro check` sem erros, build e 1.375 testes aprovados; `make astro-verify` e `make astro-verify-tenants` aprovados para o portal e os três tenants.

## [1.14.0] — 2026-11-24

**Estado:** publicada em `main` pela PR #674. **Migration:** 055.

### Catálogo de projetos

- `extension_projects` passa a distinguir `program`, `extension`, `campaign` e `open_source`, preservando IDs, participantes, horas, certificados e designations existentes. Apenas Extensão mantém inscrições, horas, certificados e a administração operacional atual.
- A migration 055 importa 11 códigos open source, 2 programas e 10 campanhas de forma idempotente. Codaqui Universitário aponta para `/universitario`; Embaixadores do DevParaná aponta para `https://devparana.org/embaixadores`.
- `/projetos` organiza as quatro categorias e os detalhes usam o destino canônico de cada projeto. Extensão pública continua restrita a projetos ativos; as demais categorias aceitam projetos ativos e concluídos.
- O snapshot público é gerado pela API com `npm run sync:projects`; `static/projects/index.json` não deve ser editado manualmente. A resolução do arquivo considera o bundle do Astro e o diretório de trabalho, evitando uma listagem vazia no HTML estático.
- Períodos e inscrições de Extensão usam datas pt-BR ou “A definir”, sem expor `null` ou timestamps crus.

### Correções editoriais

- Remove a referência ao media kit do devpr.org e substitui links de certificados das trilhas pela informação de desenvolvimento no sistema interno.
- A trilha de GitHub passa a usar o curso inicial oficial do GitHub Classroom.

### Verificação

- Scripts: 117 testes aprovados. Backend: build e 1.747 testes aprovados (2 skips preexistentes). Frontend: `astro check` sem erros, build e 1.372 testes aprovados; `make astro-verify` e `make astro-verify-tenants` aprovados para o portal e os três tenants.
- Migration 055 validada em PostgreSQL 18 com dump isolado em up/down/up: 23 projetos importados, nenhum slug duplicado e nenhum projeto remanescente após o down. O snapshot foi gerado pela API real com 2 programas, 11 open source e 10 campanhas.
- Listagem e detalhes das quatro categorias inspecionados em 1440×900 e 390×844, claro e escuro, sem overflow ou `null`; destinos canônicos e participação exclusiva de Extensão confirmados. A Extensão usou fixture temporária porque o dump não possuía projetos públicos dessa categoria; a fixture não foi commitada.

### Rollout obrigatório

- Publicar backend e migration 055, executar o redeploy manual no Coolify, rodar `npm run sync:projects` com a API atualizada e somente então publicar o frontend. O `down` remove somente os projetos importados e os campos novos, preservando as entidades compartilhadas.

## [1.13.0] — 2026-11-24

**Estado:** publicada em `main` pela PR #673. **Migration:** nenhuma.

### Apoiadores e doações

- O carrossel da home embaralha pessoas e empresas na carga e a cada ciclo, mantendo autoplay, controles e pausas acessíveis. A passagem do último para o primeiro evita repetir o apoiador recém-exibido.
- O seletor entre doação única e assinatura empresarial adota os tokens da frequência pessoal: seleção `primary.main` + `primary.contrastText` e hover `primary.dark`, com contraste preservado nos dois temas.
- O resumo de apoio apresenta “Pix · Cartão · Apple Pay · Google Pay (via Stripe)”, alinhando a copy aos métodos disponíveis no checkout sem alterar sua configuração.

### Verificação

- Sorteio, fronteira sem repetição, reset e seletor com contraste têm testes RED→GREEN. Build e `astro check` aprovados; frontend: 167 arquivos e 1.367 testes aprovados. `make astro-verify` e `make astro-verify-tenants` aprovados para o portal e os três tenants.
- Home e doação empresarial inspecionadas em 1440×900 e 390×844, claro e escuro. Playwright confirmou autoplay, nova fila sem repetição imediata, troca de jornada pela URL e cores computadas dos botões; dados do carrossel foram sintéticos apenas na validação visual.

## [1.12.1] — 2026-11-24

**Estado:** publicada em `main` pela PR #672. **Migration:** nenhuma.

### Jornada institucional

- Comunidades, Apoio Institucional e Títulos e Reconhecimentos passam a compartilhar uma navegação logo após o hero, explicando a relação entre as iniciativas, a estrutura da Associação e seus reconhecimentos oficiais.
- Cada destino identifica a página atual com texto e `aria-current="page"`; Títulos e Reconhecimentos também passa a ser descobrível pelo rodapé institucional.

### Publicação do backend

- `publish-backend.yml` publica toda imagem no GHCR e em `endersonmenezes/codaqui-institucional` no Docker Hub, preservando as tags de versão, `latest` e arquitetura. Os dois pushes são tentados em toda execução e o job falha se qualquer registro falhar.

### Verificação

- Frontend: build, `astro check` e 1.361 testes aprovados; `make astro-verify` e `make astro-verify-tenants` aprovados para o portal e os três tenants.
- Scripts: 116 testes aprovados, incluindo publicação dupla e paridade de tags; `actionlint` aprovado para `publish-backend.yml`. A publicação manual nos registros não foi executada nesta validação.
- As três páginas foram inspecionadas em 1440×900 e 390×844, nos temas claro e escuro: um único destino atual por página, nenhum overflow horizontal e um link para Títulos no rodapé.

## [1.12.0] — 2026-11-24

**Estado:** publicada em `main` pela PR #670. **Migration:** 054.

### Agenda do mentor

- Novo editor semanal carrega as regras do próprio mentor, permite múltiplas janelas, remoção/limpeza do dia, fuso IANA por dia e rascunhos independentes com indicação de alterações não salvas.
- `GET /mentorship/availability/mine` isola as regras por ator. O PUT existente mantém array e valida `HH:mm`, fuso, weekday 0–6, duração e sobreposição antes de substituir o dia; `[]` limpa somente o dia autenticado sem alterar sessões.
- Erros de validação/servidor são anunciados no formulário com foco e preservam rascunho. Falha ao carregar regras não produz falso empty state nem permite salvar sobre dados desconhecidos; retry restaura o editor.

### Google Calendar, e-mails e ICS

- Solicitação e confirmação oferecem link persistente da sessão; mentor recebe templates com saudação e corpo próprios. Confirmação envia Google Calendar e o mesmo `.ics` para mentor e mentorado.
- ICS usa UID estável, início/fim UTC, duração, CRLF e escape; Nodemailer recebe anexos opcionais sem alterar envios antigos. Falha de um destinatário não impede o outro nem reverte a sessão.
- Telas de mentor e mentorado mostram “Adicionar ao Google Calendar” somente em sessão confirmada. Lembrete mantém destinatários e ganha links.
- Correção adicional: `meetLink` e `cancelReason` passam a ser interpolados, eliminando tokens literais em e-mails de mentoria.

### Reembolsos com centavos

- Migration 054 converte `reimbursement_requests.amount` de integer para `numeric(10,2)`; entidade preserva número em reais na API, sem mudança de contrato. O `down` restaura integer com arredondamento de centavos e exige backup/avaliação após dados decimais.
- Valores como `0,01`, `10,50` e `1.234,56` permanecem com centavos; parsing pt-BR e persistência têm cobertura de regressão.

### Verificação e rollout

- Backend: build e 1.721 testes aprovados. Frontend: `astro check`, build e 1.359 testes aprovados. Scripts: 114 testes aprovados.
- `make astro-verify` e `make astro-verify-tenants` aprovados para o portal e os três tenants.
- E2E PostgreSQL no dump isolado: 2/2 jornadas, incluindo disponibilidade, validações 400/409, reserva concorrente e confirmação com provider mockado, links e ICS idêntico para ambos; nenhum SMTP real.
- Migration 054 validada up/down/up; inserção real de `10.50` retornou `numeric`. Bancos temporários removidos.
- Editor inspecionado com dados sintéticos em claro/escuro e mobile/desktop, sem overflow.
- Publicar backend/migration antes do frontend. O dump não possui overrides `mentorship-*`; nenhum envio de e-mail real foi executado.

## [1.11.0] — 2026-11-24

**Estado:** em integração na PR #670 para `main`, em draft até a conclusão dos gates. **Migration:** nenhuma.

### Home, apoiadores e aprendizado

- Novo carrossel junto à contagem de apoiadores alterna pessoas e empresas com dados públicos reais, sem valores de doações pessoais. Autoplay de 6 segundos, anterior/próximo, indicadores, pausa por interação/visibilidade/movimento reduzido e novo ciclo após ação manual.
- Empresa Amiga passa a declarar presença no banner rotativo da home entre seus benefícios, ao lado da vitrine, selo ativo e SortCoins.
- Hero da home alinha selo, título, descrição e CTAs ao mesmo eixo central. Estudar remove o cronograma 2026, prioriza mentorias/trilhas e preserva os três cursos históricos com seus posts.

### Navegação, mentorias e administração

- C4P usa diretamente `/eventos?recurso=c4p`; `/c4p` e `/c4p/` permanecem como redirects legados. O splat auto-referente que causava loop em `/assembleias` foi removido e há guarda contra reincidência.
- Slots e acompanhamento de mentoria exibem data no fuso da sessão e status em português, sem timestamp ISO cru ou fuso incorreto.
- Equipe, ONG e Comunidades ganham links contextuais entre estrutura, pessoas e integração.
- Admin de comunidades adota chips pt-BR, menu de ações, `DataTable`, skeleton e retry, preservando permissões, paginação e payloads.

### Conta e privacidade

- O selo de autosserviço sai do perfil público e passa à visão geral do membro; horas públicas zeradas não geram card vazio.
- Ausência de solicitação de exclusão com HTTP 200 e corpo vazio deixa de gerar erro de JSON. Exportação e revisão de exclusão preservam seus contratos.
- “Salvar visibilidade” não transborda mais sobre o card de comunicações promocionais.

### Insights 2026

- `/sobre/insights` apresenta a Codaqui como comunidade de comunidades, com eventos concluídos por ano/fonte, portais e apoio institucional.
- Métricas atuais derivam dos snapshots: eventos realizados, inscrições, usuários mensais somados no site, Discord dinâmico e WhatsApp 519. Rótulos e nota explicam que inscrições e usuários mensais não são pessoas únicas ou presenças verificadas.
- O sync social respeita atualização de baseline manual, permitindo substituir o fallback antigo do WhatsApp sem alterar contagens dinâmicas preservadas.

### Verificação

- Backend: build e 1.676 testes aprovados (2 skips preexistentes). Frontend: `astro check`, build e 1.334 testes aprovados; carrossel com 25 testes focados e admin de comunidades com 17 testes focados.
- Scripts: 114 testes aprovados. `make astro-verify` e `make astro-verify-tenants` aprovados para o portal e os três tenants.
- Testes dirigidos de redirects, navegação, privacidade, perfil, mentorias e agregação de eventos aprovados. Home, Estudar, carrossel, Insights e Conta inspecionados com fixtures nos temas claro/escuro e viewports mobile/desktop, sem overflow ou sobreposição.
- Carrossel: 39/39 verificações reais em Chromium, incluindo autoplay, reset, pausas, teclado, movimento reduzido e links. A ampliação da agenda do mentor permanece na fila documentada e não é apresentada como concluída nesta release.

## [1.10.1] — 2026-11-23

**Estado:** implementada em `develop`; PR #667 aberta para `main`. **Migration:** nenhuma.

### Correções de manutenibilidade

- Simplifica o checkout e os efeitos de ledger das doações empresariais únicas, sem alterar destinos, idempotência ou estados de pagamento; remove um `async` desnecessário do mock da jornada E2E.
- Reduz estado e deriva labels nas ilhas de doação e no suporte ao checkout, preservando retornos, confirmação e cancelamento.
- Centraliza a apresentação de loading dos KPIs de transparência e extrai a resolução do doador no recibo PDF, mantendo loading, erro, valores desconhecidos e dados do recibo.
- Separa a resolução de regras, valores e arquivos ignorados pelo detector Impeccable; normalização de aspas e globs preserva o comportamento anterior.

### Verificação

- Backend: build e 1.676 testes aprovados (2 skips preexistentes). Frontend: `astro check` e 1.298 testes aprovados.
- Jornada PostgreSQL em banco isolado restaurado do dump mais recente: doação empresarial única com Stripe mockado aprovada, sem cobrança real; banco temporário removido após o teste.
- As cinco refatorações possuem testes dirigidos; as regras do detector foram comparadas com a implementação anterior em cinco cenários. `make astro-verify` e `make astro-verify-tenants` aprovados para o portal e os três tenants.
- SonarCloud da PR #667: nenhum achado `OPEN` ou `CONFIRMED` no período de novo código após as correções; Quality Gate aprovado.

## [1.10.0] — 2026-11-23

**Estado:** implementada na branch `feat/company-one-time-donations`; PR #666 aberta para `develop`. **Migration:** nenhuma. **Issue:** #663.

### Doações empresariais únicas

- `POST /stripe/checkout-session/company/one-time` permite que o responsável por empresa `pending` ou `active` doe para Tesouro ou comunidade Integrada ativa, com CNPJ, `mode: payment`, PMC e retorno sanitizado. Demais status são bloqueados.
- O painel PJ oferece Doação única ou Assinatura mensal, preservando deep links e o CLUB Business. `?modo=empresa&apoio=unica` abre o fluxo avulso; retorno hosted confirma ou cancela corretamente.
- Doação pontual não altera status, assinatura, vitrine, selo, badges ou SortCoins. Não usa `recurring`, `subscription_data`, `setSubscriptionAmount` ou `customer_creation`, nem persiste novo customer.
- Ledger e transparência distinguem **Doação empresarial única** de assinatura, com comunidade e responsável. Minhas doações e o recibo PDF apresentam pagamento único corretamente.
- Identidade empresarial é compartilhada entre os fluxos; Tesouro/comunidades usam a mesma fonte de destinos do checkout PF.

### Verificação e rollout

- Backend: build e 1.676 testes aprovados (2 skips preexistentes). Frontend: `astro check` e 1.298 testes aprovados. `make astro-verify` e quatro builds multi-tenant aprovados; paridade de 646 URLs.
- Jornada PostgreSQL com dump isolado: `pending` → checkout → `unpaid` sem ledger → sucesso assíncrono → Tesouro/comunidade → Minhas doações, sem ativação ou patrocínio. Stripe totalmente mockado, sem cobrança real.
- Sete cenários visuais cobrem formulário mobile/desktop nos dois temas, sucesso, cancelamento e assinatura preservada, sem overflow.
- Publicar backend antes do frontend. Após integração em develop, abrir PR para main; nenhuma ativação ou cobrança real foi executada.

## [1.9.1] — 2026-11-23

**Estado:** implementada na branch `fix/frontend-trust-discovery`; PR #664 aberta para `develop`; release/deploy pendentes. **Migration:** nenhuma.

### Confiança e descoberta nas jornadas públicas

- Transparência global e por comunidade diferencia loading, erro, ausência de conta e zero retornado pela API. Falhas não produzem mais `R$ 0,00`: valores desconhecidos usam `—` e cada fonte tem retry independente.
- KPIs deixam de usar headings apenas para apresentação; o título do Discord passa a `h2`, preservando o variant visual.
- Cartões de comunidades usam `bg-action text-on-action` no chip e no CTA, corrigindo o contraste de 1,9:1 encontrado no tema escuro.
- Rodapé inclui **Empresas apoiadoras** (`/empresas`) e **Guia de Regex** (`/regex`), sem ampliar a navegação principal.

### Revisão e verificação

- Revisão Impeccable dual-agent confrontou o inventário com o código, 308 arquivos e 5 páginas em dois viewports; o relatório ficou em `.impeccable/critique/2026-11-23T15-18-16Z__docs-plans-frontend-jornadas-readme-md.md`.
- `astro check`, 160 arquivos/1.281 testes, build do portal, `make astro-verify` e `make astro-verify-tenants` aprovados. Paridade mantida: 646 URLs de referência e 35 extras informativas.
- `/comunidades`, `/eventos` e `/transparencia` verificadas em 390×844 e 1440×900, claro/escuro, sem overflow. O detector não repetiu `low-contrast` nem `skipped-heading` nesses alvos.
- Retries exercitados no build com respostas controladas: uma nova chamada por fonte, preservação das áreas válidas e zero legítimo renderizado. Nenhuma sessão autenticada ou mutação externa foi usada.
- Revisão independente do diff concluída sem achados críticos ou importantes; quatro sugestões menores ficaram registradas para follow-up.

## [1.9.0] — 2026-11-18

**Estado:** implementada em `develop`; integração em `main` e release/deploy pendentes. **Migration:** 053.

### C4P como recurso de atividades

- `POST /events/:id/c4p` e `/events/external/:eventKey/c4p` criam/reutilizam chamadas em rascunho com idempotência, transação e autorização da atividade. Migration 053 adiciona `externalActivationId` e unicidade por evento próprio/ativação externa, preservando campanhas legadas.
- Configurar recursos no admin deriva slug/nome, resume os recursos existentes e abre a curadoria atual. C4P sai do sidebar, mas `/admin/c4p` e a área do avaliador permanecem.
- O activate genérico rejeita alteração direta de C4P e preserva seu flag. A validação de referências usa o mesmo `EntityManager` da criação, evitando activation invisível fora da transação.
- Snapshot adiciona `externalEventKey` sem remover `event:{slug,title}`; atividades exibem submissão/resultado e `/eventos?recurso=c4p` combina com `source`, incluindo resultados públicos históricos. `/c4p` redireciona para essa visão.
- Header híbrido recupera Trilhas/Mentoria em Aprender e Projetos/Blog em Explorar, sem C4P dedicado, com popover/disclosures e `aria-current`.

### Verificação e rollout

- E2E PostgreSQL em dump isolado: migration 053 down/up, ativação própria/externa, repetição, submissão, avaliação, finalização e snapshot sem PII (22 testes).
- Backend: build e 1.645 testes aprovados (2 skips preexistentes). Frontend: `astro check` e 1.239 testes aprovados; scripts: 113 testes.
- `make astro-verify` e quatro builds multi-tenant aprovados. Nenhuma campanha real foi criada ou alterada.
- Publicar backend/migration → sync inicial de C4P → frontend → homologar atividade sintética com C4P antes de remover acesso operacional legado.

## [1.8.1] — 2026-11-18

**Estado:** implementada em `develop`; integração em `main` e release/deploy pendentes. **Migration:** nenhuma.

### Revisão visual dos anúncios institucionais

- Barra pública aproximada do mockup: apresentação compacta sem cartões, conteúdo alinhado ao cabeçalho, badge de severidade e link inline, com quebra natural no mobile e preservação de snapshot, links seguros, temas e estados vazio/erro.
- Validação com 154 arquivos/1.224 testes, `astro check`, gates codaqui e quatro tenants, além de inspeção Playwright em desktop/mobile e claro/escuro. Revisão independente sem achados críticos ou importantes.
- Mudança somente de frontend/documentação; não exige backend, migration ou sync novo.

## [1.8.0] — 2026-11-18

**Estado:** integrada em `main` pela PR #659; deploy e acompanhamento operacional conforme rollout da release. **Migration:** nenhuma.

### Fase 10.1 — Home e navegação por jornadas

- Home posiciona a Codaqui como associação de comunidades, com hero institucional, comunidades do snapshot, funcionamento do guarda-chuva, atividades futuras reais e formas de participação.
- Header, drawer e footer compartilham os links de Comunidades, Atividades, Transparência, Aprender e Apoiar, com CTA de integração, `aria-current` e destinos secundários preservados.
- Nenhum número, pessoa, link ou card ilustrativo dos mockups foi publicado; eventos inválidos/passados/cancelados são filtrados e há empty state real.

### Fase 10.2 — Transparência, perfil e mentoria

- `GET /communities/public/:slug/transparency` agrega eventos próprios/externos por `communityProjectKey`, participações confirmadas, certificados concedidos e somente horas aprovadas de `event_checkin` com visibilidade pública. Filtros anuais seguem o ano do evento.
- Transparência whitelabel coloca atividades e responsáveis antes das finanças, mantém o ledger existente, mostra o vínculo associativo e separa erros/retry das duas fontes. Não inventa atas ou horas comunitárias totais.
- `GET /members/by-handle/:handle/engagement` projeta somente comunidades ativas e mentoria vigente; `profileVisibility.designations=false` oculta pills, comunidades e CTA.
- Perfil conecta comunidades e mentoria; `/participe/mentoria?mentor=` aceita ID público do perfil ou handle, seleciona somente mentor presente no snapshot e fecha o fluxo até `requested`.
- Admin+mentor não é mais desviado da própria disponibilidade; `/admin/mentoria` oferece link ao painel pessoal e só busca membros ao abrir a edição de mentor.

### Fase 10.3 — Robustez administrativa

- `GET /companies/admin/members/:memberId/companies` consulta diretamente as empresas do responsável, sem depender das primeiras 100 da listagem geral.
- Stripe Search segue todos os cursores; cursor ausente/repetido, erro do provider ou excesso de 1.000 registros gera erro explícito em vez de lista parcial. Datas do painel usam pt-BR.
- Ilhas admin revisadas usam `resolveApiUrl`, `PaginationControls`, skeleton e retry, preservando filtros, envelopes e seleção de linhas por página.
- Jornada isolada com provider totalmente mockado validou empresa fora das primeiras 100, duas páginas, `converted` → `already_converted`, uma conversão/wallet e uma atualização de metadados. Nenhuma conversão real ocorreu.

### Verificação e limites operacionais

- Gates completos, builds multi-tenant, Playwright e jornadas PostgreSQL em dump isolado estão registrados nos planos da Fase 10.
- A conta `financeiromaringapost` possui empresa ativa sem customer/subscription/conversão vinculada. Os pagamentos mensais localizados no dump são doações avulsas por Checkout Session, não renovações de assinatura; portanto não são elegíveis à conversão. Não houve acesso Stripe autenticado nesta sessão nem alteração externa.
- Rollout: backend antes do frontend para as novas projeções; não há migration nem sync novo. Validar comunidade, perfil e disponibilidade reais após deploy, sem conversões não autorizadas.

**Estado:** implementada em `develop`; integração em `main` e release ainda pendentes. **Migration:** 052.

### Conversão de assinatura pessoal em apoio empresarial

- Admin converte uma assinatura pessoal mensal ativa sem novo checkout, cancelamento, refund, alteração de preço ou crédito retroativo.
- A mesma assinatura Stripe, customer, invoices, histórico e wallet pessoal são preservados; somente eventos futuros seguem os metadados empresariais.
- `GET /companies/admin/personal-subscriptions` lista candidatos mensais sem PII e `POST /companies/admin/subscription-conversions` executa a conversão com idempotência e recuperação.
- Migration 052 cria `company_subscription_conversions` com unique/lock por assinatura e estados `pending`/`completed`.
- Empresa existente preserva status; empresa nova permanece pendente, sem vitrine, selo ou badge automático.
- Wallet empresarial é criada sem transferir moedas pessoais.

### Configuração da empresa pelo admin

- Admin revisa nome legal, nome fantasia, logo e website e salva separadamente antes da conversão; empresa nova também informa CNPJ.
- `PATCH /companies/:id` aceita admin sem remover o acesso do responsável atual, usando update parcial para não sobrescrever vínculos Stripe.
- Logo e website usam HTTPS por URL compartilhada entre cadastro/edição/conversão, sem upload.
- Auditoria `company.profile_updated` e `company.subscription_converted` registra as ações de governo.

### Verificação

- Testes cobrem migration, candidatos, validações, empresa nova/existente, recuperação pós-Stripe, concorrência, UI e repetição idempotente.
- Jornada real em dump isolado: migration down/up, `converted` → `already_converted`, mesma assinatura, wallet criada, empresa pendente e somente uma atualização Stripe.
- Gates completos e revisão independente acompanham a entrega; conversão real depende de autorização e deploy.
- A revisão levou à omissão de campos opcionais vazios no PATCH de perfil e à rejeição explícita de requisições que misturam empresa existente e dados de empresa nova.

## [1.6.0] — 2026-11-17

**Estado:** implementada em `develop`; integração em `main` e release ainda pendentes. **Migration:** nenhuma.

### Importação manual da vitrine open source

- `/admin/projetos` permite escolher um item de `frontend/src/data/projects.ts` e abrir o formulário com nome/resumo e link de origem.
- A importação usa o `POST /projects` existente, sem backend ou migration nova; nenhum request ocorre antes de salvar.
- A URL GitHub é somente referência visual, nunca anexo. Entidade, ODS, datas, mentor e demais obrigações institucionais permanecem obrigatórios.
- A origem open source não é removida nem alterada; a extensão só se torna pública após ativação.

### Diagnóstico de disponibilidade de mentoria

- A página pública distingue mentor sem regra semanal de regras sem slots livres nas próximas quatro semanas.
- A área do mentor orienta que ao menos um horário semanal é necessário para oferecer sessões.
- Nenhuma regra é criada automaticamente; configurar a agenda real continua sendo ação operacional do mentor.
- Jornada isolada com fixtures sintéticas validou regra → slot → solicitação `requested` → slot ocupado.

### Verificação

- Testes cobrem helper, picker, importação manual, reset de estado, validação de proposta e diagnóstico de disponibilidade.
- Revisão e gates completos acompanham esta entrega.

## [1.5.0] — 2026-11-17

**Estado:** implementada em `develop`; integração em `main` e release ainda pendentes. **Migration:** nenhuma.

### Cadastro assistido de projetos de extensão

- Enriquece `GET /projects` com mentor principal e co-mentores atuais em lote e sem dados privados, reutilizando a busca pública de membros no formulário.
- Substitui UUIDs digitados por seleção por nome/handle, preservando vínculos e membros históricos na edição.
- Nomeia as 17 ODS, inicia metodologia `PjBL`, adiciona parceiros de apoio, orçamento calculado em centavos e anexos HTTPS.
- Valida campos obrigatórios, datas, ODS e cronograma no cliente antes do envio, preservando o rascunho mínimo.
- Sincroniza mentores somente por delta, sem fechar/recriar vínculos ou reenviar e-mail em edições idênticas; somente novo/trocado principal é notificado.
- Converte rejeição de anexo fora da allowlist em HTTP 400 com a mensagem do StorageService.

### Verificação

- Testes backend/frontend e `astro check` cobrem projeção, no-op, deltas, busca histórica, rascunho, centavos e erros de anexos.
- Jornada real em banco isolado com fixtures sintéticas: rascunho → proposta → edição idêntica sem churn/e-mail → mudança de co-mentor → ativação.
- Revisão independente concluída com correção do contrato HTTP da allowlist.
- Revisão SonarCloud do PR #656: nove achados resolvidos com chaves estáveis nas linhas dinâmicas, validação decomposta, operadores simplificados e fechamento de participantes em lote.

## [1.4.0] — 2026-11-17

**Estado:** integrada em `main` pelo PR #655; release e deploy ainda pendentes. **Migration:** nenhuma.

### Reconciliação financeira

- Adiciona `POST /stripe/reconcile-fee`, restrito a administradores, para consultar um PaymentIntent e criar somente a taxa Stripe ausente no ledger.
- Mantém idempotência por `stripe-fee:<balanceTransactionId>`, inclusive em chamadas repetidas ou concorrentes, e distingue `created`, `already_exists` e `no_fee`.
- Adiciona a aba **Taxas Stripe** em `/admin/lancamento`, com feedback de criação, taxa existente, ausência de taxa e falhas sem falso sucesso.
- Registra auditoria de governo `stripe.fee_reconciled` somente quando uma taxa é efetivamente criada.

### Documentação para agentes

- Reduz `AGENTS.md` a um ponto de entrada com comandos, invariantes e links, movendo as convenções detalhadas para `docs/modules/MONOREPO_OPERATIONS.md`.
- Atualiza os índices técnico e de planos e alinha a documentação das doações ao `referenceId` real com PaymentIntent puro (`pi_...`).

### Acompanhamento

- A doação live investigada possui taxa de R$ 8,37 confirmada no Stripe e ausente no dump. A correção do ledger de produção depende de deploy e execução manual da reconciliação; não foi realizada no branch.

## [1.3.0] — 2026-11-17

**Estado:** integrada em `main` pelo PR #655; release e deploy ainda pendentes. **Migration:** nenhuma.

### Páginas públicas

- `/sobre/equipe` mantém a curadoria institucional e enriquece perfis somente por URL/handle GitHub válido, sem associação por nome ou criação de placeholders no banco.
- A seção de mentores passa a usar o snapshot público ativo/vigente, com perfil `/@handle` somente quando disponível no mesmo build e empty state sem lista histórica.
- `/sobre/ong` consome o snapshot público de comunidades, exibe nível/selo efetivo e data de geração, e deriva portais da interseção entre comunidades elegíveis e `TENANTS`.
- As atas atuais apontam para `/assembleias`; o Drive permanece identificado como arquivo histórico.
- O loader de mentores passa a localizar o snapshot também pelo diretório de trabalho do build, corrigindo o empty state causado pelo bundling do Astro.

## [1.2.0] — 2026-11-17

**Release:** [v1.2.0-backend](https://github.com/codaqui/institucional/releases/tag/v1.2.0-backend) · **Integração:** [PR #654](https://github.com/codaqui/institucional/pull/654) · **Migration:** 051.

### Painéis e navegação

- `/membro` passa a usar quatro seções principais, filtros por chips e deep links compatíveis com aliases antigos.
- Participação e Apoio/financeiro consolidam blocos por tipo; o Início remove resumos financeiros duplicados e não apresenta a página corrente como total geral.
- A navegação administrativa é reorganizada em seis grupos, preservando autorização, busca, recolhimento e destinos existentes.
- “Próximos passos” dinâmicos e contadores de pendências não entraram nesta release; suas dependências estão registradas no roadmap 1.5.

### Privacidade

- Adiciona prévia local da visibilidade do perfil e exportação JSON autenticada, com rate limit por membro e projeções que excluem tokens e dados de terceiros.
- Adiciona solicitação revisada de exclusão de conta, com fila administrativa, histórico e única pendência por membro.
- Criar, cancelar ou concluir uma solicitação não desativa, anonimiza ou exclui a conta automaticamente.

### Acompanhamento

- A publicação do código e da migration está confirmada. Evidência de revisão jurídica/da diretoria não foi localizada nesta consolidação; esse acompanhamento não deve ser presumido.

## [1.1.0] — 2026-11-16

**Release:** [v1.1.0-backend](https://github.com/codaqui/institucional/releases/tag/v1.1.0-backend) · **Integração:** [PR #652](https://github.com/codaqui/institucional/pull/652) · **Migration:** 050.

### Mentoria

- Sincroniza `member_designations` e `mentor_profiles` na mesma transação, inclusive confirmação, revogação, vigência e recandidatura.
- Torna a candidatura atômica e reconcilia perfis existentes sem apagar histórico.
- Filtra o diretório público por designation ativa e vigente, corrigindo mentores aprovados que não apareciam no frontend.
- Melhora datas, fusos e status das sessões e permite ao mentor/admin vincular participantes a contas da plataforma por busca pública de membros.
- Preserva nome, e-mail, consentimento, status e horas históricas ao vincular uma conta.

### Eventos e blog

- Limita resumos de cards de eventos e normaliza descrições do Discord para evitar texto sem contenção.
- Exibe thumbnails decorativas nas listagens do blog quando o frontmatter ou o conteúdo já fornece imagem, sem alterar slugs ou Markdown canônico.

## [1.0.2] — 2026-11-16

**Release:** [v1.0.2-backend](https://github.com/codaqui/institucional/releases/tag/v1.0.2-backend) · **Integração:** [PR #650](https://github.com/codaqui/institucional/pull/650).

- Entrega a Onda 1 de UX: semântica de headings/landmarks, contraste, variante dark, filtros de eventos, deep links e acessibilidade de abas e botões.
- Padroniza confirmações destrutivas e guards/feedback no admin do C4P.
- Corrige aceite de avaliador, escape de busca, votos de avaliadores removidos, paginação da finalização, cálculo de progresso e filtro da vitrine/snapshot pela janela de submissão.
- Integra contribuições comuns com atribuição de coautoria preservada no histórico do Git.

## [1.0.1] — 2026-11-13

**Release:** [v1.0.1-backend](https://github.com/codaqui/institucional/releases/tag/v1.0.1-backend).

- Hotfix do crash-loop de produção: `C4pModule` importa `TurnstileModule` para resolver a dependência de `TurnstileGuard` durante o boot do NestJS.
- Permanece como follow-up de processo um teste de boot real na CI, sem overrides de guards, para cobrir essa classe de falha.

## [1.0.0] — 2026-11-13

**Release:** [v1.0.0-backend](https://github.com/codaqui/institucional/releases/tag/v1.0.0-backend) · **Integração:** [PR #639](https://github.com/codaqui/institucional/pull/639) · **Migration:** 049.

- Conclui o plano Codaqui 1.0.0 com o C4P integrado: campanhas, submissão pública com consentimento e Turnstile, importação CSV, avaliadores por designation, votos por critérios, dashboard, finalização, PDF e resultado público opt-in.
- Adiciona snapshot público do C4P, páginas de submissão/resultado/avaliação e gestão administrativa.
- Mantém notas, comentários e dados privados fora das projeções públicas.
- A campanha piloto real continua como acompanhamento operacional, separada da entrega técnica.

## Baseline do site e próximos marcos

- A release [v1.0.0 do site Astro](https://github.com/codaqui/institucional/releases/tag/v1.0.0), publicada em 2026-10-29, é a baseline anterior ao C4P; ela não é a mesma tag que `v1.0.0-backend`.
- **Fase 8 — páginas públicas conectadas ao banco:** próxima fase preparada em spec/plano, ainda não implementada.
- **Fase 8 — páginas públicas conectadas ao banco:** implementada em develop/1.3.0; integração em main pendente.
- **Fase 8b — projetos de extensão e patrocínio PJ:** candidata posterior, sem escopo aprovado.
- **Roadmap 1.5:** documento de propostas, não uma versão comprometida; reúne agregações de painéis que exigem novos contratos de backend.
- **Real Network:** visão exploratória de longo prazo, fora do backlog operacional e sem revisão nesta consolidação.

[1.3.0]: https://github.com/codaqui/institucional/tree/develop
[1.2.0]: https://github.com/codaqui/institucional/releases/tag/v1.2.0-backend
[1.1.0]: https://github.com/codaqui/institucional/releases/tag/v1.1.0-backend
[1.0.2]: https://github.com/codaqui/institucional/releases/tag/v1.0.2-backend
[1.0.1]: https://github.com/codaqui/institucional/releases/tag/v1.0.1-backend
[1.0.0]: https://github.com/codaqui/institucional/releases/tag/v1.0.0-backend
