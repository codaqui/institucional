import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { renderWithMui } from "../../../../test/render-mui";
import { jsonResponse, useFetchMock } from "../../../../test/http-mock";
import CommunitiesAdminApp from "./CommunitiesAdminApp";

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((res) => {
    resolve = res;
  });
  return { promise, resolve };
}

const mocks = vi.hoisted(() => ({
  authFetch: vi.fn(),
  refreshDesignations: vi.fn(),
  refreshUser: vi.fn(),
  isAdmin: true,
  designations: [] as Array<Record<string, unknown>>,
}));

vi.mock("../../../../lib/use-auth", () => ({
  useAuth: () => ({
    ready: true,
    isLoggedIn: true,
    isAdmin: mocks.isAdmin,
    user: {
      sub: "admin-1",
      githubId: "gh-1",
      handle: "admin",
      name: "Admin",
      avatarUrl: "",
      roles: ["admin"],
    },
    authFetch: mocks.authFetch,
    refreshUser: mocks.refreshUser,
  }),
}));

vi.mock("../../../../lib/use-designations", async (importOriginal) => {
  const actual =
    await importOriginal<typeof import("../../../../lib/use-designations")>();
  return {
    ...actual,
    useMyDesignations: () => ({
      data: mocks.designations,
      loading: false,
      error: "",
      refresh: mocks.refreshDesignations,
    }),
  };
});

const community = {
  id: "a9e2ac1f-0a70-4f1f-a4aa-c9756b2f7901",
  slug: "devparana",
  name: "DevParaná",
  description: "Comunidade de pessoas desenvolvedoras.",
  emoji: "👥",
  logoUrl: "/img/devparana.svg",
  location: "Maringá, PR",
  founded: 2015,
  links: [],
  socialProfiles: [],
  tags: [],
  level: "parceira",
  status: "active",
  sealStatus: "none",
  sealGrantedAt: null,
  sealGrantedById: null,
  sealValidUntil: null,
  sealNotes: null,
  siteEnabled: true,
  siteDomain: "devparana.org",
  createdAt: "2026-10-30T12:00:00.000Z",
  updatedAt: "2026-10-30T12:00:00.000Z",
};

function manageResponse(overrides: Record<string, unknown> = {}, communityOverrides: Record<string, unknown> = {}) {
  return jsonResponse({
    data: [{ ...community, ...communityOverrides }],
    total: 1,
    page: 1,
    totalPages: 1,
    limit: 50,
    ...overrides,
  });
}

function lastCall(path: string, method = "GET") {
  return mocks.authFetch.mock.calls.findLast(
    ([url, init]) => url === path && (init?.method ?? "GET") === method,
  );
}

type TestUser = ReturnType<typeof userEvent.setup>;

/** Membro devolvido pela busca do diálogo de responsável (dados fictícios). */
const newMember = {
  id: "f5f7a67c-b0b1-487f-b45d-f189e1dc65cf",
  name: "Nova Responsável",
  githubHandle: "nova",
  avatarUrl: null,
};
const NEW_MEMBER_LABEL = "Nova Responsável (@nova)";

const isMemberSearch = (path: string) => path.startsWith("/mentorship/member-options");

/** Busca "nova" no campo do diálogo e escolhe o membro na lista. */
async function pickNewMember(user: TestUser) {
  await user.type(screen.getByLabelText(/Novo responsável/), "nova");
  await user.click(await screen.findByRole("option", { name: NEW_MEMBER_LABEL }));
}

async function openResponsibleDialog(user: TestUser) {
  await user.click(await screen.findByRole("button", { name: "Mais ações" }));
  await user.click(await screen.findByRole("menuitem", { name: "Responsável" }));
}

const grantCalls = () =>
  mocks.authFetch.mock.calls.filter(
    ([url, init]) => url === "/designations" && init?.method === "POST",
  );

/** Aviso exibido após mutações que dependem da sincronização do snapshot. */
async function expectSnapshotSyncNotice() {
  expect(
    await screen.findByText(/próxima sincronização do snapshot público/i),
  ).toBeInTheDocument();
}

/** Renderiza o app, executa a ação e confere o aviso de sincronização. */
async function expectSnapshotSyncAfter(
  action: (user: TestUser) => Promise<void>,
) {
  const user = userEvent.setup();
  renderWithMui(<CommunitiesAdminApp />);
  await action(user);
  await expectSnapshotSyncNotice();
}

