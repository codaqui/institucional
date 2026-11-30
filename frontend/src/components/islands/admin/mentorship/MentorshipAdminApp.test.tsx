import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { renderWithMui } from "../../../../test/render-mui";
import { jsonResponse } from "../../../../test/http-mock";
import { completeMenteeLinkFlow } from "../../../../test/mentorship-session-fixtures";
import MentorshipAdminApp from "./MentorshipAdminApp";

const mocks = vi.hoisted(() => ({ authFetch: vi.fn() }));
vi.mock("../../../../lib/use-auth", () => ({
  useAuth: () => ({
    ready: true, isLoggedIn: true, isAdmin: true,
    user: { sub: "admin-1", handle: "admin", name: "Admin", roles: ["admin"] },
    authFetch: mocks.authFetch,
  }),
}));

afterEach(() => {
  vi.unstubAllGlobals();
});

let mentor = {
  id: "profile-1", memberId: "placeholder-1", name: "Matheus", githubHandle: "seed-matheus",
  avatarUrl: "", areas: ["Backend"], focus: "Carreira", active: false, isPlaceholder: true,
};

describe("MentorshipAdminApp", () => {
  beforeEach(() => {
    mentor = {
      id: "profile-1", memberId: "placeholder-1", name: "Matheus", githubHandle: "seed-matheus",
      avatarUrl: "", areas: ["Backend"], focus: "Carreira", active: false, isPlaceholder: true,
    };
    mocks.authFetch.mockReset().mockImplementation(async (path: string, init?: RequestInit) => {
      if (path === "/mentorship/applications") {
        return jsonResponse(init?.method === "POST" ? [] : [{ id: "application-1", memberId: "member-1", status: "pending", designation: "mentor", name: "Ana", githubHandle: "ana", avatarUrl: "", areas: ["DevOps", "Carreira"], focus: "Transição de carreira" }]);
      }
      if (path.startsWith("/mentorship/sessions/admin")) {
        return jsonResponse({ data: [], total: 51, page: 1, totalPages: 2, limit: 50 });
      }
      if (path.startsWith("/mentorship/admin/mentors")) {
        return jsonResponse(init?.method === "PATCH" ? mentor : { data: [mentor], total: 1, page: 1, totalPages: 1, limit: 50 });
      }
      if (path === "/admin/members") {
        return jsonResponse([{ id: "member-1", name: "Enderson", githubHandle: "enderson", avatarUrl: "", roles: ["admin"], isActive: true, joinedAt: "2026-01-01" }]);
      }
      if (path === "/mentorship/insights") {
        return jsonResponse({ completed: 2, activeMentors: 1, areas: [], noShowRate: 0, requested: 1, confirmed: 0, canceled: 0, noShow: 0 });
      }
      if (path === "/mentorship/publication-status") {
        return jsonResponse({ latestMutationAt: null });
      }
      return jsonResponse({ id: "application-1", status: "active" }, { status: 201 });
    });
    vi.stubGlobal("fetch", vi.fn(async () => { throw new Error("offline"); }));
  });

  it("approves a mentor and uses server-side pagination", async () => {
    const user = userEvent.setup();
    renderWithMui(<MentorshipAdminApp />);

    expect(await screen.findByText("Ana")).toBeInTheDocument();
    expect(screen.getByText("@ana")).toBeInTheDocument();
    expect(screen.getByText("DevOps, Carreira")).toBeInTheDocument();
    expect(screen.getByText("Transição de carreira")).toBeInTheDocument();
    expect(screen.queryByText("Membro member-1")).not.toBeInTheDocument();
    await user.click(await screen.findByRole("button", { name: "Aprovar mentor" }));
    await waitFor(() => expect(mocks.authFetch).toHaveBeenCalledWith("/mentorship/applications/application-1/confirm", expect.objectContaining({ method: "POST" })));
    expect(await screen.findByText(/mentor aprovado/i)).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Próxima página" }));
    await waitFor(() => expect(mocks.authFetch).toHaveBeenCalledWith(
      expect.stringContaining("/mentorship/sessions/admin?page=2&limit=50"),
    ));
  });

  it("reassigns a placeholder with explicit confirmation and activates the mentor", async () => {
    const user = userEvent.setup();
    renderWithMui(<MentorshipAdminApp />);

    await user.click(await screen.findByRole("button", { name: "Editar mentor Matheus" }));
    await user.click(screen.getByRole("combobox", { name: "Membro vinculado" }));
    await user.click(await screen.findByRole("option", { name: /Enderson/ }));
    await user.clear(screen.getByRole("textbox", { name: "Áreas" }));
    await user.type(screen.getByRole("textbox", { name: "Áreas" }), "Backend, .NET");
    await user.click(screen.getByRole("switch", { name: "Mentor ativo" }));
    await user.click(screen.getByRole("button", { name: "Salvar mentor" }));
    await user.click(await screen.findByRole("button", { name: "Confirmar reatribuição" }));

    await waitFor(() => expect(mocks.authFetch).toHaveBeenCalledWith("/mentorship/admin/mentors/profile-1", expect.objectContaining({ method: "PATCH" })));
    const patch = mocks.authFetch.mock.calls.find(([path, init]) => path === "/mentorship/admin/mentors/profile-1" && (init as RequestInit | undefined)?.method === "PATCH");
    expect(JSON.parse(String(patch?.[1]?.body))).toEqual({ memberId: "member-1", areas: ["Backend", ".NET"], focus: "Carreira", active: true });
    expect(await screen.findByText(/mentor atualizado/i)).toBeInTheDocument();
    expect(mocks.authFetch.mock.calls.filter(([path]) => path === "/admin/members")).toHaveLength(1);
  });

  it("deactivates a mentor without reassigning the member", async () => {
    mentor = { ...mentor, memberId: "member-1", name: "Enderson", githubHandle: "enderson", active: true, isPlaceholder: false };
    const user = userEvent.setup();
    renderWithMui(<MentorshipAdminApp />);

    await user.click(await screen.findByRole("button", { name: "Editar mentor Enderson" }));
    await user.click(screen.getByRole("switch", { name: "Mentor ativo" }));
    await user.click(screen.getByRole("button", { name: "Salvar mentor" }));

    await waitFor(() => expect(mocks.authFetch).toHaveBeenCalledWith("/mentorship/admin/mentors/profile-1", expect.objectContaining({ method: "PATCH" })));
    const patch = mocks.authFetch.mock.calls.find(([path, init]) => path === "/mentorship/admin/mentors/profile-1" && (init as RequestInit | undefined)?.method === "PATCH");
    expect(JSON.parse(String(patch?.[1]?.body))).toMatchObject({ memberId: "member-1", active: false });
  });

  it("shows friendly session data and links a participant through the shared flow", async () => {
    mocks.authFetch.mockImplementation(async (path: string, init?: RequestInit) => {
      if (path === "/mentorship/applications") return jsonResponse([]);
      if (path.startsWith("/mentorship/sessions/admin")) {
        return jsonResponse({
          data: [{
            id: "session-1",
            menteeName: "Bia",
            menteeEmail: "bia@example.test",
            scheduledAt: "2026-11-16T22:00:00.000Z",
            timeZone: "America/Sao_Paulo",
            status: "requested",
            menteeMember: null,
          }],
          total: 1,
          page: 1,
          totalPages: 1,
          limit: 50,
        });
      }
      if (path.startsWith("/mentorship/member-options") || path === "/mentorship/sessions/session-1/mentee") {
        return jsonResponse(init?.method === "POST"
          ? { id: "session-1" }
          : [{ id: "member-1", name: "Ana", githubHandle: "ana", avatarUrl: "avatar" }]);
      }
      if (path === "/mentorship/insights") return jsonResponse({ completed: 0, activeMentors: 0, areas: [], noShowRate: 0 });
      return jsonResponse({ data: [], total: 0, page: 1, totalPages: 1, limit: 50 });
    });
    const user = userEvent.setup();
    renderWithMui(<MentorshipAdminApp />);

    expect(await screen.findByText("Solicitada")).toBeInTheDocument();
    expect(screen.getByText(/16\/11\/2026/)).toBeInTheDocument();
    expect(screen.getByText("Não vinculado à plataforma")).toBeInTheDocument();

    await completeMenteeLinkFlow(user);

    await waitFor(() => {
      expect(mocks.authFetch).toHaveBeenCalledWith(
        "/mentorship/sessions/session-1/mentee",
        expect.objectContaining({ method: "POST" }),
      );
      expect(mocks.authFetch.mock.calls.filter(([path]) => String(path).startsWith("/mentorship/sessions/admin")).length).toBeGreaterThanOrEqual(2);
    });
  });
});

