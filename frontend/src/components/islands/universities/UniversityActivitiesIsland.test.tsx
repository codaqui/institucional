import { describe, expect, it } from "vitest";
import { screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { renderWithMui } from "../../../test/render-mui";
import type { PublicInstitution, PublicUniversityActivity } from "../../../data/universities";
import UniversityActivitiesIsland from "./UniversityActivitiesIsland";

const institutions: PublicInstitution[] = [
  {
    id: "ies-1",
    slug: "uem",
    name: "UEM",
    website: "https://uem.br",
    city: { id: "city-1", name: "Maringá", uf: "PR" },
    ambassador: null,
  },
  {
    id: "ies-2",
    slug: "uepg",
    name: "UEPG",
    website: "https://uepg.br",
    city: { id: "city-2", name: "Ponta Grossa", uf: "PR" },
    ambassador: null,
  },
];

const activities: PublicUniversityActivity[] = [
  {
    id: "act-internal",
    institutionId: "ies-1",
    community: null,
    sourceKey: "internal:codaqui",
    eventId: "event-uuid-1",
    relationType: "partner",
    relations: [{ community: null, relationType: "partner" }],
    title: "Encontro de Python na UEM",
    startAt: "2026-11-10T21:00:00.000Z",
    status: "published",
    location: "Bloco C56 — UEM",
    href: "/eventos/encontro-python-uem",
    isExternal: false,
  },
  {
    id: "act-external",
    institutionId: "ies-2",
    community: { slug: "devparana", name: "Dev Paraná" },
    sourceKey: "meetup:devparana",
    eventId: "226163759",
    relationType: "host",
    relations: [
      { community: { slug: "devparana", name: "Dev Paraná" }, relationType: "host" },
      { community: { slug: "elas-no-codigo", name: "Elas no Código" }, relationType: "partner" },
    ],
    title: "Meetup Estadual de Tecnologia",
    startAt: "2026-11-20T22:30:00.000Z",
    status: "scheduled",
    location: "Auditório Central — UEPG",
    href: "/eventos/meetup/devparana/226163759",
    isExternal: true,
  },
];

describe("UniversityActivitiesIsland", () => {
  it("renders internal and external activities with community highlight and Associação Codaqui fallback", () => {
    renderWithMui(
      <UniversityActivitiesIsland activities={activities} institutions={institutions} />,
    );

    const internalCard = screen.getByRole("heading", { name: "Encontro de Python na UEM" }).closest("article");
    expect(internalCard).not.toBeNull();
    const internal = within(internalCard as HTMLElement);
    expect(internal.getByText("Associação Codaqui")).toBeInTheDocument();
    expect(internal.getByText("Evento interno")).toBeInTheDocument();
    expect(internal.getByText("Parceria")).toBeInTheDocument();
    expect(internal.getByText(/UEM — Maringá\/PR/)).toBeInTheDocument();
    expect(internal.getByText(/Bloco C56 — UEM/)).toBeInTheDocument();
    expect(internal.getByText(/10\/11\/2026/)).toBeInTheDocument();
    expect(internal.getByRole("link", { name: "Ver evento: Encontro de Python na UEM" })).toHaveAttribute(
      "href",
      "/eventos/encontro-python-uem",
    );

    const externalCard = screen.getByRole("heading", { name: "Meetup Estadual de Tecnologia" }).closest("article");
    expect(externalCard).not.toBeNull();
    const external = within(externalCard as HTMLElement);
    expect(external.getByText("Dev Paraná")).toBeInTheDocument();
    expect(external.getByText("Meetup · devparana")).toBeInTheDocument();
    expect(external.getByText(/UEPG — Ponta Grossa\/PR/)).toBeInTheDocument();
    expect(external.getByText(/Auditório Central — UEPG/)).toBeInTheDocument();
    expect(external.getByRole("link", { name: "Ver evento: Meetup Estadual de Tecnologia" })).toHaveAttribute(
      "href",
      "/eventos/meetup/devparana/226163759",
    );
    expect(screen.getByText("2 atividades encontradas")).toBeInTheDocument();
  });

  it("shows multiple relations on the same card without duplicating the event title", () => {
    renderWithMui(
      <UniversityActivitiesIsland activities={activities} institutions={institutions} />,
    );

    expect(screen.getAllByRole("heading", { name: "Meetup Estadual de Tecnologia" })).toHaveLength(1);
    const externalCard = screen.getByRole("heading", { name: "Meetup Estadual de Tecnologia" }).closest("article") as HTMLElement;
    expect(within(externalCard).getByText(/Anfitriã/)).toBeInTheDocument();
    expect(within(externalCard).getByText(/Parceria/)).toBeInTheDocument();
    expect(within(externalCard).getByText(/Elas no Código/)).toBeInTheDocument();
  });

  it("filters by institution and by community (including secondary relation), updates counter, and clears filters from empty state", async () => {
    const user = userEvent.setup();
    renderWithMui(
      <UniversityActivitiesIsland activities={activities} institutions={institutions} />,
    );

    const institutionFilter = screen.getByLabelText("Filtrar por instituição");
    const communityFilter = screen.getByLabelText("Filtrar por comunidade");

    await user.selectOptions(institutionFilter, "ies-1");
    expect(screen.getByText("1 atividade encontrada")).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Encontro de Python na UEM" })).toBeInTheDocument();
    expect(screen.queryByRole("heading", { name: "Meetup Estadual de Tecnologia" })).not.toBeInTheDocument();

    // Combining UEM + Elas no Código (secondary relation on UEPG) yields empty state
    await user.selectOptions(communityFilter, "elas-no-codigo");
    expect(screen.getByText("0 atividades encontradas")).toBeInTheDocument();
    expect(screen.getByText(/Nenhuma atividade encontrada para os filtros selecionados/i)).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Limpar filtros" }));
    expect(screen.getByText("2 atividades encontradas")).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Encontro de Python na UEM" })).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Meetup Estadual de Tecnologia" })).toBeInTheDocument();

    // Filtering directly by secondary community matches the card
    await user.selectOptions(communityFilter, "elas-no-codigo");
    expect(screen.getByText("1 atividade encontrada")).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Meetup Estadual de Tecnologia" })).toBeInTheDocument();
    expect(screen.queryByRole("heading", { name: "Encontro de Python na UEM" })).not.toBeInTheDocument();

    // Filtering by Associação Codaqui matches activity with community === null
    await user.selectOptions(communityFilter, "__associacao_codaqui__");
    expect(screen.getByText("1 atividade encontrada")).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Encontro de Python na UEM" })).toBeInTheDocument();
    expect(screen.queryByRole("heading", { name: "Meetup Estadual de Tecnologia" })).not.toBeInTheDocument();
  });
});
