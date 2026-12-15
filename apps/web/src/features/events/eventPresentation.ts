import type { LocalEvent } from "@/lib/events";

export type EventStatus = "registration-open" | "full" | "in-progress" | "completed";

export type EventStatusBadge = {
  status: EventStatus;
  label: string;
};

export function getEventStatus(event: LocalEvent, now: number): EventStatusBadge | null {
  const startsAt = Date.parse(event.startsAt);
  const endsAt = event.endsAt ? Date.parse(event.endsAt) : Number.NaN;
  if (!Number.isFinite(startsAt) || !Number.isFinite(endsAt) || endsAt <= startsAt
    || !Number.isFinite(now) || now <= 0) return null;

  if (now >= endsAt) return { status: "completed", label: "Завершено" };
  if (now >= startsAt) return { status: "in-progress", label: "Идёт сейчас" };

  const isFull = typeof event.capacity === "number"
    && Number.isFinite(event.capacity)
    && event.capacity > 0
    && event.attendees >= event.capacity;

  return isFull
    ? { status: "full", label: "Мест нет" }
    : { status: "registration-open", label: "Регистрация открыта" };
}

export type MapProvider = "google" | "apple";

export function getDirectionsUrl(event: Pick<LocalEvent, "latitude" | "longitude">, provider: MapProvider): string | null {
  const { latitude, longitude } = event;
  if (!Number.isFinite(latitude) || !Number.isFinite(longitude)
    || latitude < -90 || latitude > 90 || longitude < -180 || longitude > 180) return null;

  const destination = `${latitude},${longitude}`;
  return provider === "google"
    ? `https://www.google.com/maps/dir/?api=1&origin=${encodeURIComponent("My Location")}&destination=${encodeURIComponent(destination)}`
    : `https://maps.apple.com/?saddr=${encodeURIComponent("Current Location")}&daddr=${encodeURIComponent(destination)}`;
}