describe("MentorshipAdminApp navigation", () => {
  beforeEach(() => {
    mocks.authFetch.mockReset().mockImplementation(async (path: string) => {
      if (path === "/mentorship/applications") return jsonResponse([]);
      if (path === "/mentorship/insights") return jsonResponse({ completed: 0, activeMentors: 0, areas: [], noShowRate: 0 });
      if (path === "/mentorship/publication-status") return jsonResponse({ latestMutationAt: null });
      if (path.startsWith("/mentorship/sessions/admin")) return jsonResponse({ data: [], total: 0, page: 1, totalPages: 1, limit: 50 });
      return jsonResponse({ data: [], total: 0, page: 1, totalPages: 1, limit: 50 });
    });
    vi.stubGlobal("fetch", vi.fn(async () => { throw new Error("offline"); }));
  });

  it("offers a direct path from administration to the admin's own mentor dashboard", async () => {
    renderWithMui(<MentorshipAdminApp />);

    expect(await screen.findByRole("link", { name: "Minha disponibilidade e sessões" }))
      .toHaveAttribute("href", "/membro/mentoria");
  });

  it("loads member options only when the admin opens a mentor editor", async () => {
    const user = userEvent.setup();
    mocks.authFetch.mockImplementation(async (path: string) => {
      if (path === "/mentorship/applications") return jsonResponse([]);
      if (path === "/mentorship/insights") return jsonResponse({ completed: 0, activeMentors: 0, areas: [], noShowRate: 0 });
      if (path.startsWith("/mentorship/sessions/admin")) return jsonResponse({ data: [], total: 0, page: 1, totalPages: 1, limit: 50 });
      if (path.startsWith("/mentorship/admin/mentors")) return jsonResponse({ data: [mentor], total: 1, page: 1, totalPages: 1, limit: 50 });
      if (path === "/admin/members") return jsonResponse([{ id: "member-1", name: "Ana", githubHandle: "ana", avatarUrl: "", roles: ["membro"], isActive: true, joinedAt: "2026-01-01" }]);
      return jsonResponse({});
    });
    renderWithMui(<MentorshipAdminApp />);

    const edit = await screen.findByRole("button", { name: "Editar mentor Matheus" });
    expect(mocks.authFetch).not.toHaveBeenCalledWith("/admin/members");
    await user.click(edit);
    await waitFor(() => expect(mocks.authFetch).toHaveBeenCalledWith("/admin/members"));
  });
});

