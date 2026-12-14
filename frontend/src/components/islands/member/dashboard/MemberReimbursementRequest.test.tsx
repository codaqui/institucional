import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import MemberDashboardApp from "./MemberDashboardApp";
import { renderWithMui } from "../../../../test/render-mui";
import { jsonResponse } from "../../../../test/http-mock";

const mocks = vi.hoisted(() => ({ authFetch: vi.fn() }));

vi.mock("../../../../lib/use-auth", () => ({
  useAuth: () => ({
    ready: true,
    isLoggedIn: true,
    user: { sub: "member-1", handle: "maria", name: "Maria Exemplo", roles: ["membro"], avatarUrl: null },
    login: vi.fn(),
    logout: vi.fn(),
    authFetch: mocks.authFetch,
  }),
}));

// Chave fictícia: nenhum teste usa dado de pessoa real.
const PIX_KEY = "maria@exemplo.example";

/** Respostas do painel; `onCreate` decide o que o POST /reimbursements devolve. */
function mockDashboard(onCreate: () => Response = () => jsonResponse({ id: "r-1", status: "pending" })) {
  mocks.authFetch.mockImplementation((url: string, init?: RequestInit) => {
    if (url === "/reimbursements" && init?.method === "POST") return Promise.resolve(onCreate());
    if (url.includes("transactions") || url.includes("registrations")) {
      return Promise.resolve(jsonResponse({ data: [], total: 0 }));
    }
    return Promise.resolve(jsonResponse([]));
  });
}

/** O diálogo já tem um aviso informativo; o erro do envio é o alerta que cita a chave. */
async function expectSubmitError(message: string) {
  await vi.waitFor(() => {
    const alerts = screen.getAllByRole("alert").map((alert) => alert.textContent ?? "");
    expect(alerts.some((text) => text.includes(message))).toBe(true);
  });
}

const createCalls = () =>
  mocks.authFetch.mock.calls.filter(([url, init]) => url === "/reimbursements" && init?.method === "POST");

/** Abre o pedido de reembolso e preenche conta, valor, descrição e comprovante. */
async function openFilledRequest(user: ReturnType<typeof userEvent.setup>) {
  renderWithMui(<MemberDashboardApp />);
  await user.click(await screen.findByRole("tab", { name: "Apoio e financeiro" }));
  await user.click(await screen.findByRole("button", { name: "Solicitar Reembolso" }));
  const dialog = within(await screen.findByRole("dialog"));
  await user.click(dialog.getByRole("combobox"));
  await user.click(await screen.findByRole("option", { name: /Codaqui/ }));
  await user.type(dialog.getByLabelText(/valor/i), "75.5");
  await user.type(dialog.getByLabelText(/descrição/i), "Material do encontro");
  await user.type(dialog.getByLabelText(/url do comprovante/i), "https://example.com/recibo.pdf");
  return dialog;
}

describe("MemberDashboardApp — chave PIX no pedido de reembolso", () => {
  beforeEach(() => {
    window.history.replaceState({}, "", "/membro");
    mocks.authFetch.mockReset();
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => jsonResponse([{ id: "acc-1", projectKey: "codaqui", name: "Codaqui", balance: 300 }])),
    );
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("mantém o envio desligado enquanto a chave PIX está em branco", async () => {
    mockDashboard();
    const dialog = await openFilledRequest(userEvent.setup());

    expect(dialog.getByLabelText(/chave pix/i)).toBeRequired();
    expect(dialog.getByRole("button", { name: "Enviar Solicitação" })).toBeDisabled();
  });

  it("envia a chave PIX sem espaços junto com conta, valor, descrição e comprovante", async () => {
    mockDashboard();
    const user = userEvent.setup();
    const dialog = await openFilledRequest(user);

    await user.type(dialog.getByLabelText(/chave pix/i), `  ${PIX_KEY} `);
    await user.click(dialog.getByRole("button", { name: "Enviar Solicitação" }));

    await vi.waitFor(() => expect(createCalls()).toHaveLength(1));
    expect(JSON.parse(createCalls()[0][1].body as string)).toEqual({
      accountId: "acc-1",
      amount: 75.5,
      description: "Material do encontro",
      receiptUrl: "https://example.com/recibo.pdf",
      pixKey: PIX_KEY,
    });
  });

  it("não envia quando a chave está fora do formato e explica o motivo", async () => {
    mockDashboard();
    const user = userEvent.setup();
    const dialog = await openFilledRequest(user);

    await user.type(dialog.getByLabelText(/chave pix/i), "minha chave");
    await user.click(dialog.getByRole("button", { name: "Enviar Solicitação" }));

    await expectSubmitError("Informe uma chave PIX válida");
    expect(dialog.getByLabelText(/chave pix/i)).toBeInvalid();
    expect(createCalls()).toHaveLength(0);
  });

  it("mostra a recusa do backend quando o CPF tem dígito verificador errado", async () => {
    const refusal = "Informe uma chave PIX válida: e-mail, telefone com DDD, CPF, CNPJ ou chave aleatória.";
    mockDashboard(() => jsonResponse({ message: [refusal] }, { status: 400 }));
    const user = userEvent.setup();
    const dialog = await openFilledRequest(user);

    // CPF de exemplo com o último dígito trocado: passa na triagem do formato, não no backend.
    await user.type(dialog.getByLabelText(/chave pix/i), "111.444.777-36");
    await user.click(dialog.getByRole("button", { name: "Enviar Solicitação" }));

    await expectSubmitError(refusal);
    expect(createCalls()).toHaveLength(1);
  });
});
