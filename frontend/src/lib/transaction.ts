// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

export interface TransactionAccount {
  id: string;
  name: string;
}

export interface Transaction {
  id: string;
  amount: number;
  description: string;
  createdAt: string;
  referenceId?: string;
  metadata?: Record<string, unknown> | null;
  sourceAccount: TransactionAccount;
  destinationAccount: TransactionAccount;
}

export interface PaginatedTransactions {
  data: Transaction[];
  total: number;
  page: number;
  limit: number;
  totalPages: number;
}

export interface CommunityBalance {
  id: string;
  projectKey: string;
  name: string;
  balance: number;
}

export interface TransparencyStats {
  totalReceived: number;
  totalExpenses: number;
  totalTransactions: number;
  totalEventTickets: number;
  totalEventTicketRevenue: number;
  uniqueDonors: number;
  recentDonors: Array<{
    handle: string;
    communityName: string;
    date: string;
    amount: number;
  }>;
  communityStats: Array<{
    projectKey: string;
    name: string;
    totalIn: number;
    totalOut: number;
    txCount: number;
    eventTicketIn: number;
    eventTicketCount: number;
  }>;
}

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

export const formatBRL = (value: number) =>
  new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" }).format(value);

export const formatDate = (iso: string) =>
  new Date(iso).toLocaleDateString("pt-BR", {
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });

// Aceita formatos pt-BR ("1.234,56") e US ("1234.56") e retorna o valor em
// reais com no máximo 2 casas. Retorna null para vazio/inválido/negativo ou
// mais de duas casas decimais (nunca arredonda silenciosamente).
export function parseBrlInput(raw: string): number | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;
  const normalized = trimmed.includes(",")
    ? trimmed.replaceAll(".", "").replace(",", ".")
    : trimmed;
  if (!/^\d+(\.\d+)?$/.test(normalized)) return null;
  const value = Number(normalized);
  if (Math.abs(value * 100 - Math.round(value * 100)) > 1e-9) return null;
  return Math.round(value * 100) / 100;
}

// ---------------------------------------------------------------------------
// Transaction type detection
// ---------------------------------------------------------------------------

export type TxType = "donation" | "donation-business" | "reimbursement" | "reimbursement-reversal" | "transfer" | "vendor-payment" | "vendor-payment-reversal" | "vendor-receipt" | "vendor-receipt-reversal" | "refund" | "stripe-fee" | "event-ticket" | "event-ticket-refund" | "other";

// ⚠️ Ordenado do mais específico para o menos específico (startsWith):
// reversals/deletions precisam vir ANTES do prefixo base correspondente.
const REFERENCE_PREFIX_TYPES: Array<{ prefix: string; type: TxType }> = [
  { prefix: "reimbursement-reversal:", type: "reimbursement-reversal" },
  { prefix: "reimbursement-deletion:", type: "reimbursement-reversal" },
  { prefix: "reimbursement:", type: "reimbursement" },
  { prefix: "vendor-payment-reversal:", type: "vendor-payment-reversal" },
  { prefix: "vendor-payment:", type: "vendor-payment" },
  { prefix: "vendor-receipt-reversal:", type: "vendor-receipt-reversal" },
  { prefix: "vendor-receipt:", type: "vendor-receipt" },
  { prefix: "transfer:", type: "transfer" },
  { prefix: "stripe-fee:", type: "stripe-fee" },
  { prefix: "stripe-refund:", type: "refund" },
  // ⚠️ "event-ticket-refund:" precisa vir ANTES de "event-ticket:" (startsWith)
  { prefix: "event-ticket-refund:", type: "event-ticket-refund" },
  { prefix: "event-ticket:", type: "event-ticket" },
];

const DONATION_REFERENCE_PREFIXES = ["cs_", "pi_", "in_", "stripe-pi:"] as const;

const DESCRIPTION_PREFIX_TYPES: Array<{ prefix: string; type: TxType }> = [
  { prefix: "estorno", type: "refund" },
  { prefix: "taxa stripe", type: "stripe-fee" },
  { prefix: "pagamento a fornecedor", type: "vendor-payment" },
  { prefix: "recebimento de fornecedor", type: "vendor-receipt" },
  { prefix: "reembolso", type: "reimbursement" },
  { prefix: "transfer", type: "transfer" },
];

