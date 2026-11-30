import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import AppNavIsland from "../AppNavIsland";
import { renderWithMui } from "../../../test/render-mui";
import type { AuthUser } from "../../../lib/auth-client";
import type { MyDesignation } from "../../../lib/use-designations";

const designationsState = vi.hoisted(() => ({
  data: [] as MyDesignation[],
}));

// Payload real de /events/checkin-scope — a navegação usa o hook de verdade
// (sem mock do módulo), então o predicado de capacidade é exercitado de ponta
// a ponta: staff finance puro (todas as flags false) NÃO vê Check-in.
const checkinScopeState = vi.hoisted(() => ({
  payload: { managed: [] as unknown[], external: [] as unknown[] },
}));

vi.mock("../../../lib/use-designations", () => ({
  formatDesignationLabel: (designation: MyDesignation) =>
    `${designation.designation} @ ${designation.targetKey ?? designation.targetId ?? designation.targetType}`,
  useMyDesignations: () => ({
    data: designationsState.data,
    loading: false,
    error: "",
    refresh: vi.fn(),
  }),
}));

// Estado mutável compartilhado com a fábrica do mock — cada teste ajusta
// os campos que precisa no beforeEach/corpo.
const authState = vi.hoisted(() => ({
  user: null as AuthUser | null,
  ready: false,
  isLoggedIn: false,
  isAdmin: false,
  isEventOrganizer: false,
  logout: vi.fn(),
  authFetch: vi.fn(),
}));

vi.mock("../../../lib/use-auth", () => ({
  useAuth: () => ({
    user: authState.user,
    ready: authState.ready,
    isLoggedIn: authState.isLoggedIn,
    isAdmin: authState.isAdmin,
    isEventOrganizer: authState.isEventOrganizer,
    login: vi.fn(),
    logout: authState.logout,
    authFetch: authState.authFetch,
  }),
}));

function makeUser(overrides: Partial<AuthUser> = {}): AuthUser {
  return {
    sub: "sub-1",
    githubId: "github-1",
    handle: "octocat",
    name: "Monalisa Octocat",
    avatarUrl: "https://avatars.githubusercontent.com/octocat",
    roles: ["membro"],
    ...overrides,
  };
}

function mockLoggedIn(user: AuthUser, isAdmin = false) {
  authState.user = user;
  authState.ready = true;
  authState.isLoggedIn = true;
  authState.isAdmin = isAdmin;
  authState.isEventOrganizer = user.roles.includes("event_organizer");
}

function stubLocation() {
  const replace = vi.fn();
  vi.stubGlobal("location", { replace });
  return replace;
}

