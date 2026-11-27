import { useCallback, useEffect, useState } from "react";
import { useAuth } from "./use-auth";

interface CheckinScopePayload {
  managed?: Array<{
    status?: string;
    canUseList?: boolean;
    canManageCertificates?: boolean;
    canCheckin?: boolean;
  }>;
  external?: Array<{ features?: string[] }>;
}

/**
 * Mesmo predicado de capacidade do CheckinApp: um evento próprio só conta
 * quando oferece alguma capacidade real (scanner, lista ou certificados) —
 * staff finance recebe o evento com todas as flags false e NÃO deve ganhar
 * navegação de Check-in. Externo conta com feature de check-in ou
 * certificados. Eventos cancelados ficam de fora.
 */
export function hasCheckinCapability(data: CheckinScopePayload | null): boolean {
  const managed = Array.isArray(data?.managed) ? data.managed : [];
  const external = Array.isArray(data?.external) ? data.external : [];
  return (
    managed.some(
      (event) =>
        event.status !== "canceled" &&
        event.status !== "cancelled" &&
        (event.canCheckin !== false ||
          event.canUseList ||
          event.canManageCertificates),
    ) ||
    external.some(
      (activation) =>
        (activation.features ?? []).includes("checkin") ||
        (activation.features ?? []).includes("certificates"),
    )
  );
}

/**
 * Escopo real de check-in do backend (`GET /events/checkin-scope`): cobre
 * quem opera eventos sem role global — staff host/checker por evento e
 * owner/ativador de evento externo. A navegação usa `hasAccess` para mostrar
 * a rota de Check-in; a autorização efetiva continua no backend.
 * Tolera falha de rede: qualquer erro deixa `hasAccess=false` e nunca quebra
 * o menu.
 */
export function useCheckinScope(enabled = true): {
  hasAccess: boolean;
  loading: boolean;
  refresh: () => Promise<void>;
} {
  const { authFetch } = useAuth();
  const [hasAccess, setHasAccess] = useState(false);
  const [loading, setLoading] = useState(true);

  const refresh = useCallback(async () => {
    if (!enabled) {
      setHasAccess(false);
      setLoading(false);
      return;
    }
    setLoading(true);
    try {
      const response = await authFetch("/events/checkin-scope");
      if (!response.ok) {
        setHasAccess(false);
        return;
      }
      const data = (await response.json()) as CheckinScopePayload | null;
      setHasAccess(hasCheckinCapability(data));
    } catch {
      setHasAccess(false);
    } finally {
      setLoading(false);
    }
  }, [authFetch, enabled]);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  return { hasAccess, loading, refresh };
}
