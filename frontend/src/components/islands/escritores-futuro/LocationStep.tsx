import { useEffect, useRef, useState, type SyntheticEvent } from "react";
import Alert from "@mui/material/Alert";
import Box from "@mui/material/Box";
import Button from "@mui/material/Button";
import Checkbox from "@mui/material/Checkbox";
import FormControlLabel from "@mui/material/FormControlLabel";
import Paper from "@mui/material/Paper";
import TextField from "@mui/material/TextField";
import Typography from "@mui/material/Typography";

import type {
  MunicipalDatasetStatus,
  MunicipalFeature,
  MunicipalGeometry,
} from "../../../lib/escritores-futuro/geojson";
import type { LocationData } from "../../../lib/escritores-futuro/types";
import AddressSearch from "./AddressSearch";
import MunicipalMap from "./MunicipalMap";
import type { StepProps } from "./OnboardingShell";

export type { StepProps } from "./OnboardingShell";
export { OSM_SEARCH_TIMEOUT_MS } from "./AddressSearch";
export type MunicipalPropertyFeature = MunicipalFeature;

export interface LocationStepProps extends StepProps {
  features: MunicipalPropertyFeature[];
  updatedAt: string | null;
  status?: MunicipalDatasetStatus;
  notice?: string | null;
  fetcher?: typeof fetch;
  endpoint?: string;
}

const INPUT_FONT_SX = { fontSize: "16px", lineHeight: 1.5 } as const;

interface CoordinatePairState {
  longitude: string;
  latitude: string;
}

function pointToCoordinates(point: [number, number] | null): CoordinatePairState {
  if (!point) return { longitude: "", latitude: "" };
  return { longitude: String(point[0]), latitude: String(point[1]) };
}

function parseAxisValue(raw: string, min: number, max: number): number | null {
  const trimmed = raw.trim().replace(",", ".");
  if (!trimmed) return null;
  const value = Number(trimmed);
  if (!Number.isFinite(value) || value < min || value > max) return null;
  return value;
}

function parseCoordinatePair(longitudeRaw: string, latitudeRaw: string): [number, number] | null {
  const longitude = parseAxisValue(longitudeRaw, -180, 180);
  const latitude = parseAxisValue(latitudeRaw, -90, 90);
  if (longitude === null || latitude === null) return null;
  return [longitude, latitude];
}

function samePoint(
  a: [number, number] | null,
  b: [number, number] | null,
): boolean {
  if (a === null || b === null) return a === b;
  return a[0] === b[0] && a[1] === b[1];
}

function averageRing(ring: unknown): [number, number] | null {
  if (!Array.isArray(ring) || ring.length === 0) return null;
  let sumLon = 0;
  let sumLat = 0;
  let count = 0;
  for (const item of ring) {
    if (!Array.isArray(item) || item.length < 2) continue;
    const [lon, lat] = item;
    if (typeof lon !== "number" || typeof lat !== "number") continue;
    if (!Number.isFinite(lon) || !Number.isFinite(lat)) continue;
    sumLon += lon;
    sumLat += lat;
    count += 1;
  }
  if (count === 0) return null;
  return [sumLon / count, sumLat / count];
}

export function pointFromMunicipalGeometry(
  geometry: MunicipalGeometry | null,
): [number, number] | null {
  if (!geometry) return null;
  if (geometry.type === "Point") {
    return parseCoordinatePair(
      String(geometry.coordinates[0]),
      String(geometry.coordinates[1]),
    );
  }
  if (geometry.type === "Polygon") {
    return averageRing(geometry.coordinates[0]);
  }
  return averageRing(geometry.coordinates[0]?.[0] ?? null);
}

function formatRegistration(value: string | number | undefined): string {
  if (typeof value === "number" && Number.isFinite(value)) return String(value);
  if (typeof value === "string") return value.trim();
  return "";
}