describe("AppNavIsland", () => {
  beforeEach(() => {
    authState.user = null;
    authState.ready = false;
    authState.isLoggedIn = false;
    authState.isAdmin = false;
    authState.isEventOrganizer = false;
    authState.authFetch.mockReset();
    authState.authFetch.mockImplementation(async (url: string) => {
      if (url === "/events/checkin-scope") {
        return new Response(JSON.stringify(checkinScopeState.payload), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        });
      }
      return new Response(null, { status: 404 });
    });
    designationsState.data = [];
    checkinScopeState.payload = { managed: [], external: [] };
    vi.clearAllMocks();
  });

  it("mostra skeleton acessível enquanto auth não está pronto", () => {
    authState.ready = false;
    renderWithMui(<AppNavIsland currentPath="/admin/eventos" />);

    expect(screen.getByRole("status")).toBeInTheDocument();
    expect(screen.queryByRole("navigation")).not.toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: /sair/i }),
    ).not.toBeInTheDocument();
  });

  it("redireciona para / quando pronto e deslogado", async () => {
    const replace = stubLocation();
    try {
      authState.ready = true;
      authState.isLoggedIn = false;
      renderWithMui(<AppNavIsland currentPath="/admin/eventos" />);

      await waitFor(() => expect(replace).toHaveBeenCalledWith("/"));
      expect(screen.queryByRole("navigation")).not.toBeInTheDocument();
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it("não redireciona enquanto auth não está pronto", () => {
    const replace = stubLocation();
    try {
      authState.ready = false;
      authState.isLoggedIn = false;
      renderWithMui(<AppNavIsland currentPath="/admin" />);

      expect(replace).not.toHaveBeenCalled();
      expect(screen.getByRole("status")).toBeInTheDocument();
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it("exibe identidade, chips de papel e item ativo por prefixo de rota", () => {
    mockLoggedIn(
      makeUser({ roles: ["membro", "admin", "event_organizer"] }),
      true,
    );
    designationsState.data = [
      { id: "d1", targetType: "community", targetId: null, targetKey: "devparana", designation: "responsible" },
    ];
    renderWithMui(<AppNavIsland currentPath="/admin/eventos" />);

    expect(screen.getByText("Monalisa Octocat")).toBeInTheDocument();
    expect(screen.getByText("@octocat")).toBeInTheDocument();
    expect(screen.getByAltText("Avatar de Monalisa Octocat")).toHaveAttribute(
      "src",
      "https://avatars.githubusercontent.com/octocat",
    );
    // papéis mapeados viram chips; o papel padrão "membro" não vira chip
    expect(screen.getByText("Admin")).toBeInTheDocument();
    expect(screen.getByText("Organizador")).toBeInTheDocument();
    expect(screen.queryByText("Membro")).not.toBeInTheDocument();
    expect(screen.getByText("responsible @ devparana")).toBeInTheDocument();

    const eventos = screen.getByRole("link", { name: /^eventos$/i });
    expect(eventos).toHaveAttribute("href", "/admin/eventos");
    expect(eventos).toHaveAttribute("aria-current", "page");
    // o hub /admin NÃO é ativado por prefixo quando um filho está ativo
    expect(
      screen.getByRole("link", { name: /^membros$/i }),
    ).not.toHaveAttribute("aria-current");

    // admin enxerga os itens restritos
    expect(screen.getByRole("link", { name: /e-mails/i })).toBeInTheDocument();
    expect(
      screen.getByRole("link", { name: /clube: sortcoins/i }),
    ).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Diretorias" })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Configurações" })).toBeInTheDocument();
  });

  it("ativa item por prefixo de rota (check-in)", () => {
    mockLoggedIn(makeUser({ roles: ["membro", "event_checker"] }));
    renderWithMui(<AppNavIsland currentPath="/admin/eventos-checkin" />);

    expect(
      screen.getByRole("link", { name: /check-in/i }),
    ).toHaveAttribute("aria-current", "page");
    // event_checker não enxerga os demais itens de Comunidades e eventos
    expect(
      screen.queryByRole("link", { name: /^eventos$/i }),
    ).not.toBeInTheDocument();
    expect(
      screen.queryByRole("link", { name: /eventos externos/i }),
    ).not.toBeInTheDocument();
  });

  it("staff host/checker sem role global vê Check-in pelo escopo do backend", async () => {
    mockLoggedIn(makeUser({ roles: ["membro"] }));
    checkinScopeState.payload = {
      managed: [
        {
          id: "evt-staff",
          title: "Encontro DevParaná",
          startAt: "2026-12-07T22:00:00.000Z",
          status: "scheduled",
          canUseList: true,
          canManageCertificates: false,
          canCheckin: true,
        },
      ],
      external: [],
    };
    renderWithMui(<AppNavIsland currentPath="/admin/eventos-checkin" />);

    const checkin = await screen.findByRole("link", { name: /check-in/i });
    expect(checkin).toHaveAttribute("href", "/admin/eventos-checkin");
    expect(checkin).toHaveAttribute("aria-current", "page");
    // staff de evento não cai no hub admin-only /admin nem vê ações de gestão
    expect(
      screen.queryByRole("link", { name: /^membros$/i }),
    ).not.toBeInTheDocument();
    expect(
      screen.queryByRole("link", { name: /^eventos$/i }),
    ).not.toBeInTheDocument();
    expect(
      screen.queryByRole("link", { name: /eventos externos/i }),
    ).not.toBeInTheDocument();
  });

  it("staff externo (owner/ativador com feature) sem role global vê Check-in", async () => {
    mockLoggedIn(makeUser({ roles: ["membro"] }));
    checkinScopeState.payload = {
      managed: [],
      external: [
        {
          eventKey: "meetup:devparana:abc",
          title: "Meetup Externo",
          features: ["checkin"],
          canUseList: true,
          canManageCertificates: true,
        },
      ],
    };
    renderWithMui(<AppNavIsland currentPath="/membro" />);

    expect(
      await screen.findByRole("link", { name: /check-in/i }),
    ).toHaveAttribute("href", "/admin/eventos-checkin");
  });

  it("staff finance puro (payload real com todas as flags false) não vê Check-in", async () => {
    mockLoggedIn(makeUser({ roles: ["membro"] }));
    checkinScopeState.payload = {
      managed: [
        {
          id: "evt-finance",
          title: "Encontro DevParaná",
          startAt: "2026-12-07T22:00:00.000Z",
          status: "scheduled",
          canUseList: false,
          canManageCertificates: false,
          canCheckin: false,
        },
      ],
      external: [],
    };
    renderWithMui(<AppNavIsland currentPath="/membro" />);

    // escopo chega, mas sem capacidade operacional não vira navegação
    await waitFor(() =>
      expect(authState.authFetch).toHaveBeenCalledWith("/events/checkin-scope"),
    );
    expect(
      screen.queryByRole("link", { name: /check-in/i }),
    ).not.toBeInTheDocument();
    expect(
      screen.queryByText("Comunidades e eventos"),
    ).not.toBeInTheDocument();
  });

  it("membro com escopo vazio não vê Check-in", () => {
    mockLoggedIn(makeUser({ roles: ["membro"] }));
    renderWithMui(<AppNavIsland currentPath="/membro" />);

    expect(
      screen.queryByRole("link", { name: /check-in/i }),
    ).not.toBeInTheDocument();
    expect(
      screen.queryByText("Comunidades e eventos"),
    ).not.toBeInTheDocument();
  });

  it("event_finance global não vê Check-in", () => {
    mockLoggedIn(makeUser({ roles: ["membro", "event_finance"] }));
    renderWithMui(<AppNavIsland currentPath="/membro" />);

    expect(
      screen.queryByRole("link", { name: /check-in/i }),
    ).not.toBeInTheDocument();
  });

  it("filtra itens da gestão por papel (finance-analyzer, não admin)", () => {
    mockLoggedIn(makeUser({ roles: ["membro", "finance-analyzer"] }));
    renderWithMui(<AppNavIsland currentPath="/admin/reembolsos" />);

    expect(screen.getByText("Apoio e financeiro")).toBeInTheDocument();
    expect(
      screen.getByRole("link", { name: /reembolsos/i }),
    ).toHaveAttribute("aria-current", "page");
    expect(
      screen.queryByRole("link", { name: /^membros$/i }),
    ).not.toBeInTheDocument();
    expect(
      screen.queryByRole("link", { name: /e-mails/i }),
    ).not.toBeInTheDocument();
    expect(screen.getByText("Pessoas e aprendizado")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Horas" })).toHaveAttribute(
      "href",
      "/admin/horas",
    );
    // sem itens de comunidades/eventos visíveis, o subgrupo some por completo
    expect(screen.queryByText("Comunidades e eventos")).not.toBeInTheDocument();
  });

  it("membro sem papéis especiais vê apenas o grupo Início", () => {
    mockLoggedIn(makeUser({ roles: ["membro"] }));
    renderWithMui(<AppNavIsland currentPath="/membro" />);

    expect(screen.queryByText("Pessoas e aprendizado")).not.toBeInTheDocument();
    expect(screen.queryByRole("link", { name: "Horas" })).not.toBeInTheDocument();
    expect(screen.getByRole("link", { name: /^painel e pendências$/i })).toHaveAttribute(
      "aria-current",
      "page",
    );
    expect(
      screen.getByRole("link", { name: /editar perfil/i }),
    ).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Minhas horas" })).toHaveAttribute(
      "href",
      "/membro/horas",
    );
  });

  it("ativa 'Editar perfil' em /membro/editar sem ativar o hub /membro", () => {
    mockLoggedIn(makeUser({ roles: ["membro"] }));
    renderWithMui(<AppNavIsland currentPath="/membro/editar" />);

    expect(
      screen.getByRole("link", { name: /editar perfil/i }),
    ).toHaveAttribute("aria-current", "page");
    expect(
      screen.getByRole("link", { name: /^painel e pendências$/i }),
    ).not.toHaveAttribute("aria-current");
  });

  it("shows Minha comunidade only with a responsible designation", async () => {
    designationsState.data = [
      {
        id: "designation-1",
        targetType: "community",
        targetId: "community-1",
        targetKey: null,
        designation: "responsible",
      },
    ];
    mockLoggedIn(makeUser());
    renderWithMui(<AppNavIsland currentPath="/membro" />);

    expect(
      await screen.findByRole("link", { name: "Minha comunidade" }),
    ).toHaveAttribute("href", "/admin/comunidades");
  });

  it("shows Diretorias to a director without exposing community or settings admin actions", () => {
    designationsState.data = [
      {
        id: "designation-1",
        targetType: "directorate",
        targetId: "directorate-1",
        targetKey: null,
        designation: "director",
      },
    ];
    mockLoggedIn(makeUser());
    renderWithMui(<AppNavIsland currentPath="/membro" />);

    expect(screen.getByRole("link", { name: "Diretorias" })).toHaveAttribute(
      "href",
      "/admin/diretorias",
    );
    expect(screen.getByRole("link", { name: "Entidades e parcerias" })).toHaveAttribute("href", "/admin/entidades");
    expect(screen.getByRole("link", { name: "Projetos de extensão" })).toHaveAttribute("href", "/admin/projetos");
    expect(screen.queryByText("Minha comunidade")).not.toBeInTheDocument();
    expect(screen.queryByText("Configurações")).not.toBeInTheDocument();
  });

  it("shows Assembleias in Governança e transparência to directors and admins only", () => {
    mockLoggedIn(makeUser({ roles: ["membro", "diretor"] }));
    const { unmount } = renderWithMui(
      <AppNavIsland currentPath="/admin/assembleias" />,
    );

    expect(screen.getByText("Governança e transparência")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Assembleias" })).toHaveAttribute(
      "href",
      "/admin/assembleias",
    );
    expect(screen.getByRole("link", { name: "Assembleias" })).toHaveAttribute(
      "aria-current",
      "page",
    );
    expect(screen.queryByRole("link", { name: "Configurações" })).not.toBeInTheDocument();

    unmount();
    mockLoggedIn(makeUser({ roles: ["membro"] }));
    renderWithMui(<AppNavIsland currentPath="/membro" />);
    expect(screen.queryByRole("link", { name: "Assembleias" })).not.toBeInTheDocument();
  });

  it("agrupa itens por sistema de valor e filtra a navegação por texto", () => {
    mockLoggedIn(makeUser({ roles: ["membro", "admin"] }), true);
    renderWithMui(<AppNavIsland currentPath="/admin" />);

    expect(screen.getByText("Apoio e financeiro")).toBeInTheDocument();
    expect(screen.getByText("Governança e transparência")).toBeInTheDocument();
    expect(screen.getByText("Sistema")).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText("Buscar no painel"), {
      target: { value: "fornec" },
    });

    expect(screen.getByRole("link", { name: "Fornecedores" })).toBeVisible();
    expect(screen.queryByRole("link", { name: "Reembolsos" })).not.toBeInTheDocument();
  });

  it("expõe expanded nos submenus e fecha um grupo sem remover os demais", async () => {
    mockLoggedIn(makeUser({ roles: ["membro", "admin"] }), true);
    renderWithMui(<AppNavIsland currentPath="/admin" />);

    const financeiro = screen.getByRole("button", { name: "Apoio e financeiro" });
    expect(financeiro).toHaveAttribute("aria-expanded", "true");
    await userEvent.click(financeiro);

    expect(financeiro).toHaveAttribute("aria-expanded", "false");
    await waitFor(() =>
      expect(screen.queryByRole("link", { name: "Fornecedores" })).not.toBeInTheDocument(),
    );
    expect(screen.getByText("Governança e transparência")).toBeVisible();
  });

  it("shows Universitário to program managers and IES ambassadors", () => {
    designationsState.data = [
      { id: "manager-1", targetType: "program", targetId: null, targetKey: "universitario", designation: "manager" },
      { id: "ambassador-1", targetType: "ies", targetId: "ies-1", targetKey: null, designation: "ambassador" },
    ];
    mockLoggedIn(makeUser());
    renderWithMui(<AppNavIsland currentPath="/admin/universitario" />);

    expect(screen.getByRole("link", { name: "Universitário" })).toHaveAttribute("href", "/admin/universitario");
    expect(screen.getByRole("link", { name: "Universitário" })).toHaveAttribute("aria-current", "page");
  });

  it("shows Minha mentoria only with an active program mentor designation", () => {
    designationsState.data = [
      { id: "mentor-1", targetType: "program", targetId: null, targetKey: "mentoria", designation: "mentor" },
    ];
    mockLoggedIn(makeUser());
    const { unmount } = renderWithMui(<AppNavIsland currentPath="/membro/mentoria" />);

    expect(screen.getByRole("link", { name: "Minha mentoria" })).toHaveAttribute("href", "/membro/mentoria");
    expect(screen.getByRole("link", { name: "Minha mentoria" })).toHaveAttribute("aria-current", "page");

    unmount();
    designationsState.data = [];
    renderWithMui(<AppNavIsland currentPath="/membro" />);
    expect(screen.queryByRole("link", { name: "Minha mentoria" })).not.toBeInTheDocument();
  });

  it("organiza a visão admin completa em seis grupos por domínio", () => {
    mockLoggedIn(makeUser({ roles: ["membro", "admin"] }), true);
    renderWithMui(<AppNavIsland currentPath="/admin" />);

    for (const group of [
      "Início",
      "Comunidades e eventos",
      "Pessoas e aprendizado",
      "Apoio e financeiro",
      "Governança e transparência",
      "Sistema",
    ]) {
      expect(screen.getByText(group)).toBeInTheDocument();
    }

    expect(screen.getByRole("link", { name: "Painel e pendências" })).toHaveAttribute("href", "/membro");
    expect(screen.getByRole("link", { name: "Eventos" })).toHaveAttribute("href", "/admin/eventos");
    expect(screen.queryByRole("link", { name: "C4P" })).not.toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Gestão de mentoria" })).toHaveAttribute("href", "/admin/mentoria");
    expect(screen.getByRole("link", { name: "Universitário" })).toHaveAttribute("href", "/admin/universitario");
    expect(screen.getByRole("link", { name: "Livro-razão" })).toHaveAttribute("href", "/admin/lancamento");
    expect(screen.getByRole("link", { name: "Clube: SortCoins" })).toHaveAttribute("href", "/admin/carteiras");
    expect(screen.getByRole("link", { name: "Ver como o público vê" })).toHaveAttribute("href", "/transparencia");
    expect(screen.getByRole("link", { name: "E-mails e campanhas" })).toHaveAttribute("href", "/admin/emails");
    expect(screen.queryByText("VirtualCoins")).not.toBeInTheDocument();
  });

  it("dispara o logout do useAuth ao clicar em Sair (startLogout no fluxo real)", async () => {
    mockLoggedIn(makeUser({ roles: ["membro", "admin"] }), true);
    renderWithMui(<AppNavIsland currentPath="/admin" />);

    await userEvent.click(screen.getByRole("button", { name: /sair/i }));
    expect(authState.logout).toHaveBeenCalledTimes(1);
  });
});
