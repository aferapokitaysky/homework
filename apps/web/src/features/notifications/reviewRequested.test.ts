import { describe, expect, it } from "vitest";
import { parseReviewRequested } from "./reviewRequested";

const notification = {
  notificationId: "11111111-1111-4111-8111-111111111111",
  eventId: "22222222-2222-4222-8222-222222222222",
  title: "Вечер настольных игр",
  endsAt: "2026-12-14T20:00:00Z",
};

describe("запросы отзыва по событию", () => {
  it("принимает минимальное валидное сообщение", () => {
    expect(parseReviewRequested(notification)).toEqual(notification);
  });

  it("отклоняет сообщение без корректного времени или с неполным названием", () => {
    expect(parseReviewRequested({ ...notification, endsAt: "вчера" })).toBeNull();
    expect(parseReviewRequested({ ...notification, title: "  " })).toBeNull();
  });
});
