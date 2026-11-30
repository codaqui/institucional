<!-- AGENT-INDEX
purpose: Corrigir os fluxos críticos do Admin em R4, separando hotfixes de comportamento operacional novo.
audience: Implementadores e revisores.
status: R4A (1.16.1) e R4B (1.17.0) concluídas; revisão final e checks da PR #675 verdes; aguardando revisão obrigatória para merge em main.
sections:
  - Contexto e estratégia
  - Global Constraints
  - R4A 1.16.1
  - R4B 1.17.0
  - Verificação e rollout
related-docs:
  - ../specs/2026-11-26-admin-operations-improvements-design.md — desenho aprovado.
  - ../../adrs/019-privacy-self-service.md — privacidade.
  - ../../modules/events/ROLES.md — matriz de permissões de eventos.
agent-protocol:
  - Reproduzir cada defeito em teste antes de corrigir; não executar ações reais de exclusão, cobrança, conversão ou publicação.
-->

# Admin Critical Flows R4 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans task-by-task. Steps use checkbox syntax.

**Goal:** Eliminar os defeitos confirmados de autopreservação, privacidade, mentoria, autorização e integridade financeira; depois completar as jornadas operacionais de revogação, navegação e publicação.

**Spec:** `docs/superpowers/specs/2026-11-26-admin-operations-improvements-design.md` (R4, estados/permissões e rollout).

## 1. Contexto e estratégia

O diagnóstico estático dos seis domínios encontrou defeitos com evidência de código. Cada task abaixo começa provando o defeito em ambiente local ou teste; se a premissa não se confirmar, o implementer registra a evidência e não altera o comportamento.

- **R4A — 1.16.1:** correções de segurança, perda de dados, concorrência e feedback quebrado. Migration 056 somente para preservar centavos em transferências.
- **R4B — 1.17.0:** revogação operável, permissões frescas no frontend, navegação de staff, notificação de cancelamento e snapshot de Comunidades.

### Contratos de decisão

- Autopreservação é imposta no backend, não apenas desabilitada na UI.
- `docs/modules/events/ROLES.md` é a matriz de autoridade para os acessos divergentes; nenhuma role global nova é criada.
- Revogação usa designations existentes; roles derivadas continuam não editáveis manualmente.
- Financeiro preserva dupla partida e `referenceId` único. Nenhuma chamada Stripe real é feita nesta execução; testes usam mocks e PostgreSQL descartável.
- Cancelamento por token usa rota explícita, sem heurística para distinguir UUID de token.
- `generatedAt` continua sendo data de conteúdo, nunca alegação de execução do workflow.

## 2. Global Constraints

- Nenhuma role global nova; `event_host` não passa a ser concedida artificialmente.
- Não alterar a máquina de status fora do necessário para atomicidade comprovada.
- Toda escrita financeira e de horas deve ser exactly-once sob concorrência e retry.
- Nenhuma exclusão, cobrança, transferência, conversão, emissão de certificado ou publicação real.
- Não editar `static/`; snapshots somente por API/scripts.
- Manter `ModalConfirm`, `AdminLoadFeedback`, `DataTable`, tokens e padrões existentes.
- TDD RED→GREEN e revisão independente por task; gates completos nas duas releases.
- Versões iguais nos manifests/lockfiles. R4A: 1.16.1; R4B: 1.17.0.
- Não fazer merge/deploy; push e PR somente após todas as fases.

## 3. R4A — Hotfix 1.16.1

### Task 1: Autopreservação e privacidade

**Files:** members controller/service/specs; `AdminHubApp.tsx` e testes; `AccountPrivacyActions.tsx`, `AccountDeletionRequests.tsx` e testes; ADR/docs se o texto divergir.

- [x] **Step 1: Reproduce.** Backend: self-PATCH removendo `admin` e self-PATCH com `isActive=false` devem falhar em RED; hoje são aceitos. Frontend: provar que a própria desativação não está bloqueada. Privacidade: status `completed`/`canceled` não é anunciado; rejeição de rede na fila deixa loading infinito.
- [x] **Step 2: Fix members.** Rejeitar self-demotion e self-deactivation no service/controller com erro 409 coerente, antes de salvar/auditar. UI desabilita a ação no próprio usuário e explica por quê. Admin continua podendo alterar outro membro; bootstrap não é contornado.
- [x] **Step 3: Fix privacy.** Anunciar separadamente solicitação pendente, cancelada e concluída conforme ADR 019. Capturar falhas de rede na fila admin com `finally`, Alert e retry; não perder a confirmação nem repetir conclusão.
- [x] **Step 4: Verify and commit.** Testes frontend/backend focados e suítes completas dos módulos. Commit: `fix(admin): protege contas e estados de privacidade`.

### Task 2: Integridade de mentoria

**Files:** mentorship controller/service, availability/sessions services, DTOs e specs; `MenteeSessionIsland.tsx` e testes; notifications somente na R4B.

