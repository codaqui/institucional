import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { screen, waitFor } from "@testing-library/react";
import {
  authState,
  jsonResponse,
  mockLoggedIn,
  resetAuthState,
  stubLocation,
} from "../../../../../test/admin-auth-fixtures";
import ReembolsosApp from "../ReembolsosApp";
import { renderWithMui } from "../../../../../test/render-mui";

/** O saldo das contas vem de um fetch público (sem auth). */
function stubBalancesFetch() {
  const fetchMock = vi.fn(async () => jsonResponse([]));
  vi.stubGlobal("fetch", fetchMock);
  return fetchMock;
}

describe("/admin/reembolsos", () => {
  beforeEach(() => {
    resetAuthState();
    authState.authFetch = vi.fn(async (url: string) => {
      if (url.includes("/reimbursements")) {
        return jsonResponse({ data: [] });
      }
      return jsonResponse(null, { status: 404 });
    });
    stubBalancesFetch();
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it.each([
    { role: "event_organizer", label: "organizador de eventos" },
    { role: "event_host", label: "anfitrião de evento" },
    { role: "event_checker", label: "credenciador" },
    { role: "event_finance", label: "financeiro de eventos" },
    { role: "membro", label: "membro comum" },
  ])("redireciona $label para a home", async ({ role }) => {
    const replace = stubLocation();
    try {
      mockLoggedIn(["membro", role]);

      renderWithMui(<ReembolsosApp />);

      await waitFor(() => {
        expect(replace).toHaveBeenCalledWith("/");
      });
      expect(authState.authFetch).not.toHaveBeenCalled();
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it.each([
    { role: "admin", label: "admin" },
    { role: "finance-analyzer", label: "finance analyzer" },
  ])("permite acesso a $label", async ({ role }) => {
    const balancesFetch = stubBalancesFetch();
    try {
      mockLoggedIn(["membro", role]);

      renderWithMui(<ReembolsosApp />);

      await waitFor(() => {
        expect(authState.authFetch).toHaveBeenCalledWith(
          expect.stringContaining("/reimbursements"),
        );
      });

      // saldos via endpoint público (fetch global, sem auth)
      expect(balancesFetch).toHaveBeenCalledWith(
        expect.stringContaining("/ledger/community-balances"),
      );
      expect(screen.getByRole("tab", { name: /Pendentes/i })).toBeInTheDocument();
      expect(
        screen.getByText(/Nenhuma solicitação pendente/i),
      ).toBeInTheDocument();
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it("mostra a quem revisa a chave PIX de cada solicitação, e avisa quando ela não existe", async () => {
    // Dados fictícios: nenhum teste usa chave de pessoa real.
    const pending = (id: string, description: string, pixKey: string | null) => ({
      id,
      member: { name: "Maria Exemplo", avatarUrl: "", githubHandle: "maria" },
      account: { id: "acc-1", name: "Codaqui" },
      amount: 75.5,
      description,
      receiptUrl: "https://example.com/recibo.pdf",
      internalReceiptUrl: null,
      pixKey,
      status: "pending",
      reviewNote: null,
      reviewedBy: null,
      reviewedAt: null,
      createdAt: "2026-12-01T12:00:00.000Z",
    });
    authState.authFetch = vi.fn(async () =>
      jsonResponse({
        data: [
          pending("r-1", "Material do encontro", "maria@exemplo.example"),
          pending("r-2", "Pedido antigo", null),
        ],
      }),
    );
    mockLoggedIn(["membro", "finance-analyzer"]);

    renderWithMui(<ReembolsosApp />);

    expect(await screen.findByText("maria@exemplo.example")).toBeInTheDocument();
    expect(screen.getByText(/não informada \(solicitação anterior ao campo\)/)).toBeInTheDocument();
    expect(screen.getAllByText("Chave PIX:")).toHaveLength(2);
  });
});
