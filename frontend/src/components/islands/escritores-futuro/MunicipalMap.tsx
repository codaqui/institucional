import { useEffect, useId, useMemo, useRef, useState } from "react";
import {
  Alert,
  AlertTitle,
  Box,
  Button,
  Paper,
  Stack,
  TextField,
  Typography,
  useTheme,
} from "@mui/material";
import type { FeatureCollection } from "geojson";
import type { Map as LeafletMap, GeoJSON as LeafletGeoJSON } from "leaflet";
import "leaflet/dist/leaflet.css";

import MuiIslandProvider from "../MuiIslandProvider";
import {
  PUBLISHED_DATA_NOTICE,
  UNPUBLISHED_DATA_NOTICE,
} from "../../../lib/escritores-futuro/geojson";
import type {
  MunicipalDatasetStatus,
  MunicipalFeature,
} from "../../../lib/escritores-futuro/geojson";

export interface MunicipalMapProps {
  readonly features: MunicipalFeature[];
  readonly updatedAt?: string | null;
  readonly selectedId?: string | null;
  readonly onSelect?: (featureId: string) => void;
  readonly point?: [number, number] | null;
  readonly onPointSelect?: (point: [number, number]) => void;
  readonly status?: MunicipalDatasetStatus;
  readonly notice?: string | null;
}

export const MARINGA_MAP_CENTER: [number, number] = [-23.4253, -51.9386];
export const OSM_TILE_URL = "https://tile.openstreetmap.org/{z}/{x}/{y}.png";
export const OSM_ATTRIBUTION_HTML =
  '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors';
export const MUNICIPAL_GEOJSON_DOWNLOAD_URL =
  "/escritores-do-futuro/dados/imoveis-municipais.geojson";

interface PropertyEntry {
  label: string;
  value: string;
  href?: string;
}

function safeCertidaoHref(value: string): string | undefined {
  try {
    const url = new URL(value);
    if (url.protocol !== "https:" || url.username || url.password) return undefined;
    return value;
  } catch {
    return undefined;
  }
}

function matriculaLabel(feature: MunicipalFeature): string {
  const matricula = feature.properties.matricula;
  if (typeof matricula === "string" && matricula.trim()) return matricula;
  if (typeof matricula === "number" && Number.isFinite(matricula)) return String(matricula);
  return "não informada";
}

export function getMunicipalPropertyEntries(feature: MunicipalFeature): PropertyEntry[] {
  const props = feature.properties;
  const entries: PropertyEntry[] = [];
  const pushText = (label: string, value: unknown) => {
    if (typeof value === "string" && value.trim()) entries.push({ label, value });
    else if (typeof value === "number" && Number.isFinite(value)) {
      entries.push({ label, value: String(value) });
    }
  };

  pushText("Matrícula", props.matricula);
  pushText("Serventia", props.serventia);
  pushText("Endereço", props.endereco);
  pushText("Inscrição imobiliária", props.inscricaoImobiliaria);
  pushText("Área do terreno (m²)", props.areaTerreno);
  pushText("Área construída (m²)", props.areaConstruida);
  pushText("Classificação", props.classificacao);
  if (Array.isArray(props.restricoes) && props.restricoes.length > 0) {
    const restricoes = props.restricoes.filter(
      (item): item is string => typeof item === "string" && item.trim().length > 0,
    );
    if (restricoes.length > 0) {
      entries.push({ label: "Restrições", value: restricoes.join(", ") });
    }
  }
  pushText("Órgão ou entidade responsável", props.orgaoResponsavel);
  pushText("Uso atual", props.usoAtual);
  pushText("Situação de ocupação", props.situacaoOcupacao);
  pushText("Instrumento de ocupação", props.instrumentoOcupacao);
  pushText("Vigência", props.vigencia);
  pushText("Ocupante pessoa jurídica", props.ocupantePessoaJuridica);

  if (typeof props.certidaoUrl === "string") {
    const href = safeCertidaoHref(props.certidaoUrl);
    if (href) {
      entries.push({
        label: "Certidão da matrícula (link público)",
        value: props.certidaoUrl,
        href,
      });
    }
  }

  pushText("Atualização do imóvel", props.atualizadoEm);
  entries.push({
    label: "Situação da geometria",
    value: props.localizacaoPorPonto
      ? "Localização apenas por ponto (perímetro ainda não disponível)"
      : "Perímetro georreferenciado",
  });

  return entries;
}

