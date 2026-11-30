<!-- AGENT-INDEX
purpose: Roadmap pós-1.0.0 do monorepo Codaqui — releases concluídas, próxima fase preparada, candidatos não aprovados e pendências operacionais.
audience: Presidência, mantenedores e AI agents planejando o pós-1.0.0.
status: Revisado em 2026-11-30; linha atual mergeada até 1.17.0 pela PR #675; sequência 1.18.0–1.22.0 planejada com gates próprios e nenhuma execução automática.
sections:
  - Estado das releases
  - Sequência planejada 1.18.0–1.22.0
  - Fases concluídas
  - Fase 8 concluída
  - Candidatos posteriores
  - Painéis adiados
  - Pendências operacionais
  - Como propor uma nova fase
related-docs:
  - ../../../CHANGELOG.md — ordenação completa das releases 1.0.0 em diante.
  - ../README.md — classificação de todos os planos.
  - ../codaqui-1-5/README.md — painéis que exigem agregações/backend novo.
  - ../../superpowers/specs/2026-11-17-public-pages-design.md — design da Fase 8.
  - ../../superpowers/plans/2026-11-17-public-pages.md — plano TDD concluído da Fase 8.
agent-protocol:
  - A Fase 8 está integrada em main e a Fase 8b.1 implementada em develop; P6/P7 continuam não aprovados e exigem specs próprias.
  - Fases e “1.5” são rótulos de organização, não versões garantidas; revalidar código e escopo antes de executar.
  - Real Network é visão exploratória e não integra este backlog.
-->

# Fases pós-1.0.0 — roadmap consolidado

## Estado das releases

| Versão | Entrega principal | Evidência |
|---|---|---|
| 1.0.0 | C4P integrado, migration 049 | PR #639 e `v1.0.0-backend`, 13/11. |
| 1.0.1 | Hotfix de DI do `TurnstileGuard` no boot do C4P | `v1.0.1-backend`, 13/11. |
| 1.0.2 | Onda 1 de UX e hardening do C4P | PR #650 e `v1.0.2-backend`, 16/11. |
| 1.1.0 | Ciclo de mentoria, migration 050; inclui também correções de eventos/blog | PR #652 e `v1.1.0-backend`, 16/11. |
| 1.2.0 | Painéis e autosserviço de privacidade, migration 051 | PR #654 e `v1.2.0-backend`, 17/11. |
| 1.3.0 | Fase 8 — páginas públicas conectadas às projeções | PR #655 em main; release/deploy pendente. |
| 1.4.0 | Reconciliação idempotente de taxas Stripe e guia leve de agentes | PR #655 em main; reconciliação em produção após deploy. |
| 1.5.0 | Fase 8b.1 — cadastro assistido de projetos de extensão | Implementada em develop; release/deploy pendente. |
| 1.6.0 | Fase 8b.2 — importação manual da vitrine e diagnóstico de disponibilidade de mentoria | Implementada em develop; release/deploy pendente. |
| 1.7.0 | Fase 8b.3 — conversão de assinatura pessoal e configuração de empresas pelo admin | Implementada em develop com migration 052; release/deploy e conversão real pendente. |
| 1.8.0 | Fases 10.1–10.3 — Home por jornadas, transparência/perfil e robustez admin | Integrada em main pela PR #659; sem migration; acompanhamento operacional conforme rollout. |
| 1.8.1 | Revisão visual dos anúncios institucionais | Implementada em develop; sem migration; release/deploy pendente. |
| 1.9.0 | C4P como recurso de atividades | Implementada em develop com migration 053; publicar backend/migration, sincronizar e homologar antes do frontend. |
| 1.9.1 | Confiança e descoberta nas jornadas públicas | Implementada sem migration; PR #664 aberta para develop; release/deploy pendente. |

O [changelog](../../../CHANGELOG.md) é a fonte ordenada das mudanças. Frontend e backend passam a compartilhar a versão de produto; a tag histórica `-backend` não implica versionamento independente do frontend.

## Sequência planejada 1.18.0–1.22.0

Sequência proposta em 2026-11-30. As versões são intenções de roadmap; cada release só é implementada após revisar o plano e concluir suas ratificações específicas.

| Versão | Escopo e documento | Condição de entrada |
|---|---|---|
| **1.18.0** | [Links, descoberta e robustez](../superpowers/plans/2026-11-30-links-discovery-1-18-0.md) | Revisão do plano e decisão sobre `/design-system`; sem migration. |
| **1.19.0** | [UI/UX de eventos](../superpowers/plans/2026-11-30-events-uiux-1-19-0.md) | Ratificar D1–D5; revalidar dores históricas; sem migration prevista. |
| **1.20.0** | [Sync de eventos — Camada 3](../superpowers/plans/2026-11-30-events-sync-layer3-1-20-0.md) | Ratificação de segurança D1–D5 e revalidação após 1.19.0; sem migration. |
| **1.21.0** | [Pendências por papel e Censo Codaqui](../superpowers/plans/2026-11-30-member-journeys-census-1-21-0.md) + [design](../superpowers/specs/2026-11-30-member-journeys-census-design.md) | Ratificação de produto, privacidade/jurídico e diretoria; migration 057 planejada. |
| **1.22.0** | [Consolidação e inventário do frontend](../superpowers/plans/2026-11-30-frontend-consolidation-1-22-0.md) | Revisar as mudanças até 1.21.0, revalidar âncoras e exigir o gate de links da 1.18.0; sem migration. |