export function detectTxType(tx: Transaction): TxType {
  const referenceId = tx.referenceId ?? "";
  const typeByReferencePrefix = REFERENCE_PREFIX_TYPES.find(({ prefix }) => referenceId.startsWith(prefix));
  if (typeByReferencePrefix) return typeByReferencePrefix.type;
  // re_ = Stripe Refund (estorno de doação)
  if (referenceId.startsWith("re_")) return "refund";
  // cs_ = Stripe Checkout Session (pagamento único legado)
  // pi_ = Stripe Payment Intent (pagamento único atual + assinaturas)
  // in_ = Stripe Invoice (renovação de assinatura sem payment_intent)
  if (DONATION_REFERENCE_PREFIXES.some((prefix) => referenceId.startsWith(prefix))) {
    // Doação empresarial: detectada pela descrição
    if (tx.description?.includes("Empresa:")) return "donation-business";
    return "donation";
  }
  const desc = tx.description?.toLowerCase() ?? "";
  const typeByDescriptionPrefix = DESCRIPTION_PREFIX_TYPES.find(({ prefix }) => desc.startsWith(prefix));
  if (typeByDescriptionPrefix) return typeByDescriptionPrefix.type;
  if (desc.includes("empresarial")) return "donation-business";
  if (desc.startsWith("doação") || desc.startsWith("assinatura")) return "donation";
  return "other";
}

/**
 * Nome do ícone MUI usado no site Docusaurus (chave string — a ilha React que
 * renderiza o chip resolve o componente, mantendo esta lib pura).
 */
export type TxIconName =
  | "VolunteerActivism"
  | "Business"
  | "ReceiptLong"
  | "KeyboardReturn"
  | "Storefront"
  | "CallReceived"
  | "CompareArrows"
  | "MoneyOff"
  | "ConfirmationNumber"
  | "InfoOutlined";

export type TxColor = "success" | "warning" | "info" | "default" | "secondary" | "error";

export const TX_TYPE_CONFIG: Record<
  TxType,
  { label: string; color: TxColor; colorToken: string; icon: TxIconName }
> = {
  donation: { label: "Doação", color: "success", colorToken: "--cq-color-success", icon: "VolunteerActivism" },
  "donation-business": { label: "Doação Empresarial", color: "success", colorToken: "--cq-color-success", icon: "Business" },
  reimbursement: { label: "Reembolso", color: "warning", colorToken: "--cq-color-warning", icon: "ReceiptLong" },
  "reimbursement-reversal": { label: "Estorno de Reembolso", color: "error", colorToken: "--cq-color-error", icon: "KeyboardReturn" },
  "vendor-payment": { label: "Pagamento a Fornecedor", color: "secondary", colorToken: "--cq-color-primary-300", icon: "Storefront" },
  "vendor-payment-reversal": { label: "Estorno de Pagamento a Fornecedor", color: "error", colorToken: "--cq-color-error", icon: "KeyboardReturn" },
  "vendor-receipt": { label: "Recebimento de Fornecedor", color: "success", colorToken: "--cq-color-success", icon: "CallReceived" },
  "vendor-receipt-reversal": { label: "Estorno de Recebimento de Fornecedor", color: "error", colorToken: "--cq-color-error", icon: "KeyboardReturn" },
  transfer: { label: "Transferência Interna", color: "info", colorToken: "--cq-color-info", icon: "CompareArrows" },
  refund: { label: "Estorno de Doação", color: "error", colorToken: "--cq-color-error", icon: "KeyboardReturn" },
  "stripe-fee": { label: "Taxa Stripe", color: "warning", colorToken: "--cq-color-warning", icon: "MoneyOff" },
  "event-ticket": { label: "Ingresso de Evento", color: "success", colorToken: "--cq-color-success", icon: "ConfirmationNumber" },
  "event-ticket-refund": { label: "Reembolso de Ingresso", color: "error", colorToken: "--cq-color-error", icon: "KeyboardReturn" },
  other: { label: "Movimentação", color: "default", colorToken: "--cq-color-neutral-500", icon: "InfoOutlined" },
};

export const extractDonorHandle = (description: string) => {
  // Matches both "Doação de @handle" and "Assinatura mensal/anual de @handle"
  const match = /(?:Doação|Assinatura\s+\w+)\s+de\s+(@[\w.-]+)/.exec(description);
  return match?.[1] || null;
};

export function extractReimbursementDesc(description: string): string {
  return description.replace(/^Reembolso aprovado:\s*/i, "").trim();
}

export function extractReimbursementId(referenceId?: string): string | null {
  if (!referenceId) return null;
  const match = /^reimbursement:([^:]+)/.exec(referenceId);
  return match?.[1] ?? null;
}

export function extractStripePaymentIntentId(referenceId?: string): string | null {
  if (!referenceId) return null;
  if (referenceId.startsWith("stripe-pi:")) {
    const [, paymentIntentId] = referenceId.split(":");
    return paymentIntentId ?? null;
  }
  return referenceId.startsWith("pi_") ? referenceId : null;
}