describe("MentorshipAdminApp publication status", () => {
  const mockAdminEndpoints = (latestMutationAt: string | null) => {
    mocks.authFetch.mockImplementation(async (path: string) => {
      if (path === "/mentorship/applications") return jsonResponse([]);
      if (path === "/mentorship/insights") return jsonResponse({ completed: 0, activeMentors: 0, areas: [], noShowRate: 0 });
      if (path === "/mentorship/publication-status") return jsonResponse({ latestMutationAt });
      if (path.startsWith("/mentorship/sessions/admin")) return jsonResponse({ data: [], total: 0, page: 1, totalPages: 1, limit: 50 });
      if (path.startsWith("/mentorship/admin/mentors")) return jsonResponse({ data: [], total: 0, page: 1, totalPages: 1, limit: 50 });
      return jsonResponse({});
    });
  };

  beforeEach(() => {
    mocks.authFetch.mockReset();
  });

  it("sinaliza sincronização pendente quando a alteração é posterior ao snapshot público", async () => {
    mockAdminEndpoints("2026-11-28T10:00:00.000Z");
    const fetchMock = vi.fn(async () =>
      jsonResponse({ generatedAt: "2026-11-25T01:52:14.797Z", mentors: [] }),
    );
    vi.stubGlobal("fetch", fetchMock);
    renderWithMui(<MentorshipAdminApp />);

    const status = await screen.findByText(/Sincronização pendente/);
    expect(status).toHaveTextContent(/não publica na hora/i);
    expect(
      screen.queryByText(/Conteúdo público atualizado em/),
    ).not.toBeInTheDocument();
    expect(mocks.authFetch).toHaveBeenCalledWith("/mentorship/publication-status");
    expect(fetchMock).toHaveBeenCalledWith("/mentors/index.json");
  });

  it("exibe a data do conteúdo público quando o snapshot já inclui a alteração", async () => {
    mockAdminEndpoints("2026-11-20T10:00:00.000Z");
    const fetchMock = vi.fn(async () =>
      jsonResponse({ generatedAt: "2026-11-25T01:52:14.797Z", mentors: [] }),
    );
    vi.stubGlobal("fetch", fetchMock);
    renderWithMui(<MentorshipAdminApp />);

    expect(
      await screen.findByText(/Conteúdo público atualizado em/),
    ).toHaveTextContent("25 de novembro de 2026");
    expect(
      screen.queryByText(/Sincronização pendente/),
    ).not.toBeInTheDocument();
  });

  it("omite o indicador quando o snapshot está ausente e não há alteração", async () => {
    mockAdminEndpoints(null);
    vi.stubGlobal("fetch", vi.fn(async () => { throw new Error("offline"); }));
    const { container } = renderWithMui(<MentorshipAdminApp />);

    await waitFor(() =>
      expect(mocks.authFetch).toHaveBeenCalledWith("/mentorship/publication-status"),
    );
    expect(
      screen.queryByText(/Sincronização pendente/),
    ).not.toBeInTheDocument();
    expect(
      screen.queryByText(/Conteúdo público atualizado em/),
    ).not.toBeInTheDocument();
    expect(container).not.toBeEmptyDOMElement();
  });

  it("não exibe estado de sincronização antes do status de publicação responder", async () => {
    let resolveStatus: (response: Response) => void = () => {};
    mocks.authFetch.mockImplementation(async (path: string) => {
      if (path === "/mentorship/publication-status") {
        return new Promise<Response>((resolve) => {
          resolveStatus = resolve;
        });
      }
      if (path === "/mentorship/applications") return jsonResponse([]);
      if (path === "/mentorship/insights") return jsonResponse({ completed: 0, activeMentors: 0, areas: [], noShowRate: 0 });
      if (path.startsWith("/mentorship/sessions/admin")) return jsonResponse({ data: [], total: 0, page: 1, totalPages: 1, limit: 50 });
      if (path.startsWith("/mentorship/admin/mentors")) return jsonResponse({ data: [], total: 0, page: 1, totalPages: 1, limit: 50 });
      return jsonResponse({});
    });
    const fetchMock = vi.fn(async () =>
      jsonResponse({ generatedAt: "2026-11-25T01:52:14.797Z", mentors: [] }),
    );
    vi.stubGlobal("fetch", fetchMock);
    renderWithMui(<MentorshipAdminApp />);

    await waitFor(() =>
      expect(mocks.authFetch).toHaveBeenCalledWith("/mentorship/applications"),
    );
    expect(fetchMock).not.toHaveBeenCalled();
    expect(
      screen.queryByText(/Sincronização pendente/),
    ).not.toBeInTheDocument();
    expect(
      screen.queryByText(/Conteúdo público atualizado em/),
    ).not.toBeInTheDocument();

    resolveStatus(jsonResponse({ latestMutationAt: "2026-11-28T10:00:00.000Z" }));
    expect(await screen.findByText(/Sincronização pendente/)).toBeInTheDocument();
    expect(fetchMock).toHaveBeenCalledWith("/mentors/index.json");
  });
});
