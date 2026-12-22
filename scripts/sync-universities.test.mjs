import assert from "node:assert/strict";
import { mkdtemp, readFile, readdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import test from "node:test";
import { syncUniversities, validateUniversitiesPayload } from "./sync-universities.mjs";

const NOW = "2026-11-09T12:00:00.000Z";
const LATER = "2026-11-10T12:00:00.000Z";

function validPayload() {
  return {
    generatedAt: "2026-11-08T12:00:00.000Z",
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
      community: null,
      relationType: "partner",
    }],
    activityLinks: [],
  };
}

function jsonResponse(payload, status = 200) {
  return new Response(JSON.stringify(payload), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

async function temporaryDir(t) {
  const directory = await mkdtemp(path.join(tmpdir(), "codaqui-universities-"));
  t.after(() => rm(directory, { recursive: true, force: true }));
  return directory;
}

async function temporaryOutput(t) {
  const directory = await temporaryDir(t);
  const outputFile = path.join(directory, "index.json");
  await writeFile(outputFile, JSON.stringify(validPayload(), null, 2), "utf8");
  return outputFile;
}

async function writeEventsFixture(directory, events) {
  const eventsFile = path.join(directory, "events.json");
  await writeFile(eventsFile, JSON.stringify({ generatedAt: NOW, events }, null, 2), "utf8");
  return eventsFile;
}

test("writes the complete public collection atomically", async (t) => {
  const directory = await temporaryDir(t);
  const outputFile = path.join(directory, "index.json");
  const eventsFile = await writeEventsFixture(directory, []);
  await writeFile(outputFile, JSON.stringify(validPayload(), null, 2), "utf8");
  const updatedPayload = validPayload();
  updatedPayload.events[0].title = "Evento IES atualizado";
  const result = await syncUniversities({
    outputFile,
    eventsFile,
    now: () => new Date(NOW),
    fetchImpl: async () => jsonResponse(updatedPayload),
  });

  assert.equal(result.generatedAt, NOW);
  assert.equal((await readdir(directory)).length, 2);
  assert.deepEqual(JSON.parse(await readFile(outputFile, "utf8")).institutions, validPayload().institutions);
});

test("preserves the previous snapshot on HTTP error", async (t) => {
  const outputFile = await temporaryOutput(t);
  const previous = await readFile(outputFile, "utf8");
  await assert.rejects(syncUniversities({ outputFile, fetchImpl: async () => jsonResponse({}, 503) }));
  assert.equal(await readFile(outputFile, "utf8"), previous);
});

test("rejects private fields and duplicate activityLinks without replacing the snapshot", async (t) => {
  const outputFile = await temporaryOutput(t);
  const previous = await readFile(outputFile, "utf8");

  const withNotes = validPayload();
  withNotes.institutions[0].applicationNotes = "motivação privada";
  await assert.rejects(syncUniversities({ outputFile, fetchImpl: async () => jsonResponse(withNotes) }), TypeError);
  assert.equal(await readFile(outputFile, "utf8"), previous);

  const withContactEmail = validPayload();
  withContactEmail.institutions[0].contactEmail = "privado@ies.edu.br";
  await assert.rejects(syncUniversities({ outputFile, fetchImpl: async () => jsonResponse(withContactEmail) }), TypeError);
  assert.equal(await readFile(outputFile, "utf8"), previous);

  const withRegisteredById = validPayload();
  withRegisteredById.institutions[0].registeredById = "member-admin-1";
  await assert.rejects(syncUniversities({ outputFile, fetchImpl: async () => jsonResponse(withRegisteredById) }), TypeError);
  assert.equal(await readFile(outputFile, "utf8"), previous);

  const withCreatedById = validPayload();
  withCreatedById.activityLinks = [{
    id: "link-1",
    institutionId: "ies-1",
    community: { slug: "devparana", name: "Dev Paraná" },
    sourceKey: "meetup:devparana",
    eventId: "226163759",
    relationType: "partner",
    createdById: "member-1",
  }];
  await assert.rejects(syncUniversities({ outputFile, fetchImpl: async () => jsonResponse(withCreatedById) }), TypeError);
  assert.equal(await readFile(outputFile, "utf8"), previous);

  const withDuplicateLinks = validPayload();
  withDuplicateLinks.activityLinks = [
    {
      id: "link-1",
      institutionId: "ies-1",
      community: { slug: "devparana", name: "Dev Paraná" },
      sourceKey: "meetup:devparana",
      eventId: "226163759",
      relationType: "partner",
    },
    {
      id: "link-2",
      institutionId: "ies-1",
      community: { slug: "codaqui", name: "Codaqui" },
      sourceKey: "meetup:devparana",
      eventId: "226163759",
      relationType: "partner",
    },
  ];
  await assert.rejects(syncUniversities({ outputFile, fetchImpl: async () => jsonResponse(withDuplicateLinks) }), TypeError);
  assert.equal(await readFile(outputFile, "utf8"), previous);
});

test("validates the complete payload before writing", () => {
  assert.throws(() => validateUniversitiesPayload({ cities: [], institutions: [], events: [], applications: [] }), TypeError);
  assert.deepEqual(validateUniversitiesPayload(validPayload()), validPayload());
});

test("crosses internal and external links, consolidates multiple relations, and deduplicates fallback events", async (t) => {
  const directory = await temporaryDir(t);
  const outputFile = path.join(directory, "index.json");
  const eventsFile = await writeEventsFixture(directory, [
    {
      id: "evt:226163759",
      source: "meetup",
      sourceId: "devparana",
      sourceKey: "meetup:devparana",
      title: "DevParaná na IES",
      startAt: "2026-11-09T19:00:00-03:00",
      status: "scheduled",
      location: "Auditório UniCesumar",
    },
  ]);

  const payload = validPayload();
  payload.events = [
    {
      id: "A1B2C3D4-0000-0000-0000-000000000001",
      slug: "evento-interno-ies",
      title: "Evento Interno IES",
      startAt: "2026-11-10T18:00:00.000Z",
      status: "published",
      location: "Maringá",
      institutionId: "ies-1",
      community: { slug: "codaqui-dev", name: "Codaqui Dev" },
      relationType: "host",
    },
    {
      id: "fallback-event-2",
      slug: "evento-fallback",
      title: "Evento Fallback",
      startAt: "2026-11-12T18:00:00.000Z",
      status: "completed",
      location: "Bloco 7",
      institutionId: "ies-1",
      community: null,
      relationType: "partner",
    },
  ];
  payload.activityLinks = [
    {
      id: "link-int-1",
      institutionId: "ies-1",
      community: { slug: "codaqui-dev", name: "Codaqui Dev" },
      sourceKey: "internal:codaqui",
      eventId: "a1b2c3d4-0000-0000-0000-000000000001",
      relationType: "host",
      event: {
        id: "A1B2C3D4-0000-0000-0000-000000000001",
        slug: "evento-interno-ies",
        title: "Evento Interno IES",
        startAt: "2026-11-10T18:00:00.000Z",
        status: "published",
        location: "Maringá",
      },
    },
    {
      id: "link-int-2",
      institutionId: "ies-1",
      community: { slug: "python-mga", name: "Python Maringá" },
      sourceKey: "internal:codaqui",
      eventId: "a1b2c3d4-0000-0000-0000-000000000001",
      relationType: "partner",
      event: {
        id: "A1B2C3D4-0000-0000-0000-000000000001",
        slug: "evento-interno-ies",
        title: "Evento Interno IES",
        startAt: "2026-11-10T18:00:00.000Z",
        status: "published",
        location: "Maringá",
      },
    },
    {
      id: "link-ext-1",
      institutionId: "ies-1",
      community: { slug: "devparana", name: "Dev Paraná" },
      sourceKey: "meetup:devparana",
      eventId: "evt:226163759",
      relationType: "sponsor",
      event: null,
    },
  ];

  const result = await syncUniversities({
    outputFile,
    eventsFile,
    now: () => new Date(NOW),
    fetchImpl: async () => jsonResponse(payload),
  });

  assert.equal(result.activities.length, 3);
  assert.deepEqual(
    result.activities.map((a) => a.eventId),
    ["evt:226163759", "a1b2c3d4-0000-0000-0000-000000000001", "fallback-event-2"],
  );

  const [externalActivity, internalConsolidated, fallbackActivity] = result.activities;

  assert.equal(externalActivity.href, "/eventos/meetup/devparana/evt%3A226163759");
  assert.equal(externalActivity.isExternal, true);
  assert.equal(externalActivity.title, "DevParaná na IES");
  assert.equal(externalActivity.relations.length, 1);

  assert.equal(internalConsolidated.href, "/eventos/evento-interno-ies");
  assert.equal(internalConsolidated.isExternal, false);
  assert.equal(internalConsolidated.relationType, "host");
  assert.deepEqual(internalConsolidated.relations, [
    { community: { slug: "codaqui-dev", name: "Codaqui Dev" }, relationType: "host" },
    { community: { slug: "python-mga", name: "Python Maringá" }, relationType: "partner" },
  ]);

  assert.equal(fallbackActivity.sourceKey, "internal:codaqui");
  assert.equal(fallbackActivity.href, "/eventos/evento-fallback");
  assert.equal(fallbackActivity.isExternal, false);
  assert.deepEqual(fallbackActivity.relations, [{ community: null, relationType: "partner" }]);
});

test("warns and omits missing external events, and silently omits draft/canceled events from activities and snapshot.events", async (t) => {
  const directory = await temporaryDir(t);
  const outputFile = path.join(directory, "index.json");
  const eventsFile = await writeEventsFixture(directory, [
    {
      id: "canceled-1",
      source: "sympla",
      sourceId: "elasnocodigo",
      sourceKey: "sympla:elasnocodigo",
      title: "Evento Cancelado",
      startAt: "2026-11-11T19:00:00-03:00",
      status: "canceled",
      location: "Online",
    },
    {
      id: "draft-ext-1",
      source: "sympla",
      sourceId: "elasnocodigo",
      sourceKey: "sympla:elasnocodigo",
      title: "Evento Rascunho Externo",
      startAt: "2026-11-12T19:00:00-03:00",
      status: "draft",
      location: "Online",
    },
  ]);

  const payload = validPayload();
  payload.events = [
    {
      id: "event-draft-fallback",
      slug: "rascunho-ies",
      title: "Rascunho IES",
      startAt: "2026-11-13T18:00:00.000Z",
      status: "draft",
      location: "Maringá",
      institutionId: "ies-1",
    },
    {
      id: "event-canceled-fallback",
      slug: "cancelado-ies",
      title: "Cancelado IES",
      startAt: "2026-11-14T18:00:00.000Z",
      status: "canceled",
      location: "Maringá",
      institutionId: "ies-1",
    },
  ];
  payload.activityLinks = [
    {
      id: "link-missing",
      institutionId: "ies-1",
      community: { slug: "devparana", name: "Dev Paraná" },
      sourceKey: "meetup:devparana",
      eventId: "nao-existe",
      relationType: "partner",
    },
    {
      id: "link-canceled",
      institutionId: "ies-1",
      community: { slug: "elasnocodigo", name: "Elas no Código" },
      sourceKey: "sympla:elasnocodigo",
      eventId: "canceled-1",
      relationType: "host",
      event: null,
    },
    {
      id: "link-draft-ext",
      institutionId: "ies-1",
      community: { slug: "elasnocodigo", name: "Elas no Código" },
      sourceKey: "sympla:elasnocodigo",
      eventId: "draft-ext-1",
      relationType: "partner",
      event: null,
    },
    {
      id: "link-draft-int",
      institutionId: "ies-1",
      community: { slug: "codaqui", name: "Codaqui" },
      sourceKey: "internal:codaqui",
      eventId: "event-draft-int",
      relationType: "partner",
      event: {
        id: "event-draft-int",
        slug: "rascunho-interno",
        title: "Rascunho Interno",
        startAt: "2026-11-15T18:00:00.000Z",
        status: "draft",
        location: "Maringá",
      },
    },
    {
      id: "link-canceled-int",
      institutionId: "ies-1",
      community: { slug: "codaqui", name: "Codaqui" },
      sourceKey: "internal:codaqui",
      eventId: "event-canceled-int",
      relationType: "host",
      event: {
        id: "event-canceled-int",
        slug: "cancelado-interno",
        title: "Cancelado Interno",
        startAt: "2026-11-16T18:00:00.000Z",
        status: "canceled",
        location: "Maringá",
      },
    },
  ];

  const warnings = [];
  const result = await syncUniversities({
    outputFile,
    eventsFile,
    now: () => new Date(NOW),
    fetchImpl: async () => jsonResponse(payload),
    warnImpl: (msg) => warnings.push(msg),
  });

  assert.equal(result.events.length, 0);
  assert.equal(result.activities.length, 0);
  assert.equal(result.activityLinks.some((link) => link.id === "link-draft-int"), false);
  assert.equal(result.activityLinks.some((link) => link.id === "link-canceled-int"), false);
  const persisted = JSON.parse(await readFile(outputFile, "utf8"));
  assert.equal(persisted.activityLinks.some((link) => link.id === "link-draft-int"), false);
  assert.equal(persisted.activityLinks.some((link) => link.id === "link-canceled-int"), false);
  assert.equal(warnings.length, 1);
  assert.match(warnings[0], /meetup:devparana/);
  assert.match(warnings[0], /nao-existe/);
});

test("preserves generatedAt when cities, institutions, events, activityLinks, and activities are unchanged", async (t) => {
  const directory = await temporaryDir(t);
  const outputFile = path.join(directory, "index.json");
  const eventsFile = await writeEventsFixture(directory, [
    {
      id: "226163759",
      source: "meetup",
      sourceId: "devparana",
      sourceKey: "meetup:devparana",
      title: "Meetup 1",
      startAt: "2026-11-10T18:00:00-03:00",
      status: "scheduled",
      location: "Maringá",
    },
  ]);

  const payload = validPayload();
  payload.activityLinks = [
    {
      id: "link-ext",
      institutionId: "ies-1",
      community: { slug: "devparana", name: "Dev Paraná" },
      sourceKey: "meetup:devparana",
      eventId: "226163759",
      relationType: "partner",
    },
  ];

  const first = await syncUniversities({
    outputFile,
    eventsFile,
    now: () => new Date(NOW),
    fetchImpl: async () => jsonResponse(payload),
  });
  assert.equal(first.generatedAt, NOW);

  const second = await syncUniversities({
    outputFile,
    eventsFile,
    now: () => new Date(LATER),
    fetchImpl: async () => jsonResponse(payload),
  });
  assert.equal(second.generatedAt, NOW);
});

test("falls back safely with warning when eventsFile is missing", async (t) => {
  const directory = await temporaryDir(t);
  const outputFile = path.join(directory, "index.json");
  const missingEventsFile = path.join(directory, "missing-events.json");
  const payload = validPayload();
  payload.activityLinks = [
    {
      id: "link-ext",
      institutionId: "ies-1",
      community: { slug: "devparana", name: "Dev Paraná" },
      sourceKey: "meetup:devparana",
      eventId: "226163759",
      relationType: "partner",
    },
  ];
  const warnings = [];
  const result = await syncUniversities({
    outputFile,
    eventsFile: missingEventsFile,
    now: () => new Date(NOW),
    fetchImpl: async () => jsonResponse(payload),
    warnImpl: (msg) => warnings.push(msg),
  });

  assert.equal(result.activities.length, 1);
  assert.equal(result.activities[0].eventId, "event-1");
  assert.ok(warnings.some((w) => w.includes("missing-events.json")));
  assert.ok(warnings.some((w) => w.includes("meetup:devparana")));
});
