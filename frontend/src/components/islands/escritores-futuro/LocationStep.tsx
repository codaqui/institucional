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
import {
  composeLocationQ75,
  isValidWgs84Point,
} from "../../../lib/escritores-futuro/location";
import AddressSearch from "./AddressSearch";
import MunicipalMap from "./MunicipalMap";
import type { StepProps } from "./OnboardingShell";

export type { StepProps } from "./OnboardingShell";
export { OSM_SEARCH_TIMEOUT_MS } from "./AddressSearch";
export { composeLocationQ75 };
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

interface LocationFormState extends CoordinatePairState {
  location: LocationData;
  autoText: string | null;
}

function syncFormStateWithDraft(
  current: LocationFormState,
  nextLocation: LocationData,
): LocationFormState {
  const stringsPoint = parseCoordinatePair(current.longitude, current.latitude);
  const preservesCoordinates =
    (stringsPoint !== null &&
      nextLocation.point !== null &&
      samePoint(stringsPoint, nextLocation.point)) ||
    (stringsPoint === null && nextLocation.point === null);
  const coordinates = preservesCoordinates
    ? { longitude: current.longitude, latitude: current.latitude }
    : pointToCoordinates(nextLocation.point);
  return {
    location: nextLocation,
    ...coordinates,
    autoText: current.location.text === nextLocation.text ? current.autoText : null,
  };
}