export function composeLocationQ75(location: LocationData): string {
  if (location.status === "unknown") return "";

  const text = location.text.trim();
  const address = location.address.trim();
  const neighborhood = location.neighborhood.trim();
  const reference = location.reference.trim();

  const parts: string[] = [];
  if (text) parts.push(text);

  const details: string[] = [];
  if (address && !text.includes(address)) details.push(address);
  if (neighborhood && !text.includes(neighborhood)) details.push(`bairro ${neighborhood}`);
  if (details.length > 0) parts.push(details.join(", "));

  if (reference && !text.includes(reference)) parts.push(`Referência: ${reference}`);
  return parts.join(". ");
}

export function LocationStep({
  draft,
  dispatch,
  errors,
  onContinue,
  onBack,
  features,
  updatedAt,
  status,
  notice,
  fetcher,
  endpoint,
}: LocationStepProps) {
  const [formState, setFormState] = useState(() => ({
    location: draft.location,
    ...pointToCoordinates(draft.location.point),
  }));
  const [lastDraftLocation, setLastDraftLocation] = useState<LocationData>(draft.location);

  if (lastDraftLocation !== draft.location) {
    setLastDraftLocation(draft.location);
    setFormState((current) => {
      const stringsPoint = parseCoordinatePair(current.longitude, current.latitude);
      const coordinates =
        stringsPoint && draft.location.point && samePoint(stringsPoint, draft.location.point)
          ? { longitude: current.longitude, latitude: current.latitude }
          : stringsPoint === null && draft.location.point === null
            ? { longitude: current.longitude, latitude: current.latitude }
            : pointToCoordinates(draft.location.point);
      return { location: draft.location, ...coordinates };
    });
  }

  const [submitAttempt, setSubmitAttempt] = useState(0);
  const formRef = useRef<HTMLFormElement | null>(null);
  const focusFirstErrorPendingRef = useRef(false);

  const localLocation = formState.location;
  const textError = errors.find((error) => error.field === "location.text");
  const composedQ75 = composeLocationQ75(localLocation);

  useEffect(() => {
    if (composedQ75 !== draft.concept.q75) {
      dispatch({ type: "setConcept", field: "q75", value: composedQ75 });
    }
  }, [composedQ75, draft.concept.q75, dispatch]);

  useEffect(() => {
    if (!focusFirstErrorPendingRef.current) return;
    if (!textError) {
      focusFirstErrorPendingRef.current = false;
      return;
    }
    const target = formRef.current?.querySelector<HTMLElement>("#location-text");
    if (target) {
      target.focus();
      focusFirstErrorPendingRef.current = false;
    }
  }, [submitAttempt, errors, textError]);

  function updateLocation(patch: Partial<LocationData>, clearFocusFlag = true) {
    if (clearFocusFlag) focusFirstErrorPendingRef.current = false;
    setFormState((current) => ({
      ...current,
      location: { ...current.location, ...patch },
    }));
    dispatch({ type: "setLocation", value: patch });
  }

  function handleCoordinateChange(which: "longitude" | "latitude", raw: string) {
    focusFirstErrorPendingRef.current = false;
    const nextLongitude = which === "longitude" ? raw : formState.longitude;
    const nextLatitude = which === "latitude" ? raw : formState.latitude;
    const parsed = parseCoordinatePair(nextLongitude, nextLatitude);
    const previousPoint = formState.location.point;

    if (parsed) {
      setFormState((current) => ({
        ...current,
        longitude: nextLongitude,
        latitude: nextLatitude,
        location: {
          ...current.location,
          point: parsed,
          status: "known",
          source: "manual",
          propertyId: null,
          geometry: null,
          registration: "",
        },
      }));
      if (
        !previousPoint ||
        previousPoint[0] !== parsed[0] ||
        previousPoint[1] !== parsed[1] ||
        formState.location.source !== "manual" ||
        formState.location.propertyId !== null
      ) {
        dispatch({
          type: "setLocation",
          value: {
            point: parsed,
            status: "known",
            source: "manual",
            propertyId: null,
            geometry: null,
            registration: "",
          },
        });
      }
      return;
    }

    setFormState((current) => ({
      ...current,
      longitude: nextLongitude,
      latitude: nextLatitude,
      location:
        current.location.point === null
          ? current.location
          : { ...current.location, point: null },
    }));
    if (previousPoint !== null) {
      dispatch({ type: "setLocation", value: { point: null } });
    }
  }

  function handleSelectOsmResult(result: {
    displayName: string;
    address: string;
    neighborhood: string;
    point: [number, number];
  }) {
    const nextPoint: [number, number] = [result.point[0], result.point[1]];
    const patch: Partial<LocationData> = {
      status: "known",
      address: result.address || localLocation.address,
      neighborhood: result.neighborhood || localLocation.neighborhood,
      point: nextPoint,
      registration: "",
      propertyId: null,
      geometry: null,
      source: "osm",
      sourceUpdatedAt: null,
      ...(!localLocation.text.trim() ? { text: result.displayName } : {}),
    };
    updateLocation(patch);
  }

  function handleSelectProperty(featureId: string) {
    const feature = features.find((item) => item.id === featureId);
    if (!feature) return;

    const registration = formatRegistration(feature.properties.matricula);
    const endereco =
      typeof feature.properties.endereco === "string"
        ? feature.properties.endereco.trim()
        : "";
    const point = pointFromMunicipalGeometry(feature.geometry) ?? localLocation.point;
    const featureUpdatedAt =
      typeof feature.properties.atualizadoEm === "string" && feature.properties.atualizadoEm.trim()
        ? feature.properties.atualizadoEm
        : null;

    updateLocation({
      status: "known",
      address: endereco || localLocation.address,
      point,
      registration,
      propertyId: feature.id,
      geometry: feature.geometry,
      source: "municipal",
      sourceUpdatedAt: updatedAt ?? featureUpdatedAt,
      ...(!localLocation.text.trim() && endereco ? { text: endereco } : {}),
    });
  }

  function handleSubmit(event: SyntheticEvent<HTMLFormElement>) {
    event.preventDefault();
    const stringsPoint = parseCoordinatePair(formState.longitude, formState.latitude);
    if (!stringsPoint && localLocation.point !== null) {
      dispatch({ type: "setLocation", value: { point: null } });
    }

    const composto = composeLocationQ75(localLocation);
    if (composto !== draft.concept.q75) {
      dispatch({ type: "setConcept", field: "q75", value: composto });
    }

    focusFirstErrorPendingRef.current = true;
    setSubmitAttempt((count) => count + 1);
    onContinue();
  }

  const longitudeInvalid =
    formState.longitude.trim().length > 0 &&
    parseAxisValue(formState.longitude, -180, 180) === null;
  const latitudeInvalid =
    formState.latitude.trim().length > 0 &&
    parseAxisValue(formState.latitude, -90, 90) === null;

  const textHintId = "location-text-hint";
  const textPrivacyId = "location-text-privacy";
  const textErrorId = "location-text-error";
  const textDescribedBy = [
    textHintId,
    textPrivacyId,
    ...(textError ? [textErrorId] : []),
  ].join(" ");

  return (
    <Box
      component="form"
      ref={formRef}
      onSubmit={handleSubmit}
      noValidate
      aria-labelledby="location-step-heading"
    >
      <Typography
        component="p"
        sx={{
          m: 0,
          mb: 1.5,
          fontSize: "var(--cq-font-size-sm)",
          fontWeight: 700,
          color: "var(--cq-link)",
        }}
      >
        Onde acontece · pergunta 75 do Anexo I
      </Typography>

      <Typography
        component="h2"
        id="location-step-heading"
        variant="h4"
        tabIndex={-1}
        sx={{
          mb: 2,
          fontSize: { xs: "1.75rem", md: "2.25rem" },
          lineHeight: 1.16,
          letterSpacing: "-0.02em",
        }}
      >
        Onde acontece
      </Typography>

      <Typography component="p" color="text.secondary" sx={{ maxWidth: "66ch", mb: 3 }}>
        Pergunta 75: “Onde o problema acontece e onde a ideia seria feita?”. Você pode buscar um
        endereço aberto no OpenStreetMap, escolher um imóvel da base municipal quando publicada ou
        preencher os campos manualmente. Se ainda não souber o local, marque “Ainda não sei o local” e
        siga adiante sem bloqueio.
      </Typography>

      {textError ? (
        <Alert severity="error" role="alert" sx={{ mb: 3.5 }}>
          {textError.message}
        </Alert>
      ) : null}

      <Box sx={{ mb: 3 }}>
        <FormControlLabel
          control={
            <Checkbox
              id="location-unknown-checkbox"
              checked={localLocation.status === "unknown"}
              onChange={(event) =>
                updateLocation({
                  status: event.target.checked ? "unknown" : "known",
                })
              }
              sx={{ p: 1.5 }}
            />
          }
          label="Ainda não sei o local"
          sx={{
            alignItems: "center",
            m: 0,
            "& .MuiFormControlLabel-label": { fontSize: "16px", fontWeight: 600 },
          }}
        />
        {localLocation.status === "unknown" ? (
          <Typography variant="body2" color="text.secondary" sx={{ mt: 1, ml: 6 }}>
            A localização ficará registrada como incerta (“ainda não sei”), sem exigir endereço
            agora. Os campos abaixo continuam livres caso queira preencher algo parcial.
          </Typography>
        ) : null}
      </Box>

      <AddressSearch
        onSelect={handleSelectOsmResult}
        fetcher={fetcher}
        endpoint={endpoint}
      />

      <Box component="section" aria-label="Mapa e imóveis municipais" sx={{ mb: 4 }}>
        <Typography component="h3" variant="h6" sx={{ mb: 1 }}>
          Mapa-base e imóveis municipais
        </Typography>
        <Typography variant="body2" color="text.secondary" sx={{ mb: 2.5 }}>
          Navegue pelo mapa-base do OpenStreetMap e, quando houver camada oficial disponível,
          escolha um imóvel para revisar matrícula, endereço e data de atualização. Dados do mapa
          aberto e dados oficiais municipais são fontes diferentes e aparecem identificados.
        </Typography>
        <MunicipalMap
          features={features}
          updatedAt={updatedAt}
          status={status}
          notice={notice}
          selectedId={localLocation.propertyId}
          onSelect={handleSelectProperty}
        />
      </Box>

      <Box component="section" aria-labelledby="manual-location-heading" sx={{ mb: 3 }}>
        <Typography component="h3" id="manual-location-heading" variant="h6" sx={{ mb: 1.5 }}>
          Descrição e entrada manual do local
        </Typography>
        <Typography variant="body2" color="text.secondary" sx={{ mb: 3 }}>
          Estes campos estão sempre disponíveis, mesmo sem internet, com falha na busca ou sem a
          base municipal publicada. Nenhuma matrícula é criada automaticamente.
        </Typography>

        <Box sx={{ mb: 3 }}>
          <TextField
            id="location-text"
            name="location.text"
            label="Descreva o local"
            required={localLocation.status === "known"}
            fullWidth
            multiline
            minRows={3}
            value={localLocation.text}
            onChange={(event) =>
              updateLocation({ text: event.target.value, status: "known" })
            }
            error={Boolean(textError)}
            slotProps={{
              htmlInput: {
                "aria-describedby": textDescribedBy,
                ...(textError ? { "aria-errormessage": textErrorId } : {}),
              },
              input: { sx: INPUT_FONT_SX },
            }}
          />
          {textError ? (
            <Typography
              id={textErrorId}
              component="p"
              color="error"
              sx={{
                mt: 1,
                mb: 0,
                fontSize: "var(--cq-font-size-sm)",
                fontWeight: 600,
              }}
            >
              {textError.message}
            </Typography>
          ) : null}
          <Typography id={textHintId} variant="body2" color="text.secondary" sx={{ mt: 1 }}>
            Exemplo: “Praças públicas do Jardim Novo, principalmente perto do centro comunitário”.
          </Typography>
          <Typography id={textPrivacyId} variant="body2" color="text.secondary" sx={{ mt: 0.5 }}>
            Privacidade: descreva lugares públicos ou de uso coletivo sem incluir nomes de pessoas,
            documentos ou dados de contato.
          </Typography>
        </Box>

        <Box
          sx={{
            display: "grid",
            gridTemplateColumns: { xs: "1fr", sm: "2fr 1fr" },
            gap: 2.5,
            mb: 3,
          }}
        >
          <TextField
            id="location-address"
            name="location.address"
            label="Endereço"
            fullWidth
            value={localLocation.address}
            onChange={(event) =>
              updateLocation({
                address: event.target.value,
                source: "manual",
                propertyId: null,
                geometry: null,
                registration: "",
              })
            }
            slotProps={{
              htmlInput: { "aria-describedby": "location-address-hint" },
              input: { sx: INPUT_FONT_SX },
            }}
          />
          <TextField
            id="location-neighborhood"
            name="location.neighborhood"
            label="Bairro"
            fullWidth
            value={localLocation.neighborhood}
            onChange={(event) =>
              updateLocation({ neighborhood: event.target.value })
            }
            slotProps={{ input: { sx: INPUT_FONT_SX } }}
          />
        </Box>
        <Typography id="location-address-hint" variant="body2" color="text.secondary" sx={{ mt: -2, mb: 3 }}>
          Informe logradouro e número quando souber, sem identificar moradores ou proprietários.
        </Typography>

        <Box sx={{ mb: 3 }}>
          <TextField
            id="location-reference"
            name="location.reference"
            label="Ponto de referência"
            fullWidth
            value={localLocation.reference}
            onChange={(event) => updateLocation({ reference: event.target.value })}
            slotProps={{
              htmlInput: { "aria-describedby": "location-reference-hint" },
              input: { sx: INPUT_FONT_SX },
            }}
          />
          <Typography id="location-reference-hint" variant="body2" color="text.secondary" sx={{ mt: 1 }}>
            Referência geográfica escolhida para orientar quem lê a proposta. Exemplo: em frente à
            escola municipal, ao lado da praça.
          </Typography>
        </Box>

        <Box sx={{ mb: 3 }}>
          <Typography component="p" variant="subtitle2" sx={{ mb: 1 }}>
            Coordenadas geográficas (opcional, WGS 84)
          </Typography>
          <Box
            sx={{
              display: "grid",
              gridTemplateColumns: { xs: "1fr", sm: "1fr 1fr" },
              gap: 2.5,
            }}
          >
            <TextField
              id="location-longitude"
              name="location.longitude"
              label="Longitude"
              fullWidth
              value={formState.longitude}
              onChange={(event) => handleCoordinateChange("longitude", event.target.value)}
              error={longitudeInvalid}
              slotProps={{
                htmlInput: {
                  inputMode: "decimal",
                  "aria-describedby": "location-coordinates-hint",
                  ...(longitudeInvalid ? { "aria-errormessage": "location-longitude-error" } : {}),
                },
                input: { sx: INPUT_FONT_SX },
              }}
            />
            <TextField
              id="location-latitude"
              name="location.latitude"
              label="Latitude"
              fullWidth
              value={formState.latitude}
              onChange={(event) => handleCoordinateChange("latitude", event.target.value)}
              error={latitudeInvalid}
              slotProps={{
                htmlInput: {
                  inputMode: "decimal",
                  "aria-describedby": "location-coordinates-hint",
                  ...(latitudeInvalid ? { "aria-errormessage": "location-latitude-error" } : {}),
                },
                input: { sx: INPUT_FONT_SX },
              }}
            />
          </Box>
          {longitudeInvalid ? (
            <Typography
              id="location-longitude-error"
              component="p"
              color="error"
              sx={{ mt: 1, mb: 0, fontSize: "var(--cq-font-size-sm)" }}
            >
              Informe uma longitude entre -180 e 180.
            </Typography>
          ) : null}
          {latitudeInvalid ? (
            <Typography
              id="location-latitude-error"
              component="p"
              color="error"
              sx={{ mt: 1, mb: 0, fontSize: "var(--cq-font-size-sm)" }}
            >
              Informe uma latitude entre -90 e 90.
            </Typography>
          ) : null}
          <Typography id="location-coordinates-hint" variant="body2" color="text.secondary" sx={{ mt: 1 }}>
            Use graus decimais com ponto ou vírgula. Exemplo: longitude -51.9386, latitude -23.4253.
            O ponto é gravado na ordem [longitude, latitude].
          </Typography>
          {localLocation.point ? (
            <Typography variant="body2" color="text.secondary" sx={{ mt: 1 }}>
              {`Ponto registrado: longitude ${localLocation.point[0]}, latitude ${localLocation.point[1]}.`}
            </Typography>
          ) : null}
        </Box>

        {localLocation.propertyId !== null || localLocation.registration !== "" ? (
          <Box sx={{ mb: 3 }}>
            <TextField
              id="location-registration"
              name="location.registration"
              label="Matrícula do imóvel"
              fullWidth
              value={localLocation.registration || "Não informada na base municipal"}
              slotProps={{
                input: { readOnly: true, sx: INPUT_FONT_SX },
                htmlInput: { "aria-describedby": "location-registration-hint" },
              }}
            />
            <Typography id="location-registration-hint" variant="body2" color="text.secondary" sx={{ mt: 1 }}>
              Matrícula lida exclusivamente do imóvel selecionado na base municipal; buscas do
              OpenStreetMap não informam matrícula.
            </Typography>
            {localLocation.source === "municipal" && localLocation.sourceUpdatedAt ? (
              <Typography variant="body2" color="text.secondary" sx={{ mt: 0.5 }}>
                {`Atualização da fonte selecionada: ${localLocation.sourceUpdatedAt}.`}
              </Typography>
            ) : null}
          </Box>
        ) : null}

        <Paper
          variant="outlined"
          sx={{
            p: 2.5,
            bgcolor: "var(--cq-bg-surface)",
            borderColor: "var(--cq-border-default)",
          }}
        >
          <Typography component="p" variant="subtitle2" sx={{ mb: 1 }}>
            Como ficará a resposta da pergunta 75
          </Typography>
          <Typography variant="body2" sx={{ m: 0, overflowWrap: "anywhere" }}>
            {composedQ75 ||
              (localLocation.status === "unknown"
                ? "Local ainda não informado (“ainda não sei”). A pergunta 75 não bloqueia a continuação."
                : "Sua descrição e o ponto de referência aparecerão aqui combinados.")}
          </Typography>
        </Paper>
      </Box>

      <Box
        sx={{
          display: "flex",
          flexDirection: { xs: "column", sm: "row" },
          justifyContent: "space-between",
          alignItems: { xs: "stretch", sm: "center" },
          gap: 2,
          mt: 4,
        }}
      >
        <Button
          type="button"
          variant="outlined"
          onClick={onBack}
          sx={{ minHeight: "48px", px: 3 }}
        >
          Voltar
        </Button>
        <Button
          type="submit"
          variant="contained"
          sx={{ minHeight: "48px", px: 3 }}
        >
          Salvar e continuar
        </Button>
      </Box>
    </Box>
  );
}

export default LocationStep;
