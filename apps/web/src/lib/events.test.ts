import { describe, expect, it } from "vitest";
import { filterEvents, formatEventDate, formatEventSchedule, normalizeEvent, parseEventResponse, type LocalEvent } from "./events";

const event: LocalEvent = {
  id: "event-1",
  title: "Джазовый вечер",
  description: "Музыка во дворе",
  category: "Музыка",
  startsAt: "2027-07-18T18:30:00+03:00",
  venue: "Подол",
  latitude: 50.45,
  longitude: 30.52,
  attendees: 12,
  visibility: "public",
  isSaved: false,
};

describe("event data handling", () => {
  it("показывает окончание с датой для многодневного события", () => {
    const start = new Date(2027, 6, 18, 18, 30).toISOString();
    const sameDay = new Date(2027, 6, 18, 20, 0).toISOString();
    const nextDay = new Date(2027, 6, 19, 9, 0).toISOString();
    expect(formatEventSchedule(start, sameDay)).toEqual({ start: formatEventDate(start).full, end: formatEventDate(sameDay).time });
    expect(formatEventSchedule(start, nextDay).end).toBe(formatEventDate(nextDay).full);
    expect(formatEventSchedule(start, "invalid")).toEqual({ start: formatEventDate(start).full });
    expect(formatEventSchedule(start, start)).toEqual({ start: formatEventDate(start).full });
    expect(formatEventSchedule("invalid", nextDay)).toEqual({ start: "Дата уточняется" });
    const nextYear = new Date(2028, 0, 1, 9).toISOString();
    expect(formatEventSchedule(start, nextYear).start).toContain("2027");
    expect(formatEventSchedule(start, nextYear).end).toContain("2028");
  });
  it("normalizes API event fields and nested public coordinates", () => {
    expect(normalizeEvent({
      eventId: "e-2",
      title: "Meetup",
      category: "meetup",
      startsAt: event.startsAt,
      location: { latitude: 50.4, longitude: 30.5 },
    })).toMatchObject({ id: "e-2", category: "IT", latitude: 50.4, longitude: 30.5 });
  });

  it("drops malformed locations and out-of-range coordinates", () => {
    expect(normalizeEvent({ title: "No location", startsAt: event.startsAt })).toBeNull();
    expect(normalizeEvent({ ...event, latitude: 91 })).toBeNull();
  });

  it("accepts list and paged API response shapes while skipping invalid entries", () => {
    expect(parseEventResponse({ items: [{ ...event, attendeesCount: event.attendees }, null] })).toEqual([event]);
  });

  it("never treats event capacity as an attendee count", () => {
    expect(normalizeEvent({ ...event, capacity: 80 })).toMatchObject({ attendees: 0 });
  });

  it("normalizes saved state from API responses", () => {
    expect(normalizeEvent({ ...event, isSaved: true })).toMatchObject({ isSaved: true });
    expect(normalizeEvent({
      id: event.id,
      startsAt: event.startsAt,
      latitude: event.latitude,
      longitude: event.longitude,
      IsSaved: true,
    })).toMatchObject({ isSaved: true });
    expect(normalizeEvent({ ...event, isSaved: "true" })).toMatchObject({ isSaved: false });
  });

  it("filters by category, query, date and future time", () => {
    const nextDay = { ...event, id: "event-2", title: "Другой джаз", startsAt: "2027-07-19T10:00:00+03:00" };
    const result = filterEvents([event, nextDay], {
      category: "Музыка",
      query: "подол",
      day: "2027-07-18",
    }, new Date("2027-07-01T00:00:00+03:00"));

    expect(result.map((item) => item.id)).toEqual(["event-1"]);
  });

  it("hides events that have already started", () => {
    expect(filterEvents([event], { category: "Все события", query: "", day: "" }, new Date("2027-07-19T00:00:00+03:00"))).toEqual([]);
  });
});
