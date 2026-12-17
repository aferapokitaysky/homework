import { describe, expect, it } from "vitest";
import { eventMarkerFilter, eventViewportBounds, toEventFeatureCollection } from "./eventMapData";
import type { LocalEvent } from "@/lib/events";

function event(id: string, longitude: number, latitude: number): LocalEvent {
  return {
    id,
    title: `Событие ${id}`,
    description: "",
    category: "Встречи",
    startsAt: "2026-12-14T18:00:00Z",
    venue: "Київ",
    latitude,
    longitude,
    attendees: 0,
    visibility: "public",
    isSaved: false,
  };
}

describe("eventMarkerFilter", () => {
  it("разделяет выбранную метку и остальные события, исключая кластеры", () => {
    expect(eventMarkerFilter("event-1", true)).toEqual(["all", ["!", ["has", "point_count"]], ["==", ["get", "eventId"], "event-1"]]);
    expect(eventMarkerFilter("event-1", false)).toEqual(["all", ["!", ["has", "point_count"]], ["!=", ["get", "eventId"], "event-1"]]);
    expect(eventMarkerFilter(null, true)).toEqual(["all", ["!", ["has", "point_count"]], ["==", ["get", "eventId"], ""]]);
  });
});

describe("toEventFeatureCollection", () => {
  it("creates point features with stable event IDs and longitude-latitude coordinates", () => {
    const collection = toEventFeatureCollection([
      event("event-1", 30.52, 50.45),
      event("event-2", 30.61, 50.47),
    ]);

    expect(collection.type).toBe("FeatureCollection");
    expect(collection.features).toEqual([
      {
        type: "Feature",
        id: "event-1",
        properties: { eventId: "event-1", title: "Событие event-1", category: "Встречи", markerVariant: "orange" },
        geometry: { type: "Point", coordinates: [30.52, 50.45] },
      },
      {
        type: "Feature",
        id: "event-2",
        properties: { eventId: "event-2", title: "Событие event-2", category: "Встречи", markerVariant: "lime" },
        geometry: { type: "Point", coordinates: [30.61, 50.47] },
      },
    ]);
  });

  it("assigns the same mascot color to an event on every render", () => {
    const item = event("event-stable", 30.52, 50.45);
    const first = toEventFeatureCollection([item]).features[0]?.properties.markerVariant;
    const second = toEventFeatureCollection([item]).features[0]?.properties.markerVariant;

    expect(first).toBe(second);
    expect(["lime", "orange"]).toContain(first);
  });

  it("returns an empty collection when there are no events", () => {
    expect(toEventFeatureCollection([])).toEqual({ type: "FeatureCollection", features: [] });
  });
});

describe("границы карты", () => {
  it("округляет наружу и сохраняет одинаковый запрос при мелких изменениях камеры", () => {
    expect(eventViewportBounds(30.123456, 50.123456, 30.654321, 50.654321))
      .toBe("30.1234,50.1234,30.6544,50.6544");
    expect(eventViewportBounds(30.123457, 50.123457, 30.654322, 50.654322))
      .toBe("30.1234,50.1234,30.6544,50.6544");
  });
});
