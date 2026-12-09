/**
 * Aba "Assinaturas recorrentes" do dashboard.
 * Port do `SubscriptionList` + `TabPanel index={2}` de `src/pages/membro/index.tsx`.
 */
import { useState } from "react";
import Alert from "@mui/material/Alert";
import Box from "@mui/material/Box";
import Button from "@mui/material/Button";
import Card from "@mui/material/Card";
import CardContent from "@mui/material/CardContent";
import Chip from "@mui/material/Chip";
import CircularProgress from "@mui/material/CircularProgress";
import Pagination from "@mui/material/Pagination";
import Typography from "@mui/material/Typography";
import AutorenewIcon from "@mui/icons-material/Autorenew";
import CancelIcon from "@mui/icons-material/Cancel";
import PaymentIcon from "@mui/icons-material/Payment";
import { extractErrorMessage } from "../../../../lib/auth-fetch-helpers";
import { formatBRL } from "../../../../lib/transaction";
import type { Subscription } from "./types";
import { getSubscriptionOwnerLabel } from "./types";

/** Status em que a Stripe ainda cobra a fatura e o membro precisa pagar. */
const PAYMENT_PENDING_STATUSES = new Set(["past_due", "unpaid"]);
const PAY_LINK_ERROR = "Não foi possível abrir a fatura. Tente de novo em instantes.";

function isPaymentPending(sub: Subscription): boolean {
  return PAYMENT_PENDING_STATUSES.has(sub.status);
}

function statusChip(sub: Subscription): { label: string; color: "success" | "error" | "warning" } {
  if (isPaymentPending(sub)) return { label: "Pagamento pendente", color: "error" };
  if (sub.cancelAtPeriodEnd) return { label: "Encerra em breve", color: "warning" };
  return { label: "Ativa", color: "success" };
}

function borderColor(sub: Subscription): string {
  if (isPaymentPending(sub)) return "error.main";
  return sub.cancelAtPeriodEnd ? "warning.main" : "primary.main";
}

function formatDate(epochSeconds: number): string {
  return new Date(epochSeconds * 1000).toLocaleDateString("pt-BR");
}

function periodCaption(sub: Subscription): string {
  if (isPaymentPending(sub)) return "A última cobrança não foi aprovada. Regularize para manter seus benefícios.";
  if (sub.cancelAtPeriodEnd) return `Ativa até ${formatDate(sub.currentPeriodEnd)}`;
  return `Próxima cobrança: ${formatDate(sub.currentPeriodEnd)}`;
}

interface SubscriptionListProps {
  loading: boolean;
  subscriptions: Subscription[];
  onCancelClick: (id: string) => void;
  onPayClick: (id: string) => void;
  payingId: string | null;
}

function SubscriptionList({
  loading,
  subscriptions,
  onCancelClick,
  onPayClick,
  payingId,
}: Readonly<SubscriptionListProps>): React.JSX.Element {
  if (loading) {
    return (
      <Box sx={{ display: "flex", justifyContent: "center", py: 3 }}>
        <CircularProgress size={28} />
      </Box>
    );
  }
  if (subscriptions.length === 0) {
    return (
      <Box sx={{ textAlign: "center", py: 3 }}>
        <Typography variant="body2" color="text.secondary">
          Nenhuma assinatura ativa.
        </Typography>
      </Box>
    );
  }
  return (
    <Box sx={{ display: "flex", flexDirection: "column", gap: 1.5 }}>
      {subscriptions.map((sub) => (
        <Card
          key={sub.id}
          variant="outlined"
          sx={{
            borderColor: borderColor(sub),
            borderWidth: 1,
          }}
        >
          <CardContent sx={{ py: "12px !important" }}>
            <Box
              sx={{
                display: "flex",
                justifyContent: "space-between",
                alignItems: "center",
                flexWrap: "wrap",
                gap: 1,
              }}
            >
              <Box>
                {/* flexWrap: no celular os chips não cabem numa linha e o cartão cortava o último. */}
                <Box sx={{ display: "flex", alignItems: "center", flexWrap: "wrap", gap: 1, mb: 0.5 }}>
                  <AutorenewIcon fontSize="small" color={sub.cancelAtPeriodEnd ? "warning" : "info"} />
                  <Typography variant="body2" sx={{ fontWeight: 700 }}>
                    {sub.communityId === "tesouro-geral" ? "Tesouro Codaqui" : sub.communityId}
                  </Typography>
                  <Chip
                    label={sub.interval === "month" ? "Mensal" : "Anual"}
                    size="small"
                    color="info"
                    variant="outlined"
                  />
                  <Chip
                    label={getSubscriptionOwnerLabel(sub)}
                    size="small"
                    color={getSubscriptionOwnerLabel(sub) === "Business" ? "secondary" : "default"}
                    variant="outlined"
                  />
                  <Chip label={statusChip(sub).label} size="small" color={statusChip(sub).color} variant="outlined" />
                </Box>
                <Typography variant="caption" color={isPaymentPending(sub) ? "error.main" : "text.secondary"}>
                  {periodCaption(sub)}
                </Typography>
              </Box>
              {/* flexWrap: com "Regularizar pagamento" os botões não cabem numa linha no celular. */}
              <Box sx={{ display: "flex", alignItems: "center", flexWrap: "wrap", gap: 1.5 }}>
                <Typography variant="body1" color="primary.main" sx={{ fontWeight: 700 }}>
                  {formatBRL(sub.amount / 100)}/{sub.interval === "month" ? "mês" : "ano"}
                </Typography>
                {isPaymentPending(sub) && (
                  <Button
                    size="small"
                    color="error"
                    variant="contained"
                    startIcon={
                      payingId === sub.id ? <CircularProgress size={16} color="inherit" /> : <PaymentIcon />
                    }
                    disabled={payingId !== null}
                    onClick={() => onPayClick(sub.id)}
                  >
                    Regularizar pagamento
                  </Button>
                )}
                {!sub.cancelAtPeriodEnd && (
                  <Button
                    size="small"
                    color="error"
                    variant="outlined"
                    startIcon={<CancelIcon />}
                    onClick={() => onCancelClick(sub.id)}
                  >
                    Cancelar
                  </Button>
                )}
              </Box>
            </Box>
          </CardContent>
        </Card>
      ))}
    </Box>
  );
}

