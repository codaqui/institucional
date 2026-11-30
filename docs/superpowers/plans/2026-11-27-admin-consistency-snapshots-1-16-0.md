<!-- AGENT-INDEX
purpose: Padronizar confirmações, acesso e publicação por snapshots na release 1.16.0.
audience: Implementadores e revisores.
status: Implementação concluída em develop/1.16.0 (Tasks 1–4, commit de0afaaa3b2d); release aguardando revisão final e PR para main.
sections:
  - Global Constraints
  - Review Focus
  - Task 1
  - Task 2
  - Task 3
  - Task 4
related-docs:
  - ../specs/2026-11-26-admin-operations-improvements-design.md — desenho aprovado.
agent-protocol:
  - Executar com TDD; não disparar workflows nem deploy sem autorização.
-->

# Admin Consistency and Snapshots 1.16.0 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Padronizar ações críticas e acesso no Admin, além de explicar quando o conteúdo público foi atualizado sem confundir data do snapshot com data da última execução do workflow.

**Architecture:** `ModalConfirm` substitui confirmações nativas. Um componente `SnapshotStatus` lê o snapshot estático e apresenta somente seu `generatedAt`, enquanto o feedback de salvamento informa que a próxima sincronização é necessária. Permissões continuam no backend.

**Tech Stack:** React 19, MUI v9, Vitest, NestJS, PostgreSQL.

**Spec:** `docs/superpowers/specs/2026-11-26-admin-operations-improvements-design.md`

## Global Constraints

- Nenhuma role nova; Anúncios continua admin-only no backend.
- `generatedAt` significa data do conteúdo público, não data da última execução do sync.
- Salvar na API não implica publicação imediata; o workflow manual/diário é explicado, não disparado.
- Substituir somente `window.confirm` em Projetos, Entidades, Eventos e Universitário.
- Não alterar contratos de status, ledger ou permissões.
- Frontend/backend: 1.16.0; migration: nenhuma.

## Review Focus

- Cancelar confirmação não executa mutação; confirmar executa uma única vez; teste na Task 1.
- Não admin em Anúncios vê acesso negado, não formulário; teste na Task 2.
- `generatedAt` válido aparece como data do conteúdo; ausência/erro não inventa timestamp; teste na Task 3.
- Erro de carga e empty state não aparecem juntos; teste na Task 3.
- `draft→proposed` fora de Extensão sem resumo é rejeitado; teste na Task 3.
- Desktop/mobile e claro/escuro preservam acesso às ações; verificação na Task 4.

---

### Task 1: Confirmações compartilhadas

**Files:**
- Modify: `ProjectsAdminApp.tsx`, `EntitiesAdminApp.tsx`, `EventosAdminApp.tsx`, `UniversitiesAdminApp.tsx` e testes correspondentes.

**Interfaces:**
- Consumes: `ModalConfirm` existente com `onConfirm`, `loading`, `variant` e `error`.

- [ ] **Step 1: Write failing interaction tests**

Para cada módulo, abrir a ação crítica e provar que cancelar não chama API e confirmar chama uma vez. Cobrir Ativar/Cancelar Projeto, Encerrar Parceria, Recalcular Vagas e Rejeitar Candidatura.

- [ ] **Step 2: Run tests to verify they fail**

Run: `cd frontend && npx vitest run src/components/islands/admin`
Expected: FAIL porque o fluxo atual usa `window.confirm`.

- [ ] **Step 3: Implement ModalConfirm**

Guardar o alvo e usar `ModalConfirm` com variante coerente e loading pelo estado já existente. Remover os `window.confirm` correspondentes sem alterar payloads.

- [ ] **Step 4: Run interaction tests**

Run: `cd frontend && npx vitest run src/components/islands/admin`
Expected: todos PASS.

- [ ] **Step 5: Commit**

```bash
git add frontend/src/components/islands/admin
git commit -m "feat(admin): padroniza confirmações críticas"
```

### Task 2: Acesso direto a Anúncios

**Files:**
- Modify: `AnnouncementsAdminApp.tsx`, `AnnouncementsAdminApp.test.tsx`

**Interfaces:**
- Consumes: `ready`, `isLoggedIn`, `isAdmin` do `useAuth`.

- [ ] **Step 1: Write failing access tests**

