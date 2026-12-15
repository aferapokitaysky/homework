import { normalizeEvent, type LocalEvent } from "../../lib/events";

export type PublicEvent = LocalEvent & {
  status: "Published";
  organizerId: string;
  organizerDisplayName?: string;
  organizerRatingAverage: number | null;
  organizerRatingCount: number;
  eventRatingAverage: number | null;
  eventRatingCount: number;
  capacity: number;
};

export type PublicEventRatingSummary = {
  average: number | null;
  count: number;
};

export type PublicEventReview = {
  id: string;
  userId: string;
  displayName: string;
  eventRating: number;
  organizerRating: number;
  comment: string | null;
  createdAt: string;
};

export type PublicEventReviewsPage = {
  items: PublicEventReview[];
  total: number;
  eventRating: PublicEventRatingSummary;
  organizerRating: PublicEventRatingSummary;
};

const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export function parsePublicEvent(value: unknown): PublicEvent | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;

  const record = value as Record<string, unknown>;
  const event = normalizeEvent(record);
  if (!event || record.visibility !== "Public" || record.status !== "Published") return null;
  if (!uuidPattern.test(event.id) || typeof record.organizerId !== "string" || !uuidPattern.test(record.organizerId)) return null;
  if (typeof record.capacity !== "number" || !Number.isSafeInteger(record.capacity) || record.capacity < 1) return null;
  if (!event.endsAt || !Number.isFinite(Date.parse(event.endsAt)) || Date.parse(event.endsAt) <= Date.parse(event.startsAt)) return null;

  const organizerRating = parseRatingSummary(record.organizerRatingAverage, record.organizerRatingCount);
  const organizerDisplayName = typeof record.organizerDisplayName === "string" && record.organizerDisplayName.trim()
    ? record.organizerDisplayName.trim()
    : undefined;

  return {
    ...event,
    visibility: "public",
    status: "Published",
    organizerId: record.organizerId,
    organizerDisplayName,
    organizerRatingAverage: organizerRating.average,
    organizerRatingCount: organizerRating.count,
    eventRatingAverage: null,
    eventRatingCount: 0,
    capacity: record.capacity,
  };
}

export function parsePublicEventReviews(value: unknown): PublicEventReviewsPage | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const record = value as Record<string, unknown>;
  if (!Array.isArray(record.items)) return null;

  const items = record.items.map(parsePublicReview).filter((review): review is PublicEventReview => review !== null);
  const total = typeof record.total === "number" && Number.isSafeInteger(record.total) && record.total >= 0
    ? record.total
    : null;
  if (total === null) return null;

  return {
    items,
    total,
    eventRating: parseRatingSummary(record.eventRatingAverage, record.eventRatingCount),
    organizerRating: parseRatingSummary(record.organizerRatingAverage, record.organizerRatingCount),
  };
}

function parsePublicReview(value: unknown): PublicEventReview | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const record = value as Record<string, unknown>;
  const id = typeof record.id === "string" ? record.id : "";
  const userId = typeof record.userId === "string" ? record.userId : "";
  const displayName = typeof record.displayName === "string" ? record.displayName.trim() : "";
  const createdAt = typeof record.createdAt === "string" ? record.createdAt : "";
  const eventRating = record.eventRating;
  const organizerRating = record.organizerRating;
  const comment = typeof record.comment === "string" ? record.comment.trim() || null : null;

  if (!uuidPattern.test(id) || !uuidPattern.test(userId) || !displayName || !Number.isFinite(Date.parse(createdAt))) return null;
  if (!Number.isSafeInteger(eventRating) || (eventRating as number) < 1 || (eventRating as number) > 5) return null;
  if (!Number.isSafeInteger(organizerRating) || (organizerRating as number) < 1 || (organizerRating as number) > 5) return null;

  return { id, userId, displayName, eventRating: eventRating as number, organizerRating: organizerRating as number, comment, createdAt };
}

export function parsePublicEventRating(value: unknown): PublicEventRatingSummary | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const record = value as Record<string, unknown>;
  return parseRatingSummary(record.eventRatingAverage, record.eventRatingCount);
}

function parseRatingSummary(averageValue: unknown, countValue: unknown): PublicEventRatingSummary {
  const count = typeof countValue === "number" && Number.isSafeInteger(countValue) && countValue >= 0 ? countValue : 0;
  const average = typeof averageValue === "number" && Number.isFinite(averageValue) && averageValue >= 1 && averageValue <= 5
    ? averageValue
    : null;

  return { average: count > 0 ? average : null, count };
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

export function eventPath(title: string, id: string): string {
  return `/events/${encodeURIComponent(eventSlug(title, id))}`;
}

export function isCanonicalEventSlug(slug: string, title: string, id: string): boolean {
  try {
    return decodeURIComponent(slug) === eventSlug(title, id);
  } catch {
    return false;
  }
}

export function eventIdFromSlug(slug: string): string | null {
  const match = slug.match(/(?:^|-)([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})$/i);
  return match?.[1] ?? null;
}