- [x] **Step 1: Reproduce.** `confirmApplication` aceita designation de outro target e muta antes do 404; JWT+token no cancelamento usa o token como ID; `replaceAvailability` perde regras quando save falha após delete; dois `complete` paralelos podem creditar horas duas vezes.
- [x] **Step 2: Fix application/cancel.** Validar targetType/targetKey/designation e perfil antes de qualquer confirmação/role/audit. Criar rota explícita de cancelamento por token e usar essa rota na ilha; preservar cancelamento autenticado por ID e ownership existente.
- [x] **Step 3: Fix availability.** Executar delete+save em uma única transação e serializar substituições do mesmo mentor com lock apropriado; rollback restaura regras anteriores e concorrência não duplica/overlapa regras.
- [x] **Step 4: Fix completion.** Serializar a transição `CONFIRMED→COMPLETED` e a gravação de horas na mesma transação, com lock da sessão e suporte a EntityManager onde necessário. Duas chamadas concorrentes produzem uma conclusão e uma entrada de horas; retry sequencial permanece idempotente.
- [x] **Step 5: Verify and commit.** Unit + E2E PostgreSQL descartável para falha de save e concorrência. Commit: `fix(mentoria): protege transições e disponibilidade`.

### Task 3: Permissões de eventos e projeção pública de comunidades

**Files:** `events.service.ts` e specs/E2E; `CheckinApp`/CertificateCenter somente se a UI oferecer ação agora proibida; `communities.service.ts`, tipos públicos e testes/snapshot schema.

- [x] **Step 1: Lock the contract.** Em RED, staff checker/finance e `event_finance` global acessam registrations/orders/ledger/reimbursements além de ROLES.md; checker concede certificado/convite. Conceder selo expõe `sealNotes` e `sealGrantedById` em `/communities/public`.
- [x] **Step 2: Enforce ROLES.md.** Separar helpers de visualização/check-in/financeiro/certificado. Negar registrations/orders/ledger/reimbursements aos atores marcados ❌; manual certificate/invite somente organizer/admin/host. Check-in manual/scanner e idempotência ficam intactos. UI não renderiza ações proibidas.
- [x] **Step 3: Minimize public community data.** Remover campos internos de governança da projeção pública e dos snapshots sem removê-los de `/communities/manage`; testar que nenhum outro campo público muda.
- [x] **Step 4: Verify and commit.** Testes de autorização admin/organizer/host/checker/finance e projeção pública. Commit: `fix(admin): alinha permissões e exposição pública`.

### Task 4: Transferências e reembolsos atômicos

**Files:** transfers/reimbursements/ledger services/entities/specs; DTOs/frontend de transferência; migration 056; testes PostgreSQL.

- [x] **Step 1: Reproduce.** Falha após ledger em approve deixa request pendente com lançamento commitado; valor `75.50` vira inteiro; duas aprovações diferentes podem passar no mesmo saldo; reject/delete correm com approve; `numeric` string quebra `.toFixed`.
- [x] **Step 2: Share one transaction.** Permitir que LedgerService use o EntityManager da transação chamadora. Aprovação, lock de request/conta, verificação de saldo, ledger e status tornam-se atômicos. Nenhum ledger independente sobrevive ao rollback.
- [x] **Step 3: Preserve cents.** Migration 056 converte `account_transfer_requests.amount` para `numeric(10,2)` sem alterar valores inteiros existentes. DTO aceita no máximo duas casas; normalizar valores numeric da API e cálculos em centavos para evitar float/toFixed em strings.
- [x] **Step 4: Serialize lifecycle.** Lock/condições de status em approve/reject/delete impedem aprovação+rejeição e ressurreição por delete concorrente. Self-approval e `referenceId` único permanecem.
- [x] **Step 5: Verify and commit.** Concorrência com duas conexões, rollback real, centavos e migration up/down em DB descartável. Commit: `fix(financeiro): atomiciza transferências e reembolsos`.

### Task 5: Estornos e webhooks exactly-once

**Files:** events refund flow, Stripe service/specs, ledger references; testes de concorrência e webhook.

- [x] **Step 1: Reproduce.** Webhook-first + admin refund produz dois lançamentos; dois refunds admin paralelos chegam ao Stripe sem idempotency; falha transitória no webhook de doação retorna 200 e impede retry.
- [x] **Step 2: Deduplicate refund ledger.** Usar referência determinística derivada do refund Stripe real, compartilhada pelos caminhos admin/webhook, preservando gap para reembolsos parciais e unique 23505. Nenhum timestamp como identidade lógica.
- [x] **Step 3: Serialize admin refund.** Claim atômico/lock e idempotency key estável impedem dupla chamada Stripe em retry/concorrência. Falha externa deixa estado recuperável; webhook-first e admin-first convergem para o mesmo ledger.
- [x] **Step 4: Retry donation webhook.** Não reconhecer como processado quando a escrita falhar; propagar erro para o mecanismo de retry sem duplicar lançamentos já commitados.
- [x] **Step 5: Verify and commit.** Mocks Stripe + PostgreSQL descartável, ambas as ordens de evento e chamadas paralelas. Nenhum Stripe real. Commit: `fix(financeiro): deduplica estornos e reenvia webhooks`.

