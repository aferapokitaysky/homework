import type { FeatureCollection, Point } from "geojson";
import type { LocalEvent } from "@/lib/events";

export type EventMapProperties = {
  eventId: string;
  title: string;
};

export function toEventFeatureCollection(
  events: LocalEvent[],
): FeatureCollection<Point, EventMapProperties> {
  return {
    type: "FeatureCollection",
    features: events.map((event) => ({
      type: "Feature",
      id: event.id,
      properties: { eventId: event.id, title: event.title },
      geometry: {
        type: "Point",
        coordinates: [event.longitude, event.latitude],
      },
    })),
  };
}
