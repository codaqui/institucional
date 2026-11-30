import { beforeEach, describe, expect, it, vi } from "vitest";
import { screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import AnnouncementsAdminApp from "./AnnouncementsAdminApp";
import { renderWithMui } from "../../../../test/render-mui";
import { jsonResponse } from "../../../../test/http-mock";

const mocks = vi.hoisted(() => ({
  authFetch: vi.fn(),
  state: {
    ready: true,
    isLoggedIn: true,
    roles: ["admin"] as string[],
  },
}));

vi.mock("../../../../lib/use-auth", () => ({
  useAuth: () => ({
    ready: mocks.state.ready,
    isLoggedIn: mocks.state.isLoggedIn,
    isAdmin: mocks.state.roles.includes("admin"),
    user: mocks.state.isLoggedIn
      ? { sub: "user-1", handle: "user", roles: mocks.state.roles }
      : null,
    authFetch: mocks.authFetch,
  }),
}));

function stubLocation() {
  const replace = vi.fn();
  vi.stubGlobal("location", { replace });
  return replace;
}

const announcement = {
  id: "announcement-1",
  text: "Estamos corrigindo funções do portal.",
  severity: "warning",
  linkUrl: "https://github.com/codaqui/institucional/issues",
  linkLabel: "Reportar bug",
  startsAt: "2026-11-11T10:00:00.000Z",
  endsAt: "2026-11-12T10:00:00.000Z",
  active: true,
  createdById: "admin-1",
  updatedById: "admin-1",
  createdAt: "2026-11-11T10:00:00.000Z",
  updatedAt: "2026-11-11T10:00:00.000Z",
};

function adminResponse(overrides: Record<string, unknown> = {}) {
  return jsonResponse({
    data: [announcement],
    total: 1,
    page: 1,
    totalPages: 1,
    limit: 50,
    ...overrides,
  });
}

describe("AnnouncementsAdminApp", () => {
  beforeEach(() => {
    vi.unstubAllGlobals();
    mocks.state.ready = true;
    mocks.state.isLoggedIn = true;
    mocks.state.roles = ["admin"];
    mocks.authFetch.mockReset();
    mocks.authFetch.mockImplementation(async (path: string, init?: RequestInit) => {
      if (path.startsWith("/announcements/admin?") && !init?.method) return adminResponse();
      if (path === "/announcements/admin" && init?.method === "POST") {
        return jsonResponse(announcement, { status: 201 });
      }
      return jsonResponse({ ...announcement, active: false });
    });
  });

  describe("guard de acesso", () => {
    it("membro logado não-admin vê acesso restrito sem botão e sem consultar /announcements/admin", async () => {
      mocks.state.roles = ["membro"];
      const fetchMock = vi.fn();
      vi.stubGlobal("fetch", fetchMock);

      renderWithMui(<AnnouncementsAdminApp />);

      expect(await screen.findByText(/Acesso restrito a administradores/i)).toBeInTheDocument();
      expect(screen.queryByRole("button", { name: "Novo anúncio" })).not.toBeInTheDocument();
      expect(mocks.authFetch).not.toHaveBeenCalled();
      expect(fetchMock).not.toHaveBeenCalled();
    });

    it("desautenticado redireciona para home após ready", async () => {
      const replace = stubLocation();
      mocks.state.isLoggedIn = false;

      renderWithMui(<AnnouncementsAdminApp />);

      await waitFor(() => {
        expect(replace).toHaveBeenCalledWith("/");
      });
      expect(mocks.authFetch).not.toHaveBeenCalled();
    });

    it("ready=false não redireciona nem carrega dados", async () => {
      const replace = stubLocation();
      mocks.state.ready = false;

      renderWithMui(<AnnouncementsAdminApp />);

      expect(await screen.findByRole("progressbar")).toBeInTheDocument();
      expect(replace).not.toHaveBeenCalled();
      expect(mocks.authFetch).not.toHaveBeenCalled();
    });
  });

  it("blocks invalid text without making a create request", async () => {
    const user = userEvent.setup();
    renderWithMui(<AnnouncementsAdminApp />);

    await user.click(await screen.findByRole("button", { name: "Novo anúncio" }));
    await user.type(screen.getByRole("textbox", { name: "Texto do anúncio" }), "<b>Manutenção</b>");
    await user.click(screen.getByRole("button", { name: "Criar anúncio" }));

    expect(await screen.findByRole("alert")).toHaveTextContent(/sem HTML ou Markdown/);
    expect(mocks.authFetch.mock.calls.some(([, init]) => init?.method === "POST")).toBe(false);
    expect(screen.getByRole("dialog")).toBeInTheDocument();
  });

  it("edits with preview and sends only the public input fields", async () => {
    const user = userEvent.setup();
    renderWithMui(<AnnouncementsAdminApp />);

    await user.click(await screen.findByRole("button", { name: "Editar" }));
    const input = screen.getByRole("textbox", { name: "Texto do anúncio" });
    await user.clear(input);
    await user.type(input, "Aviso atualizado");
    expect(screen.getByText("Prévia do anúncio")).toBeInTheDocument();
    expect(screen.getAllByText("Aviso atualizado").length).toBeGreaterThan(1);
    await user.click(screen.getByRole("button", { name: "Salvar alterações" }));

    await waitFor(() => {
      const call = mocks.authFetch.mock.calls.find(
        ([path, init]) => path === "/announcements/admin/announcement-1" && init?.method === "PATCH",
      );
      expect(call).toBeDefined();
      expect(JSON.parse(String(call?.[1]?.body))).toMatchObject({ text: "Aviso atualizado" });
      expect(JSON.parse(String(call?.[1]?.body))).not.toHaveProperty("createdById");
    });
    expect(await screen.findByText(/Anúncio atualizado\./)).toHaveTextContent(
      /próxima sincronização do snapshot \(manual ou diária\)/,
    );
  });

  it("exibe a data do conteúdo público a partir do snapshot de anúncios", async () => {
    const fetchMock = vi.fn(async () =>
      jsonResponse({
        generatedAt: "2026-11-13T06:42:00.113Z",
        announcements: [],
      }),
    );
    vi.stubGlobal("fetch", fetchMock);
    renderWithMui(<AnnouncementsAdminApp />);

    expect(
      await screen.findByText(/Conteúdo público atualizado em/),
    ).toHaveTextContent("13 de novembro de 2026");
    expect(fetchMock).toHaveBeenCalledWith("/announcements/index.json");
  });

  it("não exibe o empty state enquanto o erro de carga está ativo", async () => {
    mocks.authFetch.mockImplementation(async (path: string) => {
      if (path.startsWith("/announcements/admin?")) {
        return jsonResponse({ message: "Falha temporária" }, { status: 500 });
      }
      return jsonResponse(announcement);
    });
    renderWithMui(<AnnouncementsAdminApp />);

    expect(
      await screen.findByText("Erro ao carregar dados (HTTP 500)."),
    ).toBeInTheDocument();
    expect(
      screen.queryByText(/Nenhum anúncio cadastrado/),
    ).not.toBeInTheDocument();
  });

  it("preserves the instant and offset when editing a display window", async () => {
    const user = userEvent.setup();
    renderWithMui(<AnnouncementsAdminApp />);

    await user.click(await screen.findByRole("button", { name: "Editar" }));
    await user.click(screen.getByRole("button", { name: "Salvar alterações" }));

    await waitFor(() => {
      const call = mocks.authFetch.mock.calls.find(
        ([path, init]) => path === "/announcements/admin/announcement-1" && init?.method === "PATCH",
      );
      const body = JSON.parse(String(call?.[1]?.body));
      expect(body.startsAt).toBe(announcement.startsAt);
      expect(body.endsAt).toBe(announcement.endsAt);
    });
  });

  it("rejects a link label without a link without making a request", async () => {
    const user = userEvent.setup();
    renderWithMui(<AnnouncementsAdminApp />);

    await user.click(await screen.findByRole("button", { name: "Novo anúncio" }));
    await user.type(screen.getByRole("textbox", { name: "Texto do anúncio" }), "Aviso institucional");
    await user.type(screen.getByRole("textbox", { name: "Rótulo do link" }), "Saiba mais");
    await user.click(screen.getByRole("button", { name: "Criar anúncio" }));

    expect(await screen.findByRole("alert")).toHaveTextContent("Remova o rótulo ou informe um link.");
    expect(mocks.authFetch.mock.calls.some(([, init]) => init?.method === "POST")).toBe(false);
  });

  it("requires confirmation before logical deactivation", async () => {
    const user = userEvent.setup();
    renderWithMui(<AnnouncementsAdminApp />);

    await user.click(await screen.findByRole("button", { name: "Desativar" }));

    expect(await screen.findByText("Desativar anúncio?")).toBeInTheDocument();
    expect(mocks.authFetch.mock.calls.some(([, init]) => init?.method === "DELETE")).toBe(false);

    await user.click(screen.getByRole("button", { name: "Confirmar" }));

    await waitFor(() => {
      expect(mocks.authFetch).toHaveBeenCalledWith(
        "/announcements/admin/announcement-1",
        expect.objectContaining({ method: "DELETE" }),
      );
    });
    expect(await screen.findByText(/Anúncio desativado/)).toBeInTheDocument();
  });

  it("loads the next page through the shared pagination controls", async () => {
    const user = userEvent.setup();
    mocks.authFetch.mockImplementation(async (path: string, init?: RequestInit) => {
      if (path.startsWith("/announcements/admin?") && !init?.method) {
        return adminResponse({ total: 51, totalPages: 2 });
      }
      return jsonResponse(announcement);
    });
    renderWithMui(<AnnouncementsAdminApp />);

    await user.click(await screen.findByRole("button", { name: "Próxima página" }));

    await waitFor(() => {
      expect(
        mocks.authFetch.mock.calls.some(([url]) => url.includes("page=2")),
      ).toBe(true);
    });
  });
});
