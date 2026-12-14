import { normalizeEvent, type LocalEvent } from "../../lib/events";

export type PublicEvent = LocalEvent & {
  status: "Published";
  organizerId: string;
  capacity: number;
};

const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export function parsePublicEvent(value: unknown): PublicEvent | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;

  const record = value as Record<string, unknown>;
  const event = normalizeEvent(record);
  if (!event || record.visibility !== "Public" || record.status !== "Published") return null;
  if (!uuidPattern.test(event.id) || typeof record.organizerId !== "string" || !uuidPattern.test(record.organizerId)) return null;
  if (typeof record.capacity !== "number" || !Number.isSafeInteger(record.capacity) || record.capacity < 1) return null;
  if (event.endsAt && (!Number.isFinite(Date.parse(event.endsAt)) || Date.parse(event.endsAt) < Date.parse(event.startsAt))) return null;

  return { ...event, visibility: "public", status: "Published", organizerId: record.organizerId, capacity: record.capacity };
}

export function eventSlug(title: string, id: string): string {
  const slug = title
    .toLocaleLowerCase("uk")
    .normalize("NFC")
    .replace(/[^\p{L}\p{N}]+/gu, "-")
    .replace(/^-|-$/g, "")
    .slice(0, 72)
    .replace(/-$/g, "");

  return `${slug || "event"}-${id.toLowerCase()}`;
}

export function eventIdFromSlug(slug: string): string | null {
  const match = slug.match(/(?:^|-)([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})$/i);
  return match?.[1] ?? null;
}

export function mapDirectionsUrl(latitude: number, longitude: number): string {
  if (!Number.isFinite(latitude) || latitude < -90 || latitude > 90 || !Number.isFinite(longitude) || longitude < -180 || longitude > 180) {
    throw new RangeError("Event coordinates are outside valid geographic bounds.");
  }
  return `https://www.google.com/maps/dir/?api=1&destination=${latitude},${longitude}`;
}

export function appleDirectionsUrl(latitude: number, longitude: number): string {
  if (!Number.isFinite(latitude) || latitude < -90 || latitude > 90 || !Number.isFinite(longitude) || longitude < -180 || longitude > 180) {
    throw new RangeError("Event coordinates are outside valid geographic bounds.");
  }
  return `https://maps.apple.com/?daddr=${latitude},${longitude}&dirflg=d`;
}
