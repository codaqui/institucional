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

1. **Comparar alteração e conteúdo — escolhida.** Calcular `latestMutationAt` como o maior `updatedAt` entre os perfis elegíveis à projeção pública e suas `mentor_availability` e compará-lo ao `generatedAt` do snapshot. É precisa tanto para alterações de perfil quanto de horários, não cria estado duplicado e ignora edições que nunca serão publicadas.
2. Alerta por idade do snapshot. Simples, mas produz falsos positivos quando nada mudou; descartada.
3. Registrar fila de sincronização. Exige persistência, consumidores e migração novos, desproporcional ao indicador; descartada.

## Direção escolhida

- `GET /mentorship/publication-status`, admin-only, retorna `{ latestMutationAt: string | null }`, sem dados pessoais.
- `latestMutationAt` considera somente mutações com efeito público: perfis elegíveis à projeção pública (perfil ativo, membro ativo e designation `mentor @ program('mentoria')` vigente) e disponibilidades desses mesmos perfis, reutilizando a regra do snapshot em ponto único.
- Edição em perfil inativo/placeholder não sinaliza pendência (retorna `null`, salvo outra mutação pública): ela nunca aparecerá no snapshot e fixaria o alerta, já que `generatedAt` não avança para essa edição. Desativações e remoções saem do ar pelo sync normal, sem alerta permanente.
- `SnapshotStatus` aceita `/mentors/index.json` e `latestMutationAt` opcional.
- Se a alteração for posterior ao snapshot: **“Sincronização pendente”**, explicando que entra no próximo sync manual/diário.
- Se já estiver publicado: data do conteúdo. Se o snapshot estiver ausente: ausência explícita, sem inventar timestamp.
- Nenhum botão de dispatch, role, migration ou mudança nos contratos atuais.

## Contratos e verificação

- Backend retorna `null` quando não há mutações públicas e a maior data elegível caso contrário; mutações fora da projeção pública nunca movem `latestMutationAt`.
- Frontend trata datas inválidas/ausentes sem acusar pendência indevidamente; snapshot ausente com alteração informa pendência sem data.
- Testes unitários de cálculo e dos três estados visuais; validação browser em desktop/mobile e claro/escuro.
- Gates das camadas alteradas e revisão independente antes do PR.
