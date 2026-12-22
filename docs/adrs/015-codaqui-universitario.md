<!-- AGENT-INDEX
purpose: ADR da Fase 4b — Codaqui Universitário com cidades, IES, embaixadores e eventos vinculados.
audience: AI agents, mantenedores, gestores do programa e operadores de release.
status: Implementado e publicado em v0.19.0-backend; administração de IES ampliada em 0.24.0; vínculos de atividades das comunidades (#691) implementados na Migration 063.
sections:
  - Contexto
  - Decisão
  - Modelo e migration 042
  - Vínculos de atividades das comunidades (Migration 063)
  - Permissões e ciclo das candidaturas
  - APIs, eventos e snapshot
  - Frontend e privacidade
  - Verificação e operação
  - Consequências e pendências
related-docs:
  - 008-entities-extension-projects.md — entities e projetos de extensão reutilizados
  - 006-directorates-designations.md — designations e roles derivadas
  - 013-hour-ledger.md — horas exactly-once no check-in
  - ../superpowers/specs/2026-11-09-codaqui-universitario-design.md — design aprovado
  - ../superpowers/plans/2026-11-09-codaqui-universitario.md — plano e evidências
agent-protocol:
  - Não criar tabelas paralelas de IES, embaixadores ou eventos.
  - Não publicar motivação, e-mail, candidaturas ou IDs de atores no snapshot.
  - Publicar na ordem backend/migration → sync inicial → frontend; não declarar essas ações externas antes da evidência.
-->

# ADR 015 — Codaqui Universitário

- **Data da decisão:** 2026-11-09
- **Status:** Implementado e verificado; integração e publicação pendentes
- **Escopo:** Fase 4b, backend 0.17.0, migration 042, API NestJS, snapshots e páginas Astro/React

## Contexto

A Codaqui precisa organizar presença em Instituições de Ensino Superior (IES) sem criar um sistema paralelo de cadastro, eventos, certificados ou horas. O programa tem gestores, cidades, IES, um embaixador ativo por instituição e eventos realizados nelas.

A alternativa de criar tabelas próprias para instituições, embaixadores e eventos foi descartada por duplicar regras já verificadas nas fases anteriores. Um registro apenas em JSON não atenderia candidaturas, confirmação, escopo, auditoria e concorrência.

## Decisão

Reutilizar `entities` para IES, `member_designations` para gestores e embaixadores e `managed_events` para eventos. Somente `cities` é uma tabela nova. Inscrição, guest claim, check-in, concessão de certificado, verificação e `hour_ledger` permanecem nos fluxos existentes.

O backend é versionado como **0.17.0** e a migration **042** adiciona somente os vínculos necessários. Uma ação extensionista formal continua sendo um `extension_project` na mesma entity da IES, sem relação paralela com o evento.

## Modelo e migration 042

- `cities`: `id`, `name`, `uf`, `isActive`, `createdAt`, `updatedAt`; `(name,uf)` é único.
- `entities.cityId`: FK opcional para `cities`, `ON DELETE RESTRICT`.
- `managed_events.institutionId`: FK opcional para `entities`, `ON DELETE RESTRICT`, com índice.
- `member_designations.validUntil`: validade opcional da posse; consultas de autorização e projeções exigem `NULL` ou data futura.
- `member_designations.applicationNotes`: motivação da candidatura, restrita a gestor/admin e ao próprio candidato.

Um índice parcial garante um `ambassador` `active` por IES. Outro garante uma candidatura `pending` por membro/IES. Antes de criar esses índices, a migration consulta duplicidades e falha com os IDs envolvidos, sem apagar histórico. O down remove apenas os objetos da 042; deve ser ensaiado em banco descartável porque elimina os vínculos e as cidades criados por esta fase.

## Vínculos de atividades das comunidades (Migration 063)

Para registrar atividades realizadas pelas comunidades em IES sem duplicar eventos internos ou externos (#691), a migration **063** (`1796700000000-Migration063_UniversityActivityLinks.ts`) adiciona a tabela `university_activity_links`:

- `id`: `uuid` PK (`uuid_generate_v4()`).
- `institutionId`: `uuid` NOT NULL, FK para `entities(id)` (`ON DELETE RESTRICT`).
- `communityId`: `uuid` NULL, FK para `communities(id)` (`ON DELETE RESTRICT`).
- `sourceKey`: `varchar(120)` NOT NULL (ex.: `internal:codaqui`, `meetup:devparana`).
- `eventId`: `varchar(160)` NOT NULL (UUID de `managed_events` ou ID externo).
- `relationType`: `varchar(24)` NOT NULL DEFAULT `'partner'`, com `CHECK ("relationType" IN ('partner', 'host', 'sponsor'))`.
- `createdById`: `uuid` NULL, FK para `members(id)` (`ON DELETE SET NULL`).
- `createdAt`, `updatedAt`: `timestamptz`.
- Constraint única `UQ_university_activity_link` em `("institutionId", "sourceKey", "eventId", "relationType")` e índices em `institutionId`, `communityId` e `("sourceKey", "eventId")`.

A mesma tabela permite múltiplas relações (`partner`, `host`, `sponsor`) para o mesmo evento em uma IES, impedindo duplicidades exatas.

O **backfill seguro** na própria Migration 063 copia `managed_events` com `institutionId IS NOT NULL`:

- `sourceKey = 'internal:codaqui'`, `eventId = e.id::text`, `relationType = 'partner'`.
- Resolução da comunidade via `LEFT JOIN communities` usando o alias `'campostech' → 'campostechpg'` (ou `NULL` quando não houver comunidade correspondente).
- `createdById` preenchido somente quando `createdByMemberId` casa com o regex de UUID e existe em `members`; valores legados não-UUID ou órfãos viram `NULL`.
- `ON CONFLICT ("institutionId", "sourceKey", "eventId", "relationType") DO NOTHING` evita duplicação de linhas no backfill.

O `down()` remove somente os índices e a tabela `university_activity_links`, sem alterar `managed_events`, `entities` ou `communities`.

## Permissões e ciclo das candidaturas

| Ator | Permissões |
|---|---|
| `admin` | Todas as operações, inclusive confirmar posse |
| `manager @ program('universitario')` | Cidades, IES, visão administrativa e avaliação/rejeição |
| `ambassador @ ies` ativo e válido | Criar evento somente na própria IES |
| `event_organizer` autorizado | Fluxo atual de eventos, com validação da IES quando houver vínculo |
| Membro autenticado | Candidatar-se e acompanhar as próprias candidaturas |
| Público | Cidades, IES ativas, embaixadores ativos e eventos publicados |

O membro se candidata com motivação de 10–2000 caracteres. A candidatura nasce `pending`; gestor pode rejeitar, mas somente admin confirma. A confirmação grava `confirmedById`, `confirmedAt` e validade opcional. Duplicidade e conflito de posse retornam 409.

`POST /events` deixa a autorização no service: sem `institutionId`, vale a regra organizer/admin; com vínculo, admin/organizer, gestor ou embaixador daquela IES ativa é validado pela designation. O controller não impõe uma role global que impeça o embaixador antes dessa verificação.

As transições de candidatura invalidam o cache de designations. Sem essa invalidação, a consulta negativa feita antes da candidatura poderia permanecer por até 60 segundos e bloquear o primeiro evento após a posse. O E2E real detectou e passou a cobrir esse caso.

## APIs, eventos e snapshot

| Método | Rota | Escopo |
|---|---|---|
| `GET` | `/universities/public` | Projeção pública completa |
| `GET` | `/universities/manage` | Gestor/admin |
| `POST/PATCH` | `/universities/cities[/:id]` | Gestor/admin |
| `POST/PATCH` | `/universities/institutions[/:id]` | Gestor/admin |
| `POST` | `/universities/institutions/:id/ambassador-applications` | Próprio membro |
| `GET` | `/universities/ambassador-applications` | Fila de gestor/admin |
| `GET` | `/universities/ambassador-applications/my` | Próprio membro |
| `POST` | `/universities/ambassador-applications/:id/reject` | Gestor/admin |
| `POST` | `/universities/ambassador-applications/:id/confirm` | Somente admin |
| `GET` | `/universities/activity-options` | Gestor/admin |
| `GET` | `/universities/activity-links` | Gestor/admin |
| `POST` | `/universities/activity-links` | Gestor/admin |
| `DELETE` | `/universities/activity-links/:id` | Gestor/admin |

Os 4 endpoints de vínculos de atividades são protegidos por `JwtAuthGuard` e `assertUniversityManager` (gestor `@ program('universitario')` ou `admin`):

- `GET /universities/activity-options`: lista comunidades `active` e eventos internos (`draft`, `published`, `completed`; exclui `canceled`).
- `GET /universities/activity-links`: listagem paginada (`page`, `limit`, filtros `institutionId`, `communityId`, `sourceKey`) enriquecida com `institution`, `community` e `internalEvent`.
- `POST /universities/activity-links`: exige IES ativa e comunidade ativa; para `internal:codaqui`, exige UUID válido, evento existente e não `canceled`. Duplicidade retorna `409`; outra `relationType` para o mesmo evento retorna `201`. Grava auditoria `university.activity_link_created`.
- `DELETE /universities/activity-links/:id`: remove o vínculo, retorna `204` e grava auditoria `university.activity_link_removed`.

`GET /universities/manage` lista também cidades e IES inativas e acrescenta `isActive`, `contactEmail` e `cityId` às IES para edição; a projeção pública permanece restrita a registros ativos e sem contato. O CRUD genérico `/entities` não cria IES nem converte tipos de/para `instituicao_ensino`, orientando o operador a usar `/admin/universitario`. Novas IES e novos vínculos exigem cidade ativa; atualizar uma IES sem trocar sua cidade histórica inativa é permitido para manutenção e reativação.

`CreateEventDto` e `UpdateEventDto` aceitam `institutionId` opcional. A projeção pública de eventos inclui o resumo da IES sem `registeredById` ou contato.

`GET /universities/public` e `static/universities/index.json` contêm `{generatedAt,cities,institutions,events,activityLinks}` (e `activities` no snapshot gerado). IES expõe `id`, `slug`, `name`, `website`, `city` e embaixador com `githubHandle`, `name`, `avatarUrl`, `validUntil`. Eventos expõem somente `id`, `slug`, `title`, `startAt`, `status`, `location`, `institutionId`, `community` e `relationType`. Em `activityLinks`, o backend projeta somente vínculos de IES ativas, omite vínculos cuja comunidade deixou de estar ativa e omite eventos internos `draft`/`canceled` (incluindo o resumo público `event` apenas para `internal:codaqui`). Em `events`, cada evento interno é deduplicado (uma entrada por evento, usando a primeira relação vinculada ou fallback por `communityProjectKey` com alias `'campostech' → 'campostechpg'` e `relationType: 'partner'`). Não há e-mail, motivação, candidaturas, `createdById` ou `registeredById`.

`npm run sync:universities` (`scripts/sync-universities.mjs`) usa `UNIVERSITIES_API_URL` (default `http://localhost:3001`), valida o payload completo (incluindo unicidade composta de `activityLinks` e ausência de campos privados como `createdById`, `registeredById`, `contactEmail`, `applicationNotes` e `applications`), lê `static/events/index.json` para enriquecer atividades externas e grava por arquivo temporário + rename. O enriquecimento gera `activities[]` agrupadas por `(institutionId, sourceKey, eventId normalizado)` com:

- `relations[]` contendo `{ community, relationType }` de todas as relações daquela atividade;
- `href` (`/eventos/:slug` para eventos internos e `/eventos/:source/:sourceId/:eventId` para externos) e `isExternal`;
- omissão (com aviso) de eventos externos ou internos ausentes e omissão de status `draft`/`canceled`;
- fallback deduplicado a partir de `events[]` para eventos internos com `institutionId` que não possuam linha explícita em `activityLinks`.

Falha de HTTP, contrato ou escrita preserva o snapshot anterior, e conteúdo semântico inalterado preserva o arquivo byte a byte. O workflow `sync-universities.yml` roda diariamente às 06:26 UTC e por dispatch; o agregador `npm run sync` não inclui o programa. O proxy aceita `/universities/`, mas `/universities/index.json` é exceção estática exata.

## Frontend e privacidade

`/universitario` apresenta cidades, IES, embaixadores e eventos pelo snapshot e oferece candidatura autenticada. O formulário usa labels nativos associados aos controles, validação de motivação e erros visíveis. Snapshot ausente ou inválido produz aviso e fallback vazio, sem confundir falha com ausência de registros.

`/admin/universitario` reúne CRUD de cidades/IES, fila paginada com `PaginationControls`, motivação, rejeição e confirmação por papel. O membro vê somente suas candidaturas; gestor/admin chamam também as APIs administrativas. O embaixador recebe `/admin/eventos?institutionId=<iesId>` e o formulário mantém esse vínculo fora dos controles editáveis e no payload.

Nome, handle e avatar do embaixador são públicos pela natureza da posse. Motivação e candidaturas ficam restritas ao próprio candidato e a gestor/admin. `profileVisibility` continua controlando os demais perfis e históricos, sem alteração nesta fase.

## Verificação e operação

A migration 042 foi aplicada, revertida e reaplicada em dump real isolado. As contagens foram preservadas: **1 entity, 1 managed event e 3 designations**. Não havia duplicidades ativas ou pendentes que impedissem os índices.

`backend/test/universities.e2e-spec.ts` executou em PostgreSQL real a jornada gestor → cidade → IES → candidatura → recusa pelo gestor → confirmação admin → evento do embaixador → publicação/inscrição → dois check-ins → certificado de 120 minutos → uma única entrada de 2 horas. O teste também verifica a projeção pública sem motivação e remove todas as fixtures. Os bancos descartáveis foram removidos.

Na entrega, os gates locais verificaram **1.270 testes Jest**, **919 testes Vitest**, **84 testes de scripts**, build NestJS e `astro check`. `make astro-verify` passou com paridade de **646 URLs** e `make astro-verify-tenants` passou nos builds codaqui, tisocial, elasnocodigo e devparana. Os workflows de PR são registrados no handoff da PR.

Sequência de publicação:

1. integrar a PR autorizada e publicar `v0.17.0-backend`;
2. fazer redeploy no Coolify e confirmar a migration 042;
3. executar `npm run sync:universities` ou o workflow com sucesso;
4. publicar o frontend e validar `/universitario`, candidatura, confirmação e criação do primeiro evento pelo embaixador;
5. conferir snapshot, inscrição, check-in, certificado e horas em uma jornada operacional controlada.

Sequência de publicação dos vínculos de atividades (#691):

1. `backend/migration`: publicar o backend e aplicar a Migration 063 (`university_activity_links` + backfill);
2. `sync:universities`: executar `npm run sync:universities` (ou o workflow) para gerar `static/universities/index.json` com `activityLinks` e `activities[]`;
3. `frontend`: publicar o frontend Astro/React consumindo o snapshot enriquecido e os controles administrativos de curadoria.

`backend/test/universities.e2e-spec.ts` foi estendido para cobrir, em PostgreSQL real descartável, `down()`/`up()` e backfill da Migration 063 (alias `campostech → campostechpg`, projeto sem comunidade `tesouro-geral → NULL`, `createdByMemberId` não-UUID → `NULL`), `GET /universities/activity-options`, CRUD e erros de `activity-links` (`201`, `409`, `400`, `403`, `204`), deduplicação e filtragem de `draft`/`canceled`/campos privados em `GET /universities/public`, e auditoria `university.activity_link_created` / `university.activity_link_removed`.

A publicação pendente de backend 0.16.x permanece um handoff independente e não deve ser substituída ou marcada como concluída por esta fase.

## Consequências e pendências

- O desenho evita duplicação, mas exige que qualquer novo fluxo de evento preserve a validação de IES e a invalidação de cache nas transições de designation.
- O snapshot introduz defasagem entre API e site e exige sync + build após mudanças públicas.
- Integração na `main`, release/redeploy, sync inicial e validação pública continuam pendentes até comando explícito e evidência externa.
- Múltiplos embaixadores ativos por IES, presença multi-dia, mentoria, Business, C4P e campanhas de e-mail ficam fora desta ADR.
