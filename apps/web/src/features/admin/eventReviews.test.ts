import { afterEach, describe, expect, it, vi } from "vitest";
import { eventReviewPageSize, listEventReviews, moderateEventReview, EventReviewModerationError } from "./eventReviews";

afterEach(() => vi.unstubAllGlobals());

const review = {
  id: "review-id",
  eventId: "event-id",
  userId: "user-id",
  displayName: "Анна",
  eventRating: 5,
  organizerRating: 4,
  comment: "Хорошая встреча",
  visibility: "Public",
  moderationStatus: "Pending",
  createdAt: "2026-12-14T12:00:00Z",
  updatedAt: "2026-12-14T12:00:00Z",
};

describe("event review moderation API", () => {
  it("loads the selected status with the requested pagination", async () => {
    const fetcher = vi.fn<typeof fetch>().mockResolvedValueOnce(new Response(JSON.stringify({
      items: [review], page: 2, pageSize: eventReviewPageSize, total: 21,
    }), { status: 200 }));
    vi.stubGlobal("fetch", fetcher);

    const result = await listEventReviews("Pending", 2, new AbortController().signal);

    expect(result.items).toHaveLength(1);
    expect(fetcher).toHaveBeenCalledWith(
      "/api/v1/admin/event-reviews?status=Pending&page=2&pageSize=20",
      expect.objectContaining({ cache: "no-store", credentials: "include" }),
    );
  });

  it("rejects malformed page items rather than rendering unvalidated data", async () => {
    vi.stubGlobal("fetch", vi.fn<typeof fetch>().mockResolvedValueOnce(new Response(JSON.stringify({
      items: [{ ...review, eventRating: 8 }], page: 1, pageSize: 20, total: 1,
    }), { status: 200 })));

    await expect(listEventReviews("Pending", 1, new AbortController().signal)).rejects.toEqual(
      expect.objectContaining<Partial<EventReviewModerationError>>({ message: "Не удалось прочитать очередь отзывов." }),
    );
  });

  it("rejects items that do not match the selected moderation queue", async () => {
    vi.stubGlobal("fetch", vi.fn<typeof fetch>().mockResolvedValueOnce(new Response(JSON.stringify({
      items: [{ ...review, moderationStatus: "Approved" }], page: 1, pageSize: 20, total: 1,
    }), { status: 200 })));

    await expect(listEventReviews("Pending", 1, new AbortController().signal)).rejects.toEqual(
      expect.objectContaining<Partial<EventReviewModerationError>>({ message: "Не удалось прочитать очередь отзывов." }),
    );
  });

  it("sends an authenticated CSRF-protected moderation decision", async () => {
    const fetcher = vi.fn<typeof fetch>()
      .mockResolvedValueOnce(new Response(JSON.stringify({ token: "csrf-token" }), { status: 200 }))
      .mockResolvedValueOnce(new Response(JSON.stringify({ ...review, moderationStatus: "Approved" }), { status: 200 }));
    vi.stubGlobal("fetch", fetcher);

    const updated = await moderateEventReview("review-id", "Approved");

    expect(updated.moderationStatus).toBe("Approved");
    const [url, options] = fetcher.mock.calls[1];
    expect(url).toBe("/api/v1/admin/event-reviews/review-id");
    expect(options?.method).toBe("PATCH");
    expect(new Headers(options?.headers).get("X-CSRF-TOKEN")).toBe("csrf-token");
    expect(JSON.parse(String(options?.body))).toEqual({ status: "Approved" });
  });

  it("turns a backend permission denial into a useful message", async () => {
    vi.stubGlobal("fetch", vi.fn<typeof fetch>().mockResolvedValueOnce(new Response("{}", { status: 403 })));

    await expect(listEventReviews("Pending", 1, new AbortController().signal)).rejects.toEqual(
      expect.objectContaining<Partial<EventReviewModerationError>>({
        status: 403,
        message: "У вас нет прав для модерации отзывов.",
      }),
    );
  });
});