/** Fluxo de atribuição quando a comunidade não tem responsável ativo. */
async function assignResponsible(user: TestUser) {
  await openResponsibleDialog(user);
  expect(await screen.findByText(/Nenhum responsável ativo/i)).toBeInTheDocument();
  await pickNewMember(user);
  await user.click(screen.getByRole("button", { name: "Atribuir responsável" }));
  await user.click(await screen.findByRole("button", { name: "Confirmar atribuição" }));
}

/** Vínculo ativo de responsável usado nos cenários de substituição. */
function currentResponsible() {
  return {
    id: "d-current",
    memberId: "m-old",
    memberHandle: "old",
    memberName: "Old Responsible",
    targetType: "community",
    targetId: community.id,
    targetKey: null,
    designation: "responsible",
    status: "active",
    appointedById: "admin-1",
    confirmedById: "admin-1",
    confirmedAt: "2026-11-01T12:00:00.000Z",
    endedAt: null,
    createdAt: "2026-11-01T12:00:00.000Z",
  };
}

/**
 * Mock dos cenários de substituição de responsável: lista com o vínculo
 * atual, revogação bem-sucedida e resposta do grant delegada ao teste.
 */
function mockResponsibleReplacement(
  onGrant: (path: string, init?: RequestInit) => Response,
) {
  const current = currentResponsible();
  mocks.authFetch.mockImplementation(async (path: string, init?: RequestInit) => {
    if (path.startsWith("/communities/manage") && !init?.method) {
      return manageResponse();
    }
    if (isMemberSearch(path)) return jsonResponse([newMember]);
    if (path.startsWith("/designations?")) {
      return jsonResponse({ data: [current], total: 1, page: 1, totalPages: 1 });
    }
    if (path === "/designations/d-current/revoke" && init?.method === "POST") {
      return jsonResponse({ ...current, status: "removed" }, { status: 201 });
    }
    return onGrant(path, init);
  });
}

/** Escolhe o novo membro e avança para a confirmação da substituição. */
async function submitResponsibleReplacement(user: TestUser) {
  await pickNewMember(user);
  await user.click(screen.getByRole("button", { name: "Substituir responsável" }));
}