interface SubscriptionsTabProps {
  readonly loading: boolean;
  readonly subscriptions: Subscription[];
  readonly page: number;
  readonly total: number;
  readonly limit: number;
  readonly onPageChange: (page: number) => void;
  readonly onCancelClick: (id: string) => void;
  readonly authFetch: (path: string, init?: RequestInit) => Promise<Response>;
}

export default function SubscriptionsTab({
  loading,
  subscriptions,
  page,
  total,
  limit,
  onPageChange,
  onCancelClick,
  authFetch,
}: Readonly<SubscriptionsTabProps>): React.JSX.Element {
  const [payingId, setPayingId] = useState<string | null>(null);
  const [payError, setPayError] = useState<string | null>(null);

  // O backend confere o dono da assinatura antes de dar o link; aqui só se
  // segue um link https.
  const handlePayClick = async (id: string) => {
    const fail = (message = PAY_LINK_ERROR) => {
      setPayError(message);
      setPayingId(null);
    };
    setPayingId(id);
    setPayError(null);
    let res: Response;
    try {
      res = await authFetch(`/stripe/subscriptions/${encodeURIComponent(id)}/payment-link`);
    } catch {
      fail();
      return;
    }
    if (!res.ok) {
      fail(await extractErrorMessage(res, PAY_LINK_ERROR));
      return;
    }
    const body = (await res.json().catch(() => ({}))) as { url?: unknown };
    if (typeof body.url !== "string" || !body.url.startsWith("https://")) {
      fail();
      return;
    }
    window.location.assign(body.url);
  };

  return (
    <Box>
      <Box
        sx={{
          display: "flex",
          alignItems: "center",
          justifyContent: "space-between",
          mb: 2,
          flexWrap: "wrap",
          gap: 1,
        }}
      >
        <Box>
          <Box sx={{ display: "flex", alignItems: "center", gap: 1 }}>
            <AutorenewIcon color="info" />
            <Typography variant="h6" component="h3" sx={{ fontWeight: 700 }}>
              Assinaturas recorrentes
            </Typography>
          </Box>
          <Typography variant="body2" color="text.secondary">
            Cada assinatura se renova todo mês ou todo ano até ser cancelada.
          </Typography>
        </Box>
        <Button variant="outlined" size="small" href="/participe/apoiar">
          + Nova assinatura
        </Button>
      </Box>
      {payError && (
        <Alert severity="error" sx={{ mb: 2 }} onClose={() => setPayError(null)}>
          {payError}
        </Alert>
      )}
      <SubscriptionList
        loading={loading}
        subscriptions={subscriptions}
        onCancelClick={onCancelClick}
        onPayClick={(id) => void handlePayClick(id)}
        payingId={payingId}
      />
      {total > limit && (
        <Box sx={{ display: "flex", justifyContent: "center", mt: 2 }}>
          <Pagination
            page={page}
            count={Math.max(1, Math.ceil(total / limit))}
            onChange={(_, value) => onPageChange(value)}
            color="primary"
            size="small"
            aria-label="Páginas de assinaturas recorrentes"
          />
        </Box>
      )}
    </Box>
  );
}
