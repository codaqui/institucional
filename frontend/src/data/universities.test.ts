import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { loadUniversitiesIndex } from "./universities";

const basePayload = {
  generatedAt: "2026-11-09T12:00:00.000Z",
  cities: [{ id: "city-1", name: "Maringá", uf: "PR", isActive: true }],
  institutions: [{
    id: "ies-1",
    slug: "ies-exemplo",
    name: "IES Exemplo",
    website: "https://ies.example.test",
    city: { id: "city-1", name: "Maringá", uf: "PR" },
    ambassador: { githubHandle: "ana", name: "Ana", avatarUrl: "avatar", validUntil: null },
  }],
  events: [{
    id: "event-1",
    slug: "evento-ies",
    title: "Evento IES",
    startAt: "2026-11-10T18:00:00.000Z",
    status: "published",
    location: "Maringá",
    institutionId: "ies-1",
  }],
};

describe("loadUniversitiesIndex", () => {
  it("loads a new snapshot with activities and relations[]", async () => {
    const directory = await mkdtemp(path.join(tmpdir(), "codaqui-universities-"));
    const file = path.join(directory, "index.json");
    const payload = {
      ...basePayload,
      activities: [
        {
          id: "link-1",
          institutionId: "ies-1",
          community: { slug: "devparana", name: "Dev Paraná" },
          sourceKey: "meetup:devparana",
          eventId: "226163759",
          relationType: "host",
          relations: [
            { community: { slug: "devparana", name: "Dev Paraná" }, relationType: "host" },
            { community: { slug: "codaqui", name: "Codaqui" }, relationType: "partner" },
          ],
          title: "Meetup na IES",
          startAt: "2026-11-10T18:00:00.000Z",
          status: "scheduled",
          location: "Maringá",
          href: "/eventos/meetup/devparana/226163759",
          isExternal: true,
        },
      ],
    };
    await writeFile(file, JSON.stringify(payload), "utf8");

    expect(loadUniversitiesIndex(file)).toEqual({
      generatedAt: payload.generatedAt,
      cities: payload.cities,
      institutions: payload.institutions,
      events: payload.events,
      activities: payload.activities,
    });
    await rm(directory, { recursive: true, force: true });
  });

  it("builds activities automatically from events when legacy snapshot omits activities, skipping draft and canceled", async () => {
    const directory = await mkdtemp(path.join(tmpdir(), "codaqui-universities-"));
    const file = path.join(directory, "index.json");
    const legacyWithHidden = {
      ...basePayload,
      events: [
        ...basePayload.events,
        {
          id: "event-draft",
          slug: "rascunho-ies",
          title: "Rascunho IES",
          startAt: "2026-11-11T18:00:00.000Z",
          status: "draft",
          location: "Maringá",
          institutionId: "ies-1",
        },
        {
          id: "event-canceled",
          slug: "cancelado-ies",
          title: "Cancelado IES",
          startAt: "2026-11-12T18:00:00.000Z",
          status: "canceled",
          location: "Maringá",
          institutionId: "ies-1",
        },
      ],
    };
    await writeFile(file, JSON.stringify(legacyWithHidden), "utf8");

    expect(loadUniversitiesIndex(file)).toEqual({
      ...legacyWithHidden,
      activities: [
        {
          id: "event-1",
          institutionId: "ies-1",
          community: null,
          sourceKey: "internal:codaqui",
          eventId: "event-1",
          relationType: "partner",
          relations: [{ community: null, relationType: "partner" }],
          title: "Evento IES",
          startAt: "2026-11-10T18:00:00.000Z",
          status: "published",
          location: "Maringá",
          href: "/eventos/evento-ies",
          isExternal: false,
        },
      ],
    });
    await rm(directory, { recursive: true, force: true });
  });

  it("rejects private fields including applicationNotes, contactEmail, createdById, and registeredById", async () => {
    const directory = await mkdtemp(path.join(tmpdir(), "codaqui-universities-"));
    const emptyResult = { generatedAt: null, cities: [], institutions: [], events: [], activities: [] };

    const withNotes = structuredClone(basePayload);
    Object.assign(withNotes.institutions[0], { applicationNotes: "motivação privada" });
    const fileNotes = path.join(directory, "notes.json");
    await writeFile(fileNotes, JSON.stringify(withNotes), "utf8");
    expect(loadUniversitiesIndex(fileNotes)).toEqual(emptyResult);

    const withEmail = structuredClone(basePayload);
    Object.assign(withEmail.institutions[0], { contactEmail: "privado@ies.edu.br" });
    const fileEmail = path.join(directory, "email.json");
    await writeFile(fileEmail, JSON.stringify(withEmail), "utf8");
    expect(loadUniversitiesIndex(fileEmail)).toEqual(emptyResult);

    const withCreatedById = {
      ...basePayload,
      activities: [
        {
          id: "link-1",
          institutionId: "ies-1",
          community: null,
          sourceKey: "internal:codaqui",
          eventId: "event-1",
          relationType: "partner",
          relations: [{ community: null, relationType: "partner" }],
          title: "Evento IES",
          startAt: "2026-11-10T18:00:00.000Z",
          status: "published",
          location: "Maringá",
          href: "/eventos/evento-ies",
          isExternal: false,
          createdById: "user-uuid",
        },
      ],
    };
    const fileCreatedBy = path.join(directory, "created-by.json");
    await writeFile(fileCreatedBy, JSON.stringify(withCreatedById), "utf8");
    expect(loadUniversitiesIndex(fileCreatedBy)).toEqual(emptyResult);

    const withRegisteredById = structuredClone(basePayload);
    Object.assign(withRegisteredById.institutions[0], { registeredById: "admin-uuid" });
    const fileRegisteredBy = path.join(directory, "registered-by.json");
    await writeFile(fileRegisteredBy, JSON.stringify(withRegisteredById), "utf8");
    expect(loadUniversitiesIndex(fileRegisteredBy)).toEqual(emptyResult);

    await rm(directory, { recursive: true, force: true });
  });

  it("returns an empty snapshot when the file is missing", () => {
    expect(loadUniversitiesIndex("/tmp/codaqui-universities-missing.json")).toEqual({
      generatedAt: null,
      cities: [],
      institutions: [],
      events: [],
      activities: [],
    });
  });
});
