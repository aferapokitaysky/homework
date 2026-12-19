import { parsePublicEventRating, type PublicEvent } from "./publicEvent";

export type EventPreviewSummary = {
  organizerId: string;
  organizerName: string;
  organizerRatingAverage: number | null;
  organizerRatingCount: number;
  eventRatingAverage: number | null;
  eventRatingCount: number;
};

export function privateEventPreview(value: unknown, eventId: string): EventPreviewSummary | null {
  if (!value || typeof value !== "object" || !("id" in value) || value.id !== eventId ||
    !("visibility" in value) || value.visibility !== "Private" || !("organizerId" in value) ||
    typeof value.organizerId !== "string" ||
    !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value.organizerId)) return null;
  return {
    organizerId: value.organizerId, organizerName: "Организатор",
    organizerRatingAverage: null, organizerRatingCount: 0, eventRatingAverage: null, eventRatingCount: 0,
  };
}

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
