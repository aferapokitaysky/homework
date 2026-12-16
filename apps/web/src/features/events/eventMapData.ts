import type { FeatureCollection, Point } from "geojson";
import type { EventCategory, LocalEvent } from "@/lib/events";

export type EventMapProperties = {
  eventId: string;
  title: string;
  category: EventCategory;
};

export function toEventFeatureCollection(
  events: LocalEvent[],
): FeatureCollection<Point, EventMapProperties> {
  return {
    type: "FeatureCollection",
    features: events.map((event) => ({
      type: "Feature",
      id: event.id,
      properties: { eventId: event.id, title: event.title, category: event.category },
      geometry: {
        type: "Point",
        coordinates: [event.longitude, event.latitude],
      },
    })),
  };
}
