import { beforeEach, describe, expect, it, vi } from "vitest";
import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import MemberDashboardApp from "./MemberDashboardApp";
import { renderWithMui } from "../../../../test/render-mui";
import { jsonResponse } from "../../../../test/http-mock";

const mocks = vi.hoisted(() => ({ authFetch: vi.fn() }));

vi.mock("../../../../lib/use-auth", () => ({
  useAuth: () => ({
    ready: true,
    isLoggedIn: true,
    isAdmin: false,
    isFinanceAnalyzer: false,
    isEventOrganizer: false,
    isEventFinance: false,
    isEventHost: false,
    isEventChecker: false,
    user: { sub: "member-1", handle: "maria", name: "Maria", roles: ["membro"], avatarUrl: null },
    login: vi.fn(),
    logout: vi.fn(),
    authFetch: mocks.authFetch,
  }),
}));

function mockEmptyHistory() {
  mocks.authFetch.mockImplementation((url: string) => {
    if (url.includes("transactions") || url.includes("registrations")) {
      return Promise.resolve(jsonResponse({ data: [], total: 0 }));
    }
    return Promise.resolve(jsonResponse([]));
  });
}

const donation = {
  id: "donation-1",
  amount: 50,
  description: "Doação avulsa",
  community: "Comunidade Alfa",
  referenceId: "pi_sintetico",
  createdAt: "2026-11-10T12:00:00.000Z",
};

const subscription = {
  id: "sub_sintetica",
  status: "active",
  interval: "month",
  amount: 2500,
  currency: "brl",
  communityId: "tesouro-geral",
  currentPeriodEnd: 1_800_000_000,
  cancelAtPeriodEnd: false,
};

/** Histórico com mais de uma página em cada grupo (limite de 10 por página). */
function mockPagedHistory() {
  mocks.authFetch.mockImplementation((url: string) => {
    if (url.includes("/stripe/my-donations")) {
      return Promise.resolve(
        jsonResponse({ items: [donation], total: 25, page: 1, limit: 10 }),
      );
    }
    if (url.includes("/stripe/my-subscriptions")) {
      return Promise.resolve(
        jsonResponse({ items: [subscription], total: 12, page: 1, limit: 10 }),
      );
    }
    return Promise.resolve(jsonResponse({ data: [], total: 0 }));
  });
}

/** Abre "Apoio e financeiro" já com o histórico paginado e devolve os dois grupos. */
async function openPagedFinance() {
  mockPagedHistory();
  renderWithMui(<MemberDashboardApp />);
  const user = userEvent.setup();
  await user.click(await screen.findByRole("tab", { name: "Apoio e financeiro" }));
  const donations = await screen.findByRole("region", { name: "Doações avulsas" });
  const subscriptions = screen.getByRole("region", {
    name: "Assinaturas recorrentes",
  });
  await within(donations).findByText("Comunidade Alfa");
  await within(subscriptions).findByText("Tesouro Codaqui");
  return { user, donations, subscriptions };
}

const fetchedUrls = () => mocks.authFetch.mock.calls.map(([url]) => String(url));

describe("MemberDashboardApp — apoio e financeiro", () => {
  // O filtro escolhido fica na URL e as chamadas ficam no mock: sem zerar os
  // dois, um teste herdaria o filtro e as páginas pedidas pelo anterior.
  beforeEach(() => {
    window.history.replaceState({}, "", "/membro");
    mocks.authFetch.mockReset();
  });

  it("o filtro se chama Reembolsos, sem misturar SortCoins", async () => {
    mockEmptyHistory();
    renderWithMui(<MemberDashboardApp />);
    const user = userEvent.setup();
    await user.click(await screen.findByRole("tab", { name: "Apoio e financeiro" }));

    expect(await screen.findByRole("button", { name: "Reembolsos" })).toHaveAttribute(
      "aria-pressed",
      "false",
    );
    expect(screen.queryByRole("button", { name: /sortcoins e reembolsos/i })).toBeNull();
  });

  it("Tudo reúne os três blocos e cada chip isola seu histórico", async () => {
    mockEmptyHistory();
    renderWithMui(<MemberDashboardApp />);
    const user = userEvent.setup();
    await user.click(await screen.findByRole("tab", { name: "Apoio e financeiro" }));

    expect(await screen.findByRole("button", { name: "Tudo" })).toHaveAttribute(
      "aria-pressed",
      "true",
    );
    expect(await screen.findByText("Doações avulsas")).toBeInTheDocument();
    expect(await screen.findByText("Assinaturas recorrentes")).toBeInTheDocument();
    expect(await screen.findByText("Minhas Solicitações de Reembolso")).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Doações" }));
    expect(screen.queryByText("Assinaturas recorrentes")).not.toBeInTheDocument();
    expect(screen.queryByText("Minhas Solicitações de Reembolso")).not.toBeInTheDocument();
    expect(screen.getByText("Doações avulsas")).toBeInTheDocument();
  });

  it("Tudo separa doações avulsas de assinaturas recorrentes, cada grupo com título e contexto", async () => {
    const { donations, subscriptions } = await openPagedFinance();

    expect(
      within(donations).getByRole("heading", { name: "Doações avulsas" }),
    ).toBeInTheDocument();
    expect(within(donations).getByText(/cobrado uma única vez/)).toBeInTheDocument();
    expect(within(donations).queryByText("Tesouro Codaqui")).not.toBeInTheDocument();

    expect(
      within(subscriptions).getByRole("heading", { name: "Assinaturas recorrentes" }),
    ).toBeInTheDocument();
    expect(within(subscriptions).getByText(/se renova/)).toBeInTheDocument();
    expect(within(subscriptions).queryByText("Comunidade Alfa")).not.toBeInTheDocument();

    // Grupos irmãos, nenhum dentro do outro.
    expect(donations.contains(subscriptions)).toBe(false);
    expect(subscriptions.contains(donations)).toBe(false);
  });

  it("cada grupo tem a própria paginação e trocar a página de um não mexe no outro", async () => {
    const { user, donations, subscriptions } = await openPagedFinance();

    const donationPages = within(donations).getByRole("navigation", {
      name: "Páginas de doações avulsas",
    });
    expect(
      within(subscriptions).getByRole("navigation", {
        name: "Páginas de assinaturas recorrentes",
      }),
    ).toBeInTheDocument();

    await user.click(within(donationPages).getByRole("button", { name: /page 2/i }));

    await waitFor(() =>
      expect(fetchedUrls()).toContain("/stripe/my-donations?page=2&limit=10"),
    );
    expect(
      fetchedUrls().filter((url) => url.includes("/stripe/my-subscriptions")),
    ).not.toContain("/stripe/my-subscriptions?page=2&limit=10");
  });

  it("os chips Doações e Assinaturas mostram só o próprio grupo", async () => {
    const { user } = await openPagedFinance();

    await user.click(screen.getByRole("button", { name: "Assinaturas" }));
    expect(screen.queryByRole("region", { name: "Doações avulsas" })).toBeNull();
    expect(
      screen.getByRole("region", { name: "Assinaturas recorrentes" }),
    ).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Doações" }));
    expect(screen.queryByRole("region", { name: "Assinaturas recorrentes" })).toBeNull();
    expect(screen.getByRole("region", { name: "Doações avulsas" })).toBeInTheDocument();
  });
});