Nenhum documento acima autoriza merge, deploy, dispatch de produção, coleta de respostas reais ou exclusão de dados. O Censo publica somente agregados com coorte mínima de 10 e nunca transforma resposta opcional em pendência.

## Fases concluídas

### Fase 7.1 — Eventos e prévia do blog

**Publicada na linha 1.1.0.** Normalização de descrições do Discord, contenção de resumos nos cards de eventos e thumbnails decorativas do blog. Spec/plano: `docs/superpowers/specs/2026-11-16-fase-7-1-eventos-blog-design.md` e `docs/superpowers/plans/2026-11-16-fase-7-1-eventos-blog.md`.

### Fase 7.2 — Consistência do fluxo de mentoria

**Publicada em 1.1.0, migration 050, PR #652.** Sincronização transacional de designation/perfil, candidatura atômica, vigência no snapshot, apresentação das sessões e vínculo manual de participantes a contas da plataforma. Spec/plano: `docs/superpowers/specs/2026-11-16-mentorship-lifecycle-design.md` e `docs/superpowers/plans/2026-11-16-mentorship-lifecycle.md`.

### Fase 9 — UX dos painéis e privacidade

**Publicada em 1.2.0, migration 051, PR #654.** Quatro seções no painel do membro, filtros por chips, consolidação financeira, seis grupos admin, prévia de privacidade, exportação JSON e solicitação revisada de exclusão. Spec/plano: `docs/superpowers/specs/2026-11-16-fase-9-paineis-design.md` e `docs/superpowers/plans/2026-11-16-fase-9-paineis.md`.

A evidência de revisão jurídica/da diretoria não foi localizada nesta consolidação e não deve ser presumida.

## Fase 8 concluída — páginas públicas conectadas ao banco

**Implementada com versão compartilhada 1.3.0 e integrada em `main` pelo PR #655; release/deploy ainda pendente.**

- **P3 — `/sobre/equipe`:** Diretoria/Membros/Alumni mantêm curadoria local e enriquecimento por GitHub handle com `loadPublicMembers()`; sem match, preservam fallback local sem criar conta. Mentores vêm somente do snapshot público ativo/vigente.
- **P4 — `/sobre/ong`:** comunidades usam `loadCommunitiesIndex()`, com nível/selo efetivo e data do snapshot; portais são a interseção do registro elegível com `TENANTS`, usando o domínio configurado.
- **Correção associada:** o loader de mentores agora encontra o snapshot após o bundling do Astro, com teste de regressão; o smoke do `dist/` confirmou o mentor real renderizado.
- **Limites preservados:** sem migration, backend, membership automático, alteração de APIs ou consolidação global de `data/communities.ts`.

Documentos: [design](../../superpowers/specs/2026-11-17-public-pages-design.md) e [plano TDD](../../superpowers/plans/2026-11-17-public-pages.md). As Fases 8b e 10 posteriores estão registradas acima; candidatos seguintes continuam exigindo ratificação.

## Candidatos posteriores

### Fase 8b — Projetos de extensão e patrocínio PJ (P12/P6/P7 implementados)

P12 foi recortado como **Fase 8b.1 — cadastro assistido de extensão**, com [spec](../../superpowers/specs/2026-11-17-extension-project-assisted-design.md) e [plano TDD](../../superpowers/plans/2026-11-17-extension-project-assisted.md) revisados por builder check. A implementação em `develop` inclui busca/preservação de mentores, sincronização por delta, ODS, parceiros, orçamento e anexos, com jornada real validada em banco isolado. P6 e P7 continuam sem aprovação e exigem specs próprias.

| Item | Escopo a revalidar |
|---|---|
| P12 Cadastro assistido de extensão | Busca de mentores/coMentores sem UUID digitado, ODS com nomes, metodologia pré-preenchida, validações no formulário e campos já modelados que não aparecem na UI. Área CNPq exige decisão de produto/backend antes de promessa. |
| P6 Projetos atuais → extensão | Repositórios open source permanecem vitrine separada, salvo se receberem entidade jurídica, ODS, datas, mentor e demais dados obrigatórios; não converter automaticamente. |
| P7 Assinatura pessoal → apoio empresarial | Fluxo administrativo auditado para vincular/criar empresa sem apagar histórico Stripe; revalidar o caso real em dump isolado antes da spec. |

P6 foi recortado como **Fase 8b.2 — vitrine open source para extensão**, com [spec](../../superpowers/specs/2026-11-17-open-source-extension-design.md) e [plano TDD](../../superpowers/plans/2026-11-17-open-source-extension.md) revisados por builder check sem lacunas. A implementação em `develop` usa seleção manual e o formulário existente, sem remover a origem ou converter automaticamente. P7 continua sem aprovação e exige spec financeira própria.

