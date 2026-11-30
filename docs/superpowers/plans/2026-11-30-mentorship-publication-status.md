<!-- AGENT-INDEX
purpose: Implementar indicador de sincronização pendente no Admin de mentoria.
audience: Implementadores e revisores.
status: Aprovado em 2026-11-30; pronto para execução.
sections:
  - Global Constraints
  - Review Focus
  - Task 1 — backend
  - Task 2 — frontend
  - Task 3 — verificação
related-docs:
  - ../specs/2026-11-30-mentorship-publication-status-design.md — desenho aprovado.
agent-protocol:
  - TDD; não disparar workflow adicional nem editar static manualmente.
-->

# Mentorship Publication Status Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Informar no Admin de mentoria quando alterações ainda não estão no snapshot público, sem alertas falsos baseados apenas na idade do snapshot.

**Architecture:** Um endpoint admin-only calcula a maior data de alteração entre os perfis elegíveis à projeção pública e suas disponibilidades (mesma regra do snapshot, em ponto único). `SnapshotStatus` compara essa data ao `generatedAt` estático e apresenta publicado, pendente ou snapshot ausente. Somente mutações com efeito público sinalizam pendência; desativações/remoções saem do ar pelo sync normal, sem alerta permanente.

**Tech Stack:** NestJS 11, TypeORM, React 19, MUI v9, Vitest, PostgreSQL descartável.

**Spec:** `docs/superpowers/specs/2026-11-30-mentorship-publication-status-design.md`

## Global Constraints

- Nenhuma role, migration, mudança de contrato atual ou dado pessoal novo na resposta.
- Não disparar workflow adicional e não editar `static/` manualmente.
- Snapshot ausente nunca inventa timestamp; data inválida não acusa pendência.
- Reutilizar `SnapshotStatus`, guards e padrões existentes; nenhuma dependência nova.
- Não alterar versões de release neste plano; o mantenedor decide a release que receberá o indicador.

## Review Focus

- Perfil alterado depois da disponibilidade: maior data prevalece (Task 1).
- Disponibilidade alterada depois do perfil: maior data prevalece (Task 1).
- Edição em perfil inativo/placeholder ou sem designation vigente: não gera pendência — `latestMutationAt` cobre somente perfis elegíveis à projeção pública e suas disponibilidades (Task 1).
- Alteração exatamente igual ao `generatedAt`: não é pendente (Task 2).
- Snapshot ausente com alteração: pendente sem data inventada (Task 2).
- Snapshot ausente sem alteração: nenhum alerta de pendência (Task 2).

---

### Task 1: Endpoint de alteração mais recente

**Files:**
- Modify: `backend/src/mentorship/mentorship.service.ts`, `mentorship.controller.ts` e specs correspondentes.

**Interfaces:**
- Produces: `GET /mentorship/publication-status` admin-only → `{ latestMutationAt: string | null }`, calculado somente sobre perfis elegíveis à projeção pública (perfil ativo, membro ativo, designation `mentor @ program('mentoria')` vigente) e as disponibilidades desses perfis.

- [ ] **Step 1: Write failing tests.** Cobrir ausência de dados, perfil mais recente, disponibilidade mais recente, exigência de admin e a restrição: perfil inativo/placeholder com timestamp mais novo não gera pendência.
- [ ] **Step 2: Run RED.** `cd backend && npx jest --runInBand src/mentorship/mentorship.service.spec.ts src/mentorship/mentorship.controller.spec.ts`; esperado FAIL porque o endpoint não existe.
- [ ] **Step 3: Implement.** Extrair a elegibilidade pública do snapshot para um ponto único do serviço e consultar somente `max(updatedAt)` das linhas elegíveis nas duas tabelas, serializando ISO ou null e reutilizando `assertAdmin`. Mutações fora da projeção retornam null; desativações/remoções seguem o sync normal sem alerta permanente.
- [ ] **Step 4: Run GREEN e integração.** Mesmo comando; incluir prova PostgreSQL descartável se o padrão existente permitir.
- [ ] **Step 5: Commit.** `feat(mentoria): expõe alteração mais recente de publicação`.

### Task 2: Indicador no Admin

**Files:**
- Modify: `frontend/src/components/islands/admin/ui/SnapshotStatus.tsx` e teste.
- Modify: `frontend/src/components/islands/admin/mentorship/MentorshipAdminApp.tsx` e teste.

**Interfaces:**
- Consumes: endpoint da Task 1.
- Produces: `SnapshotStatus({ path, latestMutationAt? })` com `/mentors/index.json` suportado.

- [ ] **Step 1: Write failing tests.** Publicado, posterior, igual, snapshot ausente com/sem alteração e data inválida.
- [ ] **Step 2: Run RED.** `cd frontend && npx vitest run src/components/islands/admin/ui/SnapshotStatus.test.tsx src/components/islands/admin/mentorship`; esperado FAIL porque path/props não existem.
- [ ] **Step 3: Implement.** Buscar status admin e snapshot, comparar datas válidas e apresentar texto acessível: “Sincronização pendente”, “Conteúdo público atualizado em…” ou ausência do snapshot.
- [ ] **Step 4: Run GREEN.** Mesmo comando; toda a suíte Admin depois.
- [ ] **Step 5: Commit.** `feat(mentoria): sinaliza sincronização pendente no admin`.

### Task 3: Verificação e revisão

- [ ] Rodar `npm run test:scripts`, backend build/Jest e `make astro-verify`/`make astro-verify-tenants`; limpar artefatos.
- [ ] Validar PostgreSQL real e browser desktop/mobile, claro/escuro: publicado, pendente e snapshot ausente, sem expor PII.
- [ ] Revisão independente do diff, correção de Critical/Important e PR para `develop`; não fazer merge/deploy ou dispatch adicional.
