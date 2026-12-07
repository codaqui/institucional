import { beforeEach, describe, expect, it, vi } from "vitest";
import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { renderWithMui } from "../../../../test/render-mui";
import { jsonResponse } from "../../../../test/http-mock";
import ProjectsAdminApp from "./ProjectsAdminApp";

const mocks = vi.hoisted(() => ({ authFetch: vi.fn() }));

vi.mock("../../../../lib/use-auth", () => ({
  useAuth: () => ({
    ready: true,
    isLoggedIn: true,
    isAdmin: false,
    user: {
      sub: "director-1",
      githubId: "gh-1",
      handle: "director",
      name: "Diretor",
      avatarUrl: "",
      roles: ["diretor"],
    },
    authFetch: mocks.authFetch,
  }),
}));

const entity = {
  id: "2a4a38de-eacf-49f1-a67f-a8162ec0f631",
  slug: "codaqui",
  name: "Associação Codaqui",
  type: "ong",
  cnpj: null,
  website: "https://codaqui.dev",
  contactEmail: null,
  isActive: true,
  registeredById: "director-1",
  createdAt: "2026-11-01T12:00:00.000Z",
  updatedAt: "2026-11-01T12:00:00.000Z",
};

const project = {
  id: "b2d1507b-8b32-4f57-b8d0-fcf8d7a61f80",
  category: "extension",
  canonicalUrl: null,
  kind: "projeto",
  name: "Projeto sintético",
  normalizedName: "projeto sintetico",
  slug: "projeto-sintetico",
  entityId: entity.id,
  partnershipId: null,
  createdById: "another-director",
  summary: "Resumo completo do projeto",
  isPublic: true,
  status: "proposed",
  startsAt: "2027-03-10",
  endsAt: "2027-04-10",
  registrationStartsAt: "2027-03-01",
  registrationEndsAt: "2027-03-09",
  odsPrimary: 4,
  odsSecondary: [5],
  targetCommunity: "Participantes da comunidade",
  justification: "Justificativa",
  objective: "Objetivo",
  skillsDeveloped: "Colaboração",
  methodology: "PjBL",
  totalHours: 4,
  schedule: [{ numero: 1, descricao: "Encontro inicial", carga: 4 }],
  maxParticipants: 8,
  supportPartners: [{ nome: "Parceiro", cnpj: "12.345.678/0001-90" }],
  budget: {
    itens: [
      {
        descricao: "Material",
        quantidade: 2,
        unidadeMedida: "pacote",
        valorUnitario: 10.5,
        valorTotalItem: 21,
      },
    ],
    totalGeral: 21,
  },
  attachments: ["https://drive.google.com/file/d/abc"],
  mentor: {
    id: "70c0d1d0-8fd6-477d-b59c-eb48f37a1f18",
    name: "Ana",
    githubHandle: "ana",
    avatarUrl: "ana.png",
  },
  coMentors: [
    { id: "co-1", name: "Bruno", githubHandle: "bruno", avatarUrl: null },
  ],
  internalNotes: null,
  reportDiscussionUrl: null,
  createdAt: "2026-11-01T12:00:00.000Z",
  updatedAt: "2026-11-01T12:00:00.000Z",
};

const secondEntity = {
  ...entity,
  id: "98f2dca3-20e1-43b1-9f5f-e1cdbad0e609",
  slug: "devparana",
  name: "DevParaná",
};

const openSourceProject = {
  ...project,
  id: "0c31a422-3f50-4f6b-a47f-c30dc9b283c1",
  category: "open_source",
  canonicalUrl: "https://github.com/DeveloperParana/sorteio-app",
  name: "Sorteio App",
};

function call(path: string, method = "GET") {
  return mocks.authFetch.mock.calls.findLast(
    ([url, init]) => url === path && (init?.method ?? "GET") === method,
  );
}

/** Envelope paginado padrão das listagens de projetos e entidades. */
function listResponse<T>(data: T[], total = data.length) {
  return jsonResponse({ data, total, page: 1, totalPages: 1, limit: 50 });
}

/**
 * Fluxo dos modais de transição de status: cancelar não muta; confirmar
 * aplica exatamente um PATCH com o status esperado.
 */
