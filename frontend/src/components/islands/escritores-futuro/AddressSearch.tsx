import { useEffect, useId, useRef, useState } from "react";
import Alert from "@mui/material/Alert";
import Box from "@mui/material/Box";
import Button from "@mui/material/Button";
import Paper from "@mui/material/Paper";
import TextField from "@mui/material/TextField";
import Typography from "@mui/material/Typography";

import {
  OSM_COPYRIGHT_URL,
  searchAddress,
  type OsmSearchResult,
} from "../../../lib/escritores-futuro/osm-search";

export const OSM_SEARCH_MIN_INTERVAL_MS = 1000;
export const OSM_SEARCH_TIMEOUT_MS = 8000;

export interface AddressSearchProps {
  onSelect: (result: OsmSearchResult) => void;
  fetcher?: typeof fetch;
  endpoint?: string;
}

export function AddressSearch({
  onSelect,
  fetcher,
  endpoint,
}: Readonly<AddressSearchProps>) {
  const inputId = useId();
  const headingId = useId();
  const privacyId = `${inputId}-privacy`;
  const hintId = `${inputId}-hint`;

  const [query, setQuery] = useState("");
  const [results, setResults] = useState<OsmSearchResult[]>([]);
  const [loading, setLoading] = useState(false);
  const [hasSearched, setHasSearched] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [rateNotice, setRateNotice] = useState(false);
  const [selectedMessage, setSelectedMessage] = useState<string | null>(null);

  const lastRequestAtRef = useRef<number>(Number.NEGATIVE_INFINITY);
  const activeControllerRef = useRef<AbortController | null>(null);

  useEffect(() => {
    return () => {
      const controller = activeControllerRef.current;
      activeControllerRef.current = null;
      controller?.abort();
    };
  }, []);

  async function handleSearch() {
    const trimmed = query.trim();
    if (!trimmed) return;

    const now = Date.now();
    if (now - lastRequestAtRef.current < OSM_SEARCH_MIN_INTERVAL_MS) {
      setRateNotice(true);
      return;
    }

    lastRequestAtRef.current = now;
    setRateNotice(false);
    setSelectedMessage(null);

    activeControllerRef.current?.abort();
    const controller = new AbortController();
    activeControllerRef.current = controller;

    setLoading(true);
    setErrorMessage(null);
    setHasSearched(true);

    const timeoutId = setTimeout(() => {
      controller.abort();
    }, OSM_SEARCH_TIMEOUT_MS);

    try {
      const found = await searchAddress(trimmed, {
        ...(fetcher ? { fetcher } : {}),
        ...(endpoint ? { endpoint } : {}),
        signal: controller.signal,
      });
      if (activeControllerRef.current !== controller) return;
      setResults(found);
    } catch {
      if (activeControllerRef.current !== controller) return;
      setResults([]);
      setErrorMessage(
        "Não foi possível buscar o endereço agora. Verifique sua conexão com a internet ou tente novamente em instantes. A busca foi interrompida ou excedeu o tempo de espera; você pode continuar preenchendo endereço, bairro e coordenadas manualmente abaixo ou marcar que ainda não sabe o local.",
      );
    } finally {
      clearTimeout(timeoutId);
      if (activeControllerRef.current === controller) {
        setLoading(false);
        activeControllerRef.current = null;
      }
    }
  }

  function handleSelectResult(result: OsmSearchResult) {
    onSelect(result);
    setSelectedMessage(`Endereço escolhido: ${result.displayName}. Você pode ajustar os campos manuais abaixo.`);
  }

  const zeroResults =
    hasSearched && !loading && !errorMessage && results.length === 0;
  let statusText = "";
  if (loading) {
    statusText = "Buscando endereço no OpenStreetMap. Aguarde o retorno do serviço.";
  } else if (rateNotice) {
    statusText =
      "Aguarde um instante antes de fazer uma nova busca para respeitar o limite de uma consulta por segundo.";
  } else if (selectedMessage) {
    statusText = selectedMessage;
  } else if (zeroResults) {
    statusText =
      "Nenhum endereço encontrado no OpenStreetMap para esta consulta. Tente outro nome de rua ou preencha o local manualmente nos campos abaixo.";
  }

  return (
    <Box component="section" aria-labelledby={headingId} sx={{ mb: 4 }}>
      <Typography component="h3" id={headingId} variant="h6" sx={{ mb: 1.5 }}>
        Consulta aberta no OpenStreetMap
      </Typography>

      <Typography id={privacyId} variant="body2" color="text.secondary" sx={{ mb: 2 }}>
        Antes de buscar: somente o texto digitado neste campo será enviado ao OpenStreetMap
        (serviço público Nominatim) para procurar endereços no Brasil. Nenhuma outra resposta
        dos capítulos é enviada. A consulta acontece somente por sua ação explícita (sem busca
        automática ao digitar), respeitando o limite de uma consulta por segundo. Se a busca
        falhar ou demorar demais, os campos manuais e “ainda não sei o local” continuam disponíveis.
      </Typography>

      <Box
        sx={{
          display: "flex",
          flexDirection: { xs: "column", sm: "row" },
          alignItems: { xs: "stretch", sm: "flex-start" },
          gap: 2,
        }}
      >
        <TextField
          id={inputId}
          name="address-search-query"
          label="Buscar endereço"
          type="search"
          fullWidth
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === "Enter") {
              event.preventDefault();
              void handleSearch();
            }
          }}
          slotProps={{
            htmlInput: {
              "aria-describedby": `${privacyId} ${hintId}`,
            },
            input: {
              sx: { fontSize: "16px", lineHeight: 1.5 },
            },
          }}
        />
        <Button
          type="button"
          variant="outlined"
          onClick={() => void handleSearch()}
          disabled={query.trim().length === 0}
          aria-busy={loading}
          sx={{ minHeight: "48px", px: 3, flexShrink: 0 }}
        >
          Buscar
        </Button>
      </Box>

      <Typography id={hintId} variant="body2" color="text.secondary" sx={{ mt: 1 }}>
        Dica: informe rua, número e cidade. Não digite nomes de pessoas ou dados pessoais na busca.
      </Typography>

      {errorMessage ? (
        <Alert severity="error" sx={{ mt: 2.5 }}>
          {errorMessage}
        </Alert>
      ) : null}

      {statusText ? (
        <Typography
          role="status"
          aria-live="polite"
          variant="body2"
          color="text.secondary"
          sx={{ mt: 2 }}
        >
          {statusText}
        </Typography>
      ) : null}

      {results.length > 0 ? (
        <Box
          component="ul"
          aria-label="Endereços encontrados no OpenStreetMap"
          aria-busy={loading}
          sx={{
            listStyle: "none",
            m: 0,
            p: 0,
            mt: 2.5,
            display: "grid",
            gap: 2,
          }}
        >
          {results.map((result) => (
            <Paper
              key={`${result.placeId}-${result.point[0]}-${result.point[1]}`}
              component="li"
              variant="outlined"
              sx={{
                p: 2,
                borderColor: "var(--cq-border-default)",
                bgcolor: "var(--cq-bg-surface)",
              }}
            >
              <Typography variant="body2" sx={{ color: "text.primary", mb: 1.5 }}>
                {result.displayName}
              </Typography>
              <Button
                type="button"
                variant="outlined"
                size="small"
                aria-label={`Usar este endereço: ${result.displayName}`}
                onClick={() => handleSelectResult(result)}
                sx={{ minHeight: "48px" }}
              >
                Usar este endereço
              </Button>
            </Paper>
          ))}
        </Box>
      ) : null}

      <Typography variant="caption" component="p" color="text.secondary" sx={{ mt: 2, mb: 0 }}>
        ©{" "}
        <a href={OSM_COPYRIGHT_URL} target="_blank" rel="noopener noreferrer">
          OpenStreetMap
        </a>{" "}
        contributors
      </Typography>
    </Box>
  );
}

export default AddressSearch;