function normalizeForSearch(value: string): string {
  return value
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase();
}

function buildSearchIndex(feature: MunicipalFeature): string {
  const values = getMunicipalPropertyEntries(feature).map((entry) => entry.value);
  return normalizeForSearch([feature.id, ...values].join(" "));
}

function buildPopupElement(feature: MunicipalFeature): HTMLElement {
  const root = document.createElement("div");
  const heading = document.createElement("strong");
  heading.textContent = `Matrícula ${matriculaLabel(feature)}`;
  root.appendChild(heading);

  for (const entry of getMunicipalPropertyEntries(feature)) {
    const row = document.createElement("div");
    const label = document.createElement("span");
    label.textContent = `${entry.label}: `;
    row.appendChild(label);
    if (entry.href) {
      const anchor = document.createElement("a");
      anchor.setAttribute("href", entry.href);
      anchor.setAttribute("target", "_blank");
      anchor.setAttribute("rel", "noopener noreferrer");
      anchor.textContent = entry.value;
      row.appendChild(anchor);
    } else {
      const value = document.createElement("span");
      value.textContent = entry.value;
      row.appendChild(value);
    }
    root.appendChild(row);
  }

  return root;
}

function vectorLayerStyle(
  selected: boolean,
  primaryColor: string,
  selectedColor: string,
): Record<string, unknown> {
  return {
    color: selected ? selectedColor : primaryColor,
    fillColor: selected ? selectedColor : primaryColor,
    weight: selected ? 4 : 2,
    radius: selected ? 11 : 8,
    opacity: 0.95,
    fillOpacity: selected ? 0.5 : 0.35,
  };
}

function resolveNoticeText(
  notice: string | null | undefined,
  status: MunicipalDatasetStatus,
): string {
  if (typeof notice === "string" && notice.trim()) return notice;
  if (status === "unpublished") return UNPUBLISHED_DATA_NOTICE;
  return PUBLISHED_DATA_NOTICE;
}

function pointGuidanceText(
  onPointSelect: MunicipalMapProps["onPointSelect"],
  point: MunicipalMapProps["point"],
): string | null {
  if (onPointSelect) {
    return "Clique em um ponto do mapa-base para marcar ou ajustar o local da ideia. O marcador circular destacado acompanha o ponto escolhido; por teclado, use os campos de longitude e latitude na entrada manual abaixo.";
  }
  if (point) {
    return "O marcador circular destacado indica o ponto selecionado no mapa-base.";
  }
  return null;
}

