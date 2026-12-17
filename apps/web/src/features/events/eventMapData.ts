import type { FeatureCollection, Point } from "geojson";
import type { EventCategory, LocalEvent } from "@/lib/events";
import type { FilterSpecification } from "maplibre-gl";

export function eventMarkerFilter(selectedId: string | null, selected: boolean): FilterSpecification {
  // Пустой ID не встречается у событий и скрывает выбранный слой без отдельного переключения видимости.
  return ["all", ["!", ["has", "point_count"]], [selected ? "==" : "!=", ["get", "eventId"], selectedId ?? ""]];
}

export function eventViewportBounds(west: number, south: number, east: number, north: number): string {
  // Небольшой запас сохраняет события у края после округления координат.
  const precision = 10000;
  const lower = (value: number, min: number) => Math.max(min, Math.floor(value * precision) / precision);
  const upper = (value: number, max: number) => Math.min(max, Math.ceil(value * precision) / precision);
  return [lower(west, -180), lower(south, -90), upper(east, 180), upper(north, 90)].join(",");
}

export type EventMapProperties = {
  eventId: string;
  title: string;
  category: EventCategory;
  markerVariant: "lime" | "orange";
};

function markerVariantForEvent(eventId: string): EventMapProperties["markerVariant"] {
  let hash = 2166136261;
  for (let index = 0; index < eventId.length; index += 1) {
    hash = Math.imul(hash ^ eventId.charCodeAt(index), 16777619);
  }
  // У UUID похожая структура, поэтому смешиваем старшие и младшие биты.
  hash ^= hash >>> 16;
  return (hash & 1) === 0 ? "lime" : "orange";
}

export function toEventFeatureCollection(
  events: LocalEvent[],
): FeatureCollection<Point, EventMapProperties> {
  return {
    type: "FeatureCollection",
    features: events.map((event) => ({
      type: "Feature",
      id: event.id,
      properties: { eventId: event.id, title: event.title, category: event.category, markerVariant: markerVariantForEvent(event.id) },
      geometry: {
        type: "Point",
        coordinates: [event.longitude, event.latitude],
      },
    })),
  };
}
