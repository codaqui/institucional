import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { renderWithMui } from "../../../../test/render-mui";
import { jsonResponse } from "../../../../test/http-mock";
import type { MyDesignation } from "../../../../lib/use-designations";
import ActivityLinkDialog from "./ActivityLinkDialog";
import UniversitiesAdminApp from "./UniversitiesAdminApp";

const mocks = vi.hoisted(() => ({
  authFetch: vi.fn(),
  isAdmin: false,
  designations: [] as MyDesignation[],
}));

vi.mock("../../../../lib/use-auth", () => ({
  useAuth: () => ({
    ready: true,
    isLoggedIn: true,
    isAdmin: mocks.isAdmin,
    user: { sub: "member-1", roles: ["membro"] },
    authFetch: mocks.authFetch,
  }),
}));

vi.mock("../../../../lib/use-designations", () => ({
  useMyDesignations: () => ({ data: mocks.designations, loading: false, error: "" }),
}));

const city = { id: "city-1", name: "Maringá", uf: "PR", isActive: true };
const inactiveCity = { id: "city-inactive", name: "Cidade Histórica", uf: "PR", isActive: false };
const institution = {
  id: "ies-1",
  slug: "ies-exemplo",
  name: "IES Exemplo",
  website: null,
  contactEmail: "contato@ies.example.test",
  cityId: city.id,
  isActive: true,
  city: { id: city.id, name: city.name, uf: city.uf },
  ambassador: null,
};
const inactiveInstitution = {
  id: "ies-inactive",
  slug: "ies-historica",
  name: "IES Histórica",
  website: null,
  contactEmail: "historica@ies.example.test",
  cityId: inactiveCity.id,
  isActive: false,
  city: { id: inactiveCity.id, name: inactiveCity.name, uf: inactiveCity.uf },
  ambassador: null,
};
const application = {
  id: "pending-1",
  targetId: institution.id,
  status: "pending",
  applicationNotes: "Quero apoiar o programa.",
  member: { id: "member-2", name: "Ana", githubHandle: "ana", avatarUrl: "" },
};
const managePayload = {
  generatedAt: "2026-11-09T12:00:00.000Z",
  cities: [city, inactiveCity],
  institutions: [institution, inactiveInstitution],
  events: [],
};
const communityOption = {
  id: "11111111-1111-4111-8111-111111111111",
  slug: "devparana",
  name: "Dev Paraná",
  level: "parceira",
};
const internalEventOption = {
  id: "22222222-2222-4222-8222-222222222222",
  slug: "encontro-interno-ies",
  title: "Encontro Interno na IES",
  startAt: "2026-11-15T20:00:00.000Z",
  status: "published",
  location: "Auditório IES",
  institutionId: institution.id,
};
const activityOptionsPayload = {
  communities: [communityOption],
  internalEvents: [internalEventOption],
};
const activityLinkItem = {
  id: "33333333-3333-4333-8333-333333333333",
  institutionId: institution.id,
  communityId: communityOption.id,
  sourceKey: "internal:codaqui",
  eventId: internalEventOption.id,
  relationType: "host" as const,
  createdAt: "2026-11-10T12:00:00.000Z",
  institution: { id: institution.id, slug: institution.slug, name: institution.name },
  community: communityOption,
  internalEvent: internalEventOption,
};
const externalEventsManifest = {
  generatedAt: "2026-11-10T12:00:00.000Z",
  sources: [
    {
      source: "meetup",
      sourceId: "devparana",
      type: "meetup",
      label: "Dev Paraná no Meetup",
      emoji: "📍",
      description: "Eventos Meetup",
      sourceKey: "meetup:devparana",
      indexPath: "/events/meetup/devparana/index.json",
      itemCount: 1,
    },
  ],
  events: [
    {
      id: "226163759",
      title: "DevParaná MeetUP #1",
      summary: "Meetup externo",
      startAt: "2026-11-20T18:00:00.000Z",
      timezone: "America/Sao_Paulo",
      platform: "Meetup",
      host: "Dev Paraná",
      location: "Maringá",
      href: "https://www.meetup.com/developerparana/events/226163759/",
      tags: ["meetup"],
      ctaLabel: "Ver no Meetup",
      status: "scheduled",
      source: "meetup",
      sourceId: "devparana",
      sourceKey: "meetup:devparana",
      itemPath: "/events/meetup/devparana/226163759.json",
    },
  ],
};

