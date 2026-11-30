// @vitest-environment jsdom
// renderHook precisa de DOM; segue o padrão de use-auth-roles.test.ts.
import { describe, expect, it, vi, beforeEach, afterEach } from "vitest";
import { renderHook, waitFor } from "@testing-library/react";
import { act } from "react";
import { useAuth } from "./use-auth";

const baseUser = {
  sub: "uuid",
  githubId: "1",
  handle: "octocat",
  name: "Octo",
  avatarUrl: "https://x",
  roles: ["membro"],
};

function mockAuthMe() {
  const fetchMock = vi.fn(async (url: string) => {
    if (url.endsWith("/auth/me")) {
      return new Response(JSON.stringify(baseUser), { status: 200 });
    }
    throw new Error(`URL inesperada: ${url}`);
  });
  vi.stubGlobal("fetch", fetchMock);
  return fetchMock;
}

describe("useAuth — revalidação no foco da janela", () => {
  beforeEach(() => vi.unstubAllGlobals());
  afterEach(() => vi.unstubAllGlobals());

  it("busca /auth/me novamente quando a janela recebe foco", async () => {
    const fetchMock = mockAuthMe();
    const { result } = renderHook(() => useAuth());
    await waitFor(() => expect(result.current.ready).toBe(true));
    expect(fetchMock).toHaveBeenCalledTimes(1);

    act(() => {
      window.dispatchEvent(new Event("focus"));
    });

    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(2));
  });

  it("atualiza o usuário quando a revalidação de foco retorna dados novos", async () => {
    let roles = ["membro"];
    const fetchMock = vi.fn(async (url: string) => {
      if (url.endsWith("/auth/me")) {
        return new Response(JSON.stringify({ ...baseUser, roles }), {
          status: 200,
        });
      }
      throw new Error(`URL inesperada: ${url}`);
    });
    vi.stubGlobal("fetch", fetchMock);
    const { result } = renderHook(() => useAuth());
    await waitFor(() => expect(result.current.ready).toBe(true));
    expect(result.current.user?.roles).toEqual(["membro"]);

    // Simula grant de designation no backend: roles mudam entre os fetches.
    roles = ["membro", "diretor"];
    act(() => {
      window.dispatchEvent(new Event("focus"));
    });

    await waitFor(() =>
      expect(result.current.user?.roles).toEqual(["membro", "diretor"]),
    );
  });

  it("para de revalidar após o unmount", async () => {
    const fetchMock = mockAuthMe();
    const { result, unmount } = renderHook(() => useAuth());
    await waitFor(() => expect(result.current.ready).toBe(true));

    unmount();
    act(() => {
      window.dispatchEvent(new Event("focus"));
    });

    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });
});
