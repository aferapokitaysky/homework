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

export type MyEventReview = {
  id: string;
  eventId: string;
  title: string;
  category: string;
  startsAt: string;
  eventRating: number;
  organizerRating: number;
  comment: string | null;
  visibility: ReviewVisibility;
  moderationStatus: "Pending" | "Approved" | "Rejected";
  createdAt: string;
  updatedAt: string;
};

export type MyEventReviewPage = {
  items: MyEventReview[];
  page: number;
  pageSize: number;
  total: number;
};

export type EventReviewPayload = {
  eventRating: number;
  organizerRating: number;
  comment?: string;
  visibility: ReviewVisibility;
};

export const pendingEventReviewsPath = "/me/reviews/pending";
export const myEventReviewsPageSize = 10;

export function myEventReviewsPath(page: number, pageSize = myEventReviewsPageSize): string {
  return `/me/reviews?page=${page}&pageSize=${pageSize}`;
}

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

export function parseMyEventReviewPage(value: unknown): MyEventReviewPage {
  if (!isRecord(value) || !Array.isArray(value.items)
    || !isPositiveInteger(value.page) || !isPositiveInteger(value.pageSize)
    || !Number.isInteger(value.total) || (value.total as number) < 0) {
    throw new Error("Не удалось загрузить историю отзывов.");
  }

  return {
    items: value.items.map(parseMyEventReview),
    page: value.page,
    pageSize: value.pageSize,
    total: value.total as number,
  };
}

export async function getMyEventReviews(page: number, signal?: AbortSignal): Promise<MyEventReviewPage> {
  if (!isPositiveInteger(page)) throw new Error("Некорректный номер страницы.");
  const result = await request<unknown>(myEventReviewsPath(page), "GET", undefined, signal);
  return parseMyEventReviewPage(result);
}

export function submitEventReview(eventId: string, payload: EventReviewPayload): Promise<unknown> {
  return request(eventReviewPath(eventId), "PUT", payload);
}

function isRating(value: unknown): value is number {
  return typeof value === "number" && Number.isInteger(value) && value >= 1 && value <= 5;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function parseMyEventReview(value: unknown): MyEventReview {
  if (!isRecord(value)
    || typeof value.id !== "string" || typeof value.eventId !== "string"
    || typeof value.title !== "string" || typeof value.category !== "string"
    || !isDate(value.startsAt) || !isRating(value.eventRating) || !isRating(value.organizerRating)
    || !(typeof value.comment === "string" || value.comment === null)
    || (value.visibility !== "Private" && value.visibility !== "Public")
    || (value.moderationStatus !== "Pending" && value.moderationStatus !== "Approved" && value.moderationStatus !== "Rejected")
    || !isDate(value.createdAt) || !isDate(value.updatedAt)) {
    throw new Error("Не удалось загрузить историю отзывов.");
  }

  return {
    id: value.id,
    eventId: value.eventId,
    title: value.title,
    category: value.category,
    startsAt: value.startsAt,
    eventRating: value.eventRating,
    organizerRating: value.organizerRating,
    comment: value.comment,
    visibility: value.visibility,
    moderationStatus: value.moderationStatus,
    createdAt: value.createdAt,
    updatedAt: value.updatedAt,
  };
}

function isPositiveInteger(value: unknown): value is number {
  return typeof value === "number" && Number.isInteger(value) && value > 0;
}

function isDate(value: unknown): value is string {
  return typeof value === "string" && Number.isFinite(Date.parse(value));
}
