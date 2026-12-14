import { describe, expect, it } from "vitest";
import { appleDirectionsUrl, eventIdFromSlug, eventSlug, mapDirectionsUrl, parsePublicEvent } from "./publicEvent";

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
    expect(parsePublicEvent({ ...event, organizerId: "not-a-user-id" })).toBeNull();
  });

  it("creates a stable slug that retains the event id", () => {
    const slug = eventSlug(event.title, event.id);
    expect(slug).toBe(`нічна-музика-${event.id}`);
    expect(eventIdFromSlug(slug)).toBe(event.id);
    expect(eventIdFromSlug("not-an-event-id")).toBeNull();
  });

  it("encodes directions by destination without requesting device location", () => {
    expect(mapDirectionsUrl(event.latitude, event.longitude)).toContain("destination=49.444,32.059");
    expect(appleDirectionsUrl(event.latitude, event.longitude)).toContain("daddr=49.444,32.059");
    expect(() => mapDirectionsUrl(91, 32)).toThrow(RangeError);
  });
});
