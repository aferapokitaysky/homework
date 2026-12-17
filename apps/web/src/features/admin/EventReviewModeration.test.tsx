// @vitest-environment jsdom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { expect, it, vi } from "vitest";
import { EventReviewModeration } from "./EventReviewModeration";
import { listEventReviews } from "./eventReviews";

vi.mock("./eventReviews", () => ({
  eventReviewPageSize: 20,
  listEventReviews: vi.fn(),
  moderateEventReview: vi.fn(),
  eventReviewError: () => "Ошибка",
}));
Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

it("возвращается на существующую страницу после сокращения списка", async () => {
  const review = { id: "review", eventId: "event", userId: "user", displayName: "Анна", moderationStatus: "Pending" as const, visibility: "Public" as const, eventRating: 5, organizerRating: 4, comment: null, createdAt: "2026-12-16T10:00:00Z", updatedAt: "2026-12-16T10:00:00Z" };
  vi.mocked(listEventReviews)
    .mockResolvedValueOnce({ items: [review], total: 21, page: 1, pageSize: 20 })
    .mockResolvedValueOnce({ items: [review], total: 21, page: 2, pageSize: 20 })
    .mockResolvedValueOnce({ items: [], total: 20, page: 2, pageSize: 20 })
    .mockResolvedValueOnce({ items: [review], total: 20, page: 1, pageSize: 20 });
  const container = document.createElement("div");
  document.body.append(container);
  const root = createRoot(container);
  try {
    await act(async () => root.render(<EventReviewModeration />));
    await act(async () => container.querySelector<HTMLButtonElement>('[aria-label="Следующая страница"]')?.click());
    expect(vi.mocked(listEventReviews).mock.calls[1]?.[1]).toBe(2);
    // Повторный запрос может вернуть уменьшившееся число записей после решения другого модератора.
    await act(async () => [...container.querySelectorAll("button")].find(button => button.textContent?.includes("Обновить"))?.click());
    expect(vi.mocked(listEventReviews).mock.calls.map(call => call[1])).toEqual([1, 2, 2, 1]);
    expect(container.textContent).toContain("Анна");
  } finally {
    act(() => root.unmount());
    container.remove();
    vi.mocked(listEventReviews).mockReset();
  }
});
