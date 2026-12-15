import { describe, expect, it, vi } from "vitest";
import { buildEventReviewPayload, eventReviewPath, getMyEventReviews, myEventReviewsPageSize, myEventReviewsPath, parseMyEventReviewPage, parsePendingEventReviews, pendingEventReviewsPath, submitEventReview, type MyEventReview, type PendingEventReview } from "./reviews";

const pending: PendingEventReview = {
  eventId: "event-14",
  title: "Вечер настольных игр",
  category: "Настольные игры",
  startsAt: "2026-12-12T16:00:00Z",
  endsAt: "2026-12-12T19:00:00Z",
  venue: "Кременчуг",
};

describe("контракт отзывов", () => {
  it("использует согласованные пути списка и отправки отзыва", () => {
    expect(pendingEventReviewsPath).toBe("/me/reviews/pending");
    expect(eventReviewPath("event/14")).toBe("/events/event%2F14/review");
  });

  it("формирует адрес личной истории с пагинацией page/pageSize", () => {
    expect(myEventReviewsPageSize).toBe(10);
    expect(myEventReviewsPath(2)).toBe("/me/reviews?page=2&pageSize=10");
  });

  it("разбирает личную историю, включая приватную запись и общее число страниц", () => {
    const review: MyEventReview = {
      id: "review-1",
      eventId: "event-1",
      title: "Закрытая встреча",
      category: "Настольные игры",
      startsAt: "2026-12-12T16:00:00Z",
      eventRating: 4,
      organizerRating: 5,
      comment: "Хорошая организация",
      visibility: "Private",
      moderationStatus: "Pending",
      createdAt: "2026-12-13T10:00:00Z",
      updatedAt: "2026-12-13T10:00:00Z",
    };
    expect(parseMyEventReviewPage({ items: [review], page: 2, pageSize: 10, total: 11 })).toEqual({
      items: [review], page: 2, pageSize: 10, total: 11,
    });
    expect(() => parseMyEventReviewPage({ items: [{ ...review, eventRating: 6 }], page: 1, pageSize: 10, total: 1 }))
      .toThrow("Не удалось загрузить историю отзывов.");
  });

  it("запрашивает только личный endpoint и передаёт сигнал отмены", async () => {
    const fetchMock = vi.fn().mockResolvedValue(new Response(JSON.stringify({ items: [], page: 1, pageSize: 10, total: 0 }), {
      headers: { "Content-Type": "application/json" },
    }));
    vi.stubGlobal("fetch", fetchMock);
    const controller = new AbortController();
    try {
      await getMyEventReviews(1, controller.signal);
      expect(fetchMock).toHaveBeenCalledWith("/api/v1/me/reviews?page=1&pageSize=10", expect.objectContaining({
        method: "GET", cache: "no-store", signal: controller.signal,
      }));
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it("отправляет оценки через PUT с CSRF-токеном и строковой видимостью API", async () => {
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(new Response(JSON.stringify({ token: "csrf-token" }), {
        headers: { "Content-Type": "application/json" },
      }))
      .mockResolvedValueOnce(new Response(JSON.stringify({ id: "review-1" }), {
        headers: { "Content-Type": "application/json" },
      }));
    vi.stubGlobal("fetch", fetchMock);

    try {
      const payload = { eventRating: 4, organizerRating: 5, visibility: "Private" as const };
      await submitEventReview("event/14", payload);

      expect(fetchMock).toHaveBeenNthCalledWith(1, "/api/v1/auth/csrf", expect.any(Object));
      expect(fetchMock.mock.calls[1][0]).toBe("/api/v1/events/event%2F14/review");
      expect(fetchMock.mock.calls[1][1]).toMatchObject({ method: "PUT", body: JSON.stringify(payload) });
      expect(new Headers(fetchMock.mock.calls[1][1]?.headers).get("X-CSRF-TOKEN")).toBe("csrf-token");
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it("разбирает только поля событий, ожидающих оценки", () => {
    expect(parsePendingEventReviews([{ ...pending, organizerEmail: "private@example.com" }])).toEqual([pending]);
  });

  it("отклоняет malformed pending response", () => {
    expect(() => parsePendingEventReviews({ items: [pending] })).toThrow("Не удалось загрузить список событий.");
    expect(() => parsePendingEventReviews([{ ...pending, endsAt: "invalid" }])).toThrow("Не удалось загрузить список событий.");
  });

  it("создаёт отдельные оценки, оставляя приватность по умолчанию выбором UI", () => {
    expect(buildEventReviewPayload(4, 5, "  fixture-text  ", "Private")).toEqual({
      eventRating: 4,
      organizerRating: 5,
      comment: "fixture-text",
      visibility: "Private",
    });
  });

  it("не отправляет пустой комментарий и запрещает оценки вне диапазона", () => {
    expect(buildEventReviewPayload(1, 5, "  ", "Public")).toEqual({
      eventRating: 1,
      organizerRating: 5,
      visibility: "Public",
    });
    expect(() => buildEventReviewPayload(0, 4, "", "Private")).toThrow("Оцените событие и организатора от 1 до 5.");
    expect(() => buildEventReviewPayload(4, 6, "", "Private")).toThrow("Оцените событие и организатора от 1 до 5.");
  });
});
