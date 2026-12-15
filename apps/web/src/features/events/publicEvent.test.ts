import { describe, expect, it } from "vitest";
import { eventIdFromSlug, eventPath, eventSlug, isCanonicalEventSlug, parsePublicEvent, parsePublicEventReviews } from "./publicEvent";

const event = {
  id: "46b72b3a-42d7-49fa-86e9-72ee742f09ba",
  organizerId: "bcd0dc4c-cdd6-4a81-934a-63d8ef62c033",
  title: "Нічна музика",
  description: "Відкритий концерт у центрі міста.",
  category: "Музыка",
  startsAt: "2026-12-20T18:00:00Z",
  endsAt: "2026-12-20T21:00:00Z",
  visibility: "Public",
  status: "Published",
  capacity: 30,
  latitude: 49.444,
  longitude: 32.059,
  attendeesCount: 12,
  venue: "Площа Соборна, 1",
};

describe("public event pages", () => {
  it("accepts only published public event records", () => {
    expect(parsePublicEvent(event)?.title).toBe("Нічна музика");
    expect(parsePublicEvent({ ...event, visibility: "Private" })).toBeNull();
    expect(parsePublicEvent({ ...event, status: "Cancelled" })).toBeNull();
    expect(parsePublicEvent({ ...event, capacity: 0 })).toBeNull();
    expect(parsePublicEvent({ ...event, endsAt: "invalid" })).toBeNull();
    expect(parsePublicEvent({ ...event, endsAt: undefined })).toBeNull();
    expect(parsePublicEvent({ ...event, organizerId: "not-a-user-id" })).toBeNull();
  });

  it("creates a stable slug that retains the event id", () => {
    const slug = eventSlug(event.title, event.id);
    expect(slug).toBe(`нічна-музика-${event.id}`);
    expect(eventIdFromSlug(slug)).toBe(event.id);
    expect(eventIdFromSlug("not-an-event-id")).toBeNull();
  });

  it("percent-encodes canonical paths so Cyrillic slugs are safe in redirect headers", () => {
    const path = eventPath(event.title, event.id);

    expect(path).toBe(`/events/${encodeURIComponent(eventSlug(event.title, event.id))}`);
    expect(path).not.toMatch(/[^\x00-\x7F]/);
    expect(isCanonicalEventSlug(eventSlug(event.title, event.id), event.title, event.id)).toBe(true);
    expect(isCanonicalEventSlug(encodeURIComponent(eventSlug(event.title, event.id)), event.title, event.id)).toBe(true);
    expect(isCanonicalEventSlug("other-event", event.title, event.id)).toBe(false);
  });

  it("parses public organizer details and keeps ratings independent", () => {
    const parsed = parsePublicEvent({
      ...event,
      organizerDisplayName: "Организатор",
      organizerRatingAverage: 4.6,
      organizerRatingCount: 8,
    });

    expect(parsed).toMatchObject({
      organizerDisplayName: "Организатор",
      organizerRatingAverage: 4.6,
      organizerRatingCount: 8,
      eventRatingAverage: null,
      eventRatingCount: 0,
    });
  });

  it("parses recent public reviews and keeps event and organizer ratings separate", () => {
    expect(parsePublicEventReviews({
      items: [{
        id: "306b0434-6b72-4ce9-ad5d-448557ca2f0d",
        userId: "3d7396d3-3c13-4eae-aad2-fda90e264ac0",
        displayName: "Анна",
        eventRating: 5,
        organizerRating: 4,
        comment: "  Было здорово.  ",
        createdAt: "2026-12-14T18:30:00Z",
      }],
      total: 4,
      eventRatingAverage: 4.75,
      eventRatingCount: 4,
      organizerRatingAverage: 4.5,
      organizerRatingCount: 4,
    })).toEqual({
      items: [{
        id: "306b0434-6b72-4ce9-ad5d-448557ca2f0d",
        userId: "3d7396d3-3c13-4eae-aad2-fda90e264ac0",
        displayName: "Анна",
        eventRating: 5,
        organizerRating: 4,
        comment: "Было здорово.",
        createdAt: "2026-12-14T18:30:00Z",
      }],
      total: 4,
      eventRating: { average: 4.75, count: 4 },
      organizerRating: { average: 4.5, count: 4 },
    });
  });

  it("drops malformed public review records and rejects an invalid reviews response", () => {
    const parsed = parsePublicEventReviews({
      items: [{ id: "private", userId: "user", displayName: "Скрыто", eventRating: 5, organizerRating: 5, createdAt: "2026-12-14T18:30:00Z" }],
      total: 1,
    });

    expect(parsed?.items).toEqual([]);
    expect(parsePublicEventReviews({ items: [], total: -1 })).toBeNull();
    expect(parsePublicEventReviews(null)).toBeNull();
  });

});