function mockApi(
  applications = [application],
  activityLinksResponse: { data: unknown[]; total: number; page: number; totalPages: number; limit: number } = {
    data: [activityLinkItem],
    total: 1,
    page: 1,
    totalPages: 1,
    limit: 50,
  },
) {
  mocks.authFetch.mockImplementation(async (path: string, init?: RequestInit) => {
    if (path === "/universities/manage") return jsonResponse(managePayload);
    if (path === "/universities/ambassador-applications") return jsonResponse(applications);
    if (path === "/universities/ambassador-applications/my") return jsonResponse([]);
    if (path === "/universities/activity-options") return jsonResponse(activityOptionsPayload);
    if (path.startsWith("/universities/activity-links") && (!init?.method || init.method === "GET")) {
      return jsonResponse(activityLinksResponse);
    }
    if (init?.method === "POST" || init?.method === "PATCH") return jsonResponse({}, { status: 200 });
    if (init?.method === "DELETE") return new Response(null, { status: 204 });
    return jsonResponse({ message: "Rota não encontrada" }, { status: 404 });
  });
}

function asManager(isAdmin = false) {
  mocks.isAdmin = isAdmin;
  mocks.designations = [{ id: "manager-1", targetType: "program", targetId: null, targetKey: "universitario", designation: "manager" }];
}

