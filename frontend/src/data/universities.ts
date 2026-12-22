import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

export type UniversityActivityRelationType = "partner" | "host" | "sponsor";

export interface PublicCity {
  id: string;
  name: string;
  uf: string;
  isActive?: boolean;
}

export interface PublicInstitution {
  id: string;
  slug: string;
  name: string;
  website: string | null;
  city: PublicCity | null;
  ambassador: {
    githubHandle: string;
    name: string;
    avatarUrl: string;
    validUntil: string | null;
  } | null;
}

export interface PublicUniversityCommunity {
  slug: string;
  name: string;
}

export interface PublicUniversityActivityRelation {
  community: PublicUniversityCommunity | null;
  relationType: UniversityActivityRelationType;
}

export interface PublicUniversityEvent {
  id: string;
  slug: string;
  title: string;
  startAt: string;
  status: string;
  location: string;
  institutionId: string;
  community?: PublicUniversityCommunity | null;
  relationType?: UniversityActivityRelationType;
}

export interface PublicUniversityActivity {
  id: string;
  institutionId: string;
  community: PublicUniversityCommunity | null;
  sourceKey: string;
  eventId: string;
  relationType: UniversityActivityRelationType;
  relations: PublicUniversityActivityRelation[];
  title: string;
  startAt: string;
  status: string;
  location: string;
  href: string;
  isExternal: boolean;
}

export interface UniversitiesIndex {
  generatedAt: string | null;
  cities: PublicCity[];
  institutions: PublicInstitution[];
  events: PublicUniversityEvent[];
  activities: PublicUniversityActivity[];
}

const FORBIDDEN_PRIVATE_FIELDS = ["applications", "applicationNotes", "contactEmail", "createdById", "registeredById"] as const;
const HIDDEN_EVENT_STATUSES = new Set(["draft", "canceled"]);

function isObject(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function assertNoPrivateFields(value: unknown): void {
  if (Array.isArray(value)) {
    value.forEach(assertNoPrivateFields);
    return;
  }
  if (!isObject(value)) return;
  for (const field of FORBIDDEN_PRIVATE_FIELDS) {
    if (Object.hasOwn(value, field)) {
      throw new TypeError(`${field} não é público.`);
    }
  }
  for (const nested of Object.values(value)) {
    assertNoPrivateFields(nested);
  }
}

function assertPublicSnapshot(snapshot: Record<string, unknown>): void {
  assertNoPrivateFields(snapshot);
  if (!Array.isArray(snapshot.cities) || !Array.isArray(snapshot.institutions) || !Array.isArray(snapshot.events)) {
    throw new TypeError("Snapshot do Universitário inválido.");
  }
  for (const institution of snapshot.institutions) {
    if (!isObject(institution)) throw new TypeError("IES pública inválida.");
  }
  if (snapshot.activities !== undefined && !Array.isArray(snapshot.activities)) {
    throw new TypeError("Atividades públicas inválidas.");
  }
}

function mapLegacyEventsToActivities(events: PublicUniversityEvent[]): PublicUniversityActivity[] {
  return events
    .filter((event) => !HIDDEN_EVENT_STATUSES.has(event.status))
    .map((event) => {
      const community = event.community ?? null;
      const relationType: UniversityActivityRelationType = event.relationType ?? "partner";
      return {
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
        href: `/eventos/${encodeURIComponent(event.slug)}`,
        isExternal: false,
      };
    });
}

function emptyIndex(): UniversitiesIndex {
  return { generatedAt: null, cities: [], institutions: [], events: [], activities: [] };
}

export function loadUniversitiesIndex(
  filePath = fileURLToPath(new URL("../../public/universities/index.json", import.meta.url)),
): UniversitiesIndex {
  try {
    const snapshot = JSON.parse(readFileSync(filePath, "utf8")) as Record<string, unknown>;
    assertPublicSnapshot(snapshot);
    const events = snapshot.events as PublicUniversityEvent[];
    const activities = Array.isArray(snapshot.activities)
      ? (snapshot.activities as PublicUniversityActivity[])
      : mapLegacyEventsToActivities(events);
    return {
      generatedAt: typeof snapshot.generatedAt === "string" ? snapshot.generatedAt : null,
      cities: snapshot.cities as PublicCity[],
      institutions: snapshot.institutions as PublicInstitution[],
      events,
      activities,
    };
  } catch {
    return emptyIndex();
  }
}
