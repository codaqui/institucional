<!-- AGENT-INDEX
purpose: Implementar copy de patrocínio e métricas reais de mentoria em Insights.
audience: Implementadores e revisores.
status: Aprovado em 2026-11-30; pronto para execução subagent-driven.
sections:
  - Global Constraints
  - Review Focus
  - Task 1 — patrocínio
  - Task 2 — insights
  - Task 3 — verificação
related-docs:
  - ../specs/2026-11-30-sponsorship-mentor-insights-design.md — desenho aprovado.
agent-protocol:
  - TDD; não inventar métricas nem alterar snapshots ou o mundo visual.
-->

# Sponsorship and Mentor Insights Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Explicar patrocínio por impacto e apresentar resultados reais de mentoria em Insights, preservando o mundo visual existente.

**Architecture:** Copy única no slide empresarial e dados de `loadMentorsIndex()` em Insights, reutilizando componentes atuais e sem backend novo.

**Tech Stack:** Astro 7, React 19, MUI v9, Vitest.

**Spec:** `docs/superpowers/specs/2026-11-30-sponsorship-mentor-insights-design.md`

## Global Constraints

- Frase aprovada: “Patrocínio que apoia educação, mentoria e comunidades.”
- Usar somente dados existentes do snapshot; vazio não gera métricas fictícias nem comparecimento inventado.
- Sem backend, migration, dependências, edição de `static/` ou alteração de versões.
- Preservar logo, tier, nome legal, site e mundo visual existentes.

## Review Focus

- Snapshot vazio: seção continua compreensível e não inventa taxa (Task 2).
- `noShowRate` sem sessões finalizadas/no-show: nenhuma taxa de comparecimento é exibida (Task 2).
- Dados por área: contagens reais, não duplicadas (Task 2).
- Slide empresarial preserva logo/tier/site e remove a lista antiga (Task 1).
- Desktop/mobile e claro/escuro sem overflow ou nova hierarquia incorreta (Task 3).

---

### Task 1: Copy de patrocínio

**Files:**
- Modify: `frontend/src/components/islands/SocialProofStrip.tsx` e `SocialProofStrip.test.tsx`.

**Interfaces:**
- Produces: lista de uma única mensagem “Patrocínio que apoia educação, mentoria e comunidades.”

- [ ] **Step 1: Write failing test.** Exigir a nova frase e ausência de “Vitrine na home”, “Selo enquanto o apoio estiver ativo” e “SortCoins na carteira”, preservando demais elementos.
- [ ] **Step 2: Run RED.** `cd frontend && npx vitest run src/components/islands/SocialProofStrip.test.tsx`; esperado FAIL pela copy antiga.
- [ ] **Step 3: Implement.** Substituir somente `SPONSOR_BENEFITS`.
- [ ] **Step 4: Run GREEN e suíte relacionada.**
- [ ] **Step 5: Commit.** `feat(home): destaca impacto do patrocínio`.

### Task 2: Mentoria em Insights

**Files:**
- Modify: `frontend/src/pages/sobre/insights.astro`.
- Create: `frontend/src/lib/mentor-insights.ts` e `mentor-insights.test.ts`.

**Interfaces:**
- Consumes: `loadMentorsIndex()` → `{ insights: { completed, activeMentors, areas, noShowRate } }`.
- Produces: `mentorAttendanceRate(insights): number | null`, com comparecimento somente quando `completed + noShow > 0`.

- [ ] **Step 1: Write failing tests.** Validar dados por área, CTA, hero/timeline, vazio e taxa null sem base; helper retorna `(1-noShowRate)*100` quando aplicável.
- [ ] **Step 2: Run RED.** `cd frontend && npx vitest run src/lib/mentor-insights.test.ts src/pages/sobre`; esperado FAIL porque não há seção/dados de mentoria.
- [ ] **Step 3: Implement.** Adicionar loader e seção própria com números reais, sessões por área e CTA `/participe/mentoria`; incorporar hero/timeline sem alterar o restante.
- [ ] **Step 4: Run GREEN e frontend tests.**
- [ ] **Step 5: Commit.** `feat(insights): apresenta resultados da mentoria`.

### Task 3: Verificação e PR

- [ ] Rodar `npm run test:scripts`, `make astro-verify` e `make astro-verify-tenants`; limpar artefatos.
- [ ] Browser desktop/mobile e claro/escuro na home e em Insights, com snapshots sintéticos: números presentes, vazio sem taxa, CTA e ausência da copy antiga.
- [ ] Commit dos documentos: `docs(mentoria): registra copy e insights`.
- [ ] Revisão independente e PR para `develop`, sem merge/deploy/dispatch adicional.
