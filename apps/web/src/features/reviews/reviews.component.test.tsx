import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { EventReviewForm } from "./EventReviewForm";
import type { PendingEventReview } from "./reviews";

const event: PendingEventReview = {
  eventId: "event-14",
  title: "Вечер настольных игр",
  category: "Настольные игры",
  startsAt: "2026-12-12T16:00:00Z",
  endsAt: "2026-12-12T19:00:00Z",
  venue: null,
};

describe("форма отзыва после события", () => {
  it("разделяет обязательные оценки и оставляет приватность выбранной по умолчанию", () => {
    const html = renderToStaticMarkup(<EventReviewForm event={event} onSubmitted={vi.fn()} />);

    expect(html).toContain("Оценка события");
    expect(html).toContain("Оценка организатора");
    expect(html.match(/required=""/g)).toHaveLength(10);
    expect(html).toMatch(/name="visibility-event-14" checked="" value="Private"/);
    expect(html).toContain('value="Public"');
    expect(html).toContain("Комментарий");
    expect(html).toContain("Отправить отзыв");
    expect(html).not.toMatch(/name="visibility-event-14" checked="" value="Public"/);
  });

  it("показывает success-состояние вместо формы после успешной отправки", () => {
    const html = renderToStaticMarkup(<EventReviewForm event={event} onSubmitted={vi.fn()} submitted />);

    expect(html).toContain('role="status"');
    expect(html).toContain("Отзыв отправлен.");
    expect(html).not.toContain("Отправить отзыв");
  });
});