export function extractCompanyInfo(description: string): { name: string; id: string } | null {
  // Formato: "Assinatura mensal empresarial — Empresa: Nome [uuid] — Sessão in_xxx"
  const marker = "Empresa:";
  const markerIndex = description.indexOf(marker);
  if (markerIndex < 0) return null;

  const afterMarker = markerIndex + marker.length;
  const openBracketIndex = description.indexOf("[", afterMarker);
  if (openBracketIndex < 0) return null;

  const closeBracketIndex = description.indexOf("]", openBracketIndex + 1);
  if (closeBracketIndex < 0) return null;

  const name = description.slice(afterMarker, openBracketIndex).trim();
  const id = description.slice(openBracketIndex + 1, closeBracketIndex).trim();
  if (!name || !id) return null;

  return { name, id };
}

export function deriveTransactionMeta(tx: Transaction, accountId: string) {
  const type = detectTxType(tx);
  const config = TX_TYPE_CONFIG[type];
  const isCredit = tx.destinationAccount?.id === accountId;
  const donorHandle = type === "donation" ? extractDonorHandle(tx.description) : null;
  const companyInfo = type === "donation-business" ? extractCompanyInfo(tx.description) : null;
  const isSubscription = tx.description?.toLowerCase().includes("assinatura");
  const subscriptionInterval = tx.description?.toLowerCase().includes("anual") ? "anual" : "mensal";
  const paymentIntentId = extractStripePaymentIntentId(tx.referenceId);
  const isTestMode =
    tx.description?.includes("cs_test_") ||
    tx.description?.includes("pi_test_") ||
    paymentIntentId?.startsWith("pi_test_");
  const stripeModePath = isTestMode ? "test/" : "";
  const stripeDashboardUrl = paymentIntentId
    ? `https://dashboard.stripe.com/${stripeModePath}payments/${paymentIntentId}`
    : null;
  const reimbDesc = type === "reimbursement" ? extractReimbursementDesc(tx.description) : null;
  const isTransfer = type === "transfer";
  const transferReason = isTransfer
    ? tx.description.replace(/^Transferência interna aprovada:\s*/i, "").trim()
    : null;

  // Event ticket metadata (saved in ledger metadata by Stripe webhook)
  const eventTicketInfo =
    type === "event-ticket" || type === "event-ticket-refund"
      ? {
          eventTitle: (tx.metadata?.eventTitle as string | undefined) ?? null,
          eventKey: (tx.metadata?.eventKey as string | undefined) ?? null,
          ticketName: (tx.metadata?.ticketName as string | undefined) ?? null,
          payerHandle: (tx.metadata?.payerHandle as string | undefined) ?? null,
          orderId: (tx.metadata?.orderId as string | undefined) ?? null,
          eventId: (tx.metadata?.eventId as string | undefined) ?? null,
          ticketTypeId: (tx.metadata?.ticketTypeId as string | undefined) ?? null,
          externalActivationId: (tx.metadata?.externalActivationId as string | undefined) ?? null,
        }
      : null;

  // Stripe fee parsing — referenceId: "stripe-fee:txn_xxx"
  // description: "Taxa Stripe — Charge ch_xxx (referente a pi_xxx)"
  let stripeFeeBalanceTransactionId: string | null = null;
  let stripeFeeChargeId: string | null = null;
  let stripeFeeOriginalPaymentIntentId: string | null = null;
  let stripeFeeOriginalDashboardUrl: string | null = null;
  if (type === "stripe-fee") {
    stripeFeeBalanceTransactionId = tx.referenceId?.replace(/^stripe-fee:/, "") ?? null;
    stripeFeeChargeId = /Charge\s+(ch_\w+)/.exec(tx.description)?.[1] ?? null;
    stripeFeeOriginalPaymentIntentId =
      /referente a\s+(pi_\w+)/.exec(tx.description)?.[1] ?? null;
    if (stripeFeeOriginalPaymentIntentId) {
      stripeFeeOriginalDashboardUrl = `https://dashboard.stripe.com/${stripeModePath}payments/${stripeFeeOriginalPaymentIntentId}`;
    }
  }

  return {
    type, config, isCredit, donorHandle, companyInfo, isSubscription, subscriptionInterval,
    paymentIntentId, stripeDashboardUrl, reimbDesc, isTransfer, transferReason,
    stripeFeeBalanceTransactionId, stripeFeeChargeId,
    stripeFeeOriginalPaymentIntentId, stripeFeeOriginalDashboardUrl, eventTicketInfo,
  };
}
