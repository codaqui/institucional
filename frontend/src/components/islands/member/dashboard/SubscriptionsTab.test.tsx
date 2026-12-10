import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, screen, waitFor } from "@testing-library/react";
import SubscriptionsTab from "./SubscriptionsTab";
import type { Subscription } from "./types";
import { renderWithMui } from "../../../../test/render-mui";

const NEXT_CHARGE = Date.parse("2027-01-02T12:00:00Z") / 1000;

function subscription(overrides: Partial<Subscription> = {}): Subscription {
  return {
    id: "sub_exemplo1",
    status: "active",
    interval: "month",
    amount: 2500,
    currency: "brl",
    communityId: "tesouro-geral",
    entityType: "member",
    companyId: null,
    currentPeriodEnd: NEXT_CHARGE,
    cancelAtPeriodEnd: false,
    ...overrides,
  };
}

function jsonResponse(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

function renderTab(subscriptions: Subscription[], authFetch = vi.fn()) {
  renderWithMui(
    <SubscriptionsTab
      loading={false}
      subscriptions={subscriptions}
      page={1}
      total={subscriptions.length}
      limit={20}
      onPageChange={vi.fn()}
      onCancelClick={vi.fn()}
      authFetch={authFetch}
    />,
  );
  return authFetch;
}

describe("SubscriptionsTab", () => {
  const assign = vi.fn();

  beforeEach(() => {
    vi.stubGlobal("location", { ...window.location, assign });
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    assign.mockReset();
  });

  it("assinatura ativa mostra Ativa e a próxima cobrança, sem botão de pagamento", () => {
    renderTab([subscription()]);

    expect(screen.getByText("Ativa")).toBeInTheDocument();
    expect(screen.getByText(/Próxima cobrança: 02\/01\/2027/)).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Regularizar pagamento/ })).not.toBeInTheDocument();
  });

  it("assinatura com cancelamento agendado mostra Encerra em breve e até quando vale", () => {
    renderTab([subscription({ cancelAtPeriodEnd: true })]);

    expect(screen.getByText("Encerra em breve")).toBeInTheDocument();
    expect(screen.getByText(/Ativa até 02\/01\/2027/)).toBeInTheDocument();
    expect(screen.queryByText("Ativa")).not.toBeInTheDocument();
  });

  it.each(["past_due", "unpaid"])(
    "status %s mostra Pagamento pendente sem anunciar a próxima cobrança",
    (status) => {
      renderTab([subscription({ status })]);

      expect(screen.getByText("Pagamento pendente")).toBeInTheDocument();
      expect(screen.getByText(/A última cobrança não foi aprovada/)).toBeInTheDocument();
      expect(screen.queryByText(/Próxima cobrança/)).not.toBeInTheDocument();
      expect(screen.getByRole("button", { name: /Regularizar pagamento/ })).toBeEnabled();
    },
  );

  it("Regularizar pagamento pede o link ao backend e abre a fatura da Stripe", async () => {
    const authFetch = renderTab(
      [subscription({ status: "past_due" })],
      vi.fn().mockResolvedValue(jsonResponse(200, { url: "https://invoice.stripe.com/i/exemplo" })),
    );

    fireEvent.click(screen.getByRole("button", { name: /Regularizar pagamento/ }));

    await waitFor(() => expect(assign).toHaveBeenCalledWith("https://invoice.stripe.com/i/exemplo"));
    expect(authFetch).toHaveBeenCalledWith("/stripe/subscriptions/sub_exemplo1/payment-link");
    expect(screen.getByRole("button", { name: /Regularizar pagamento/ })).toBeDisabled();
  });

  it("mostra a mensagem do backend quando o link não está disponível e libera o botão", async () => {
    renderTab(
      [subscription({ status: "past_due" })],
      vi.fn().mockResolvedValue(
        jsonResponse(409, { message: "Esta assinatura não tem pagamento pendente." }),
      ),
    );

    fireEvent.click(screen.getByRole("button", { name: /Regularizar pagamento/ }));

    expect(await screen.findByText("Esta assinatura não tem pagamento pendente.")).toBeInTheDocument();
    expect(assign).not.toHaveBeenCalled();
    expect(screen.getByRole("button", { name: /Regularizar pagamento/ })).toBeEnabled();
  });

  it.each([
    ["um link que não é https", { url: "javascript:alert(1)" }],
    ["uma resposta sem link", {}],
  ])("não segue %s", async (_label, body) => {
    renderTab([subscription({ status: "past_due" })], vi.fn().mockResolvedValue(jsonResponse(200, body)));

    fireEvent.click(screen.getByRole("button", { name: /Regularizar pagamento/ }));

    expect(await screen.findByText(/Não foi possível abrir a fatura/)).toBeInTheDocument();
    expect(assign).not.toHaveBeenCalled();
  });

  it("falha de rede vira mensagem em português e libera o botão", async () => {
    renderTab([subscription({ status: "past_due" })], vi.fn().mockRejectedValue(new TypeError("Failed to fetch")));

    fireEvent.click(screen.getByRole("button", { name: /Regularizar pagamento/ }));

    expect(await screen.findByRole("alert")).toHaveTextContent(/Não foi possível abrir a fatura/);
    expect(screen.getByRole("button", { name: /Regularizar pagamento/ })).toBeEnabled();
    expect(assign).not.toHaveBeenCalled();
  });
});
