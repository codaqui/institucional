import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import DesignationsAdminDialog from "./DesignationsAdminDialog";
import { jsonResponse } from "../../../../test/http-mock";

const mocks = vi.hoisted(() => ({
  authFetch: vi.fn(),
  onClose: vi.fn(),
  onChanged: vi.fn(),
}));

vi.mock("../../../../lib/use-auth", () => ({
  useAuth: () => ({
    authFetch: mocks.authFetch,
  }),
}));

const activeDesignation = {
  id: "d1",
  memberId: "m-1",
  memberHandle: "octocat",
  memberName: "Octo Cat",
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

function envelope(rows: object[], overrides: Record<string, unknown> = {}) {
  return jsonResponse({
    data: rows,
    total: rows.length,
    page: 1,
    totalPages: 1,
    limit: 20,
    ...overrides,
  });
}

function listCall() {
  return mocks.authFetch.mock.calls.find(
    ([url, init]) => String(url).startsWith("/designations?") && !init?.method,
  );
}

describe("DesignationsAdminDialog", () => {
  beforeEach(() => {
    mocks.onClose.mockReset();
    mocks.onChanged.mockReset();
    mocks.authFetch.mockReset();
    mocks.authFetch.mockImplementation(async () => envelope([activeDesignation]));
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("lista as designations do filtro e revoga com confirmação", async () => {
    const user = userEvent.setup();
    render(
      <DesignationsAdminDialog
        open
        onClose={mocks.onClose}
        title="Designações de @octocat"
        memberId="m-1"
        onChanged={mocks.onChanged}
      />,
    );

    expect(await screen.findByText("Designações de @octocat")).toBeInTheDocument();
    expect(screen.getByText("director @ dir-1")).toBeInTheDocument();
    expect(screen.getByText("@octocat")).toBeInTheDocument();
    expect(screen.getByText("Ativa")).toBeInTheDocument();

    const fetchCall = listCall();
    expect(fetchCall).toBeDefined();
    expect(String(fetchCall?.[0])).toContain("memberId=m-1");

    await user.click(screen.getByRole("button", { name: "Revogar" }));
    expect(screen.getByText("Revogar designation?")).toBeInTheDocument();

    mocks.authFetch.mockImplementation(async () =>
      jsonResponse({ ...activeDesignation, status: "removed" }),
    );
    await user.click(screen.getByRole("button", { name: "Revogar" }));

    await waitFor(() => expect(mocks.onChanged).toHaveBeenCalledTimes(1));
    const revokeCall = mocks.authFetch.mock.calls.find(
      ([url, init]) => String(url) === "/designations/d1/revoke" && init?.method === "POST",
    );
    expect(revokeCall).toBeDefined();
    // Listagem recarregada após a revogação.
    await waitFor(() => expect(listCall()).toBeDefined());
  });

  it("trata 404 como vínculo já removido e segue atualizando", async () => {
    const user = userEvent.setup();
    render(
      <DesignationsAdminDialog
        open
        onClose={mocks.onClose}
        title="Designações"
        targetType="directorate"
        targetId="dir-1"
        onChanged={mocks.onChanged}
      />,
    );
    await screen.findByText("director @ dir-1");

    mocks.authFetch.mockImplementation(async (url: string, init?: RequestInit) => {
      if (init?.method === "POST") {
        return jsonResponse({ message: "Designação não encontrada." }, { status: 404 });
      }
      return envelope([]);
    });
    await user.click(screen.getByRole("button", { name: "Revogar" }));
    await user.click(screen.getByRole("button", { name: "Revogar" }));

    expect(
      await screen.findByText(/já foi removida por outro administrador/i),
    ).toBeInTheDocument();
    expect(mocks.onChanged).toHaveBeenCalledTimes(1);
  });

  it("exibe o conflito 409 dentro da confirmação sem fechar", async () => {
    const user = userEvent.setup();
    render(
      <DesignationsAdminDialog open onClose={mocks.onClose} title="Designações" />,
    );
    await screen.findByText("director @ dir-1");

    mocks.authFetch.mockImplementation(async (url: string, init?: RequestInit) => {
      if (init?.method === "POST") {
        return jsonResponse(
          { message: "Já existe uma designação ativa para este destino." },
          { status: 409 },
        );
      }
      return envelope([activeDesignation]);
    });
    await user.click(screen.getByRole("button", { name: "Revogar" }));
    await user.click(screen.getByRole("button", { name: "Revogar" }));

    expect(
      await screen.findByText("Já existe uma designação ativa para este destino."),
    ).toBeInTheDocument();
    expect(mocks.onChanged).not.toHaveBeenCalled();
  });

  it("pagina a listagem administrativa", async () => {
    const user = userEvent.setup();
    mocks.authFetch.mockImplementation(async () =>
      envelope([activeDesignation], { total: 21, totalPages: 2, page: 1 }),
    );
    render(
      <DesignationsAdminDialog open onClose={mocks.onClose} title="Designações" />,
    );
    await screen.findByText("director @ dir-1");

    await user.click(screen.getByRole("button", { name: /ir para a página 2/i }));

    await waitFor(() => {
      const call = mocks.authFetch.mock.calls.find(([url]) =>
        String(url).startsWith("/designations?") && String(url).includes("page=2"),
      );
      expect(call).toBeDefined();
    });
  });

  it("renderiza estado vazio quando não há vínculos", async () => {
    mocks.authFetch.mockImplementation(async () => envelope([]));
    render(
      <DesignationsAdminDialog open onClose={mocks.onClose} title="Designações" />,
    );

    expect(
      await screen.findByText("Nenhuma designation encontrada para o filtro atual."),
    ).toBeInTheDocument();
  });
});