### Task 6: Release 1.16.1

- [x] Atualizar ambos os manifests/lockfiles para 1.16.1, CHANGELOG e docs/plans/README; documentar migration 056 e rollout backend/migration → Coolify → sync se aplicável → frontend.
- [x] Rodar `npm run test:scripts`, backend build/Jest, `make astro-verify`, `make astro-verify-tenants`.
- [x] E2E PostgreSQL: self-lockout negado, privacidade, mentoria concorrente, matriz de eventos, rollback/cêntimos/estornos. Browser: desktop/mobile e claro/escuro nas telas alteradas.
- [x] Limpar artefatos e revisar o range. Commit: `fix(admin): prepara hotfix dos fluxos críticos 1.16.1`.

## 4. R4B — Operação 1.17.0

### Task 7: Revogação e permissões frescas

**Files:** designations controller/service/guard/specs; members/designations frontend; Directorates/Communities Admin; auth controller/use-auth e testes.

- [x] **Step 1: Reproduce.** Admin não consegue descobrir/listar designations de outro membro nem revogar pela UI; `/auth/me` retorna roles antigas do JWT após revogação.
- [x] **Step 2: List/revoke safely.** Criar consulta administrativa paginada/filtrada por membro/alvo, autorizada com o mesmo escopo da revogação. UI lista designation ativa, confirma revogação com ModalConfirm, trata 404/409 e atualiza roles derivadas; responsible pode ser substituído sem chamada manual à API.
- [x] **Step 3: Refresh auth.** `/auth/me` projeta dados atuais do membro no mesmo shape público, sem vazar campos; use-auth revalida ao focar a janela e após mutations de role/designation. Backend continua rejeitando na primeira request após revogação/desativação.
- [x] **Step 4: Verify and commit.** E2E grant→list→revoke→role removida/audit/idempotência e testes de foco/refresh. Commit: `feat(admin): operacionaliza revogação e permissões atuais`.

### Task 8: Navegação, cancelamento e snapshot de Comunidades

**Files:** AppNavIsland/NavbarAuth e testes; mentorship sessions/notifications e specs; SnapshotStatus e CommunitiesAdminApp/testes; docs de operação.

- [x] **Step 1: Reproduce.** Staff host/checker sem role global não vê Check-in e cai em `/admin`; mentor não é notificado de cancelamento; Comunidades informa apenas “salva” sem publicação diferida.
- [x] **Step 2: Staff navigation.** Usar o escopo real de staff/check-in existente para mostrar a rota correta e evitar o hub admin-only; esconder scanner para finance e ações já proibidas na R4A. Não criar role global.
- [x] **Step 3: Notify both parties.** Após commit do cancelamento, notificar mentor e mentorado com templates existentes; falha de notificação não desfaz cancelamento e não duplica em retry.
- [x] **Step 4: Community snapshot.** Estender SnapshotStatus para `/communities/index.json`, reutilizando generatedAt. Salvar perfil/nível/selo/responsible informa próxima sincronização, sem dispatch; acesso restrito não busca status administrativo indevidamente.
- [x] **Step 5: Verify and commit.** Testes de navegação por staff, notificação pós-commit e snapshot. Commit: `feat(admin): fecha jornadas operacionais`.

### Task 9: Release 1.17.0, revisão final e PR

- [x] Atualizar ambos os manifests/lockfiles para 1.17.0, CHANGELOG, docs/plans/README e status deste plano; migration adicional: nenhuma.
- [x] Rodar todos os gates completos e as jornadas PostgreSQL/browser dos pontos R4B, incluindo staff, revogação e Comunidades em desktop/mobile e claro/escuro.
- [x] Revisão independente de todo `main...develop`, correção de Critical/Important, push com `endersonmenezes`, PR #675 para `main`, CI/Sonar verdes. Nenhum merge/deploy executado.

## 5. Minors deliberadamente fora do caminho obrigatório

Permanecem registrados para triagem futura: lembretes D-1, avaliação repetida, validação de consentimento/fusos exóticos, duplicidade de candidaturas históricas, campos redundantes de privacidade, retry extra em telas de membro, heurística financeira de exportação, seleção em lote entre abas, validade inconsistente de selo em dados impossíveis via API, validação adicional de logoUrl, e documentação de evidências E2E/HAR. Eles não justificam atrasar os Critical/Important acima; se uma correção R4 tocar o mesmo código, o implementer deve avaliar o menor ajuste seguro sem ampliar o escopo.
