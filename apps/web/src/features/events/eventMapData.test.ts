import { describe, expect, it } from "vitest";
import { toEventFeatureCollection } from "./eventMapData";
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
        properties: { eventId: "event-1", title: "Событие event-1" },
        geometry: { type: "Point", coordinates: [30.52, 50.45] },
      },
      {
        type: "Feature",
        id: "event-2",
        properties: { eventId: "event-2", title: "Событие event-2" },
        geometry: { type: "Point", coordinates: [30.61, 50.47] },
      },
    ]);
  });

  it("returns an empty collection when there are no events", () => {
    expect(toEventFeatureCollection([])).toEqual({ type: "FeatureCollection", features: [] });
  });
});
