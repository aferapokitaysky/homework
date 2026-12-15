import type { EventReviewStatus } from "./eventReviews";

export function eventReviewStatusLabel(status: EventReviewStatus) {
  if (status === "Pending") return "На проверке";
  return status === "Approved" ? "Одобрен" : "Отклонён";
}

export function eventReviewCountWord(count: number) {
  const lastTwo = count % 100;
  const last = count % 10;
  if (lastTwo >= 11 && lastTwo <= 14) return "отзывов";
  if (last === 1) return "отзыв";
  if (last >= 2 && last <= 4) return "отзыва";
  return "отзывов";
}

export function formatRating(rating: number) {
  return `${rating} из 5`;
}
