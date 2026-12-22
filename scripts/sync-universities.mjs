import { randomUUID } from "node:crypto";
import { mkdir, readFile, rename, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { isDeepStrictEqual } from "node:util";

const ROOT = path.resolve(import.meta.dirname, "..");
const DEFAULT_OUTPUT_FILE = path.join(ROOT, "static", "universities", "index.json");
const DEFAULT_EVENTS_FILE = path.join(ROOT, "static", "events", "index.json");
const FORBIDDEN_PRIVATE_FIELDS = ["applications", "applicationNotes", "contactEmail", "createdById", "registeredById"];
const VALID_RELATION_TYPES = new Set(["partner", "host", "sponsor"]);
const HIDDEN_EVENT_STATUSES = new Set(["draft", "canceled"]);

function isObject(value) {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function assertString(value, field) {
  if (typeof value !== "string" || value.trim().length === 0) {
    throw new TypeError(`${field} deve ser uma string não vazia.`);
  }
}

function assertNoPrivateFields(value, trail = "payload") {
  if (Array.isArray(value)) {
    value.forEach((item, index) => assertNoPrivateFields(item, `${trail}[${index}]`));
    return;
  }
  if (!isObject(value)) return;
  for (const field of FORBIDDEN_PRIVATE_FIELDS) {
    if (Object.hasOwn(value, field)) {
      throw new TypeError(`${field} não é público em ${trail}.`);
    }
  }
  for (const [key, nested] of Object.entries(value)) {
    assertNoPrivateFields(nested, `${trail}.${key}`);
  }
}

function validateCity(city) {
  if (!isObject(city)) throw new TypeError("Cidade inválida.");
  assertString(city.id, "city.id");
  assertString(city.name, "city.name");
  assertString(city.uf, "city.uf");
  if (typeof city.isActive !== "boolean") throw new TypeError("city.isActive deve ser boolean.");
}

function validateAmbassador(ambassador) {
  if (ambassador === null) return;
  if (!isObject(ambassador)) throw new TypeError("Embaixador inválido.");
  assertString(ambassador.githubHandle, "ambassador.githubHandle");
  assertString(ambassador.name, "ambassador.name");
  assertString(ambassador.avatarUrl, "ambassador.avatarUrl");
  if (ambassador.validUntil !== null && Number.isNaN(Date.parse(ambassador.validUntil))) {
    throw new TypeError("ambassador.validUntil inválida.");
  }
}

function validateInstitution(institution) {
  if (!isObject(institution)) throw new TypeError("IES inválida.");
  assertString(institution.id, "institution.id");
  assertString(institution.slug, "institution.slug");
  assertString(institution.name, "institution.name");
  if (institution.website !== null) assertString(institution.website, "institution.website");
  if (institution.city !== null) {
    if (!isObject(institution.city)) throw new TypeError("institution.city inválida.");
    assertString(institution.city.id, "institution.city.id");
    assertString(institution.city.name, "institution.city.name");
    assertString(institution.city.uf, "institution.city.uf");
  }
  validateAmbassador(institution.ambassador);
}

function validateCommunity(community, field) {
  if (community === null) return;
  if (!isObject(community)) throw new TypeError(`${field} inválida.`);
  assertString(community.slug, `${field}.slug`);
  assertString(community.name, `${field}.name`);
}

function validatePublicEventFields(event, prefix) {
  for (const field of ["id", "slug", "title", "status", "location"]) {
    assertString(event[field], `${prefix}.${field}`);
  }
  if (Number.isNaN(Date.parse(event.startAt))) throw new TypeError(`${prefix}.startAt inválida.`);
}

function validateEvent(event) {
  if (!isObject(event)) throw new TypeError("Evento inválido.");
  validatePublicEventFields(event, "event");
  assertString(event.institutionId, "event.institutionId");
  if (event.community !== undefined) {
    validateCommunity(event.community, "event.community");
  }
  if (event.relationType !== undefined && !VALID_RELATION_TYPES.has(event.relationType)) {
    throw new TypeError("event.relationType inválido.");
  }
}

function normalizeEventKeyId(sourceKey, eventId) {
  return sourceKey === "internal:codaqui" ? eventId.toLowerCase() : eventId;
}

function validateActivityLink(link, seenCompositeKeys) {
  if (!isObject(link)) throw new TypeError("Vínculo de atividade inválido.");
  for (const field of ["id", "institutionId", "sourceKey", "eventId"]) {
    assertString(link[field], `activityLink.${field}`);
  }
  if (!VALID_RELATION_TYPES.has(link.relationType)) {
    throw new TypeError("activityLink.relationType inválido.");
  }
  validateCommunity(link.community, "activityLink.community");
  if (link.event !== undefined && link.event !== null) {
    if (!isObject(link.event)) throw new TypeError("activityLink.event inválido.");
    validatePublicEventFields(link.event, "activityLink.event");
  }
  const compositeKey = `${link.institutionId}::${link.sourceKey}::${normalizeEventKeyId(link.sourceKey, link.eventId)}::${link.relationType}`;
  if (seenCompositeKeys.has(compositeKey)) {
    throw new TypeError(`Vínculo duplicado em activityLinks: ${compositeKey}`);
  }
  seenCompositeKeys.add(compositeKey);
}

export function validateUniversitiesPayload(payload) {
  if (!isObject(payload)) throw new TypeError("Resposta inválida de /universities/public.");
  assertNoPrivateFields(payload);
  for (const field of ["cities", "institutions", "events"]) {
    if (!Array.isArray(payload[field])) throw new TypeError(`${field} deve ser um array.`);
  }
  payload.cities.forEach(validateCity);
  payload.institutions.forEach(validateInstitution);
  payload.events.forEach(validateEvent);
  if (payload.activityLinks !== undefined) {
    if (!Array.isArray(payload.activityLinks)) {
      throw new TypeError("activityLinks deve ser um array.");
    }
    const seenCompositeKeys = new Set();
    payload.activityLinks.forEach((link) => validateActivityLink(link, seenCompositeKeys));
  }
  return payload;
}

async function loadExternalEventsMap(eventsFile, warnImpl) {
  let raw;
  try {
    raw = JSON.parse(await readFile(eventsFile, "utf8"));
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    warnImpl(`[sync-universities] Não foi possível ler eventsFile (${eventsFile}): ${message}`);
    return new Map();
  }
  if (!isObject(raw) || !Array.isArray(raw.events)) {
    warnImpl(`[sync-universities] Formato inválido de eventsFile (${eventsFile}); usando lista vazia.`);
    return new Map();
  }
  const map = new Map();
  for (const event of raw.events) {
    if (!isObject(event) || typeof event.id !== "string" || !event.id) continue;
    const sourceKey = typeof event.sourceKey === "string" && event.sourceKey
      ? event.sourceKey
      : (typeof event.source === "string" && typeof event.sourceId === "string"
        ? `${event.source}:${event.sourceId}`
        : "");
    if (!sourceKey) continue;
    map.set(`${sourceKey}::${event.id}`, event);
  }
  return map;
}

function buildInternalEventHref(slug) {
  return `/eventos/${encodeURIComponent(slug)}`;
}

function buildExternalEventHref(link, externalEvent) {
  const [fallbackSource = "", ...rest] = link.sourceKey.split(":");
  const fallbackSourceId = rest.join(":");
  const source = typeof externalEvent.source === "string" && externalEvent.source
    ? externalEvent.source
    : fallbackSource;
  const sourceId = typeof externalEvent.sourceId === "string" && externalEvent.sourceId
    ? externalEvent.sourceId
    : fallbackSourceId;
  const eventId = typeof externalEvent.id === "string" && externalEvent.id
    ? externalEvent.id
    : link.eventId;
  return `/eventos/${encodeURIComponent(source)}/${encodeURIComponent(sourceId)}/${encodeURIComponent(eventId)}`;
}

function cloneCommunity(community) {
  return community ? { slug: community.slug, name: community.name } : null;
}

function buildActivities(payload, externalEventByKey, warnImpl) {
  const internalEventById = new Map(
    payload.events.map((event) => [event.id.toLowerCase(), event]),
  );
  const activitiesByKey = new Map();

  for (const link of payload.activityLinks ?? []) {
    const normalizedId = normalizeEventKeyId(link.sourceKey, link.eventId);
    const activityKey = `${link.institutionId}::${link.sourceKey}::${normalizedId}`;
    const community = cloneCommunity(link.community);
    const relation = { community, relationType: link.relationType };

    let metadata;
    if (link.sourceKey === "internal:codaqui") {
      const internalEvent = link.event ?? internalEventById.get(normalizedId);
      if (!internalEvent) {
        warnImpl(`[sync-universities] Evento interno ausente (${link.sourceKey}, ${link.eventId}); atividade omitida.`);
        continue;
      }
      if (HIDDEN_EVENT_STATUSES.has(internalEvent.status)) continue;
      metadata = {
        title: internalEvent.title,
        startAt: internalEvent.startAt,
        status: internalEvent.status,
        location: internalEvent.location,
        href: buildInternalEventHref(internalEvent.slug),
        isExternal: false,
      };
    } else {
      const externalEvent = externalEventByKey.get(`${link.sourceKey}::${link.eventId}`);
      if (!externalEvent) {
        warnImpl(`[sync-universities] Evento externo ausente em eventsFile (${link.sourceKey}, ${link.eventId}); atividade omitida.`);
        continue;
      }
      if (HIDDEN_EVENT_STATUSES.has(externalEvent.status)) continue;
      metadata = {
        title: externalEvent.title,
        startAt: externalEvent.startAt,
        status: externalEvent.status,
        location: typeof externalEvent.location === "string" ? externalEvent.location : "",
        href: buildExternalEventHref(link, externalEvent),
        isExternal: true,
      };
    }

    const existing = activitiesByKey.get(activityKey);
    if (existing) {
      existing.relations.push(relation);
    } else {
      activitiesByKey.set(activityKey, {
        id: link.id,
        institutionId: link.institutionId,
        community,
        sourceKey: link.sourceKey,
        eventId: link.eventId,
        relationType: link.relationType,
        relations: [relation],
        ...metadata,
      });
    }
  }

  for (const event of payload.events) {
    const activityKey = `${event.institutionId}::internal:codaqui::${event.id.toLowerCase()}`;
    if (activitiesByKey.has(activityKey) || HIDDEN_EVENT_STATUSES.has(event.status)) continue;
    const community = cloneCommunity(event.community ?? null);
    const relationType = event.relationType ?? "partner";
    activitiesByKey.set(activityKey, {
      id: event.id,
      institutionId: event.institutionId,
      community,
      sourceKey: "internal:codaqui",
      eventId: event.id,
      relationType,
      relations: [{ community, relationType }],
      title: event.title,
      startAt: event.startAt,
      status: event.status,
      location: event.location,
      href: buildInternalEventHref(event.slug),
      isExternal: false,
    });
  }

  return Array.from(activitiesByKey.values()).sort((a, b) => {
    const timeDiff = Date.parse(a.startAt) - Date.parse(b.startAt);
    if (!Number.isNaN(timeDiff) && timeDiff !== 0) return timeDiff;
    return a.id.localeCompare(b.id);
  });
}

export async function syncUniversities({
  apiUrl = process.env.UNIVERSITIES_API_URL ?? "http://localhost:3001",
  outputFile = DEFAULT_OUTPUT_FILE,
  eventsFile = DEFAULT_EVENTS_FILE,
  now = () => new Date(),
  fetchImpl = fetch,
  renameImpl = rename,
  warnImpl = console.warn,
} = {}) {
  const response = await fetchImpl(`${apiUrl.replace(/\/$/, "")}/universities/public`);
  if (!response.ok) {
    throw new Error(`Falha ao consultar o Universitário: HTTP ${response.status}`);
  }
  const payload = validateUniversitiesPayload(await response.json());
  const externalEventByKey = await loadExternalEventsMap(eventsFile, warnImpl);
  const publicEvents = payload.events.filter((event) => !HIDDEN_EVENT_STATUSES.has(event.status));
  const activities = buildActivities(payload, externalEventByKey, warnImpl);
  const activityLinks = (payload.activityLinks ?? []).filter(
    (link) => !(link.event && HIDDEN_EVENT_STATUSES.has(link.event.status)),
  );

  const comparableNext = {
    cities: payload.cities,
    institutions: payload.institutions,
    events: publicEvents,
    activityLinks,
    activities,
  };

  try {
    const previous = JSON.parse(await readFile(outputFile, "utf8"));
    if (
      typeof previous.generatedAt === "string" &&
      isDeepStrictEqual(
        {
          cities: previous.cities,
          institutions: previous.institutions,
          events: previous.events,
          activityLinks: previous.activityLinks ?? [],
          activities: previous.activities,
        },
        comparableNext,
      )
    ) {
      return previous;
    }
  } catch {
    // Primeira execução ou snapshot ilegível: gravação completa.
  }

  const snapshot = {
    ...payload,
    events: publicEvents,
    activityLinks,
    activities,
    generatedAt: now().toISOString(),
  };
  const outputDirectory = path.dirname(outputFile);
  const temporaryFile = path.join(outputDirectory, `.${path.basename(outputFile)}.${randomUUID()}.tmp`);
  await mkdir(outputDirectory, { recursive: true });
  try {
    await writeFile(temporaryFile, `${JSON.stringify(snapshot, null, 2)}\n`, "utf8");
    await renameImpl(temporaryFile, outputFile);
  } catch (error) {
    await rm(temporaryFile, { force: true });
    throw error;
  }
  return snapshot;
}

const isCli = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isCli) {
  try {
    await syncUniversities();
    console.log("✓ Universitário sincronizado em", DEFAULT_OUTPUT_FILE);
  } catch (error) {
    console.error(`✖ ${error instanceof Error ? error.message : String(error)}`);
    process.exitCode = 1;
  }
}
