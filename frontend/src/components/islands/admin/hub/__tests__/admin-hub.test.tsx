/**
 * Testes do hub /admin — conversão de
 * `src/pages/admin/__tests__/index.test.tsx` (jest) para vitest.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import AdminHubApp from "../AdminHubApp";
import { renderWithMui } from "../../../../../test/render-mui";
import type { AuthUser } from "../../../../../lib/auth-client";

// Estado mutável compartilhado com a fábrica do mock — cada teste ajusta
// os campos que precisa no beforeEach/corpo.
const authState = vi.hoisted(() => ({
  user: null as AuthUser | null,
  ready: false,
  isLoggedIn: false,
  isAdmin: false,
  isFinanceAnalyzer: false,
  authFetch: vi.fn(),
  refreshUser: vi.fn(),
}));

vi.mock("../../../../../lib/use-auth", () => ({
  useAuth: () => ({
    user: authState.user,
    ready: authState.ready,
    isLoggedIn: authState.isLoggedIn,
    isAdmin: authState.isAdmin,
    isFinanceAnalyzer: authState.isFinanceAnalyzer,
    authFetch: authState.authFetch,
    refreshUser: authState.refreshUser,
  }),
}));

function jsonResponse(body: unknown, init: ResponseInit = {}): Response {
  return new Response(JSON.stringify(body), {
    status: 200,
    headers: { "Content-Type": "application/json" },
    ...init,
  });
}

function makeUser(roles: string[]): AuthUser {
  return {
    sub: "sub-1",
    githubId: "github-1",
    handle: "octocat",
    name: "Monalisa Octocat",
    avatarUrl: "https://avatars.githubusercontent.com/octocat",
    roles,
  };
}

function mockLoggedIn(roles: string[], sub = "sub-1") {
  const user = makeUser(roles);
  user.sub = sub;
  authState.user = user;
  authState.ready = true;
  authState.isLoggedIn = true;
  authState.isAdmin = roles.includes("admin");
  authState.isFinanceAnalyzer = roles.includes("finance-analyzer");
}

function buildMember(idx: number, roles: string[] = ["membro"]) {
  return {
    id: `m-${idx}`,
    name: `Member ${idx}`,
    githubHandle: `member${idx}`,
    avatarUrl: `https://example.com/${idx}.png`,
    roles,
    isActive: true,
    joinedAt: "2026-01-10T10:00:00.000Z",
  };
}

function stubLocation() {
  const replace = vi.fn();
  vi.stubGlobal("location", { replace });
  return replace;
}

describe("/admin (hub)", () => {
  beforeEach(() => {
    authState.user = null;
    authState.ready = false;
    authState.isLoggedIn = false;
    authState.isAdmin = false;
    authState.isFinanceAnalyzer = false;
    authState.refreshUser.mockReset().mockResolvedValue(undefined);
    authState.authFetch = vi.fn(async (_url: string, _init?: RequestInit) =>
      jsonResponse({}, { status: 404 }),
    );
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("redireciona membro comum para a home", async () => {
    const replace = stubLocation();
    try {
      mockLoggedIn(["membro"]);

      renderWithMui(<AdminHubApp />);

      await waitFor(() => {
        expect(replace).toHaveBeenCalledWith("/");
      });
      expect(authState.authFetch).not.toHaveBeenCalled();
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it("permite acesso do finance-analyzer sem listar membros", async () => {
    mockLoggedIn(["membro", "finance-analyzer"], "fa-1");

    renderWithMui(<AdminHubApp />);

    expect(
      await screen.findByText(/A gestão de membros permanece restrita a administradores/i),
    ).toBeInTheDocument();
    expect(authState.authFetch).not.toHaveBeenCalled();
  });

  it("lista membros com paginação e filtro de busca", async () => {
    const members = Array.from({ length: 25 }, (_, i) => buildMember(i + 1));
    authState.authFetch = vi.fn(async (url: string) => {
      if (url.endsWith("/admin/members")) {
        return jsonResponse(members);
      }
      return jsonResponse({}, { status: 404 });
    });
    mockLoggedIn(["membro", "admin"], "admin-1");

    renderWithMui(<AdminHubApp />);

    expect(await screen.findByText(/Membros \(25\)/i)).toBeInTheDocument();
    expect(screen.getByText("Member 1")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Ir para a página 2 de 2" }));
    expect(await screen.findByText("Member 21")).toBeInTheDocument();

    fireEvent.change(screen.getByPlaceholderText(/Buscar por nome/i), {
      target: { value: "member 24" },
    });

    expect(await screen.findByText(/Membros \(1\)/i)).toBeInTheDocument();
    expect(screen.getByText("Member 24")).toBeInTheDocument();
  });

  it("abre confirmação e atualiza status ativo/inativo do membro", async () => {
    authState.authFetch = vi.fn(async (url: string, options?: RequestInit) => {
      if (url.endsWith("/admin/members") && !options) {
        return jsonResponse([buildMember(1)]);
      }
      if (url.endsWith("/admin/members/m-1") && options?.method === "PATCH") {
        return jsonResponse({ ok: true });
      }
      return jsonResponse({}, { status: 404 });
    });
    mockLoggedIn(["membro", "admin"], "admin-1");

    renderWithMui(<AdminHubApp />);

    await screen.findByText("Member 1");
    fireEvent.click(screen.getByRole("switch"));
    fireEvent.click(await screen.findByRole("button", { name: /^Desativar$/i }));

    await waitFor(() => {
      expect(authState.authFetch).toHaveBeenCalledWith(
        expect.stringContaining("/admin/members/m-1"),
        expect.objectContaining({ method: "PATCH" }),
      );
    });
  });

  it("filtra membros por permissão", async () => {
    const members = [
      buildMember(1, ["membro"]),
      buildMember(2, ["membro", "event_organizer"]),
      buildMember(3, ["membro", "finance-analyzer"]),
    ];
    authState.authFetch = vi.fn(async (url: string) => {
      if (url.endsWith("/admin/members")) {
        return jsonResponse(members);
      }
      return jsonResponse({}, { status: 404 });
    });
    mockLoggedIn(["membro", "admin"], "admin-1");

    renderWithMui(<AdminHubApp />);

    expect(await screen.findByText(/Membros \(3\)/i)).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: /Organizador de eventos/i }));

    expect(await screen.findByText(/Membros \(1\)/i)).toBeInTheDocument();
    expect(screen.getByText("Member 2")).toBeInTheDocument();
    expect(screen.queryByText("Member 1")).not.toBeInTheDocument();
    expect(screen.queryByText("Member 3")).not.toBeInTheDocument();
  });

  it("renderiza membro com múltiplas permissões sem quebrar a tabela", async () => {
    const member = buildMember(1, [
      "membro",
      "admin",
      "finance-analyzer",
      "event_organizer",
      "event_finance",
      "event_host",
      "event_checker",
    ]);
    authState.authFetch = vi.fn(async (url: string) => {
      if (url.endsWith("/admin/members")) {
        return jsonResponse([member]);
      }
      return jsonResponse({}, { status: 404 });
    });
    mockLoggedIn(["membro", "admin"], "admin-1");

    renderWithMui(<AdminHubApp />);

    await screen.findByText("Member 1");
    // Garante que todos os chips de role aparecem (sem quebrar a tabela)
    const chips = screen.getAllByRole("button", { name: /Admin/i });
    expect(chips.length).toBeGreaterThanOrEqual(1);
    expect(screen.getByRole("button", { name: /Credenciador/i })).toBeInTheDocument();
    expect(screen.getByRole("combobox", { name: "Alterar roles" })).toBeInTheDocument();
  });

  it("filtra e pagina solicitações de exclusão e conclui sem alterar o membro", async () => {
    const calls: Array<{ url: string; options?: RequestInit }> = [];
    authState.authFetch = vi.fn(async (url: string, options?: RequestInit) => {
      calls.push({ url, options });
      if (url.endsWith("/admin/members") && !options) return jsonResponse([buildMember(1)]);
      if (url.startsWith("/admin/members/deletion-requests?") && !options) {
        return jsonResponse({
          data: [{ id: "request-1", memberId: "m-1", status: "pending", requestedAt: "2026-11-16T12:00:00.000Z" }],
          total: 2,
          page: 1,
          limit: 10,
          totalPages: 2,
        });
      }
      if (url.endsWith("/admin/members/deletion-requests/request-1/complete") && options?.method === "POST") {
        return jsonResponse({ id: "request-1", status: "completed" });
      }
      return jsonResponse({}, { status: 404 });
    });
    mockLoggedIn(["membro", "admin"], "admin-1");

    renderWithMui(<AdminHubApp />);
    expect(await screen.findByText("Solicitações de exclusão")).toBeInTheDocument();
    expect((await screen.findAllByText("Member 1")).length).toBeGreaterThanOrEqual(1);

    fireEvent.click(screen.getByRole("button", { name: "Próxima página" }));
    await waitFor(() => expect(calls.some(({ url }) => url.includes("page=2"))).toBe(true));

    fireEvent.mouseDown(screen.getByRole("combobox", { name: "Status" }));
    fireEvent.click(await screen.findByRole("option", { name: "Concluídas" }));
    await waitFor(() => expect(calls.some(({ url }) => url.includes("status=completed"))).toBe(true));

    fireEvent.click(screen.getByRole("button", { name: "Concluir solicitação" }));
    expect(await screen.findByText(/offboarding manual foi concluído/i)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Confirmar conclusão" }));

    await waitFor(() => expect(calls.some(({ url, options }) =>
      url.endsWith("/admin/members/deletion-requests/request-1/complete") && options?.method === "POST",
    )).toBe(true));
    expect(calls.some(({ options }) => options?.method === "PATCH")).toBe(false);
  });

  it("oferece retry quando a fila de exclusões falha", async () => {
    let attempts = 0;
    authState.authFetch = vi.fn(async (url: string) => {
      if (url.endsWith("/admin/members")) return jsonResponse([]);
      if (url.startsWith("/admin/members/deletion-requests")) {
        attempts += 1;
        if (attempts === 1) return jsonResponse({ message: "Falha temporária" }, { status: 500 });
        return jsonResponse({ data: [], total: 0, page: 1, limit: 10, totalPages: 0 });
      }
      return jsonResponse({}, { status: 404 });
    });
    mockLoggedIn(["membro", "admin"], "admin-1");

    renderWithMui(<AdminHubApp />);
    expect(await screen.findByText("Erro ao carregar dados (HTTP 500).")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Tentar novamente" }));

    await waitFor(() => expect(attempts).toBe(2));
    expect(await screen.findByText(/Nenhuma solicitação encontrada/i)).toBeInTheDocument();
  });

  it("recupera a fila de exclusões quando a rede falha, encerrando o loading", async () => {
    let attempts = 0;
    authState.authFetch = vi.fn(async (url: string) => {
      if (url.endsWith("/admin/members")) return jsonResponse([]);
      if (url.startsWith("/admin/members/deletion-requests")) {
        attempts += 1;
        if (attempts === 1) throw new Error("network down");
        return jsonResponse({ data: [], total: 0, page: 1, limit: 10, totalPages: 0 });
      }
      return jsonResponse({}, { status: 404 });
    });
    mockLoggedIn(["membro", "admin"], "admin-1");

    renderWithMui(<AdminHubApp />);

    expect(await screen.findByText(/não foi possível carregar as solicitações/i)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Tentar novamente" })).toBeInTheDocument();
    expect(screen.queryByLabelText(/carregando solicitações de exclusão/i)).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Tentar novamente" }));
    await waitFor(() => expect(attempts).toBe(2));
    expect(await screen.findByText(/Nenhuma solicitação encontrada/i)).toBeInTheDocument();
  });

  it("mantém a confirmação aberta e permite retry quando a conclusão falha na rede", async () => {
    let postAttempts = 0;
    authState.authFetch = vi.fn(async (url: string, options?: RequestInit) => {
      if (url.endsWith("/admin/members") && !options) return jsonResponse([buildMember(1)]);
      if (url.startsWith("/admin/members/deletion-requests?") && !options) {
        return jsonResponse({
          data: [{ id: "request-1", memberId: "m-1", status: "pending", requestedAt: "2026-11-16T12:00:00.000Z" }],
          total: 1,
          page: 1,
          limit: 10,
          totalPages: 1,
        });
      }
      if (url.endsWith("/admin/members/deletion-requests/request-1/complete") && options?.method === "POST") {
        postAttempts += 1;
        if (postAttempts === 1) throw new Error("network down");
        return jsonResponse({ id: "request-1", status: "completed" });
      }
      return jsonResponse({}, { status: 404 });
    });
    mockLoggedIn(["membro", "admin"], "admin-1");

    renderWithMui(<AdminHubApp />);
    fireEvent.click(await screen.findByRole("button", { name: "Concluir solicitação" }));
    fireEvent.click(await screen.findByRole("button", { name: "Confirmar conclusão" }));

    expect(await screen.findByText(/verifique sua conexão/i)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Confirmar conclusão" })).toBeEnabled();

    fireEvent.click(screen.getByRole("button", { name: "Confirmar conclusão" }));
    await waitFor(() => expect(postAttempts).toBe(2));
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    expect(postAttempts).toBe(2);
  });

  it("impede a própria desativação e explica o motivo", async () => {
    const self = { ...buildMember(1, ["membro", "admin"]), id: "admin-1" };
    const other = buildMember(2);
    authState.authFetch = vi.fn(async (url: string) => {
      if (url.endsWith("/admin/members")) return jsonResponse([self, other]);
      return jsonResponse({}, { status: 404 });
    });
    mockLoggedIn(["membro", "admin"], "admin-1");
    const user = userEvent.setup();

    renderWithMui(<AdminHubApp />);

    await screen.findByText("Member 1");
    const switches = screen.getAllByRole("switch");
    expect(switches).toHaveLength(2);
    expect(switches[0]).toBeDisabled();
    expect(switches[1]).toBeEnabled();

    await user.hover(switches[0].closest("span.MuiSwitch-root")!.parentElement!);
    expect(
      await screen.findByText(/você não pode desativar a própria conta/i),
    ).toBeInTheDocument();
  });

  it("mantém a reativação da própria conta disponível", async () => {
    const self = { ...buildMember(1, ["membro", "admin"]), id: "admin-1", isActive: false };
    authState.authFetch = vi.fn(async (url: string) => {
      if (url.endsWith("/admin/members")) return jsonResponse([self]);
      return jsonResponse({}, { status: 404 });
    });
    mockLoggedIn(["membro", "admin"], "admin-1");
    const user = userEvent.setup();

    renderWithMui(<AdminHubApp />);

    const ownSwitch = await screen.findByRole("switch");
    expect(ownSwitch).toBeEnabled();
    await user.hover(ownSwitch);
    expect(await screen.findByText(/Reativar membro/i)).toBeInTheDocument();
  });

  it("explica e bloqueia a própria remoção de admin sem disparar PATCH", async () => {
    const self = { ...buildMember(1, ["membro", "admin"]), id: "admin-1" };
    authState.authFetch = vi.fn(async (url: string) => {
      if (url.endsWith("/admin/members")) return jsonResponse([self]);
      return jsonResponse({}, { status: 404 });
    });
    mockLoggedIn(["membro", "admin"], "admin-1");

    renderWithMui(<AdminHubApp />);

    await screen.findByText("Member 1");
    fireEvent.mouseDown(screen.getByRole("combobox", { name: "Alterar roles" }));
    fireEvent.click(await screen.findByRole("option", { name: /^Admin$/i }));

    expect(
      await screen.findByText(/você não pode remover a própria role de admin/i),
    ).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /^Alterar roles$/i })).toBeDisabled();
    expect(authState.authFetch).not.toHaveBeenCalledWith(
      expect.stringContaining("/admin/members/admin-1"),
      expect.objectContaining({ method: "PATCH" }),
    );
  });

  it("abre as designações do membro e revogar recarrega membros e revalida o usuário", async () => {
    const member = buildMember(1, ["membro", "diretor"]);
    const designation = {
      id: "d1",
      memberId: member.id,
      memberHandle: member.githubHandle,
      memberName: member.name,
      targetType: "directorate",
      targetId: "dir-1",
      targetKey: null,
      designation: "director",
      status: "active",
      appointedById: "admin-1",
      confirmedById: "admin-1",
      confirmedAt: "2026-11-01T12:00:00.000Z",
      endedAt: null,
      createdAt: "2026-11-01T12:00:00.000Z",
    };
    let listCalls = 0;
    authState.authFetch = vi.fn(async (url: string, init?: RequestInit) => {
      if (url.endsWith("/admin/members")) return jsonResponse([member]);
      if (url.startsWith("/designations?")) {
        listCalls += 1;
        return jsonResponse({ data: [designation], total: 1, page: 1, totalPages: 1 });
      }
      if (url === "/designations/d1/revoke" && init?.method === "POST") {
        return jsonResponse({ ...designation, status: "removed" });
      }
      return jsonResponse({}, { status: 404 });
    });
    mockLoggedIn(["membro", "admin"], "admin-1");
    const user = userEvent.setup();

    renderWithMui(<AdminHubApp />);

    await screen.findByText("Member 1");
    await user.click(
      screen.getByRole("button", { name: /designações de member1/i }),
    );
    expect(
      await screen.findByText("Designações de @member1"),
    ).toBeInTheDocument();
    expect(screen.getByText("director @ dir-1")).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Revogar" }));
    await user.click(screen.getByRole("button", { name: "Revogar" }));

    // Roles derivadas recalculadas: membros recarregados + sessão revalidada.
    await waitFor(() => expect(authState.refreshUser).toHaveBeenCalled());
    await waitFor(() => expect(listCalls).toBeGreaterThanOrEqual(2));
  });
});
