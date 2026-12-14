import { fetchWithCsrf } from "../../lib/api";

const apiBase = process.env.NEXT_PUBLIC_API_BASE_URL?.replace(/\/+$/, "") || "/api/v1";
export const eventReviewPageSize = 20;

export type EventReviewStatus = "Pending" | "Approved" | "Rejected";
export type EventReview = {
  id: string;
  eventId: string;
  userId: string;
  displayName: string;
  eventRating: number;
  organizerRating: number;
  comment: string | null;
  visibility: "Public";
  moderationStatus: EventReviewStatus;
  createdAt: string;
  updatedAt: string;
};

export type EventReviewPage = {
  items: EventReview[];
  page: number;
  pageSize: number;
  total: number;
};

export class EventReviewModerationError extends Error {
  constructor(message: string, readonly status?: number) {
    super(message);
  }
}

const errors: Record<number, string> = {
  400: "Не удалось применить этот фильтр. Обновите страницу.",
  401: "Сессия истекла. Войдите снова.",
  403: "У вас нет прав для модерации отзывов.",
  409: "Отзыв уже изменился. Список обновлён.",
  429: "Слишком много запросов. Попробуйте позже.",
};

export function eventReviewError(reason: unknown, fallback: string) {
  return reason instanceof EventReviewModerationError ? reason.message : fallback;
}

function validDate(value: unknown): value is string {
  return typeof value === "string" && Number.isFinite(Date.parse(value));
}

function isEventReview(value: unknown): value is EventReview {
  if (!value || typeof value !== "object") return false;
  const review = value as Record<string, unknown>;
  return typeof review.id === "string" && review.id.length > 0
    && typeof review.eventId === "string" && review.eventId.length > 0
    && typeof review.userId === "string" && review.userId.length > 0
    && typeof review.displayName === "string"
    && Number.isInteger(review.eventRating) && Number(review.eventRating) >= 1 && Number(review.eventRating) <= 5
    && Number.isInteger(review.organizerRating) && Number(review.organizerRating) >= 1 && Number(review.organizerRating) <= 5
    && (review.comment === null || typeof review.comment === "string")
    && review.visibility === "Public"
    && (review.moderationStatus === "Pending" || review.moderationStatus === "Approved" || review.moderationStatus === "Rejected")
    && validDate(review.createdAt) && validDate(review.updatedAt);
}

async function read(response: Response): Promise<unknown> {
  if (!response.ok) {
    throw new EventReviewModerationError(
      errors[response.status] ?? "Сервис модерации отзывов временно недоступен.",
      response.status,
    );
  }
  return response.json();
}

export async function listEventReviews(
  status: EventReviewStatus,
  page: number,
  signal: AbortSignal,
): Promise<EventReviewPage> {
  const url = `${apiBase}/admin/event-reviews?status=${status}&page=${page}&pageSize=${eventReviewPageSize}`;
  const response = await fetch(url, {
    signal,
    cache: "no-store",
    credentials: "include",
    headers: { Accept: "application/json" },
  });
  const body = await read(response);
  if (body && typeof body === "object"
    && "items" in body && Array.isArray(body.items) && body.items.every(isEventReview)
    && body.items.every(item => item.moderationStatus === status)
    && "page" in body && body.page === page
    && "pageSize" in body && body.pageSize === eventReviewPageSize
    && "total" in body && typeof body.total === "number" && Number.isSafeInteger(body.total) && body.total >= 0) {
    return { items: body.items, page, pageSize: eventReviewPageSize, total: body.total };
  }
  throw new EventReviewModerationError("Не удалось прочитать очередь отзывов.");
}

export async function moderateEventReview(id: string, status: Exclude<EventReviewStatus, "Pending">) {
  const response = await fetchWithCsrf(apiBase, `${apiBase}/admin/event-reviews/${encodeURIComponent(id)}`, {
    method: "PATCH",
    headers: { Accept: "application/json", "Content-Type": "application/json" },
    body: JSON.stringify({ status }),
  });
  const review = await read(response);
  if (!isEventReview(review) || review.id !== id || review.moderationStatus !== status) {
    throw new EventReviewModerationError("Не удалось подтвердить решение. Обновите список.");
  }
  return review;
}
