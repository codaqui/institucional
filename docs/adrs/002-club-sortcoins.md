<!-- AGENT-INDEX
purpose: ADR do Clube Codaqui (SortCoins). Registra a decisão de gamificar doações mensais com uma wallet interna e sorteios.
audience: AI agents, mantenedores
status: implementado
sections:
  - Contexto
  - Decisão
  - Regras de negócio
  - Arquitetura backend
  - Consequências
  - Links relacionados
related-docs:
  - ../modules/events/ROLES.md — papéis do sistema
  - DEVELOPMENT.md — setup e deploy
-->

# ADR 002 — Clube Codaqui (SortCoins)

- **Data da decisão:** 2026-05
- **Status:** Implementado
- **Escopo:** backend/src/club/, páginas /clube e /membros/perfil

## Contexto

A Codaqui precisava reter e engajar doadores mensais. Em vez de apenas agradecimentos, decidimos criar um sistema de moeda virtual (**SortCoins**) vinculado às assinaturas Stripe, permitindo que apoiadores acumulem saldo e gastem em sorteios exclusivos.

## Decisão

Implementar um módulo `club` no backend com:

1. **Uma wallet por membro**, com saldos em JSONB (`balances`) e tipos congeláveis (`frozenTypes: text[]`).
2. **Conversão fixa:** 1 BRL doado = 1 SortCoin creditado.
3. **Crédito automático** via webhook Stripe `invoice.payment_succeeded`.
4. **Congelamento** ao cancelar assinatura (`customer.subscription.deleted`) ou após >3 dias em `past_due`/`unpaid`.
5. **Sorteios** (`Raffle`) com custo fixo em SortCoins, vencedor sorteado proporcionalmente aos tickets acumulados (`coinsSpent`), com seed auditável (SHA-256).

## Regras de negócio

| Regra | Detalhe |
|-------|---------|
| Taxa de conversão | 1 BRL = 1 SortCoin |
| Crédito | `invoice.payment_succeeded` |
| Congelamento | Na hora, no cancelamento efetivo (`customer.subscription.deleted`). Depois de mais de 3 dias em `past_due` ou `unpaid`, por um cron diário (03:10 UTC) que lê `member_subscription_tracking` |
| Descongelamento | Volta a `active`, gravada por `customer.subscription.updated` ou por `invoice.payment_succeeded` |
| Falha de pagamento | `invoice.payment_failed` grava o status (a carência conta a partir da primeira mudança de status) e manda o e-mail `subscription-payment-failed`, uma vez por fatura |
| Inscrição em sorteio | Apenas wallet ativa; dedução atômica |
| Saldo negativo | Nunca permitido |
| Vencedor | Proporcional aos tickets; seed salvo para re-verificação |

## Arquitetura backend

- **Módulo:** `backend/src/club/`
- **Entidades:** `Wallet`, `WalletTransaction`, `Raffle`, `RaffleEntry`
- **Tabelas:** `club_wallets`, `club_wallet_transactions`, `club_raffles`, `club_raffle_entries`
- **Atualizações de saldo:** sempre em transação DB com `SELECT ... FOR UPDATE` e unique constraint `(source, referenceId, coinType)` para idempotência de webhook.
- **Carência de pagamento pendente (PF):** `member_subscription_tracking` (Migration 061) guarda uma linha por assinatura, com `status`, `statusChangedAt` e `frozenAt`. Reentrega do mesmo status não muda `statusChangedAt`; mudar entre `past_due` e `unpaid` também preserva o início da carência. O cancelamento grava `canceled`, para a linha não voltar a congelar pela carência. Cron e recuperação usam transações com lock na tracking e depois na wallet; a leitura usada pelo cron é revalidada antes de congelar, impedindo que uma recuperação seja sobrescrita. Empresas seguem em `company_subscription_tracking` (ADR 003).
- **Webhooks de assinatura:** `customer.subscription.updated`, `invoice.payment_failed`, `invoice.payment_succeeded` e a conciliação compartilham um `pg_advisory_lock` de sessão por assinatura e uma única conexão. A leitura atual da Stripe traz `latest_invoice` expandida, com timeout de 5 segundos e no máximo uma nova tentativa; a transação abre somente depois da resposta, e a persistência usa o `EntityManager` dessa mesma conexão. Assim, uma listagem antiga não sobrescreve uma recuperação e a chamada HTTP não deixa uma transação ociosa. Erros em `updated`, `deleted` e `invoice.payment_failed` não recebem ACK 200, e a Stripe reentrega; os passos são idempotentes.
- **Aviso de pagamento pendente:** vai para o e-mail verificado do membro dono da assinatura (`metadata.memberId`; em empresa, o responsável). Um advisory lock por template, fatura e destinatário cobre a checagem, o envio e o log, impedindo duplicatas entre webhook e conciliação. Todo o fluxo reutiliza uma única conexão reservada, inclusive no lock SMTP, para não esgotar o pool. Falha de SMTP permite nova tentativa. Supressões `admin`, `complaint` e `bounce_manual` geram log `skipped`. O reenvio pelo admin não vale para esse template.
- **Regularização:** `GET /stripe/subscriptions/:id/payment-link` devolve a fatura hospedada da Stripe só ao dono da assinatura, e só quando ela está `past_due` ou `unpaid` com fatura `open`. A Área do Membro mostra "Pagamento pendente" e o botão "Regularizar pagamento".
- **Conciliação:** um cron diário (12:00 UTC) lista na Stripe as assinaturas `past_due` e `unpaid`, mas recarrega cada uma sob o lock antes de gravar o acompanhamento e enviar o e-mail que faltarem. Isso cobre webhook perdido sem regravar status obsoleto. Para assinatura achada só pela conciliação, a carência conta da data em que foi achada.
- **Endpoints:** `/club/wallet`, `/club/raffles`, `/club/raffles/:id/enter`, `/club/raffles` (admin), `/club/raffles/:id/draw` (admin), `/club/raffles/:id/cancel` (admin).

## Consequências

- **Positivas:** engajamento recorrente; modelo extensível para outras moedas (`event_coin`, etc.); auditoria completa de créditos/débitos.
- **Negativas:** lógica de concorrência na wallet exige cuidado com locks; sorteios precisam de seed auditável para evitar contestações.

## Links relacionados

- Código: `backend/src/club/`
- Frontend: `src/pages/clube/`, `src/pages/membros/perfil.tsx`