function MunicipalMapContent({
  features,
  updatedAt,
  selectedId,
  onSelect,
  point,
  onPointSelect,
  status,
  notice,
}: MunicipalMapProps) {
  const theme = useTheme();
  const mapTitleId = useId();
  const listTitleId = useId();
  const searchInputId = useId();

  const mapContainerRef = useRef<HTMLDivElement | null>(null);
  const mapInstanceRef = useRef<LeafletMap | null>(null);
  const layerGroupRef = useRef<LeafletGeoJSON | null>(null);
  const pointMarkerRef = useRef<{ remove: () => void } | null>(null);
  const suppressMapClickRef = useRef(false);
  const featureLayersRef = useRef<
    Map<string, { setStyle: (style: Record<string, unknown>) => unknown }>
  >(new Map());
  const onSelectRef = useRef(onSelect);
  onSelectRef.current = onSelect;
  const onPointSelectRef = useRef(onPointSelect);
  onPointSelectRef.current = onPointSelect;
  const themeRef = useRef(theme);
  themeRef.current = theme;
  const lastAutoFitFeaturesRef = useRef<MunicipalFeature[] | null>(null);

  const [mapLeaflet, setMapLeaflet] = useState<typeof import("leaflet") | null>(null);
  const [mapInstance, setMapInstance] = useState<LeafletMap | null>(null);
  const [mapUnavailable, setMapUnavailable] = useState(false);
  const [search, setSearch] = useState("");
  const [internalSelectedId, setInternalSelectedId] = useState<string | null>(null);

  const effectiveSelectedId = selectedId !== undefined ? selectedId : internalSelectedId;
  const selectedIdRef = useRef<string | null>(effectiveSelectedId);
  selectedIdRef.current = effectiveSelectedId;

  const datasetStatus: MunicipalDatasetStatus =
    status ?? (features.length === 0 ? "unpublished" : "published");
  const noticeText = resolveNoticeText(notice, datasetStatus);
  const pointGuidance = pointGuidanceText(onPointSelect, point);
  const updatedAtText =
    typeof updatedAt === "string" && updatedAt.trim() ? updatedAt : "não informada";

  useEffect(() => {
    let cancelled = false;
    let createdMap: LeafletMap | null = null;

    async function initLeafletMap() {
      try {
        const mod = await import("leaflet");
        if (cancelled || !mapContainerRef.current) return;
        const leafletCandidate =
          (mod as unknown as { default?: typeof import("leaflet") }).default ?? mod;
        if (typeof leafletCandidate.map !== "function") {
          throw new TypeError("Leaflet não expõe a função map");
        }
        const L = leafletCandidate as typeof import("leaflet");

        createdMap = L.map(mapContainerRef.current, {
          center: MARINGA_MAP_CENTER,
          zoom: 13,
        });
        mapInstanceRef.current = createdMap;
        L.tileLayer(OSM_TILE_URL, {
          maxZoom: 19,
          attribution: OSM_ATTRIBUTION_HTML,
        }).addTo(createdMap);

        if (cancelled) {
          createdMap.remove();
          mapInstanceRef.current = null;
          return;
        }

        setMapLeaflet(() => L);
        setMapInstance(createdMap);
      } catch {
        if (createdMap) {
          try {
            createdMap.remove();
          } catch {
            // cleanup best-effort se a inicialização falhou no meio
          }
        }
        mapInstanceRef.current = null;
        if (!cancelled) setMapUnavailable(true);
      }
    }

    void initLeafletMap();

    return () => {
      cancelled = true;
      if (mapInstanceRef.current) {
        mapInstanceRef.current.remove();
        mapInstanceRef.current = null;
      } else if (createdMap) {
        createdMap.remove();
      }
      layerGroupRef.current = null;
      pointMarkerRef.current = null;
    };
  }, []);

  const filteredFeatures = useMemo(() => {
    const query = normalizeForSearch(search.trim());
    if (!query) return features;
    return features.filter((feature) => buildSearchIndex(feature).includes(query));
  }, [features, search]);

  const handleSelect = (featureId: string) => {
    setInternalSelectedId(featureId);
    onSelectRef.current?.(featureId);
  };
  const handleSelectRef = useRef(handleSelect);
  handleSelectRef.current = handleSelect;

  useEffect(() => {
    if (!mapLeaflet || !mapInstance) return;

    if (layerGroupRef.current) {
      layerGroupRef.current.remove();
      layerGroupRef.current = null;
    }

    const byId = new Map(filteredFeatures.map((feature) => [feature.id, feature]));
    const nextFeatureLayers = new Map<
      string,
      { setStyle: (style: Record<string, unknown>) => unknown }
    >();
    featureLayersRef.current = nextFeatureLayers;

    const currentSelectedId = selectedIdRef.current;
    const currentPrimary = themeRef.current.palette.primary.main;
    const currentSelectedColor = themeRef.current.palette.info.main;
    const isSelectedFeature = (id: string) =>
      currentSelectedId !== null && id === currentSelectedId;

    const leafletData = {
      type: "FeatureCollection",
      features: filteredFeatures.map((feature) => ({
        type: "Feature",
        id: feature.id,
        geometry: feature.geometry,
        properties: { ...feature.properties },
      })),
    } as unknown as FeatureCollection;

    const geoJsonLayer = mapLeaflet.geoJSON(leafletData, {
      pointToLayer: (geojsonFeature, latlng) => {
        const selected = isSelectedFeature(String(geojsonFeature.id ?? ""));
        return mapLeaflet.circleMarker(
          latlng,
          vectorLayerStyle(selected, currentPrimary, currentSelectedColor),
        );
      },
      style: (geojsonFeature) =>
        vectorLayerStyle(
          isSelectedFeature(String(geojsonFeature?.id ?? "")),
          currentPrimary,
          currentSelectedColor,
        ),
      onEachFeature: (geojsonFeature, layer) => {
        const featureId = String(geojsonFeature.id);
        const original = byId.get(featureId);
        if (original) layer.bindPopup(buildPopupElement(original));
        if ("setStyle" in layer && typeof layer.setStyle === "function") {
          nextFeatureLayers.set(
            featureId,
            layer as unknown as {
              setStyle: (style: Record<string, unknown>) => unknown;
            },
          );
        }
        layer.on("click", () => {
          suppressMapClickRef.current = true;
          queueMicrotask(() => {
            suppressMapClickRef.current = false;
          });
          const current = byId.get(featureId);
          if (current) handleSelectRef.current(current.id);
        });
      },
    });

    geoJsonLayer.addTo(mapInstance);
    layerGroupRef.current = geoJsonLayer;

    if (lastAutoFitFeaturesRef.current !== features) {
      lastAutoFitFeaturesRef.current = features;
      const bounds = geoJsonLayer.getBounds();
      if (bounds?.isValid()) {
        mapInstance.fitBounds(bounds, { padding: [24, 24], maxZoom: 17 });
      }
    }
  }, [mapLeaflet, mapInstance, filteredFeatures, features]);

  useEffect(() => {
    if (!mapLeaflet || !mapInstance) return;
    const primaryColor = theme.palette.primary.main;
    const selectedColor = theme.palette.info.main;
    for (const [id, layer] of featureLayersRef.current) {
      const selected = effectiveSelectedId !== null && id === effectiveSelectedId;
      layer.setStyle(vectorLayerStyle(selected, primaryColor, selectedColor));
    }
  }, [mapLeaflet, mapInstance, filteredFeatures, effectiveSelectedId, theme]);

  useEffect(() => {
    if (!mapInstance) return;
    const handleMapClick = (event: unknown) => {
      if (suppressMapClickRef.current) return;
      const latlng = (event as { latlng?: { lat?: unknown; lng?: unknown } } | undefined)
        ?.latlng;
      if (!latlng) return;
      const lng = latlng.lng;
      const lat = latlng.lat;
      if (
        typeof lng !== "number" ||
        typeof lat !== "number" ||
        !Number.isFinite(lng) ||
        !Number.isFinite(lat) ||
        lng < -180 ||
        lng > 180 ||
        lat < -90 ||
        lat > 90
      ) {
        return;
      }
      onPointSelectRef.current?.([lng, lat]);
    };
    mapInstance.on("click", handleMapClick);
    return () => {
      mapInstance.off("click", handleMapClick);
    };
  }, [mapInstance]);

  useEffect(() => {
    if (!mapLeaflet || !mapInstance) return;
    if (pointMarkerRef.current) {
      pointMarkerRef.current.remove();
      pointMarkerRef.current = null;
    }
    if (!point || point.length < 2) return;
    const [lng, lat] = point;
    if (!Number.isFinite(lng) || !Number.isFinite(lat)) return;
    if (lng < -180 || lng > 180 || lat < -90 || lat > 90) return;

    const marker = mapLeaflet.circleMarker([lat, lng], {
      radius: 11,
      color: theme.palette.primary.main,
      weight: 3,
      fillColor: theme.palette.info.main,
      fillOpacity: 0.85,
      opacity: 1,
    });
    marker.addTo(mapInstance);
    pointMarkerRef.current = marker;
    return () => {
      marker.remove();
      if (pointMarkerRef.current === marker) pointMarkerRef.current = null;
    };
  }, [mapLeaflet, mapInstance, point, theme]);

  const handleFitVisibleFeatures = () => {
    if (!mapInstance || !layerGroupRef.current) return;
    const bounds = layerGroupRef.current.getBounds();
    if (bounds?.isValid()) {
      mapInstance.fitBounds(bounds, { padding: [24, 24], maxZoom: 17 });
    }
  };

  return (
    <Stack spacing={3}>
      <section aria-labelledby={mapTitleId}>
        <Stack spacing={2}>
          <Typography component="h2" variant="h5" id={mapTitleId}>
            Mapa interativo
          </Typography>
          <Typography variant="body2" sx={{ color: "text.secondary" }}>
            {`Data da última atualização geral: ${updatedAtText}`}
          </Typography>

          <div
            ref={mapContainerRef}
            data-testid="municipal-map-canvas"
            className="h-[420px] w-full rounded-md border border-border bg-sunken"
          />

          {pointGuidance && (
            <Typography variant="body2" sx={{ color: "text.secondary" }}>
              {pointGuidance}
            </Typography>
          )}

          {mapInstance && !mapUnavailable && filteredFeatures.length > 0 && (
            <Box>
              <Button
                type="button"
                variant="outlined"
                size="small"
                onClick={handleFitVisibleFeatures}
                sx={{
                  minHeight: "48px",
                  color: "var(--cq-link)",
                  "&:hover": { color: "var(--cq-link-hover)" },
                }}
              >
                Enquadrar imóveis no mapa
              </Button>
            </Box>
          )}

          {mapUnavailable && (
            <Alert severity="warning">
              Mapa interativo indisponível no momento. A lista pesquisável e a seleção de
              imóveis continuam funcionando normalmente abaixo.
            </Alert>
          )}

          <Typography variant="caption" component="p" sx={{ color: "text.secondary" }}>
            ©{" "}
            <a
              href="https://www.openstreetmap.org/copyright"
              target="_blank"
              rel="noopener noreferrer"
            >
              OpenStreetMap
            </a>{" "}
            contributors
          </Typography>
        </Stack>
      </section>

      <section aria-labelledby={listTitleId}>
        <Stack spacing={2}>
          <Typography component="h2" variant="h5" id={listTitleId}>
            Lista de imóveis municipais
          </Typography>
          <Typography variant="body2" sx={{ color: "text.secondary" }}>
            {`Data da última atualização geral: ${updatedAtText}`}
          </Typography>

          <Box>
            <Button
              component="a"
              href={MUNICIPAL_GEOJSON_DOWNLOAD_URL}
              download="imoveis-municipais.geojson"
              variant="outlined"
              size="small"
              sx={{
                minHeight: "48px",
                color: "var(--cq-link)",
                "&:hover": { color: "var(--cq-link-hover)" },
              }}
            >
              Baixar GeoJSON dos imóveis
            </Button>
          </Box>

          {datasetStatus === "unpublished" && (
            <Alert severity="info" role="status">
              <AlertTitle>{noticeText}</AlertTitle>
              A base cadastral municipal ainda não foi disponibilizada em formato aberto
              para esta ferramenta. O mapa-base do OpenStreetMap mostra apenas referências
              geográficas da cidade; nenhum imóvel foi inventado ou preenchido com dados de
              demonstração.
            </Alert>
          )}

          {datasetStatus === "published" && features.length === 0 && (
            <Alert severity="info" role="status">
              <AlertTitle>{noticeText}</AlertTitle>
              A base oficial municipal está publicada, mas não lista imóveis neste conjunto.
            </Alert>
          )}

          {features.length > 0 && (
            <>
              <TextField
                id={searchInputId}
                label="Pesquisar imóveis"
                type="search"
                size="small"
                fullWidth
                value={search}
                onChange={(event) => setSearch(event.target.value)}
                helperText="Busca local por matrícula, endereço, bairro, uso, serventia ou ocupante pessoa jurídica. Nada é enviado a servidores."
              />

              {filteredFeatures.length === 0 ? (
                <Typography variant="body1" sx={{ color: "text.secondary" }}>
                  Nenhum imóvel encontrado para a pesquisa informada.
                </Typography>
              ) : (
                <Box
                  component="ul"
                  role="list"
                  sx={{
                    listStyle: "none",
                    margin: 0,
                    padding: 0,
                    display: "grid",
                    gap: 2,
                  }}
                >
                  {filteredFeatures.map((feature) => {
                    const isSelected = feature.id === effectiveSelectedId;
                    const entries = getMunicipalPropertyEntries(feature);
                    return (
                      <Paper
                        key={feature.id}
                        component="li"
                        variant="outlined"
                        sx={{
                          p: 2.5,
                          borderWidth: isSelected ? 2 : 1,
                          borderColor: isSelected ? "primary.main" : "divider",
                        }}
                      >
                        <Stack spacing={1.5}>
                          <Typography component="h3" variant="h6">
                            {`Matrícula ${matriculaLabel(feature)}`}
                          </Typography>

                          <Box
                            component="dl"
                            sx={{
                              m: 0,
                              display: "grid",
                              gridTemplateColumns: {
                                xs: "1fr",
                                sm: "minmax(180px, 240px) 1fr",
                              },
                              columnGap: 2,
                              rowGap: 0.5,
                            }}
                          >
                            {entries.map((entry) => (
                              <Box
                                key={entry.label}
                                sx={{ display: "contents" }}
                              >
                                <Typography
                                  component="dt"
                                  variant="body2"
                                  sx={{ fontWeight: 700, color: "text.secondary" }}
                                >
                                  {entry.label}
                                </Typography>
                                <Typography
                                  component="dd"
                                  variant="body2"
                                  sx={{ m: 0, overflowWrap: "anywhere" }}
                                >
                                  {entry.href ? (
                                    <a
                                      href={entry.href}
                                      target="_blank"
                                      rel="noopener noreferrer"
                                    >
                                      {entry.value}
                                    </a>
                                  ) : (
                                    entry.value
                                  )}
                                </Typography>
                              </Box>
                            ))}
                          </Box>

                          <Box>
                            <Button
                              type="button"
                              variant={isSelected ? "contained" : "outlined"}
                              aria-pressed={isSelected}
                              onClick={() => handleSelect(feature.id)}
                              sx={{
                                minHeight: "48px",
                                ...(isSelected
                                  ? {}
                                  : {
                                      color: "var(--cq-link)",
                                      "&:hover": { color: "var(--cq-link-hover)" },
                                    }),
                              }}
                            >
                              {`Selecionar imóvel matrícula ${matriculaLabel(feature)}`}
                            </Button>
                          </Box>
                        </Stack>
                      </Paper>
                    );
                  })}
                </Box>
              )}
            </>
          )}
        </Stack>
      </section>
    </Stack>
  );
}

// Contrato de ilha reutilizável: o export já envolve o conteúdo em MuiIslandProvider,
// portanto pode ser montado direto por mapa.astro (ou por outra página) sem provider externo.
export function MunicipalMap(props: Readonly<MunicipalMapProps>) {
  return (
    <MuiIslandProvider>
      <MunicipalMapContent {...props} />
    </MuiIslandProvider>
  );
}

export default MunicipalMap;