describe("UniversitiesAdminApp", () => {
  beforeEach(() => {
    mocks.authFetch.mockReset();
    mocks.isAdmin = false;
    mocks.designations = [];
    vi.stubGlobal("fetch", vi.fn(async (input: RequestInfo | URL) => {
      if (String(input) === "/events/index.json") {
        return jsonResponse(externalEventsManifest);
      }
      return jsonResponse({ message: "Not found" }, { status: 404 });
    }));
    mockApi();
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("allows an admin to confirm an application and removes it from the pending queue", async () => {
    asManager(true);
    const user = userEvent.setup();
    renderWithMui(<UniversitiesAdminApp />);

    await user.click(await screen.findByRole("button", { name: "Confirmar posse de Ana" }));

    expect(mocks.authFetch).toHaveBeenCalledWith(
      "/universities/ambassador-applications/pending-1/confirm",
      expect.objectContaining({ method: "POST", body: JSON.stringify({}) }),
    );
    await waitFor(() => expect(screen.queryByRole("button", { name: "Confirmar posse de Ana" })).not.toBeInTheDocument());
  });

  it("rejects an application only after modal confirmation: cancel skips the API, confirm posts once", async () => {
    asManager();
    const user = userEvent.setup();
    renderWithMui(<UniversitiesAdminApp />);

    await user.click(
      await screen.findByRole("button", { name: "Rejeitar candidatura de Ana" }),
    );
    const dialog = await screen.findByRole("dialog");
    expect(dialog).toHaveTextContent("Rejeitar candidatura de Ana?");

    await user.click(within(dialog).getByRole("button", { name: "Cancelar" }));
    await waitFor(() =>
      expect(screen.queryByRole("dialog")).not.toBeInTheDocument(),
    );
    expect(mocks.authFetch).not.toHaveBeenCalledWith(
      "/universities/ambassador-applications/pending-1/reject",
      expect.objectContaining({ method: "POST" }),
    );

    await user.click(
      screen.getByRole("button", { name: "Rejeitar candidatura de Ana" }),
    );
    await user.click(
      await screen.findByRole("button", { name: "Rejeitar candidatura" }),
    );

    await waitFor(() =>
      expect(mocks.authFetch).toHaveBeenCalledWith(
        "/universities/ambassador-applications/pending-1/reject",
        expect.objectContaining({ method: "POST", body: JSON.stringify({}) }),
      ),
    );
    const rejectCalls = mocks.authFetch.mock.calls.filter(
      ([url, init]) =>
        url === "/universities/ambassador-applications/pending-1/reject" &&
        init?.method === "POST",
    );
    expect(rejectCalls).toHaveLength(1);
    expect(await screen.findByText("Candidatura rejeitada.")).toBeInTheDocument();
  });

  it("lets a manager reject but not confirm an application", async () => {
    asManager();
    renderWithMui(<UniversitiesAdminApp />);

    expect(await screen.findByRole("button", { name: "Rejeitar candidatura de Ana" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Confirmar posse de Ana" })).not.toBeInTheDocument();
    expect(screen.getByText("Quero apoiar o programa.")).toBeInTheDocument();
  });

  it("shows only the ambassador shortcut and own applications without calling manager APIs", async () => {
    mocks.designations = [{ id: "ambassador-1", targetType: "ies", targetId: institution.id, targetKey: null, designation: "ambassador" }];
    mocks.authFetch.mockResolvedValue(jsonResponse([{ ...application, id: "active-1", status: "active", applicationNotes: null }]));
    renderWithMui(<UniversitiesAdminApp />);

    expect(await screen.findByRole("link", { name: "Criar evento na minha IES" })).toHaveAttribute("href", "/admin/eventos?institutionId=ies-1");
    expect(mocks.authFetch).toHaveBeenCalledWith("/universities/ambassador-applications/my");
    expect(mocks.authFetch).not.toHaveBeenCalledWith("/universities/manage");
    expect(screen.queryByText("Quero apoiar o programa.")).not.toBeInTheDocument();
  });

  it("shows manager API errors", async () => {
    asManager();
    mocks.authFetch.mockResolvedValue(jsonResponse({ message: "Falha ao carregar programa." }, { status: 500 }));
    renderWithMui(<UniversitiesAdminApp />);

    expect(await screen.findByRole("alert")).toHaveTextContent("Erro ao carregar dados (HTTP 500).");
  });

  it("paginates pending applications with shared controls", async () => {
    asManager();
    const applications = Array.from({ length: 51 }, (_, index) => ({
      ...application,
      id: `pending-${index + 1}`,
      member: { ...application.member, name: `Candidato ${index + 1}` },
    }));
    mockApi(applications);
    const user = userEvent.setup();
    renderWithMui(<UniversitiesAdminApp />);

    expect(await screen.findByText("Candidato 1")).toBeInTheDocument();
    expect(screen.queryByText("Candidato 51")).not.toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Próxima página" }));

    expect(await screen.findByText("Candidato 51")).toBeInTheDocument();
    expect(screen.queryByText("Candidato 1")).not.toBeInTheDocument();
  });

  it("creates a city from the manager form", async () => {
    asManager();
    const user = userEvent.setup();
    renderWithMui(<UniversitiesAdminApp />);
    await screen.findByText("IES Exemplo");

    await user.click(screen.getByRole("button", { name: "Nova cidade" }));
    await user.type(screen.getByLabelText("Nome da cidade"), "Curitiba");
    await user.type(screen.getByLabelText("UF"), "pr");
    await user.click(screen.getByRole("button", { name: "Salvar cidade" }));

    await waitFor(() => expect(mocks.authFetch).toHaveBeenCalledWith(
      "/universities/cities",
      expect.objectContaining({ method: "POST", body: JSON.stringify({ name: "Curitiba", uf: "PR", isActive: true }) }),
    ));
  });

  it("shows an inactive city and reactivates it with its real state", async () => {
    asManager();
    const user = userEvent.setup();
    renderWithMui(<UniversitiesAdminApp />);

    await user.click(await screen.findByRole("button", { name: "Reativar cidade Cidade Histórica" }));
    const activeCheckbox = screen.getByRole("checkbox", { name: "Cidade ativa" });
    expect(activeCheckbox).not.toBeChecked();
    await user.click(activeCheckbox);
    await user.click(screen.getByRole("button", { name: "Salvar cidade" }));

    await waitFor(() => expect(mocks.authFetch).toHaveBeenCalledWith(
      "/universities/cities/city-inactive",
      expect.objectContaining({
        method: "PATCH",
        body: JSON.stringify({ name: inactiveCity.name, uf: inactiveCity.uf, isActive: true }),
      }),
    ));
  });

  it("loads real IES editing fields and reactivates it without changing its historical city", async () => {
    asManager();
    const user = userEvent.setup();
    renderWithMui(<UniversitiesAdminApp />);

    await user.click(await screen.findByRole("button", { name: "Reativar IES IES Histórica" }));
    expect(screen.getByLabelText("E-mail de contato (opcional)")).toHaveValue(inactiveInstitution.contactEmail);
    expect(screen.getByRole("combobox", { name: "Cidade" })).toHaveTextContent("Cidade Histórica/PR");
    const activeCheckbox = screen.getByRole("checkbox", { name: "IES ativa" });
    expect(activeCheckbox).not.toBeChecked();
    await user.click(activeCheckbox);
    await user.click(screen.getByRole("button", { name: "Salvar IES" }));

    await waitFor(() => expect(mocks.authFetch).toHaveBeenCalledWith(
      "/universities/institutions/ies-inactive",
      expect.objectContaining({
        method: "PATCH",
        body: JSON.stringify({
          name: inactiveInstitution.name,
          slug: inactiveInstitution.slug,
          website: undefined,
          contactEmail: inactiveInstitution.contactEmail,
          cityId: inactiveCity.id,
          isActive: true,
        }),
      }),
    ));
  });

  it("offers only active cities when creating an IES", async () => {
    asManager();
    const user = userEvent.setup();
    renderWithMui(<UniversitiesAdminApp />);
    await screen.findByText("IES Exemplo");

    await user.click(screen.getByRole("button", { name: "Nova IES" }));
    await user.click(screen.getByRole("combobox", { name: "Cidade" }));

    expect(screen.getByRole("option", { name: "Maringá/PR" })).toBeInTheDocument();
    expect(screen.queryByRole("option", { name: "Cidade Histórica/PR" })).not.toBeInTheDocument();
  });

  it("lists activity links with server-side pagination and institution/community filters", async () => {
    asManager();
    mocks.authFetch.mockImplementation(async (path: string) => {
      if (path === "/universities/manage") return jsonResponse(managePayload);
      if (path === "/universities/ambassador-applications") return jsonResponse([]);
      if (path === "/universities/ambassador-applications/my") return jsonResponse([]);
      if (path === "/universities/activity-options") return jsonResponse(activityOptionsPayload);
      if (path.startsWith("/universities/activity-links")) {
        const url = new URL(path, "https://api.test");
        const currentPage = Number(url.searchParams.get("page") ?? "1");
        return jsonResponse({
          data: [
            {
              ...activityLinkItem,
              id: `link-page-${currentPage}`,
              internalEvent: {
                ...internalEventOption,
                title: currentPage === 1 ? "Atividade Página 1" : "Atividade Página 2",
              },
            },
          ],
          total: 51,
          page: currentPage,
          totalPages: 2,
          limit: 50,
        });
      }
      return jsonResponse({ message: "Rota não encontrada" }, { status: 404 });
    });

    const user = userEvent.setup();
    renderWithMui(<UniversitiesAdminApp />);

    const section = await screen.findByRole("region", { name: "Atividades vinculadas" });
    expect(await within(section).findByText("Atividade Página 1")).toBeInTheDocument();

    await user.click(within(section).getByRole("button", { name: "Próxima página" }));
    expect(await within(section).findByText("Atividade Página 2")).toBeInTheDocument();
    expect(mocks.authFetch).toHaveBeenCalledWith(expect.stringContaining("page=2"));

    await user.click(within(section).getByRole("combobox", { name: "Filtrar por IES" }));
    await user.click(await screen.findByRole("option", { name: "IES Exemplo" }));
    await waitFor(() => {
      const calledWithInstitution = mocks.authFetch.mock.calls.some(([url]) =>
        typeof url === "string" &&
        url.startsWith("/universities/activity-links?") &&
        url.includes(`institutionId=${institution.id}`) &&
        url.includes("page=1"),
      );
      expect(calledWithInstitution).toBe(true);
    });

    await user.click(within(section).getByRole("combobox", { name: "Filtrar por comunidade" }));
    await user.click(await screen.findByRole("option", { name: "Dev Paraná" }));
    await waitFor(() => {
      const calledWithCommunity = mocks.authFetch.mock.calls.some(([url]) =>
        typeof url === "string" &&
        url.startsWith("/universities/activity-links?") &&
        url.includes(`communityId=${communityOption.id}`) &&
        url.includes("page=1"),
      );
      expect(calledWithCommunity).toBe(true);
    });
  });

  it("opens Vincular atividade loading activity-options and events manifest without GET /events or communities/public, and posts a new link", async () => {
    asManager();
    const user = userEvent.setup();
    renderWithMui(<UniversitiesAdminApp />);

    await screen.findByRole("region", { name: "Atividades vinculadas" });
    await user.click(screen.getByRole("button", { name: "Vincular atividade" }));

    const dialog = await screen.findByRole("dialog", { name: "Vincular atividade" });
    await waitFor(() => {
      expect(globalThis.fetch).toHaveBeenCalledWith("/events/index.json");
    });
    expect(mocks.authFetch).toHaveBeenCalledWith("/universities/activity-options");
    expect(mocks.authFetch).not.toHaveBeenCalledWith("/events");
    expect(mocks.authFetch).not.toHaveBeenCalledWith("/communities/public");

    await user.click(within(dialog).getByRole("combobox", { name: "Instituição" }));
    await user.click(await screen.findByRole("option", { name: "IES Exemplo — Maringá/PR" }));

    await user.click(within(dialog).getByRole("combobox", { name: "Comunidade realizadora" }));
    await user.click(await screen.findByRole("option", { name: "Dev Paraná (Parceira)" }));

    await user.type(within(dialog).getByLabelText("Buscar evento"), "MeetUP");
    await user.click(within(dialog).getByRole("combobox", { name: "Atividade" }));
    await user.click(await screen.findByRole("option", { name: /DevParaná MeetUP #1/i }));

    await user.click(within(dialog).getByRole("combobox", { name: "Relação" }));
    await user.click(await screen.findByRole("option", { name: "Anfitriã" }));

    await user.click(within(dialog).getByRole("button", { name: "Salvar vínculo" }));

    await waitFor(() => {
      expect(mocks.authFetch).toHaveBeenCalledWith(
        "/universities/activity-links",
        expect.objectContaining({
          method: "POST",
          body: JSON.stringify({
            institutionId: institution.id,
            communityId: communityOption.id,
            sourceKey: "meetup:devparana",
            eventId: "226163759",
            relationType: "host",
          }),
        }),
      );
    });
    await waitFor(() => {
      expect(screen.queryByRole("dialog", { name: "Vincular atividade" })).not.toBeInTheDocument();
    });
  });

  it("shows 409 conflict inside the dialog while preserving manual form values", async () => {
    asManager();
    mocks.authFetch.mockImplementation(async (path: string, init?: RequestInit) => {
      if (path === "/universities/manage") return jsonResponse(managePayload);
      if (path === "/universities/ambassador-applications") return jsonResponse([]);
      if (path === "/universities/ambassador-applications/my") return jsonResponse([]);
      if (path === "/universities/activity-options") return jsonResponse(activityOptionsPayload);
      if (path.startsWith("/universities/activity-links") && init?.method === "POST") {
        return jsonResponse({ message: "Este vínculo de atividade já está cadastrado." }, { status: 409 });
      }
      if (path.startsWith("/universities/activity-links")) {
        return jsonResponse({ data: [], total: 0, page: 1, totalPages: 0, limit: 50 });
      }
      return jsonResponse({ message: "Rota não encontrada" }, { status: 404 });
    });

    const user = userEvent.setup();
    renderWithMui(<UniversitiesAdminApp />);

    await screen.findByRole("region", { name: "Atividades vinculadas" });
    await user.click(screen.getByRole("button", { name: "Vincular atividade" }));

    const dialog = await screen.findByRole("dialog", { name: "Vincular atividade" });
    await user.click(within(dialog).getByRole("combobox", { name: "Comunidade realizadora" }));
    await user.click(await screen.findByRole("option", { name: "Dev Paraná (Parceira)" }));

    await user.click(within(dialog).getByRole("checkbox", { name: /Informar sourceKey e eventId manualmente/i }));
    await user.type(within(dialog).getByLabelText("Fonte (sourceKey)"), "sympla:elasnocodigo");
    await user.type(within(dialog).getByLabelText("ID do evento (eventId)"), "999888");
    await user.click(within(dialog).getByRole("combobox", { name: "Relação" }));
    await user.click(await screen.findByRole("option", { name: "Patrocínio" }));

    await user.click(within(dialog).getByRole("button", { name: "Salvar vínculo" }));

    expect(await within(dialog).findByRole("alert")).toHaveTextContent(
      "Este vínculo de atividade já está cadastrado.",
    );
    expect(within(dialog).getByLabelText("Fonte (sourceKey)")).toHaveValue("sympla:elasnocodigo");
    expect(within(dialog).getByLabelText("ID do evento (eventId)")).toHaveValue("999888");
    expect(within(dialog).getByRole("combobox", { name: "Comunidade realizadora" })).toHaveTextContent("Dev Paraná (Parceira)");
    expect(within(dialog).getByRole("combobox", { name: "Relação" })).toHaveTextContent("Patrocínio");
  });

  it("unlinks an activity only after ModalConfirm confirmation", async () => {
    asManager();
    const user = userEvent.setup();
    renderWithMui(<UniversitiesAdminApp />);

    const section = await screen.findByRole("region", { name: "Atividades vinculadas" });
    await user.click(
      await within(section).findByRole("button", { name: "Desvincular atividade Encontro Interno na IES" }),
    );

    const dialog = await screen.findByRole("dialog");
    expect(dialog).toHaveTextContent("Encontro Interno na IES");

    await user.click(within(dialog).getByRole("button", { name: "Cancelar" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    expect(mocks.authFetch).not.toHaveBeenCalledWith(
      `/universities/activity-links/${activityLinkItem.id}`,
      expect.objectContaining({ method: "DELETE" }),
    );

    await user.click(
      within(section).getByRole("button", { name: "Desvincular atividade Encontro Interno na IES" }),
    );
    await user.click(await screen.findByRole("button", { name: "Desvincular atividade" }));

    await waitFor(() => {
      expect(mocks.authFetch).toHaveBeenCalledWith(
        `/universities/activity-links/${activityLinkItem.id}`,
        expect.objectContaining({ method: "DELETE" }),
      );
    });
    expect(await screen.findByText("Vínculo removido.")).toBeInTheDocument();
  });

  it("hides Atividades vinculadas from a common member without calling activity APIs", async () => {
    mocks.designations = [];
    mocks.isAdmin = false;
    mocks.authFetch.mockResolvedValue(jsonResponse([]));
    renderWithMui(<UniversitiesAdminApp />);

    await waitFor(() => {
      expect(mocks.authFetch).toHaveBeenCalledWith("/universities/ambassador-applications/my");
    });
    expect(screen.queryByRole("region", { name: "Atividades vinculadas" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Vincular atividade" })).not.toBeInTheDocument();
    expect(mocks.authFetch).not.toHaveBeenCalledWith(expect.stringContaining("/universities/activity-links"));
    expect(mocks.authFetch).not.toHaveBeenCalledWith("/universities/activity-options");
  });

  it("clears selected sourceKey/eventId when search filters out the selected option", async () => {
    asManager();
    const user = userEvent.setup();
    renderWithMui(<UniversitiesAdminApp />);

    await screen.findByRole("region", { name: "Atividades vinculadas" });
    await user.click(screen.getByRole("button", { name: "Vincular atividade" }));

    const dialog = await screen.findByRole("dialog", { name: "Vincular atividade" });
    await user.click(within(dialog).getByRole("combobox", { name: "Comunidade realizadora" }));
    await user.click(await screen.findByRole("option", { name: "Dev Paraná (Parceira)" }));

    await user.click(within(dialog).getByRole("combobox", { name: "Atividade" }));
    await user.click(await screen.findByRole("option", { name: /DevParaná MeetUP #1/i }));

    await user.type(within(dialog).getByLabelText("Buscar evento"), "termo-sem-resultado");
    await user.click(within(dialog).getByRole("button", { name: "Salvar vínculo" }));

    expect(await within(dialog).findByRole("alert")).toHaveTextContent(
      "Selecione uma atividade ou informe sourceKey e eventId manualmente.",
    );
    const postCalls = mocks.authFetch.mock.calls.filter(
      ([url, init]) => url === "/universities/activity-links" && init?.method === "POST",
    );
    expect(postCalls).toHaveLength(0);
  });

  it("clears sourceKey/eventId when toggling manual mode in either direction", async () => {
    asManager();
    const user = userEvent.setup();
    renderWithMui(<UniversitiesAdminApp />);

    await screen.findByRole("region", { name: "Atividades vinculadas" });
    await user.click(screen.getByRole("button", { name: "Vincular atividade" }));

    const dialog = await screen.findByRole("dialog", { name: "Vincular atividade" });
    await user.click(within(dialog).getByRole("combobox", { name: "Comunidade realizadora" }));
    await user.click(await screen.findByRole("option", { name: "Dev Paraná (Parceira)" }));

    await user.click(within(dialog).getByRole("combobox", { name: "Atividade" }));
    await user.click(await screen.findByRole("option", { name: /DevParaná MeetUP #1/i }));

    const manualCheckbox = within(dialog).getByRole("checkbox", {
      name: /Informar sourceKey e eventId manualmente/i,
    });
    await user.click(manualCheckbox);
    expect(within(dialog).getByLabelText("Fonte (sourceKey)")).toHaveValue("");
    expect(within(dialog).getByLabelText("ID do evento (eventId)")).toHaveValue("");

    await user.type(within(dialog).getByLabelText("Fonte (sourceKey)"), "meetup:devparana");
    await user.type(within(dialog).getByLabelText("ID do evento (eventId)"), "226163759");

    await user.click(manualCheckbox);
    await user.click(within(dialog).getByRole("button", { name: "Salvar vínculo" }));

    expect(await within(dialog).findByRole("alert")).toHaveTextContent(
      "Selecione uma atividade ou informe sourceKey e eventId manualmente.",
    );
    const postCalls = mocks.authFetch.mock.calls.filter(
      ([url, init]) => url === "/universities/activity-links" && init?.method === "POST",
    );
    expect(postCalls).toHaveLength(0);
  });

  it("does not wipe typed fields or re-fetch activity-options when institutions prop updates while open", async () => {
    const authFetch = vi.fn(async (path: string) => {
      if (path === "/universities/activity-options") {
        return jsonResponse({
          communities: [
            communityOption,
            { id: "44444444-4444-4444-8444-444444444444", slug: "codaqui", name: "Codaqui", level: "integrada" },
          ],
          internalEvents: [internalEventOption],
        });
      }
      return jsonResponse({}, { status: 200 });
    });
    const onClose = vi.fn();
    const onSaved = vi.fn();
    const user = userEvent.setup();

    const { rerender } = renderWithMui(
      <ActivityLinkDialog
        open
        institutions={[institution]}
        authFetch={authFetch}
        onClose={onClose}
        onSaved={onSaved}
      />,
    );

    const dialog = await screen.findByRole("dialog", { name: "Vincular atividade" });
    await waitFor(() => {
      expect(authFetch).toHaveBeenCalledWith("/universities/activity-options");
    });

    await user.click(within(dialog).getByRole("combobox", { name: "Comunidade realizadora" }));
    await user.click(await screen.findByRole("option", { name: "Codaqui (Integrada)" }));
    await user.click(within(dialog).getByRole("checkbox", { name: /Informar sourceKey e eventId manualmente/i }));
    await user.type(within(dialog).getByLabelText("Fonte (sourceKey)"), "sympla:teste");
    await user.type(within(dialog).getByLabelText("ID do evento (eventId)"), "123456");

    rerender(
      <ActivityLinkDialog
        open
        institutions={[
          { ...institution },
          {
            id: "ies-2",
            name: "Nova IES",
            isActive: true,
            city: { name: "Londrina", uf: "PR" },
          },
        ]}
        authFetch={authFetch}
        onClose={onClose}
        onSaved={onSaved}
      />,
    );

    expect(authFetch.mock.calls.filter(([url]) => url === "/universities/activity-options")).toHaveLength(1);
    expect(within(dialog).getByRole("combobox", { name: "Comunidade realizadora" })).toHaveTextContent("Codaqui (Integrada)");
    expect(within(dialog).getByLabelText("Fonte (sourceKey)")).toHaveValue("sympla:teste");
    expect(within(dialog).getByLabelText("ID do evento (eventId)")).toHaveValue("123456");
  });
});
