import { parsePublicEventRating, type PublicEvent } from "./publicEvent";

export type EventPreviewSummary = {
  organizerId: string;
  organizerName: string;
  organizerRatingAverage: number | null;
  organizerRatingCount: number;
  eventRatingAverage: number | null;
  eventRatingCount: number;
};

export function createEventPreviewSummary(event: PublicEvent, ratingValue: unknown): EventPreviewSummary {
  const rating = parsePublicEventRating(ratingValue);

  return {
    organizerId: event.organizerId,
    organizerName: event.organizerDisplayName ?? "Организатор",
    organizerRatingAverage: event.organizerRatingAverage,
    organizerRatingCount: event.organizerRatingCount,
    eventRatingAverage: rating?.average ?? null,
    eventRatingCount: rating?.count ?? 0,
  };
}