function createMunicipalSelection(
  feature: MunicipalPropertyFeature,
  localLocation: LocationData,
  updatedAt: string | null,
): { patch: Partial<LocationData>; autoText: string | undefined } {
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
  const fillsText = !localLocation.text.trim() && endereco.length > 0;
  return {
    patch: {
      status: "known",
      address: endereco || localLocation.address,
      point,
      registration,
      propertyId: feature.id,
      geometry: feature.geometry,
      source: "municipal",
      sourceUpdatedAt: updatedAt ?? featureUpdatedAt,
      ...(fillsText ? { text: endereco } : {}),
    },
    autoText: fillsText ? endereco : undefined,
  };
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
}: Readonly<LocationStepProps>) {
  const [formState, setFormState] = useState(() => ({
    location: draft.location,
    ...pointToCoordinates(draft.location.point),
    autoText: null as string | null,
  }));
  const [lastDraftLocation, setLastDraftLocation] = useState<LocationData>(draft.location);

  if (lastDraftLocation !== draft.location) {
    setLastDraftLocation(draft.location);
    setFormState((current) => syncFormStateWithDraft(current, draft.location));
  }

  const [submitAttempt, setSubmitAttempt] = useState(0);
  const [coordTouched, setCoordTouched] = useState({ longitude: false, latitude: false });
  const [coordSubmitAttempt, setCoordSubmitAttempt] = useState(0);
  const [coordFocusRequest, setCoordFocusRequest] = useState(0);
  const coordFocusWhichRef = useRef<"longitude" | "latitude" | null>(null);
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

  useEffect(() => {
    if (coordFocusRequest === 0 || coordFocusWhichRef.current === null) return;
    const targetId =
      coordFocusWhichRef.current === "longitude" ? "#location-longitude" : "#location-latitude";
    const target = formRef.current?.querySelector<HTMLElement>(targetId);
    if (target) {
      target.focus();
      coordFocusWhichRef.current = null;
    }
  }, [coordFocusRequest]);

  function updateLocation(
    patch: Partial<LocationData>,
    clearFocusFlag = true,
    autoText?: string | null,
  ) {
    if (clearFocusFlag) focusFirstErrorPendingRef.current = false;
    setFormState((current) => ({
      ...current,
      ...(patch.point !== undefined ? pointToCoordinates(patch.point) : {}),
      ...(autoText !== undefined ? { autoText } : {}),
      location: { ...current.location, ...patch },
    }));
    dispatch({ type: "setLocation", value: patch });
  }

  function handleUnknownToggle(checked: boolean) {
    if (checked) {
      updateLocation({
        status: "unknown",
        point: null,
        geometry: null,
        registration: "",
        propertyId: null,
        source: null,
        sourceUpdatedAt: null,
      });
      return;
    }
    updateLocation({ status: "known" });
  }

  function handleCoordinateChange(which: "longitude" | "latitude", raw: string) {
    focusFirstErrorPendingRef.current = false;
    const nextLongitude = which === "longitude" ? raw : formState.longitude;
    const nextLatitude = which === "latitude" ? raw : formState.latitude;
    const parsed = parseCoordinatePair(nextLongitude, nextLatitude);
    const previousPoint = formState.location.point;

    if (parsed) {
      const nextPatch: Partial<LocationData> = {
        point: parsed,
        status: "known",
        source: "manual",
        propertyId: null,
        geometry: null,
        registration: "",
        sourceUpdatedAt: null,
      };
      setFormState((current) => ({
        ...current,
        longitude: nextLongitude,
        latitude: nextLatitude,
        location: { ...current.location, ...nextPatch },
      }));
      dispatch({ type: "setLocation", value: nextPatch });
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
    updateLocation(patch, true, !localLocation.text.trim() ? result.displayName : undefined);
  }

  function handleMapPointSelect(point: [number, number]) {
    if (!isValidWgs84Point(point)) return;
    updateLocation({
      status: "known",
      point: [point[0], point[1]],
      source: "osm",
      sourceUpdatedAt: null,
      propertyId: null,
      geometry: null,
      registration: "",
    });
  }

  function handleSelectProperty(featureId: string) {
    const feature = features.find((item) => item.id === featureId);
    if (!feature) return;

    const selection = createMunicipalSelection(feature, localLocation, updatedAt);
    updateLocation(selection.patch, true, selection.autoText);
  }

  function handleSubmit(event: SyntheticEvent<HTMLFormElement>) {
    event.preventDefault();
    focusFirstErrorPendingRef.current = false;

    const longitudeRaw = formState.longitude.trim();
    const latitudeRaw = formState.latitude.trim();
    const hasAnyCoordinateText = longitudeRaw.length > 0 || latitudeRaw.length > 0;
    const stringsPoint = parseCoordinatePair(formState.longitude, formState.latitude);
    if (hasAnyCoordinateText && !stringsPoint) {
      const longitudeBad =
        parseAxisValue(formState.longitude, -180, 180) === null ||
        (longitudeRaw.length === 0 && latitudeRaw.length > 0);
      coordFocusWhichRef.current = longitudeBad ? "longitude" : "latitude";
      setCoordSubmitAttempt((count) => count + 1);
      setCoordFocusRequest((count) => count + 1);
      return;
    }

    const composto = composeLocationQ75(localLocation);
    if (composto !== draft.concept.q75) {
      dispatch({ type: "setConcept", field: "q75", value: composto });
    }

    focusFirstErrorPendingRef.current = true;
    setSubmitAttempt((count) => count + 1);
    onContinue();
  }

  const longitudeFormatInvalid =
    formState.longitude.trim().length > 0 &&
    parseAxisValue(formState.longitude, -180, 180) === null;
  const latitudeFormatInvalid =
    formState.latitude.trim().length > 0 &&
    parseAxisValue(formState.latitude, -90, 90) === null;
  const coordinatePairIncomplete =
    (formState.longitude.trim() === "") !== (formState.latitude.trim() === "");
  const showLongitudeError =
    (longitudeFormatInvalid && (coordTouched.longitude || coordSubmitAttempt > 0)) ||
    (coordinatePairIncomplete && coordSubmitAttempt > 0);
  const showLatitudeError =
    (latitudeFormatInvalid && (coordTouched.latitude || coordSubmitAttempt > 0)) ||
    (coordinatePairIncomplete && coordSubmitAttempt > 0);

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
        Esta etapa responde à pergunta 75 do Anexo I: “Onde o problema acontece e onde a ideia seria feita?”. Você pode buscar um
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
              onChange={(event) => handleUnknownToggle(event.target.checked)}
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
            A pergunta 75 registrará “Ainda não sei o local”. Você pode preencher notas parciais abaixo
            (descrição, endereço, bairro ou referência), que entram nessa resposta sem desmarcar esta
            opção; ponto exato, geometria e matrícula ficam desvinculados enquanto ela estiver marcada.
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
          Navegue pelo mapa-base do OpenStreetMap e clique para marcar um ponto, ou escolha um imóvel
          da camada oficial quando publicada para revisar matrícula, endereço e data de atualização.
          Dados do mapa aberto e dados oficiais municipais são fontes diferentes e aparecem
          identificados; nenhuma consulta automática de endereço é feita ao clicar no mapa.
        </Typography>
        <MunicipalMap
          features={features}
          updatedAt={updatedAt}
          status={status}
          notice={notice}
          selectedId={localLocation.propertyId}
          onSelect={handleSelectProperty}
          point={localLocation.point}
          onPointSelect={handleMapPointSelect}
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
            fullWidth
            multiline
            minRows={3}
            value={localLocation.text}
            onChange={(event) =>
              updateLocation({ text: event.target.value }, true, null)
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
            onChange={(event) => {
              const clearAutoText =
                formState.autoText !== null && localLocation.text === formState.autoText;
              updateLocation(
                {
                  address: event.target.value,
                  source: "manual",
                  point: null,
                  propertyId: null,
                  geometry: null,
                  registration: "",
                  sourceUpdatedAt: null,
                  ...(clearAutoText ? { text: "" } : {}),
                },
                true,
                clearAutoText ? null : undefined,
              );
            }}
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
              error={showLongitudeError}
              slotProps={{
                htmlInput: {
                  inputMode: "decimal",
                  onBlur: () => setCoordTouched((current) => ({ ...current, longitude: true })),
                  "aria-describedby": "location-coordinates-hint",
                  ...(showLongitudeError
                    ? { "aria-errormessage": "location-longitude-error" }
                    : {}),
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
              error={showLatitudeError}
              slotProps={{
                htmlInput: {
                  inputMode: "decimal",
                  onBlur: () => setCoordTouched((current) => ({ ...current, latitude: true })),
                  "aria-describedby": "location-coordinates-hint",
                  ...(showLatitudeError
                    ? { "aria-errormessage": "location-latitude-error" }
                    : {}),
                },
                input: { sx: INPUT_FONT_SX },
              }}
            />
          </Box>
          {showLongitudeError ? (
            <Typography
              id="location-longitude-error"
              component="p"
              color="error"
              sx={{ mt: 1, mb: 0, fontSize: "var(--cq-font-size-sm)" }}
            >
              {longitudeFormatInvalid
                ? "Informe uma longitude entre -180 e 180."
                : "Informe também a latitude (ou deixe as duas em branco)."}
            </Typography>
          ) : null}
          {showLatitudeError ? (
            <Typography
              id="location-latitude-error"
              component="p"
              color="error"
              sx={{ mt: 1, mb: 0, fontSize: "var(--cq-font-size-sm)" }}
            >
              {latitudeFormatInvalid
                ? "Informe uma latitude entre -90 e 90."
                : "Informe também a longitude (ou deixe as duas em branco)."}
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
              "Sua descrição, endereço, bairro, ponto de referência ou ponto marcado no mapa aparecerão aqui combinados."}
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
