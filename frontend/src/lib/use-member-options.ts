import { useEffect, useState } from "react";

/** Membro devolvido por `GET /mentorship/member-options`. */
export interface MemberOption {
  id: string;
  name: string;
  githubHandle: string;
  avatarUrl: string | null;
}

export const memberOptionLabel = (member: MemberOption) =>
  `${member.name} (@${member.githubHandle})`;

type AuthFetch = (path: string, init?: RequestInit) => Promise<Response>;

/**
 * Busca de membros por nome ou handle, 300 ms depois da última tecla.
 * Só a resposta da busca mais recente chega em `results`: a de um termo
 * anterior que demore mais é descartada, para a lista nunca mostrar gente de
 * outra busca.
 */
export function useMemberOptions(authFetch: AuthFetch, query: string) {
  const [results, setResults] = useState<MemberOption[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    let active = true;
    const timer = window.setTimeout(async () => {
      setLoading(true);
      setError("");
      try {
        const response = await authFetch(
          `/mentorship/member-options?search=${encodeURIComponent(query.trim())}`,
        );
        if (!response.ok) throw new Error("search failed");
        const data = (await response.json()) as MemberOption[];
        if (active) setResults(Array.isArray(data) ? data : []);
      } catch {
        if (active) setError("Não foi possível buscar membros.");
      } finally {
        if (active) setLoading(false);
      }
    }, 300);
    return () => {
      active = false;
      window.clearTimeout(timer);
    };
  }, [authFetch, query]);

  return { results, loading, error };
}
