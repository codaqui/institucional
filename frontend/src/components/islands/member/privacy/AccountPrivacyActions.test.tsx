import { beforeEach, describe, expect, it, vi } from "vitest";
import { screen } from "@testing-library/react";
import AccountPrivacyActions from "./AccountPrivacyActions";
import { renderWithMui } from "../../../../test/render-mui";
import { jsonResponse } from "../../../../test/http-mock";
import type { AuthUser } from "../../../../lib/auth-client";

const authState = vi.hoisted(() => ({
  user: null as AuthUser | null,
  ready: true,
  isLoggedIn: true,
  authFetch: vi.fn(),
}));

vi.mock("../../../../lib/use-auth", () => ({
  useAuth: () => ({
    user: authState.user,
    ready: authState.ready,
    isLoggedIn: authState.isLoggedIn,
    authFetch: authState.authFetch,
  }),
}));

function makeUser(): AuthUser {
  return {
    sub: "member-1",
    githubId: "gh-1",
    handle: "octocat",
    name: "Monalisa Octocat",
    avatarUrl: "",
    roles: ["membro"],
  };
}

function mockLatestRequest(
  status: "pending" | "canceled" | "completed" | null,
) {
  authState.authFetch.mockImplementation(async (path: string) => {
    if (path === "/members/me/deletion-request") {
      return jsonResponse(
        status
          ? { id: "request-1", status, requestedAt: "2026-11-16T12:00:00.000Z" }
          : null,
      );
    }
    return jsonResponse(null, { status: 404 });
  });
}

describe("AccountPrivacyActions (ciclo da solicitação de exclusão)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    authState.user = makeUser();
  });

  it("anuncia solicitação pendente com opção de cancelar", async () => {
    mockLatestRequest("pending");
    renderWithMui(<AccountPrivacyActions />);

    expect(
      await screen.findByText(
        /solicitação pendente de revisão pela diretoria/i,
      ),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "Cancelar solicitação" }),
    ).toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: "Solicitar exclusão" }),
    ).not.toBeInTheDocument();
  });

  it("anuncia solicitação cancelada e permite nova solicitação", async () => {
    mockLatestRequest("canceled");
    renderWithMui(<AccountPrivacyActions />);

    expect(
      await screen.findByText(/solicitação cancelada/i),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "Solicitar exclusão" }),
    ).toBeInTheDocument();
  });

  it("anuncia solicitação concluída pela diretoria sem oferecer nova solicitação", async () => {
    mockLatestRequest("completed");
    renderWithMui(<AccountPrivacyActions />);

    expect(
      await screen.findByText(
        /solicitação de exclusão concluída pela diretoria/i,
      ),
    ).toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: "Solicitar exclusão" }),
    ).not.toBeInTheDocument();
  });

  it("oferece solicitação quando não existe pedido anterior", async () => {
    mockLatestRequest(null);
    renderWithMui(<AccountPrivacyActions />);

    expect(
      await screen.findByRole("button", { name: "Solicitar exclusão" }),
    ).toBeInTheDocument();
  });
});
