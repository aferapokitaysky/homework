import { describe, expect, it } from "vitest";
import type { LocalEvent } from "@/lib/events";
import { getDirectionsUrl, getEventStatus, nextEventStatusTransition } from "./eventPresentation";

const event: LocalEvent = {
  id: "event-1",
  title: "Вечер настольных игр",
  description: "",
  category: "Встречи",
  startsAt: "2026-12-14T18:00:00.000Z",
  endsAt: "2026-12-14T20:00:00.000Z",
  venue: "Центр города",
  latitude: 49.0628,
  longitude: 33.4153,
  attendees: 4,
  capacity: 5,
  visibility: "public",
  isSaved: false,
};

describe("getEventStatus", () => {
  it("планирует ближайшую смену статуса только для корректных событий", () => {
    const start = Date.parse(event.startsAt);
    const end = Date.parse(event.endsAt!);
    const invalid = { ...event, startsAt: "2026-12-14T17:00:00Z", endsAt: undefined };
    expect(nextEventStatusTransition([invalid, event], start - 1)).toBe(start);
    expect(nextEventStatusTransition([event], start)).toBe(end);
    expect(nextEventStatusTransition([event, invalid], end)).toBeNull();
  });
  it("reports registration before the event while places remain", () => {
    expect(getEventStatus(event, Date.parse("2026-12-14T17:59:59Z")))
      .toEqual({ status: "registration-open", label: "Регистрация открыта" });
  });

  it("reports a full event only before it starts", () => {
    expect(getEventStatus({ ...event, attendees: 5 }, Date.parse("2026-12-14T17:59:59Z")))
      .toEqual({ status: "full", label: "Мест нет" });
    expect(getEventStatus({ ...event, attendees: 5 }, Date.parse("2026-12-14T18:00:00Z")))
      .toEqual({ status: "in-progress", label: "Идёт сейчас" });
  });

  it("moves from in progress to completed at the event boundaries", () => {
    expect(getEventStatus(event, Date.parse("2026-12-14T18:00:00Z")))
      .toEqual({ status: "in-progress", label: "Идёт сейчас" });
    expect(getEventStatus(event, Date.parse("2026-12-14T20:00:00Z")))
      .toEqual({ status: "completed", label: "Завершено" });
  });

  it("does not show a potentially stale status when the end time is missing or invalid", () => {
    expect(getEventStatus({ ...event, endsAt: undefined }, Date.parse("2026-12-14T19:00:00Z"))).toBeNull();
    expect(getEventStatus({ ...event, endsAt: "invalid" }, Date.parse("2026-12-14T19:00:00Z"))).toBeNull();
    expect(getEventStatus({ ...event, endsAt: "2026-12-14T17:00:00Z" }, Date.parse("2026-12-14T19:00:00Z"))).toBeNull();
    expect(getEventStatus(event, 0)).toBeNull();
  });

  it("marks an event completed even if it was full", () => {
    expect(getEventStatus({ ...event, attendees: 5 }, Date.parse("2026-12-14T20:00:00Z")))
      .toEqual({ status: "completed", label: "Завершено" });
  });
});

describe("getDirectionsUrl", () => {
  it("builds route links from the map app's current location", () => {
    expect(getDirectionsUrl(event, "google"))
      .toBe("https://www.google.com/maps/dir/?api=1&origin=My%20Location&destination=49.0628%2C33.4153");
    expect(getDirectionsUrl(event, "apple"))
      .toBe("https://maps.apple.com/?saddr=Current%20Location&daddr=49.0628%2C33.4153");
  });

  it("rejects coordinates outside valid geographic ranges", () => {
    expect(getDirectionsUrl({ latitude: 91, longitude: 33 }, "google")).toBeNull();
    expect(getDirectionsUrl({ latitude: 49, longitude: Number.NaN }, "apple")).toBeNull();
  });
});
