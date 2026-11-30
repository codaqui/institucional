import { useEffect, useState } from "react";
import Typography from "@mui/material/Typography";

export type SnapshotPath =
  | "/projects/index.json"
  | "/announcements/index.json"
  | "/communities/index.json"
  | "/mentors/index.json";

interface SnapshotStatusProps {
  readonly path: SnapshotPath;
  readonly latestMutationAt?: string | null;
}

const SNAPSHOT_DATE_FORMATTER = new Intl.DateTimeFormat("pt-BR", {
  dateStyle: "long",
  timeZone: "UTC",
});

function parseTimestamp(value: string | null): number {
  if (!value) return Number.NaN;
  return Date.parse(value);
}

/**
 * Informa quando o conteúdo público do portal foi gerado, a partir do
 * `generatedAt` do snapshot estático same-origin. Ausência ou falha do
 * snapshot omite o status em vez de inventar uma data.
 *
 * Quando `latestMutationAt` é informado (ex.: alterações de mentoria salvas
 * no admin), compara com o snapshot: alteração posterior ao `generatedAt`
 * vira "Sincronização pendente", deixando claro que salvar não publica na
 * hora e que o conteúdo entra no próximo sync manual ou diário. Snapshot
 * ausente com alteração também sinaliza pendência, sem inventar data; datas
 * inválidas nunca acusam pendência. O status só aparece depois que o fetch
 * do snapshot termina, para não piscar estados prematuros.
 */
export default function SnapshotStatus({ path, latestMutationAt = null }: SnapshotStatusProps) {
  const [generatedAt, setGeneratedAt] = useState<string | null>(null);
  const [settled, setSettled] = useState(false);

  useEffect(() => {
    let active = true;
    fetch(path)
      .then((response) => {
        if (!response.ok) throw new Error("Snapshot indisponível");
        return response.json() as Promise<{ generatedAt?: unknown }>;
      })
      .then((snapshot) => {
        if (!active) return;
        const value = snapshot?.generatedAt;
        if (typeof value === "string" && !Number.isNaN(Date.parse(value))) {
          setGeneratedAt(value);
        }
      })
      .catch(() => {
        if (active) setGeneratedAt(null);
      })
      .finally(() => {
        if (active) setSettled(true);
      });
    return () => {
      active = false;
    };
  }, [path]);

  if (!settled) return null;

  const generatedTime = parseTimestamp(generatedAt);
  const mutationTime = parseTimestamp(latestMutationAt);
  const hasSnapshot = !Number.isNaN(generatedTime);
  const hasMutation = !Number.isNaN(mutationTime);

  if (hasSnapshot && (!hasMutation || mutationTime <= generatedTime)) {
    return (
      <Typography component="p" variant="body2" color="text.secondary">
        Conteúdo público atualizado em{" "}
        <time dateTime={generatedAt ?? undefined}>
          {SNAPSHOT_DATE_FORMATTER.format(new Date(generatedTime))}
        </time>
        .
      </Typography>
    );
  }

  if (hasMutation) {
    return (
      <Typography component="p" variant="body2" color="text.secondary">
        {hasSnapshot
          ? "Sincronização pendente: há alterações salvas que ainda não estão no ar. Salvar não publica na hora — as mudanças entram no ar no próximo sync manual ou na sincronização diária."
          : "Sincronização pendente: ainda não há conteúdo público gerado. Salvar não publica na hora — as alterações entram no ar no próximo sync manual ou na sincronização diária."}
      </Typography>
    );
  }

  return null;
}