Com usuário logado não-admin, afirmar aviso de acesso restrito e ausência de “Novo anúncio”. O mock não deve consultar `/announcements/admin`.

- [ ] **Step 2: Run tests to verify they fail**

Run: `cd frontend && npx vitest run src/components/islands/admin/announcements/AnnouncementsAdminApp.test.tsx`
Expected: FAIL porque a tela e o botão aparecem sem checagem.

- [ ] **Step 3: Implement access feedback**

Após `ready`, não autenticado redireciona; não admin recebe Alert de acesso restrito sem carregar dados. Backend permanece admin-only.

- [ ] **Step 4: Run access tests**

Run: `cd frontend && npx vitest run src/components/islands/admin/announcements/AnnouncementsAdminApp.test.tsx`
Expected: todos PASS.

- [ ] **Step 5: Commit**

```bash
git add frontend/src/components/islands/admin/announcements
git commit -m "fix(admin): restringe acesso direto a anúncios"
```

### Task 3: SnapshotStatus e validações residuais

**Files:**
- Create: `frontend/src/components/islands/admin/ui/SnapshotStatus.tsx` e teste.
- Modify: `ProjectsAdminApp.tsx`, `AnnouncementsAdminApp.tsx` e testes.
- Modify: `backend/src/projects/projects.service.ts` e spec.

**Interfaces:**
- Produces: `SnapshotStatus({ path: '/projects/index.json' | '/announcements/index.json' })`, lê `generatedAt` e informa data do conteúdo público.

- [ ] **Step 1: Write failing snapshot and validation tests**

`generatedAt` válido formata data; erro não mostra timestamp. Empty state não renderiza com `loadError`. Backend rejeita Campanha `draft→proposed` sem resumo antes de salvar.

- [ ] **Step 2: Run tests to verify they fail**

Run: `cd frontend && npx vitest run src/components/islands/admin && cd ../backend && npx jest --runInBand src/projects/projects.service.spec.ts`
Expected: FAIL porque não há status compartilhado e update aceita proposta sem resumo.

- [ ] **Step 3: Implement status and validation**

Buscar snapshot same-origin, mostrar `generatedAt` como “Conteúdo público atualizado em…”, omitir em erro. Usar nos dois módulos. Empty state somente sem `loadError`. Reutilizar a regra de resumo do create em update fora de Extensão ao propor.

- [ ] **Step 4: Run snapshot and validation tests**

Run: `cd frontend && npx vitest run src/components/islands/admin && cd ../backend && npx jest --runInBand src/projects`
Expected: todos PASS.

- [ ] **Step 5: Commit**

```bash
git add frontend/src/components/islands/admin backend/src/projects
git commit -m "feat(admin): explicita publicação por snapshots"
```

### Task 4: Release 1.16.0, gates e PR

**Files:**
- Modify: `frontend/package.json`, `frontend/package-lock.json`
- Modify: `backend/package.json`, `backend/package-lock.json`
- Modify: `CHANGELOG.md`
- Modify: `docs/plans/README.md`

**Interfaces:**
- Consumes: Tasks 1–3 concluídas.

- [ ] **Step 1: Update release metadata**

Usar 1.16.0. Documentar confirmações, acesso, `SnapshotStatus`, ausência de migration e rollout backend → sync → frontend.

- [ ] **Step 2: Run all gates**

Run: `npm run test:scripts && cd backend && npm run build && npx jest --silent`
Run: `cd .. && make astro-verify && make astro-verify-tenants`
Expected: todos exit 0; limpar artefatos.

- [ ] **Step 3: Verify real journeys and UI**

PostgreSQL: proposta sem resumo rejeitada e acesso de Anúncios inalterado. Browser: quatro confirmações, acesso negado e `SnapshotStatus` em desktop/mobile, claro/escuro, sem overflow.

- [ ] **Step 4: Independent review and publish**

Revisão independente do range, correção de Critical/Important, push da `develop` e PR para `main` ou URL de comparação se a conta EMU bloquear. Não fazer merge ou deploy.

- [ ] **Step 5: Commit**

```bash
git add CHANGELOG.md docs/plans/README.md docs/superpowers/plans/2026-11-27-admin-consistency-snapshots-1-16-0.md frontend/package.json frontend/package-lock.json backend/package.json backend/package-lock.json
git commit -m "feat(admin): prepara consistência e snapshots 1.16.0"
```