describe("CommunitiesAdminApp", () => {
  const fetchMock = useFetchMock();

  beforeEach(() => {
    mocks.isAdmin = true;
    mocks.designations = [];
    mocks.authFetch.mockReset();
    mocks.refreshDesignations.mockReset().mockResolvedValue(undefined);
    mocks.refreshUser.mockReset().mockResolvedValue(undefined);
    mocks.authFetch.mockImplementation(async (path: string, init?: RequestInit) => {
      if (path.startsWith("/communities/manage") && !init?.method) {
        return manageResponse();
      }
      if (isMemberSearch(path)) return jsonResponse([newMember]);
      return jsonResponse(community, { status: init?.method === "POST" ? 201 : 200 });
    });
    fetchMock.current.mockResolvedValue(
      jsonResponse({
        generatedAt: "2026-11-26T03:07:00.000Z",
        communities: [],
      }),
    );
    vi.spyOn(window, "confirm").mockReturnValue(true);
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("loads the management list with the standard pagination", async () => {
    renderWithMui(<CommunitiesAdminApp />);

    expect(await screen.findByText("DevParaná")).toBeInTheDocument();
    expect(lastCall("/communities/manage?page=1&limit=50")).toBeDefined();
    expect(screen.getByText("Mostrando 1–1 de 1")).toBeInTheDocument();
  });

  it("renders pt-BR chips for community status and seal states", async () => {
    mocks.authFetch.mockImplementation(async (path: string, init?: RequestInit) => {
      if (path.startsWith("/communities/manage") && !init?.method) {
        return jsonResponse({
          data: [
            { ...community, id: "c1", slug: "alpha", name: "Alpha", status: "proposed", sealStatus: "applied" },
            { ...community, id: "c2", slug: "beta", name: "Beta", status: "active", sealStatus: "sealed", sealValidUntil: "2099-01-01T00:00:00.000Z" },
            { ...community, id: "c3", slug: "gamma", name: "Gamma", status: "suspended", sealStatus: "sealed", sealValidUntil: "2020-01-01T00:00:00.000Z" },
            { ...community, id: "c4", slug: "delta", name: "Delta", status: "exited", sealStatus: "none" },
          ],
          total: 4,
          page: 1,
          totalPages: 1,
          limit: 50,
        });
      }
      return jsonResponse(community);
    });
    renderWithMui(<CommunitiesAdminApp />);

    expect(await screen.findByText("Proposta")).toBeInTheDocument();
    expect(screen.getByText("Ativa")).toBeInTheDocument();
    expect(screen.getByText("Suspensa")).toBeInTheDocument();
    expect(screen.getByText("Saída")).toBeInTheDocument();

    expect(screen.getByText("Selo solicitado")).toBeInTheDocument();
    expect(screen.getAllByText("Selo vigente").length).toBeGreaterThan(0);
    expect(screen.getByText("Selo vencido")).toBeInTheDocument();

    expect(screen.queryByText("proposed")).not.toBeInTheDocument();
    expect(screen.queryByText("suspended")).not.toBeInTheDocument();
    expect(screen.queryByText("applied")).not.toBeInTheDocument();
    expect(screen.queryByText("sealed")).not.toBeInTheDocument();
    expect(screen.queryByText("none")).not.toBeInTheDocument();
  });

  it("groups admin-only row actions under a Mais ações menu", async () => {
    const user = userEvent.setup();
    renderWithMui(<CommunitiesAdminApp />);

    expect(await screen.findByRole("button", { name: "Editar" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Solicitar selo" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Conceder selo" })).toBeInTheDocument();

    expect(screen.queryByRole("menuitem", { name: "Tornar integrada" })).not.toBeInTheDocument();
    expect(screen.queryByRole("menuitem", { name: "Responsável" })).not.toBeInTheDocument();
    expect(screen.queryByRole("menuitem", { name: "Excluir" })).not.toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Mais ações" }));

    expect(await screen.findByRole("menuitem", { name: "Tornar integrada" })).toBeInTheDocument();
    expect(screen.getByRole("menuitem", { name: "Responsável" })).toBeInTheDocument();
    expect(screen.getByRole("menuitem", { name: "Excluir" })).toBeInTheDocument();
  });

  it("retries the list load with a new request after failure", async () => {
    let manageCalls = 0;
    mocks.authFetch.mockImplementation(async (path: string, init?: RequestInit) => {
      if (path.startsWith("/communities/manage") && !init?.method) {
        manageCalls += 1;
        if (manageCalls === 1) {
          return jsonResponse({ message: "indisponível" }, { status: 500 });
        }
        return manageResponse();
      }
      return jsonResponse(community);
    });
    const user = userEvent.setup();
    renderWithMui(<CommunitiesAdminApp />);

    const retry = await screen.findByRole("button", { name: "Tentar novamente" });
    expect(screen.getByText(/Erro ao carregar dados/)).toBeInTheDocument();

    await user.click(retry);

    expect(await screen.findByText("DevParaná")).toBeInTheDocument();
    expect(manageCalls).toBe(2);
    expect(lastCall("/communities/manage?page=1&limit=50")).toBeDefined();
  });

  it("lets a responsible edit profile data without exposing admin actions", async () => {
    mocks.isAdmin = false;
    mocks.designations = [{
      id: "designation-1",
      targetType: "community",
      targetId: community.id,
      targetKey: null,
      designation: "responsible",
    }];
    const user = userEvent.setup();
    renderWithMui(<CommunitiesAdminApp />);

    const editButton = await screen.findByRole("button", { name: "Editar" });
    expect(screen.getByRole("button", { name: "Solicitar selo" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Mais ações" })).not.toBeInTheDocument();
    await user.click(editButton);
    expect(screen.getByLabelText(/Slug/)).toBeDisabled();
    expect(screen.queryByRole("button", { name: "Nova comunidade" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Conceder selo" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Responsável" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Excluir" })).not.toBeInTheDocument();

    await user.clear(screen.getByLabelText(/Nome da comunidade/));
    await user.type(screen.getByLabelText(/Nome da comunidade/), "DevPR");
    await user.click(screen.getByRole("button", { name: "Salvar alterações" }));

    await waitFor(() => expect(lastCall(`/communities/${community.id}`, "PATCH")).toBeDefined());
    const payload = JSON.parse(String(lastCall(`/communities/${community.id}`, "PATCH")?.[1]?.body));
    expect(payload).toMatchObject({ name: "DevPR" });
    expect(payload).not.toHaveProperty("slug");
    expect(payload).not.toHaveProperty("level");
    expect(payload).not.toHaveProperty("status");
    expect(payload).not.toHaveProperty("siteEnabled");
    expect(payload).not.toHaveProperty("siteDomain");
  });

  it("redirects a non-admin without a responsible designation", async () => {
    const replace = vi.fn();
    vi.stubGlobal("location", { replace });
    try {
      mocks.isAdmin = false;
      renderWithMui(<CommunitiesAdminApp />);

      await waitFor(() => expect(replace).toHaveBeenCalledWith("/"));
      expect(mocks.authFetch).not.toHaveBeenCalled();
      // acesso restrito não busca o status do snapshot público indevidamente
      expect(fetchMock.current).not.toHaveBeenCalledWith("/communities/index.json");
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it("mostra a data do snapshot público de comunidades a partir do generatedAt", async () => {
    renderWithMui(<CommunitiesAdminApp />);

    expect(await screen.findByText(/Conteúdo público atualizado em/)).toHaveTextContent(
      "26 de novembro de 2026",
    );
    expect(fetchMock.current).toHaveBeenCalledWith("/communities/index.json");
  });

  it("informa a próxima sincronização ao salvar o perfil da comunidade", async () => {
    await expectSnapshotSyncAfter(async (user) => {
      await user.click(await screen.findByRole("button", { name: "Editar" }));
      await user.click(screen.getByRole("button", { name: "Salvar alterações" }));
    });
  });

  it("informa a próxima sincronização ao alterar o nível da comunidade", async () => {
    await expectSnapshotSyncAfter(async (user) => {
      await user.click(await screen.findByRole("button", { name: "Mais ações" }));
      await user.click(await screen.findByRole("menuitem", { name: "Tornar integrada" }));
    });
  });

  it("informa a próxima sincronização ao conceder o selo", async () => {
    await expectSnapshotSyncAfter(async (user) => {
      await user.click(await screen.findByRole("button", { name: "Conceder selo" }));
      await user.type(screen.getByLabelText(/Notas da avaliação/), "Governança revisada.");
      await user.click(screen.getByRole("button", { name: "Confirmar concessão" }));
    });
  });

  it("informa a próxima sincronização ao atualizar o responsável", async () => {
    await expectSnapshotSyncAfter(async (user) => {
      await assignResponsible(user);
    });
  });

  it("creates a community with validated required fields", async () => {
    const user = userEvent.setup();
    renderWithMui(<CommunitiesAdminApp />);
    await user.click(await screen.findByRole("button", { name: "Nova comunidade" }));

    await user.click(screen.getByRole("button", { name: "Criar comunidade" }));
    expect(screen.getByText("Informe o nome da comunidade.")).toBeInTheDocument();
    expect(screen.getByText("Informe um slug para a comunidade.")).toBeInTheDocument();
    expect(lastCall("/communities", "POST")).toBeUndefined();

    await user.type(screen.getByLabelText(/Nome da comunidade/), "Comunidade Teste");
    await user.type(screen.getByLabelText(/Slug/), "comunidade-teste");
    await user.type(screen.getByLabelText(/Descrição/), "Descrição da comunidade");
    await user.click(screen.getByRole("button", { name: "Criar comunidade" }));

    await waitFor(() => expect(lastCall("/communities", "POST")).toBeDefined());
    const call = lastCall("/communities", "POST");
    expect(JSON.parse(String(call?.[1]?.body))).toMatchObject({
      name: "Comunidade Teste",
      slug: "comunidade-teste",
      description: "Descrição da comunidade",
      level: "parceira",
      status: "active",
      siteEnabled: false,
    });
    expect(window.confirm).toHaveBeenCalled();
  });

  it("changes a partner community to integrated through PATCH", async () => {
    const user = userEvent.setup();
    renderWithMui(<CommunitiesAdminApp />);

    await user.click(await screen.findByRole("button", { name: "Mais ações" }));
    await user.click(await screen.findByRole("menuitem", { name: "Tornar integrada" }));

    await waitFor(() =>
      expect(lastCall(`/communities/${community.id}`, "PATCH")).toBeDefined(),
    );
    const call = lastCall(`/communities/${community.id}`, "PATCH");
    expect(JSON.parse(String(call?.[1]?.body))).toEqual({ level: "integrada" });
    expect(window.confirm).toHaveBeenCalled();
  });

  it("uses logical exit instead of a hard delete", async () => {
    const user = userEvent.setup();
    renderWithMui(<CommunitiesAdminApp />);

    await user.click(await screen.findByRole("button", { name: "Mais ações" }));
    await user.click(await screen.findByRole("menuitem", { name: "Excluir" }));

    const call = lastCall(`/communities/${community.id}`, "PATCH");
    expect(JSON.parse(String(call?.[1]?.body))).toEqual({ status: "exited" });
    expect(window.confirm).toHaveBeenCalledWith(expect.stringContaining("Excluir"));
  });

  it("requests a seal for the community", async () => {
    const user = userEvent.setup();
    renderWithMui(<CommunitiesAdminApp />);

    await user.click(await screen.findByRole("button", { name: "Solicitar selo" }));

    await waitFor(() =>
      expect(lastCall(`/communities/${community.id}/seal/request`, "POST")).toBeDefined(),
    );
    expect(window.confirm).toHaveBeenCalled();
  });

  it("grants a seal with manual review notes and validity", async () => {
    const user = userEvent.setup();
    renderWithMui(<CommunitiesAdminApp />);
    await user.click(await screen.findByRole("button", { name: "Conceder selo" }));

    await user.type(screen.getByLabelText(/Notas da avaliação/), "Governança revisada.");
    await user.type(screen.getByLabelText(/Validade/), "2027-11-02");
    await user.click(screen.getByRole("button", { name: "Confirmar concessão" }));

    await waitFor(() =>
      expect(lastCall(`/communities/${community.id}/seal`, "POST")).toBeDefined(),
    );
    const call = lastCall(`/communities/${community.id}/seal`, "POST");
    expect(JSON.parse(String(call?.[1]?.body))).toEqual({
      notes: "Governança revisada.",
      validUntil: "2027-11-02",
    });
  });

  it("assigns a responsible member when none is active", async () => {
    const user = userEvent.setup();
    renderWithMui(<CommunitiesAdminApp />);
    await assignResponsible(user);

    await waitFor(() => expect(mocks.refreshDesignations).toHaveBeenCalled());
    expect(mocks.refreshUser).toHaveBeenCalled();
    expect(mocks.authFetch).toHaveBeenCalledWith("/mentorship/member-options?search=nova");
    const call = lastCall("/designations", "POST");
    expect(JSON.parse(String(call?.[1]?.body))).toEqual({
      memberId: newMember.id,
      targetType: "community",
      targetId: community.id,
      designation: "responsible",
    });
  });

  it("mostra na confirmação o membro escolhido na busca", async () => {
    const user = userEvent.setup();
    renderWithMui(<CommunitiesAdminApp />);
    await openResponsibleDialog(user);
    await pickNewMember(user);

    expect(screen.getByLabelText(/Novo responsável/)).toHaveValue(NEW_MEMBER_LABEL);
    await user.click(screen.getByRole("button", { name: "Atribuir responsável" }));
    expect(
      await screen.findByText(/@nova \(Nova Responsável\) assumirá como responsible/i),
    ).toBeInTheDocument();
  });

  it("não atribui quando o texto foi digitado mas nenhum membro foi escolhido", async () => {
    const user = userEvent.setup();
    renderWithMui(<CommunitiesAdminApp />);
    await openResponsibleDialog(user);
    await user.type(screen.getByLabelText(/Novo responsável/), "nova");
    await screen.findByRole("option", { name: NEW_MEMBER_LABEL });

    await user.click(screen.getByRole("button", { name: "Atribuir responsável" }));

    expect(await screen.findByText("Selecione um membro da lista.")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Confirmar atribuição" })).toBeNull();
    expect(grantCalls()).toHaveLength(0);
  });

  it("não atribui quando a busca não encontra ninguém", async () => {
    mocks.authFetch.mockImplementation(async (path: string, init?: RequestInit) => {
      if (isMemberSearch(path)) return jsonResponse([]);
      return path.startsWith("/communities/manage") && !init?.method
        ? manageResponse()
        : jsonResponse(community);
    });
    const user = userEvent.setup();
    renderWithMui(<CommunitiesAdminApp />);
    await openResponsibleDialog(user);
    await user.type(screen.getByLabelText(/Novo responsável/), "ninguem");

    expect(await screen.findByText("Nenhum membro encontrado.")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Atribuir responsável" }));
    expect(await screen.findByText("Selecione um membro da lista.")).toBeInTheDocument();
    expect(grantCalls()).toHaveLength(0);
  });

  it("descarta a resposta atrasada de uma busca anterior", async () => {
    const slowSearch = deferred<Response>();
    const staleMember = { ...newMember, id: "m-atrasado", name: "Resposta Atrasada", githubHandle: "atrasada" };
    mocks.authFetch.mockImplementation((path: string, init?: RequestInit) => {
      if (path === "/mentorship/member-options?search=a") return slowSearch.promise;
      if (isMemberSearch(path)) return Promise.resolve(jsonResponse([newMember]));
      return Promise.resolve(
        path.startsWith("/communities/manage") && !init?.method
          ? manageResponse()
          : jsonResponse(community, { status: init?.method === "POST" ? 201 : 200 }),
      );
    });
    const user = userEvent.setup();
    renderWithMui(<CommunitiesAdminApp />);
    await openResponsibleDialog(user);
    const field = screen.getByLabelText(/Novo responsável/);

    // A busca por "a" fica pendente; a busca seguinte, por "anova", responde antes.
    await user.type(field, "a");
    await waitFor(() =>
      expect(mocks.authFetch).toHaveBeenCalledWith("/mentorship/member-options?search=a"),
    );
    await user.type(field, "nova");
    expect(await screen.findByRole("option", { name: NEW_MEMBER_LABEL })).toBeInTheDocument();

    await act(async () => {
      slowSearch.resolve(jsonResponse([staleMember]));
      await slowSearch.promise;
    });
    await act(async () => {});

    expect(screen.queryByRole("option", { name: /Resposta Atrasada/ })).toBeNull();
    await user.click(screen.getByRole("option", { name: NEW_MEMBER_LABEL }));
    await user.click(screen.getByRole("button", { name: "Atribuir responsável" }));
    await user.click(await screen.findByRole("button", { name: "Confirmar atribuição" }));

    await waitFor(() => expect(grantCalls()).toHaveLength(1));
    expect(JSON.parse(String(grantCalls()[0][1]?.body)).memberId).toBe(newMember.id);
  });

  it("cancelar descarta o membro escolhido sem atribuir", async () => {
    const user = userEvent.setup();
    renderWithMui(<CommunitiesAdminApp />);
    await openResponsibleDialog(user);
    await pickNewMember(user);

    await user.click(screen.getByRole("button", { name: "Cancelar" }));
    await waitFor(() => expect(screen.queryByLabelText(/Novo responsável/)).toBeNull());
    expect(grantCalls()).toHaveLength(0);

    await openResponsibleDialog(user);
    expect(await screen.findByLabelText(/Novo responsável/)).toHaveValue("");
  });

  it("replaces the active responsible revoking the current designation first", async () => {
    mockResponsibleReplacement((path, init) =>
      path === "/designations" && init?.method === "POST"
        ? jsonResponse(
            { ...currentResponsible(), id: "d-new", memberId: "m-new" },
            { status: 201 },
          )
        : jsonResponse(community),
    );
    const user = userEvent.setup();
    renderWithMui(<CommunitiesAdminApp />);
    await user.click(await screen.findByRole("button", { name: "Mais ações" }));
    await user.click(await screen.findByRole("menuitem", { name: "Responsável" }));

    expect(await screen.findByText("@old")).toBeInTheDocument();
    await submitResponsibleReplacement(user);
    expect(
      await screen.findByText(
        /O vínculo atual de @old será revogado e @nova \(Nova Responsável\) assumirá/i,
      ),
    ).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Confirmar substituição" }));

    await waitFor(() => expect(lastCall("/designations", "POST")).toBeDefined());
    expect(lastCall("/designations/d-current/revoke", "POST")).toBeDefined();
    const order = mocks.authFetch.mock.calls.map(
      ([url, init]) => `${init?.method ?? "GET"} ${url}`,
    );
    expect(order.indexOf("POST /designations/d-current/revoke")).toBeLessThan(
      order.indexOf("POST /designations"),
    );
    expect(mocks.refreshUser).toHaveBeenCalled();
    expect(
      await screen.findByText(/Responsável atualizado com sucesso/i),
    ).toBeInTheDocument();
  });

  it("surfaces a 409 grant conflict while replacing without losing the form", async () => {
    mockResponsibleReplacement(() =>
      jsonResponse(
        { message: "Já existe uma designação ativa para este destino." },
        { status: 409 },
      ),
    );
    const user = userEvent.setup();
    renderWithMui(<CommunitiesAdminApp />);
    await user.click(await screen.findByRole("button", { name: "Mais ações" }));
    await user.click(await screen.findByRole("menuitem", { name: "Responsável" }));

    await screen.findByText("@old");
    await submitResponsibleReplacement(user);
    await user.click(await screen.findByRole("button", { name: "Confirmar substituição" }));

    expect(
      await screen.findByText("Já existe uma designação ativa para este destino."),
    ).toBeInTheDocument();
    // O diálogo permanece aberto para retry com o formulário preservado.
    expect(screen.getByLabelText(/Novo responsável/)).toHaveValue(NEW_MEMBER_LABEL);
  });

  it("ignora a resposta antiga de outra comunidade antes de revogar", async () => {
    const communityB = {
      ...community,
      id: "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb",
      slug: "elasnocodigo",
      name: "Elas no Código",
    };
    const pendingA = deferred<Response>();
    const responsibleB = {
      id: "d-b",
      memberId: "m-b",
      memberHandle: "old-b",
      memberName: "Responsible B",
      targetType: "community",
      targetId: communityB.id,
      targetKey: null,
      designation: "responsible",
      status: "active",
      appointedById: "admin-1",
      confirmedById: "admin-1",
      confirmedAt: "2026-11-01T12:00:00.000Z",
      endedAt: null,
      createdAt: "2026-11-01T12:00:00.000Z",
    };
    mocks.authFetch.mockImplementation((path: string, init?: RequestInit) => {
      if (path.startsWith("/communities/manage") && !init?.method) {
        return Promise.resolve(
          jsonResponse({
            data: [community, communityB],
            total: 2,
            page: 1,
            totalPages: 1,
          }),
        );
      }
      if (isMemberSearch(path)) return Promise.resolve(jsonResponse([newMember]));
      if (path.startsWith("/designations?")) {
        if (path.includes(`targetId=${community.id}`)) return pendingA.promise;
        return Promise.resolve(
          jsonResponse({ data: [responsibleB], total: 1, page: 1, totalPages: 1 }),
        );
      }
      if (path === "/designations/d-b/revoke" && init?.method === "POST") {
        return Promise.resolve(jsonResponse({ ...responsibleB, status: "removed" }, { status: 201 }));
      }
      if (path === "/designations/d-a/revoke" && init?.method === "POST") {
        return Promise.resolve(jsonResponse({ message: "revogação indevida" }, { status: 500 }));
      }
      if (path === "/designations" && init?.method === "POST") {
        return Promise.resolve(jsonResponse({ ...responsibleB, id: "d-new" }, { status: 201 }));
      }
      return Promise.resolve(jsonResponse(community));
    });
    const user = userEvent.setup();
    renderWithMui(<CommunitiesAdminApp />);

    // Abre o diálogo da comunidade A e deixa a consulta pendente.
    await user.click((await screen.findAllByRole("button", { name: "Mais ações" }))[0]);
    await user.click(await screen.findByRole("menuitem", { name: "Responsável" }));
    expect(await screen.findByText(/Carregando responsável atual/i)).toBeInTheDocument();

    // Fecha A (a consulta deve ser abortada) e abre B, que resolve normalmente.
    await user.click(screen.getByRole("button", { name: "Cancelar" }));
    await user.click((await screen.findAllByRole("button", { name: "Mais ações" }))[1]);
    await user.click(await screen.findByRole("menuitem", { name: "Responsável" }));
    expect(await screen.findByText("@old-b")).toBeInTheDocument();

    const callA = mocks.authFetch.mock.calls.find(
      ([path]) =>
        String(path).startsWith("/designations?") &&
        String(path).includes(`targetId=${community.id}`),
    );
    expect((callA?.[1] as RequestInit | undefined)?.signal?.aborted).toBe(true);

    // A resolve tarde: não pode contaminar o diálogo de B.
    await act(async () => {
      pendingA.resolve(
        jsonResponse({
          data: [
            {
              id: "d-a",
              memberId: "m-a",
              memberHandle: "old-a",
              memberName: "Responsible A",
              targetType: "community",
              targetId: community.id,
              targetKey: null,
              designation: "responsible",
              status: "active",
              appointedById: "admin-1",
              confirmedById: null,
              confirmedAt: null,
              endedAt: null,
              createdAt: "2026-11-01T12:00:00.000Z",
            },
          ],
          total: 1,
          page: 1,
          totalPages: 1,
        }),
      );
      await pendingA.promise;
    });
    await act(async () => {});

    expect(await screen.findByText("@old-b")).toBeInTheDocument();
    expect(screen.queryByText("@old-a")).not.toBeInTheDocument();

    // Confirmar a substituição revoga o vínculo de B — nunca o de A.
    await submitResponsibleReplacement(user);
    await user.click(await screen.findByRole("button", { name: "Confirmar substituição" }));

    await waitFor(() => expect(lastCall("/designations", "POST")).toBeDefined());
    expect(lastCall("/designations/d-b/revoke", "POST")).toBeDefined();
    expect(lastCall("/designations/d-a/revoke", "POST")).toBeUndefined();
    expect(JSON.parse(String(lastCall("/designations", "POST")?.[1]?.body))).toMatchObject({
      targetId: communityB.id,
      designation: "responsible",
    });
  });

  it("cancela a consulta pendente ao desmontar sem vazar estado", async () => {
    const pendingA = deferred<Response>();
    mocks.authFetch.mockImplementation((path: string, init?: RequestInit) => {
      if (path.startsWith("/communities/manage") && !init?.method) {
        return Promise.resolve(manageResponse());
      }
      if (path.startsWith("/designations?")) return pendingA.promise;
      return Promise.resolve(jsonResponse(community));
    });
    const consoleError = vi.spyOn(console, "error").mockImplementation(() => {});
    const user = userEvent.setup();
    const { unmount } = renderWithMui(<CommunitiesAdminApp />);

    await user.click(await screen.findByRole("button", { name: "Mais ações" }));
    await user.click(await screen.findByRole("menuitem", { name: "Responsável" }));
    expect(await screen.findByText(/Carregando responsável atual/i)).toBeInTheDocument();

    const pendingCall = mocks.authFetch.mock.calls.find(([path]) =>
      String(path).startsWith("/designations?"),
    );
    unmount();

    // O sinal de aborto foi entregue ao fetch; a resposta tardia é ignorada.
    expect((pendingCall?.[1] as RequestInit | undefined)?.signal?.aborted).toBe(true);
    await act(async () => {
      pendingA.resolve(jsonResponse({ data: [], total: 0, page: 1, totalPages: 0 }));
      await pendingA.promise;
    });
    await act(async () => {});
    expect(consoleError).not.toHaveBeenCalled();
  });

  it("clears optional fields explicitly with null when editing", async () => {
    const user = userEvent.setup();
    renderWithMui(<CommunitiesAdminApp />);
    await user.click(await screen.findByRole("button", { name: "Editar" }));

    expect(screen.getByLabelText(/Localização/)).toHaveValue("Maringá, PR");
    expect(screen.getByLabelText(/Ano de fundação/)).toHaveValue(2015);
    expect(screen.getByLabelText(/Domínio do site/)).toHaveValue("devparana.org");
    await user.clear(screen.getByLabelText(/Localização/));
    await user.clear(screen.getByLabelText(/Ano de fundação/));
    await user.clear(screen.getByLabelText(/Domínio do site/));
    await user.click(screen.getByRole("button", { name: "Salvar alterações" }));

    await waitFor(() =>
      expect(lastCall(`/communities/${community.id}`, "PATCH")).toBeDefined(),
    );
    const call = lastCall(`/communities/${community.id}`, "PATCH");
    expect(JSON.parse(String(call?.[1]?.body))).toMatchObject({
      location: null,
      founded: null,
      siteDomain: null,
    });
  });

  it.each([
    { sealStatus: "applied", sealValidUntil: null, label: "Solicitação pendente" },
    { sealStatus: "sealed", sealValidUntil: "2099-01-01T00:00:00.000Z", label: "Selo vigente" },
  ])("disables seal request for $label", async ({ sealStatus, sealValidUntil, label }) => {
    mocks.authFetch.mockImplementation(async (path: string, init?: RequestInit) => {
      if (path.startsWith("/communities/manage") && !init?.method) {
        return manageResponse({}, { sealStatus, sealValidUntil });
      }
      return jsonResponse(community);
    });
    renderWithMui(<CommunitiesAdminApp />);

    expect(await screen.findByRole("button", { name: label })).toBeDisabled();
    expect(screen.queryByRole("button", { name: "Solicitar selo" })).not.toBeInTheDocument();
  });

  it("allows renewing an expired seal", async () => {
    mocks.authFetch.mockImplementation(async (path: string, init?: RequestInit) => {
      if (path.startsWith("/communities/manage") && !init?.method) {
        return manageResponse({}, { sealStatus: "sealed", sealValidUntil: "2020-01-01T00:00:00.000Z" });
      }
      return jsonResponse(community, { status: init?.method === "POST" ? 201 : 200 });
    });
    const user = userEvent.setup();
    renderWithMui(<CommunitiesAdminApp />);

    await user.click(await screen.findByRole("button", { name: "Solicitar selo" }));

    await waitFor(() => expect(lastCall(`/communities/${community.id}/seal/request`, "POST")).toBeDefined());
  });

  it("surfaces API errors in an accessible alert", async () => {
    const user = userEvent.setup();
    mocks.authFetch.mockImplementation(async (path: string, init?: RequestInit) => {
      if (path.startsWith("/communities/manage") && !init?.method) {
        return manageResponse();
      }
      return jsonResponse({ message: "Responsável ativo obrigatório." }, { status: 400 });
    });
    renderWithMui(<CommunitiesAdminApp />);

    await user.click(await screen.findByRole("button", { name: "Solicitar selo" }));

    expect(await screen.findByRole("alert")).toHaveTextContent(
      "Responsável ativo obrigatório.",
    );
  });
});