P7 foi recortado como **Fase 8b.3 — assinatura pessoal para apoio empresarial**, com [spec](../../superpowers/specs/2026-11-17-personal-to-business-design.md) e [plano TDD](../../superpowers/plans/2026-11-17-personal-to-business.md). A implementação em `develop` aceita somente assinaturas mensais, mantém empresa nova pendente e permite ao admin configurar nome legal/fantasia, logo e website com salvamento separado e update parcial. A conversão preserva a mesma assinatura, usa migration 052 e foi validada em banco isolado com repetição idempotente.

A divisão entre projetos e patrocínio pode virar specs/PRs independentes. Não usar dados reais do dump em fixtures ou documentação.

### Fase 10 — Jornadas, transparência e robustez administrativa (implementada em 1.8.0)

- **10.1:** Home e navegação posicionam a Associação como guarda-chuva de comunidades, com dados reais e sem números fictícios dos mockups.
- **10.2:** transparência whitelabel agrega atividades por comunidade e horas somente de eventos; perfil público respeita designations e fecha o fluxo de mentoria por deep link. Admin+mentor configura a própria disponibilidade.
- **10.3:** empresas por responsável não dependem da primeira página, Stripe Search percorre cursores com falha explícita e tabelas admin usam API resolvida, paginação acessível, skeleton e retry.

Documentos: [design](../../superpowers/specs/2026-11-18-journeys-mockups-design.md) e planos [10.1](../../superpowers/plans/2026-11-18-home-journeys.md), [10.2](../../superpowers/plans/2026-11-18-community-transparency-profile.md) e [10.3](../../superpowers/plans/2026-11-18-admin-robustness.md). Não há migration nem sync novo; backend deve preceder o frontend no rollout. A tabela agregada da Home, atas por comunidade, painéis dinâmicos e conversões reais não foram antecipados.

A revisão de 2026-11-23 corrigiu em 1.9.1 os falsos zeros financeiros, contraste/headings e a descoberta de Empresas/Regex, sem ampliar o escopo para admin, consolidação de dados ou noscript. Documentos: [design](../../superpowers/specs/2026-11-23-frontend-trust-discovery-design.md) e [plano TDD](../../superpowers/plans/2026-11-23-frontend-trust-discovery.md).

### Candidatos anteriores, sem aprovação

| Candidato | Estado |
|---|---|
| Camada 3 do sync de eventos | Design em `events-sync-improvements/`; revalidar blast radius e o force-sync legado antes de implementar. |
| Sprint 6 — hub unificado de eventos | Histórico parcial; diversas dores foram suplantadas, revalidar item a item. |
| Hardening financeiro | Atomicidade (ledger na transação chamadora), centavos, serialização de ciclo de vida e estornos/webhooks exactly-once resolvidos em 1.16.1 (migration 056); reconciliação de taxas Stripe implementada em 2026-11-17. Limites operacionais seguem revalidação no código atual. |
| Atualização de dependências | Plano defasado; regerar com `npm outdated`, sem assumir que os majors listados continuam atuais. |
| Votação eletrônica formal | Somente conceito; exige quórum, auditoria, LGPD e governança próprios. |
| Consolidação de frontend — ondas 2/3 | Revalidar o inventário após 1.0.2 e 1.2.0; não repetir itens já entregues. |
| Multisite — onboarding de novas comunidades | Requisito operacional e de conteúdo; atualizar tenants/workflows/DNS somente quando houver comunidade aprovada. |

## Painéis adiados para a proposta 1.5

Os seguintes itens **não foram implementados** na Fase 9 porque exigem novas agregações de backend e fluxos completos:

1. “Próximos passos” dinâmicos no Início do membro, agregando eventos, mentoria, horas e demais domínios.
2. Contadores de pendências na sidebar/admin por papel e escopo.
3. Dashboard unificado de pendências por papel, com autorização, paginação e ações completas.

Detalhes e dependências: [roadmap proposto 1.5](../codaqui-1-5/README.md). O rótulo não é promessa de versão nem autorização de implementação.

## Pendências operacionais — não são fases de código

1. Campanha piloto real do C4P, incluindo submissão, curadoria, PDF e e-mails.
2. Discussion e assembleia reais, com validação do Giscus por pathname.
3. Validação visual real da Experiência do Membro e aviso real de Announcements.
4. CI com boot real do backend e PostgreSQL de serviço, sem overrides de guards, para cobrir a falha que motivou 1.0.1.
5. Revisão jurídica/da diretoria dos fluxos de privacidade quando aplicável; merge/release não substituem essa evidência.

## Como propor uma nova fase

1. Investigar o estado atual e registrar evidências.
2. Criar spec executável com escopo, não objetivos e pontos de revisão humana.
3. Fazer builder check e elaborar plano TDD.
4. Obter ratificação antes de implementar.
5. Implementar em `develop` com PR de acompanhamento e revisão independente.
6. Produzir ADR somente se houver contrato novo; atualizar índice, roadmap e `CHANGELOG.md`.
7. Alinhar frontend/backend e lockfiles na mesma versão de release (feat → minor, fix → patch).