async function confirmTransitionInModal(options: {
  action: string;
  confirmLabel: string;
  expectedStatus: string;
}) {
  const user = userEvent.setup();
  renderWithMui(<ProjectsAdminApp />);
  await screen.findByText("Projeto sintético");

  await user.click(screen.getByRole("button", { name: options.action }));
  const dialog = await screen.findByRole("dialog");
  expect(dialog).toHaveTextContent(`${options.action} "Projeto sintético"?`);

  await user.click(within(dialog).getByRole("button", { name: "Cancelar" }));
  await waitFor(() =>
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument(),
  );
  expect(call(`/projects/${project.id}`, "PATCH")).toBeUndefined();

  await user.click(screen.getByRole("button", { name: options.action }));
  await user.click(
    await screen.findByRole("button", { name: options.confirmLabel }),
  );

  await waitFor(() =>
    expect(call(`/projects/${project.id}`, "PATCH")).toBeDefined(),
  );
  const patches = mocks.authFetch.mock.calls.filter(
    ([url, init]) =>
      url === `/projects/${project.id}` && init?.method === "PATCH",
  );
  expect(patches).toHaveLength(1);
  expect(JSON.parse(String(patches[0][1]?.body))).toEqual({
    status: options.expectedStatus,
  });
}

describe("ProjectsAdminApp", { timeout: 20_000 }, () => {
  beforeEach(() => {
    vi.unstubAllGlobals();
    mocks.authFetch
      .mockReset()
      .mockImplementation(async (path: string, init?: RequestInit) => {
        if (path.startsWith("/projects?")) {
          return listResponse([project]);
        }
        if (path.startsWith("/entities?")) {
          return listResponse([entity]);
        }
        return jsonResponse(project, {
          status: init?.method === "POST" ? 201 : 200,
        });
      });
  });

  it("creates a minimal draft with name and entity", async () => {
    const user = userEvent.setup();
    renderWithMui(<ProjectsAdminApp />);
    await screen.findByText("Projeto sintético");

    await user.click(screen.getByRole("button", { name: "Novo projeto" }));
    await user.type(screen.getByLabelText(/Nome/), "Novo rascunho");
    await user.click(screen.getByRole("combobox", { name: "Entidade" }));
    await user.click(await screen.findByRole("option", { name: entity.name }));
    await user.click(screen.getByRole("button", { name: "Salvar rascunho" }));

    await waitFor(() => expect(call("/projects", "POST")).toBeDefined());
    const payload = JSON.parse(String(call("/projects", "POST")?.[1]?.body));
    expect(payload).toMatchObject({
      name: "Novo rascunho",
      entityId: entity.id,
      status: "draft",
      kind: "projeto",
      summary: "",
      isPublic: true,
    });
    expect(payload).not.toHaveProperty("startsAt");
    expect(payload).not.toHaveProperty("totalHours");
    expect(payload).not.toHaveProperty("schedule");
    expect(await screen.findByText(/Rascunho salvo\./)).toHaveTextContent(
      /próxima sincronização do snapshot \(manual ou diária\)/,
    );
  });

  it("exibe a data do conteúdo público a partir do snapshot de projetos", async () => {
    const fetchMock = vi.fn(async () =>
      jsonResponse({
        generatedAt: "2026-11-25T01:52:14.797Z",
        projects: [],
      }),
    );
    vi.stubGlobal("fetch", fetchMock);
    renderWithMui(<ProjectsAdminApp />);

    expect(
      await screen.findByText(/Conteúdo público atualizado em/),
    ).toHaveTextContent("25 de novembro de 2026");
    expect(fetchMock).toHaveBeenCalledWith("/projects/index.json");
  });

  it("não exibe o empty state enquanto o erro de carga está ativo", async () => {
    mocks.authFetch.mockImplementation(async (path: string) => {
      if (path.startsWith("/projects?")) {
        return jsonResponse({ message: "Falha temporária" }, { status: 500 });
      }
      if (path.startsWith("/entities?")) {
        return listResponse([entity]);
      }
      return jsonResponse(project);
    });
    renderWithMui(<ProjectsAdminApp />);

    expect(
      await screen.findByText("Erro ao carregar dados (HTTP 500)."),
    ).toBeInTheDocument();
    expect(
      screen.queryByText(
        "Nenhum projeto encontrado. Crie o primeiro projeto para começar.",
      ),
    ).not.toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "Tentar novamente" }),
    ).toBeInTheDocument();
  });

  it("edits an existing open source project by ID without duplicating it", async () => {
    mocks.authFetch.mockImplementation(async (path: string) => {
      if (path.startsWith("/projects?")) {
        return listResponse([openSourceProject]);
      }
      if (path.startsWith("/entities?")) {
        return listResponse([entity]);
      }
      return jsonResponse(openSourceProject);
    });
    const user = userEvent.setup();
    renderWithMui(<ProjectsAdminApp />);

    await user.click(await screen.findByRole("button", { name: "Editar" }));
    expect(screen.queryByRole("button", { name: "Importar da vitrine" })).not.toBeInTheDocument();
    expect(await screen.findByRole("combobox", { name: "Categoria" })).toHaveAttribute("aria-disabled", "true");
    expect(screen.getByLabelText("URL canônica")).toHaveValue(openSourceProject.canonicalUrl);
    await user.click(screen.getByRole("button", { name: "Salvar proposta" }));

    await waitFor(() => expect(call(`/projects/${openSourceProject.id}`, "PATCH")).toBeDefined());
    expect(call("/projects", "POST")).toBeUndefined();
    expect(JSON.parse(String(call(`/projects/${openSourceProject.id}`, "PATCH")?.[1]?.body))).toMatchObject({
      category: "open_source",
      kind: "projeto",
      canonicalUrl: openSourceProject.canonicalUrl,
      status: "proposed",
    });
  });

  it("creates a campaign with common fields and no extension fields", async () => {
    const user = userEvent.setup();
    renderWithMui(<ProjectsAdminApp />);
    await screen.findByText("Projeto sintético");

    await user.click(screen.getByRole("button", { name: "Novo projeto" }));
    await user.click(screen.getByRole("combobox", { name: "Categoria" }));
    await user.click(await screen.findByRole("option", { name: "Campanhas comunitárias" }));
    await user.type(screen.getByLabelText(/^Nome/), "Campanha de inverno");
    await user.click(screen.getByRole("combobox", { name: "Entidade" }));
    await user.click(await screen.findByRole("option", { name: entity.name }));
    await user.type(screen.getByLabelText("Resumo"), "Arrecadação de agasalhos.");
    await user.type(screen.getByLabelText("URL canônica"), "https://tisocial.org.br/blog/inverno");
    expect(screen.queryByLabelText("Mentor principal")).not.toBeInTheDocument();
    expect(screen.queryByLabelText("ODS principal")).not.toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Salvar proposta" }));

    await waitFor(() => expect(call("/projects", "POST")).toBeDefined());
    const payload = JSON.parse(String(call("/projects", "POST")?.[1]?.body));
    expect(payload).toMatchObject({
      name: "Campanha de inverno",
      entityId: entity.id,
      status: "proposed",
      category: "campaign",
      kind: null,
      summary: "Arrecadação de agasalhos.",
      canonicalUrl: "https://tisocial.org.br/blog/inverno",
    });
    expect(payload).not.toHaveProperty("odsPrimary");
    expect(payload).not.toHaveProperty("mentorMemberId");
    expect(payload).not.toHaveProperty("schedule");
  });

  it("preserves mentors and resources when saving an existing project as proposed", async () => {
    const user = userEvent.setup();
    renderWithMui(<ProjectsAdminApp />);

    await user.click(await screen.findByRole("button", { name: "Editar" }));
    expect(screen.getByLabelText("Justificativa")).toHaveValue("Justificativa");
    expect(screen.getByLabelText("Mentor principal")).toHaveValue("Ana (@ana)");
    expect(screen.getByText("Bruno (@bruno)")).toBeInTheDocument();
    expect(screen.getByLabelText("Nome do parceiro 1")).toHaveValue("Parceiro");
    expect(
      (
        screen.getByLabelText("Total do item 1") as HTMLInputElement
      ).value.replace(/\s/g, " "),
    ).toBe("R$ 21,00");
    await user.click(screen.getByRole("button", { name: "Salvar proposta" }));

    await waitFor(() =>
      expect(call(`/projects/${project.id}`, "PATCH")).toBeDefined(),
    );
    expect(
      JSON.parse(String(call(`/projects/${project.id}`, "PATCH")?.[1]?.body)),
    ).toMatchObject({
      status: "proposed",
      name: project.name,
      entityId: entity.id,
      totalHours: 4,
      schedule: [{ numero: 1, descricao: "Encontro inicial", carga: 4 }],
      mentorMemberId: "70c0d1d0-8fd6-477d-b59c-eb48f37a1f18",
      coMentors: ["co-1"],
      supportPartners: [{ nome: "Parceiro", cnpj: "12.345.678/0001-90" }],
      budget: {
        itens: [
          {
            descricao: "Material",
            quantidade: 2,
            unidadeMedida: "pacote",
            valorUnitario: 10.5,
            valorTotalItem: 21,
          },
        ],
        totalGeral: 21,
      },
      attachments: ["https://drive.google.com/file/d/abc"],
    });
  });

  it("blocks a non-HTTPS attachment before calling the API", async () => {
    const user = userEvent.setup();
    renderWithMui(<ProjectsAdminApp />);

    await user.click(await screen.findByRole("button", { name: "Editar" }));
    const attachment = screen.getByLabelText("URL do anexo 1");
    await user.clear(attachment);
    await user.type(attachment, "http://drive.google.com/file/d/abc");
    await user.click(screen.getByRole("button", { name: "Salvar proposta" }));

    expect(
      await screen.findByText("Os anexos devem usar URLs HTTPS válidas."),
    ).toBeInTheDocument();
    expect(call(`/projects/${project.id}`, "PATCH")).toBeUndefined();
  });

  it("keeps the dialog open with the storage allowlist error", async () => {
    mocks.authFetch.mockImplementation(
      async (path: string, init?: RequestInit) => {
        if (path.startsWith("/projects?")) {
          return listResponse([project]);
        }
        if (path.startsWith("/entities?")) {
          return listResponse([entity]);
        }
        if (path === `/projects/${project.id}` && init?.method === "PATCH") {
          return jsonResponse(
            { message: "URL de comprovante fora da allowlist." },
            { status: 400 },
          );
        }
        return jsonResponse(project);
      },
    );
    const user = userEvent.setup();
    renderWithMui(<ProjectsAdminApp />);

    await user.click(await screen.findByRole("button", { name: "Editar" }));
    await user.click(screen.getByRole("button", { name: "Salvar proposta" }));

    expect(
      await screen.findByText("URL de comprovante fora da allowlist."),
    ).toBeInTheDocument();
    expect(screen.getByLabelText("URL do anexo 1")).toBeInTheDocument();
  });

  it("shows the owner-transition error returned to a non-owner director", async () => {
    mocks.authFetch.mockImplementation(
      async (path: string, init?: RequestInit) => {
        if (path.startsWith("/projects?")) {
          return listResponse([project]);
        }
        if (path.startsWith("/entities?")) {
          return listResponse([entity]);
        }
        return jsonResponse(
          {
            message: "A transição exige admin ou o diretor criador do projeto.",
          },
          { status: 403 },
        );
      },
    );
    const user = userEvent.setup();
    renderWithMui(<ProjectsAdminApp />);

    await user.click(await screen.findByRole("button", { name: "Ativar" }));
    await user.click(
      await screen.findByRole("button", { name: "Ativar projeto" }),
    );

    expect(await screen.findByRole("alert")).toHaveTextContent(
      "A transição exige admin ou o diretor criador do projeto.",
    );
    expect(
      JSON.parse(String(call(`/projects/${project.id}`, "PATCH")?.[1]?.body)),
    ).toEqual({ status: "active" });
  });

  it("filters the unified catalog and loads entities from every page", async () => {
    const campaignProject = { ...openSourceProject, id: "campaign-1", category: "campaign", kind: null, name: "Campanha" };
    const programProject = { ...openSourceProject, id: "program-1", category: "program", kind: "programa", name: "Universitário" };
    mocks.authFetch.mockImplementation(async (path: string) => {
      if (path.startsWith("/projects?")) {
        return jsonResponse({
          data: [project, programProject, campaignProject, openSourceProject],
          total: 4,
          page: 1,
          totalPages: 1,
          limit: 50,
        });
      }
      if (path === "/entities?page=1&limit=50") {
        return jsonResponse({ data: [entity], total: 2, page: 1, totalPages: 2, limit: 50 });
      }
      if (path === "/entities?page=2&limit=50") {
        return jsonResponse({ data: [secondEntity], total: 2, page: 2, totalPages: 2, limit: 50 });
      }
      return jsonResponse(project);
    });
    const user = userEvent.setup();
    renderWithMui(<ProjectsAdminApp />);

    expect(await screen.findByText("Campanhas comunitárias")).toBeInTheDocument();
    expect(screen.getAllByText("Open Source").length).toBeGreaterThan(0);
    expect(screen.getAllByText("Programas").length).toBeGreaterThan(0);
    expect(screen.getAllByText("Projetos de extensão").length).toBeGreaterThan(0);
    await user.click(screen.getByRole("combobox", { name: "Filtrar por entidade" }));
    expect(await screen.findByRole("option", { name: secondEntity.name })).toBeInTheDocument();
    await user.click(screen.getByRole("option", { name: secondEntity.name }));
    await user.click(screen.getByRole("tab", { name: "Open Source" }));
    await waitFor(() => expect(mocks.authFetch).toHaveBeenCalledWith(
      expect.stringContaining("category=open_source"),
    ));
    await user.click(screen.getByRole("tab", { name: "Todas as categorias" }));
    await waitFor(() => expect(mocks.authFetch).toHaveBeenCalledWith(
      expect.stringContaining("category=all"),
    ));
  });

  it("retries a list error and offers a useful empty state", async () => {
    let attempts = 0;
    mocks.authFetch.mockImplementation(async (path: string) => {
      if (path.startsWith("/projects?")) {
        attempts += 1;
        if (attempts === 1) return jsonResponse({ message: "Falha temporária" }, { status: 500 });
        return jsonResponse({ data: [], total: 0, page: 1, totalPages: 0, limit: 50 });
      }
      if (path.startsWith("/entities?")) {
        return listResponse([entity]);
      }
      return jsonResponse(project);
    });
    const user = userEvent.setup();
    renderWithMui(<ProjectsAdminApp />);

    await user.click(await screen.findByRole("button", { name: "Tentar novamente" }));
    expect(await screen.findByText("Nenhum projeto encontrado. Crie o primeiro projeto para começar.")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Novo projeto" })).toBeInTheDocument();
  });

  it("formats complete and open project periods without raw ISO or null", async () => {
    const { unmount } = renderWithMui(<ProjectsAdminApp />);

    expect(await screen.findByText("10/03/2027 a 10/04/2027")).toBeInTheDocument();
    expect(screen.queryByText(/2027-03-10/)).not.toBeInTheDocument();
    expect(screen.queryByText(/null/)).not.toBeInTheDocument();
    unmount();

    mocks.authFetch.mockImplementation(async (path: string) => {
      if (path.startsWith("/projects?")) {
        return listResponse([{ ...project, endsAt: null }]);
      }
      if (path.startsWith("/entities?")) {
        return listResponse([entity]);
      }
      return jsonResponse(project);
    });
    renderWithMui(<ProjectsAdminApp />);

    expect(await screen.findByText("a partir de 10/03/2027")).toBeInTheDocument();
    expect(screen.queryByText(/null/)).not.toBeInTheDocument();
  });

  it("confirms activation in a modal: cancel performs no mutation, confirm patches exactly once", async () => {
    await confirmTransitionInModal({
      action: "Ativar",
      confirmLabel: "Ativar projeto",
      expectedStatus: "active",
    });
  });

  it("confirms cancellation in a destructive modal without mutating on cancel", async () => {
    await confirmTransitionInModal({
      action: "Cancelar",
      confirmLabel: "Cancelar projeto",
      expectedStatus: "canceled",
    });
  });

  it.each(["active", "finished"] as const)(
    "edits a published (%s) project by the same ID without sending a status",
    async (status) => {
      const published = { ...project, status };
      mocks.authFetch.mockImplementation(async (path: string) => {
        if (path.startsWith("/projects?")) return listResponse([published]);
        if (path.startsWith("/entities?")) return listResponse([entity]);
        return jsonResponse(published);
      });
      const user = userEvent.setup();
      renderWithMui(<ProjectsAdminApp />);

      await user.click(await screen.findByRole("button", { name: "Editar" }));
      expect(
        screen.queryByRole("button", { name: "Salvar rascunho" }),
      ).not.toBeInTheDocument();
      expect(
        screen.queryByRole("button", { name: "Salvar proposta" }),
      ).not.toBeInTheDocument();
      const name = screen.getByRole("textbox", { name: "Nome" });
      await user.clear(name);
      await user.type(name, "Projeto renomeado");
      await user.click(
        screen.getByRole("button", { name: "Salvar alterações" }),
      );

      await waitFor(() =>
        expect(call(`/projects/${project.id}`, "PATCH")).toBeDefined(),
      );
      expect(call("/projects", "POST")).toBeUndefined();
      const payload = JSON.parse(
        String(call(`/projects/${project.id}`, "PATCH")?.[1]?.body),
      );
      expect(payload).toMatchObject({
        name: "Projeto renomeado",
        category: "extension",
        mentorMemberId: project.mentor.id,
      });
      expect(payload).not.toHaveProperty("status");
      expect(await screen.findByText(/Alterações salvas\./)).toHaveTextContent(
        /próxima sincronização do snapshot \(manual ou diária\)/,
      );
    },
  );

  it("edits an active open source project preserving its canonical URL", async () => {
    const published = { ...openSourceProject, status: "active" };
    mocks.authFetch.mockImplementation(async (path: string) => {
      if (path.startsWith("/projects?")) return listResponse([published]);
      if (path.startsWith("/entities?")) return listResponse([entity]);
      return jsonResponse(published);
    });
    const user = userEvent.setup();
    renderWithMui(<ProjectsAdminApp />);

    await user.click(await screen.findByRole("button", { name: "Editar" }));
    expect(
      await screen.findByRole("combobox", { name: "Categoria" }),
    ).toHaveAttribute("aria-disabled", "true");
    const summary = screen.getByLabelText(/Resumo/);
    await user.clear(summary);
    await user.type(summary, "Resumo corrigido");
    await user.click(screen.getByRole("button", { name: "Salvar alterações" }));

    await waitFor(() =>
      expect(call(`/projects/${openSourceProject.id}`, "PATCH")).toBeDefined(),
    );
    expect(call("/projects", "POST")).toBeUndefined();
    const payload = JSON.parse(
      String(call(`/projects/${openSourceProject.id}`, "PATCH")?.[1]?.body),
    );
    expect(payload).toMatchObject({
      category: "open_source",
      summary: "Resumo corrigido",
      canonicalUrl: openSourceProject.canonicalUrl,
    });
    expect(payload).not.toHaveProperty("status");
  });

  it("keeps the publication rules when editing a published project", async () => {
    const published = { ...openSourceProject, status: "active" };
    mocks.authFetch.mockImplementation(async (path: string) => {
      if (path.startsWith("/projects?")) return listResponse([published]);
      if (path.startsWith("/entities?")) return listResponse([entity]);
      return jsonResponse(published);
    });
    const user = userEvent.setup();
    renderWithMui(<ProjectsAdminApp />);

    await user.click(await screen.findByRole("button", { name: "Editar" }));
    await user.clear(screen.getByLabelText(/Resumo/));
    await user.click(screen.getByRole("button", { name: "Salvar alterações" }));

    expect(await screen.findByText(/Informe o resumo\./)).toBeInTheDocument();
    expect(
      call(`/projects/${openSourceProject.id}`, "PATCH"),
    ).toBeUndefined();
  });

  it("does not offer editing for a canceled project", async () => {
    mocks.authFetch.mockImplementation(async (path: string) => {
      if (path.startsWith("/projects?")) {
        return listResponse([{ ...project, status: "canceled" }]);
      }
      return listResponse([entity]);
    });
    renderWithMui(<ProjectsAdminApp />);

    await screen.findByText("Projeto sintético");
    expect(
      screen.queryByRole("button", { name: "Editar" }),
    ).not.toBeInTheDocument();
  });

  it("finalizes an active project with a report", async () => {
    mocks.authFetch.mockImplementation(
      async (path: string, init?: RequestInit) => {
        if (path.startsWith("/projects?")) {
          return listResponse([{ ...project, status: "active" }]);
        }
        if (path.startsWith("/entities?")) {
          return listResponse([entity]);
        }
        return jsonResponse({ ...project, status: "finished" });
      },
    );
    const user = userEvent.setup();
    renderWithMui(<ProjectsAdminApp />);

    await user.click(await screen.findByRole("button", { name: "Finalizar" }));
    await user.type(
      screen.getByLabelText(/URL do relatório/),
      "https://github.com/codaqui/institucional/discussions/42",
    );
    await user.click(
      screen.getByRole("button", { name: "Confirmar finalização" }),
    );

    await waitFor(() =>
      expect(call(`/projects/${project.id}`, "PATCH")).toBeDefined(),
    );
    expect(
      JSON.parse(String(call(`/projects/${project.id}`, "PATCH")?.[1]?.body)),
    ).toEqual({
      status: "finished",
      reportDiscussionUrl:
        "https://github.com/codaqui/institucional/discussions/42",
    });
  });
});
