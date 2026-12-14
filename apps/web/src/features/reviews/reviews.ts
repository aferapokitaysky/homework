import { request } from "../../lib/http";

export type PendingEventReview = {
  eventId: string;
  title: string;
  category: string;
  startsAt: string;
  endsAt: string;
  venue: string | null;
};

export type ReviewVisibility = "Private" | "Public";

export type EventReviewPayload = {
  eventRating: number;
  organizerRating: number;
  comment?: string;
  visibility: ReviewVisibility;
};

export const pendingEventReviewsPath = "/me/reviews/pending";

export function eventReviewPath(eventId: string): string {
  return `/events/${encodeURIComponent(eventId)}/review`;
}

export function parsePendingEventReviews(value: unknown): PendingEventReview[] {
  if (!Array.isArray(value)) throw new Error("Не удалось загрузить список событий.");

  return value.map((item) => {
    if (!isRecord(item)
      || typeof item.eventId !== "string"
      || typeof item.title !== "string"
      || typeof item.category !== "string"
      || typeof item.startsAt !== "string"
      || !Number.isFinite(Date.parse(item.startsAt))
      || typeof item.endsAt !== "string"
      || !Number.isFinite(Date.parse(item.endsAt))
      || !(typeof item.venue === "string" || item.venue === null)) {
      throw new Error("Не удалось загрузить список событий.");
    }

    return {
      eventId: item.eventId,
      title: item.title,
      category: item.category,
      startsAt: item.startsAt,
      endsAt: item.endsAt,
      venue: item.venue,
    };
  });
}

export function buildEventReviewPayload(
  eventRating: number,
  organizerRating: number,
  comment: string,
  visibility: ReviewVisibility,
): EventReviewPayload {
  if (!isRating(eventRating) || !isRating(organizerRating)) {
    throw new Error("Оцените событие и организатора от 1 до 5.");
  }

  const normalizedComment = comment.trim();
  return {
    eventRating,
    organizerRating,
    ...(normalizedComment ? { comment: normalizedComment } : {}),
    visibility,
  };
}

export async function getPendingEventReviews(signal?: AbortSignal): Promise<PendingEventReview[]> {
  const result = await request<unknown>(pendingEventReviewsPath, "GET", undefined, signal);
  return parsePendingEventReviews(result);
}

export function submitEventReview(eventId: string, payload: EventReviewPayload): Promise<unknown> {
  return request(eventReviewPath(eventId), "PUT", payload);
}

function isRating(value: number): boolean {
  return Number.isInteger(value) && value >= 1 && value <= 5;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
