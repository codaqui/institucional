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
import type { Map as LeafletMap } from "leaflet";
import "leaflet/dist/leaflet.css";

import type { MunicipalFeature } from "../../../lib/escritores-futuro/geojson";

export interface MunicipalMapProps {
  features: MunicipalFeature[];
  updatedAt?: string | null;
  selectedId?: string | null;
  onSelect?: (featureId: string) => void;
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

export function MunicipalMap({
  features,
  updatedAt,
  selectedId,
  onSelect,
}: MunicipalMapProps) {
  const theme = useTheme();
  const mapTitleId = useId();
  const listTitleId = useId();
  const searchInputId = useId();

  const mapContainerRef = useRef<HTMLDivElement | null>(null);
  const mapInstanceRef = useRef<LeafletMap | null>(null);
  const layerGroupRef = useRef<{ remove: () => void } | null>(null);
  const onSelectRef = useRef(onSelect);
  onSelectRef.current = onSelect;

  const [mapLeaflet, setMapLeaflet] = useState<typeof import("leaflet") | null>(null);
  const [mapInstance, setMapInstance] = useState<LeafletMap | null>(null);
  const [mapUnavailable, setMapUnavailable] = useState(false);
  const [search, setSearch] = useState("");
  const [internalSelectedId, setInternalSelectedId] = useState<string | null>(null);

  const effectiveSelectedId = selectedId !== undefined ? selectedId : internalSelectedId;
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
          throw new Error("Leaflet não expõe a função map");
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
    const isSelectedFeature = (id: string) =>
      effectiveSelectedId !== null && id === effectiveSelectedId;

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
        return mapLeaflet.circleMarker(latlng, {
          radius: selected ? 11 : 8,
          color: selected ? theme.palette.info.main : theme.palette.primary.main,
          fillColor: selected ? theme.palette.info.main : theme.palette.primary.main,
          weight: selected ? 3 : 2,
          opacity: 0.95,
          fillOpacity: selected ? 0.6 : 0.45,
        });
      },
      style: (geojsonFeature) => {
        const selected = isSelectedFeature(String(geojsonFeature?.id ?? ""));
        return {
          color: selected ? theme.palette.info.main : theme.palette.primary.main,
          fillColor: selected ? theme.palette.info.main : theme.palette.primary.main,
          weight: selected ? 4 : 2,
          opacity: 0.95,
          fillOpacity: selected ? 0.45 : 0.25,
        };
      },
      onEachFeature: (geojsonFeature, layer) => {
        const featureId = String(geojsonFeature.id);
        const original = byId.get(featureId);
        if (original) layer.bindPopup(buildPopupElement(original));
        layer.on("click", () => {
          const current = byId.get(featureId);
          if (current) handleSelectRef.current(current.id);
        });
      },
    });

    geoJsonLayer.addTo(mapInstance);
    layerGroupRef.current = geoJsonLayer;

    const bounds = geoJsonLayer.getBounds();
    if (bounds && bounds.isValid()) {
      mapInstance.fitBounds(bounds, { padding: [24, 24], maxZoom: 17 });
    } else {
      mapInstance.setView(MARINGA_MAP_CENTER, 13);
    }
  }, [mapLeaflet, mapInstance, filteredFeatures, effectiveSelectedId, theme]);

  return (
    <Stack spacing={3}>
      <section aria-labelledby={mapTitleId}>
        <Stack spacing={2}>
          <Typography component="h2" variant="h5" id={mapTitleId}>
            Mapa interativo
          </Typography>
          <Typography variant="body2" color="text.secondary">
            {`Data da última atualização geral: ${updatedAtText}`}
          </Typography>

          <div
            ref={mapContainerRef}
            data-testid="municipal-map-canvas"
            className="h-[420px] w-full rounded-md border border-border bg-sunken"
          />

          {mapUnavailable && (
            <Alert severity="warning">
              Mapa interativo indisponível no momento. A lista pesquisável e a seleção de
              imóveis continuam funcionando normalmente abaixo.
            </Alert>
          )}

          <Typography variant="caption" component="p" color="text.secondary">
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
          <Typography variant="body2" color="text.secondary">
            {`Data da última atualização geral: ${updatedAtText}`}
          </Typography>

          <Box>
            <Button
              component="a"
              href={MUNICIPAL_GEOJSON_DOWNLOAD_URL}
              download="imoveis-municipais.geojson"
              variant="outlined"
              size="small"
            >
              Baixar GeoJSON dos imóveis
            </Button>
          </Box>

          {features.length === 0 ? (
            <Alert severity="info">
              <AlertTitle>Dados oficiais de imóveis ainda não publicados</AlertTitle>
              A base cadastral municipal ainda não foi disponibilizada em formato aberto
              para esta ferramenta. O mapa-base do OpenStreetMap mostra apenas referências
              geográficas da cidade; nenhum imóvel foi inventado ou preenchido com dados de
              demonstração.
            </Alert>
          ) : (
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
                <Typography variant="body1" color="text.secondary">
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

export default MunicipalMap;
