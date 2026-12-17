// @vitest-environment jsdom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { expect, it, vi } from "vitest";
import { PendingEventReviews } from "./PendingEventReviews";
import { getPendingEventReviews, type PendingEventReview } from "./reviews";

vi.mock("./reviews", () => ({ getPendingEventReviews: vi.fn() }));
vi.mock("./EventReviewForm", () => ({
  EventReviewForm: ({ event, onSubmitted, submitted }: { event: { eventId: string }; onSubmitted: (id: string) => void; submitted: boolean }) =>
    submitted ? <span>Отзыв отправлен</span> : <button onClick={() => onSubmitted(event.eventId)}>Отправить</button>,
}));
Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

it("игнорирует обновление списка, начатое до отправки отзыва", async () => {
  const event: PendingEventReview = { eventId: "event-1", title: "Встреча", category: "Общение", venue: null, startsAt: "2026-12-16T09:00:00Z", endsAt: "2026-12-16T10:00:00Z" };
  let finish: (value: typeof event[]) => void = () => {};
  const pending = new Promise<typeof event[]>(resolve => { finish = resolve; });
  vi.mocked(getPendingEventReviews).mockResolvedValueOnce([event]).mockReturnValueOnce(pending);
  const container = document.createElement("div");
  document.body.append(container);
  const root = createRoot(container);
  try {
    await act(async () => root.render(<PendingEventReviews />));
    const button = (label: string) => [...container.querySelectorAll("button")].find(element => element.textContent === label)!;
    act(() => button("Обновить").click());
    act(() => button("Отправить").click());
    await act(async () => { finish([event]); await pending; });
    expect(container.textContent).toContain("Отзыв отправлен");
    expect(vi.mocked(getPendingEventReviews).mock.calls[1]?.[0]?.aborted).toBe(true);
  } finally {
    act(() => root.unmount());
    container.remove();
    vi.mocked(getPendingEventReviews).mockReset();
  }
});
