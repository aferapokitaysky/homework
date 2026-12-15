import { describe, expect, it } from "vitest";
import { eventReviewCountWord, eventReviewStatusLabel, formatRating } from "./eventReviewPresentation";

describe("event review moderation presentation", () => {
  it("labels API moderation statuses in Russian", () => {
    expect(["Pending", "Approved", "Rejected"].map(status =>
      eventReviewStatusLabel(status as "Pending" | "Approved" | "Rejected"),
    )).toEqual(["На проверке", "Одобрен", "Отклонён"]);
  });

  it("declines review counts correctly", () => {
    expect([0, 1, 2, 5, 11, 21, 24, 112].map(eventReviewCountWord)).toEqual([
      "отзывов", "отзыв", "отзыва", "отзывов", "отзывов", "отзыв", "отзыва", "отзывов",
    ]);
  });

  it("keeps event and organizer ratings explicit", () => {
    expect(formatRating(4)).toBe("4 из 5");
  });
});
