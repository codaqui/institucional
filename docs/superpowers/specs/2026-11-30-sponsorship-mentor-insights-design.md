<!-- AGENT-INDEX
purpose: Refinar texto de patrocínio na home e destacar métricas reais de mentoria em Insights.
audience: Implementadores e revisores.
status: Aprovado em 2026-11-30.
sections:
  - Intenção
  - Abordagens
  - Direção escolhida
  - Verificação
related-docs:
  - ../plans/2026-11-30-mentorship-publication-status.md — origem dos dados públicos de mentoria.
agent-protocol:
  - Implementar com TDD; não inventar métricas nem alterar o mundo visual existente.
-->

# Patrocínio e métricas de mentoria — desenho

## Intenção

Explicar patrocínio em termos de impacto para visitantes e apresentar a mentoria como evidência concreta de resultado institucional.

## Abordagens

1. **Copy direta + dados existentes — escolhida.** Trocar a lista de benefícios por “Patrocínio que apoia educação, mentoria e comunidades” e usar `loadMentorsIndex()` em Insights. Preserva componentes e evita claims não suportados.
2. Somente trocar os benefícios por “vitrine”. Menos trabalho, mas mantém foco comercial sem explicar impacto; descartada.
3. Criar uma narrativa visual nova para Insights. Aumentaria complexidade sem melhorar a compreensão dos dados; descartada.

## Direção escolhida

- Home mantém logo, tier, nome legal e link, mas mostra uma única frase de patrocínio/impacto.
- Insights adiciona sessões concluídas aos números principais, seção de mentoria com mentores ativos, sessões por área, comparecimento quando houver dados e CTA para agendar, além dos números na linha do tempo de 2026.
- Sem métricas inventadas, layout novo, dependências, backend ou mudança de snapshot.

## Verificação

- Testes de copy e dos dados carregados, incluindo snapshot vazio e taxa de comparecimento sem base de cálculo.
- Browser desktop/mobile e claro/escuro na home e em Insights; revisão independente e gates das camadas alteradas.
