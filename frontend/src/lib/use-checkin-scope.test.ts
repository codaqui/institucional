// @vitest-environment jsdom
// renderHook precisa de DOM; o glob do vitest.config só envia *.test.tsx para
// jsdom, e este arquivo segue o padrão de nome dos testes de hook (.test.ts).
//
// O ponto central do contrato: `hasAccess` espelha o predicado de capacidade
// do CheckinApp — um staff finance (managed com canCheckin=false e sem
// lista/certificados) NÃO ganha navegação de Check-in, enquanto staff
// host/checker e externos com features operacionais continuam tendo.
import { beforeEach, describe, expect, it, vi } from "vitest";
import { renderHook, waitFor } from "@testing-library/react";
import { jsonResponse } from "../test/http-mock";
import { useCheckinScope } from "./use-checkin-scope";

const authState = vi.hoisted(() => ({
  authFetch: vi.fn(),
}));

vi.mock("./use-auth", () => ({
  useAuth: () => ({ authFetch: authState.authFetch }),
}));

const managedHostEvent = {
  id: "evt-host",
  title: "Encontro",
  startAt: "2026-12-07T22:00:00.000Z",
  status: "scheduled",
  canUseList: true,
  canManageCertificates: true,
  canCheckin: true,
};

function scopePayload(managed: unknown[] = [], external: unknown[] = []) {
  authState.authFetch.mockResolvedValue(jsonResponse({ managed, external }));
}

describe("useCheckinScope", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    scopePayload();
  });

  it("staff host local tem acesso (managed com capacidade real)", async () => {
    scopePayload([managedHostEvent]);
    const { result } = renderHook(() => useCheckinScope(true));

    await waitFor(() => expect(result.current.loading).toBe(false));
    expect(result.current.hasAccess).toBe(true);
    expect(authState.authFetch).toHaveBeenCalledWith("/events/checkin-scope");
  });

  it("checker global (só scanner, canUseList=false, canCheckin=true) tem acesso", async () => {
    scopePayload([{ ...managedHostEvent, canUseList: false, canManageCertificates: false }]);
    const { result } = renderHook(() => useCheckinScope(true));

    await waitFor(() => expect(result.current.loading).toBe(false));
    expect(result.current.hasAccess).toBe(true);
  });

  it("staff finance puro (todas as flags false) NÃO tem acesso", async () => {
    scopePayload([
      {
        ...managedHostEvent,
        id: "evt-finance",
        canUseList: false,
        canManageCertificates: false,
        canCheckin: false,
      },
    ]);
    const { result } = renderHook(() => useCheckinScope(true));

    await waitFor(() => expect(result.current.loading).toBe(false));
    expect(result.current.hasAccess).toBe(false);
  });

  it("não esconde acesso legítimo de lista/certificados quando canCheckin está ausente (payload antigo)", async () => {
    const legacy = { ...managedHostEvent } as Record<string, unknown>;
    delete legacy.canCheckin;
    scopePayload([legacy]);
    const { result } = renderHook(() => useCheckinScope(true));

    await waitFor(() => expect(result.current.loading).toBe(false));
    expect(result.current.hasAccess).toBe(true);
  });

  it("evento cancelado não conta como acesso", async () => {
    scopePayload([{ ...managedHostEvent, status: "canceled" }]);
    const { result } = renderHook(() => useCheckinScope(true));

    await waitFor(() => expect(result.current.loading).toBe(false));
    expect(result.current.hasAccess).toBe(false);
  });

  it("externo com check-in ou certificados tem acesso; sem features não", async () => {
    const external = {
      eventKey: "meetup:devparana:abc",
      title: "Meetup Externo",
      features: ["checkin"],
      canUseList: true,
      canManageCertificates: true,
    };
    scopePayload([], [external]);
    const withFeature = renderHook(() => useCheckinScope(true));
    await waitFor(() => expect(withFeature.result.current.loading).toBe(false));
    expect(withFeature.result.current.hasAccess).toBe(true);
    withFeature.unmount();

    scopePayload([], [{ ...external, eventKey: "meetup:devparana:empty", features: [] }]);
    const empty = renderHook(() => useCheckinScope(true));
    await waitFor(() => expect(empty.result.current.loading).toBe(false));
    expect(empty.result.current.hasAccess).toBe(false);
  });

  it("falha de rede deixa hasAccess=false sem rejeitar", async () => {
    authState.authFetch.mockRejectedValue(new Error("offline"));
    const { result } = renderHook(() => useCheckinScope(true));

    await waitFor(() => expect(result.current.loading).toBe(false));
    expect(result.current.hasAccess).toBe(false);
  });

  it("enabled=false não busca e mantém hasAccess=false", async () => {
    scopePayload([managedHostEvent]);
    const { result } = renderHook(() => useCheckinScope(false));

    await waitFor(() => expect(result.current.loading).toBe(false));
    expect(result.current.hasAccess).toBe(false);
    expect(authState.authFetch).not.toHaveBeenCalled();
  });

  it("transição de enabled true→false reseta hasAccess", async () => {
    scopePayload([managedHostEvent]);
    const { result, rerender } = renderHook(
      ({ enabled }) => useCheckinScope(enabled),
      { initialProps: { enabled: true } },
    );
    await waitFor(() => expect(result.current.hasAccess).toBe(true));

    scopePayload([managedHostEvent]);
    rerender({ enabled: false });

    await waitFor(() => expect(result.current.hasAccess).toBe(false));
  });
});
