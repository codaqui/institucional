import { useCallback, useEffect, useState } from "react";
import { useAuth } from "./use-auth";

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
      const data = (await response.json()) as {
        managed?: unknown[];
        external?: unknown[];
      } | null;
      const managed = Array.isArray(data?.managed) ? data.managed : [];
      const external = Array.isArray(data?.external) ? data.external : [];
      setHasAccess(managed.length + external.length > 0);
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
