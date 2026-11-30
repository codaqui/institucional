import { useEffect, useState } from "react";
import Typography from "@mui/material/Typography";

export type SnapshotPath =
  | "/projects/index.json"
  | "/announcements/index.json"
  | "/communities/index.json";

interface SnapshotStatusProps {
  readonly path: SnapshotPath;
}

const SNAPSHOT_DATE_FORMATTER = new Intl.DateTimeFormat("pt-BR", {
  dateStyle: "long",
  timeZone: "UTC",
});

/**
 * Informa quando o conteúdo público do portal foi gerado, a partir do
 * `generatedAt` do snapshot estático same-origin. Ausência ou falha do
 * snapshot omite o status em vez de inventar uma data.
 */
export default function SnapshotStatus({ path }: SnapshotStatusProps) {
  const [generatedAt, setGeneratedAt] = useState<string | null>(null);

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
        if (typeof value !== "string" || Number.isNaN(Date.parse(value))) {
          return;
        }
        setGeneratedAt(value);
      })
      .catch(() => {
        if (active) setGeneratedAt(null);
      });
    return () => {
      active = false;
    };
  }, [path]);

  if (!generatedAt) return null;

  return (
    <Typography component="p" variant="body2" color="text.secondary">
      Conteúdo público atualizado em{" "}
      <time dateTime={generatedAt}>
        {SNAPSHOT_DATE_FORMATTER.format(new Date(generatedAt))}
      </time>
      .
    </Typography>
  );
}
