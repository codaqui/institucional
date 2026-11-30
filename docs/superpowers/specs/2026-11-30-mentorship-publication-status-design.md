<!-- AGENT-INDEX
purpose: Desenho aprovado para indicar sincronização pendente no Admin de mentoria.
audience: Implementadores e revisores.
status: Aprovado em 2026-11-30.
sections:
  - Intenção
  - Abordagens
  - Direção escolhida
  - Contratos e verificação
related-docs:
  - ../plans/2026-11-27-admin-consistency-snapshots-1-16-0.md — padrão SnapshotStatus.
  - ../../adrs/009-mentorship.md — domínio de mentoria.
agent-protocol:
  - Implementar com TDD; não disparar workflow adicional nem editar static manualmente.
-->

# Indicador de sincronização de mentoria — desenho

## Intenção

Evitar que administradores confundam alterações salvas com conteúdo já publicado. O Admin deve informar quando uma alteração de perfil ou disponibilidade ainda não aparece no snapshot público, sem inferir pendência apenas porque o snapshot é antigo.

## Abordagens

1. **Comparar alteração e conteúdo — escolhida.** Calcular `latestMutationAt` como o maior `updatedAt` entre `mentor_profiles` e `mentor_availability` e compará-lo ao `generatedAt` do snapshot. É precisa tanto para alterações de perfil quanto de horários e não cria estado duplicado.
2. Alerta por idade do snapshot. Simples, mas produz falsos positivos quando nada mudou; descartada.
3. Registrar fila de sincronização. Exige persistência, consumidores e migração novos, desproporcional ao indicador; descartada.

## Direção escolhida

- `GET /mentorship/publication-status`, admin-only, retorna `{ latestMutationAt: string | null }`, sem dados pessoais.
- `SnapshotStatus` aceita `/mentors/index.json` e `latestMutationAt` opcional.
- Se a alteração for posterior ao snapshot: **“Sincronização pendente”**, explicando que entra no próximo sync manual/diário.
- Se já estiver publicado: data do conteúdo. Se o snapshot estiver ausente: ausência explícita, sem inventar timestamp.
- Nenhum botão de dispatch, role, migration ou mudança nos contratos atuais.

## Contratos e verificação

- Backend retorna `null` quando não há alterações e a maior data disponível caso contrário.
- Frontend trata datas inválidas/ausentes sem acusar pendência indevidamente; snapshot ausente com alteração informa pendência sem data.
- Testes unitários de cálculo e dos três estados visuais; validação browser em desktop/mobile e claro/escuro.
- Gates das camadas alteradas e revisão independente antes do PR.
