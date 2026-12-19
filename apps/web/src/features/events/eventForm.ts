import { categories } from "@/lib/events";

export type EventFormValues = {
  title: string;
  description: string;
  category: string;
  visibility: string;
  startsAt: string;
  endsAt: string;
  capacity: string;
  venue: string;
};

export type EventPayload = {
  title: string;
  description: string;
  category: string;
  visibility: "Public" | "Private";
  startsAt: string;
  endsAt: string;
  capacity: number;
  venue: string;
  latitude: number;
  longitude: number;
};

export type EventField = "title" | "description" | "category" | "visibility" | "startsAt" | "endsAt" | "venue" | "latitude" | "longitude" | "capacity";
export type EventPayloadResult = { payload: EventPayload; error: null } | { payload: null; error: string; field: EventField };

export function prepareEventPayload(
  values: EventFormValues,
  point: [number, number] | null,
  manualCoordinates: { latitude: string; longitude: string },
  manual: boolean,
  now = Date.now(),
  originalStart?: string,
): EventPayloadResult {
  const title = values.title.trim();
  const startsAt = new Date(originalStart ?? values.startsAt);
  const endsAt = new Date(values.endsAt);
  const latitude = manual ? Number(manualCoordinates.latitude) : point?.[1];
  const longitude = manual ? Number(manualCoordinates.longitude) : point?.[0];

  if (!Number.isFinite(startsAt.getTime()) || !Number.isFinite(endsAt.getTime()) ||
      (startsAt.getTime() <= now && !originalStart) || endsAt.getTime() <= now || endsAt <= startsAt) {
    return { payload: null, field: "startsAt", error: "Укажите будущее время начала и окончание позже начала." };
  }
  if (title.length < 3 || title.length > 120) {
    return { payload: null, field: "title", error: "Название должно содержать от 3 до 120 символов." };
  }
  if (values.description.trim().length > 5000) {
    return { payload: null, field: "description", error: "Описание должно содержать не больше 5000 символов." };
  }
  if (!Object.hasOwn(categories, values.category)) {
    return { payload: null, field: "category", error: "Выберите категорию события." };
  }
  if (values.visibility !== "Public" && values.visibility !== "Private") {
    return { payload: null, field: "visibility", error: "Выберите видимость события." };
  }
  if (values.venue.trim().length > 120) {
    return { payload: null, field: "venue", error: "Название места должно содержать не больше 120 символов." };
  }
  if (manual && (!manualCoordinates.latitude.trim() || !manualCoordinates.longitude.trim())) {
    return { payload: null, field: "latitude", error: "Укажите широту и долготу." };
  }
  if (latitude === undefined || longitude === undefined || !Number.isFinite(latitude) || !Number.isFinite(longitude) || latitude < -90 || latitude > 90 || longitude < -180 || longitude > 180) {
    return { payload: null, field: "latitude", error: "Отметьте место на карте или укажите корректные координаты." };
  }

  const capacity = Number(values.capacity);
  if (!Number.isInteger(capacity) || capacity < 1 || capacity > 10_000) {
    return { payload: null, field: "capacity", error: "Количество мест должно быть от 1 до 10 000." };
  }

  return {
    payload: {
      title,
      description: values.description.trim(),
      category: values.category,
      visibility: values.visibility,
      startsAt: startsAt.toISOString(),
      endsAt: endsAt.toISOString(),
      capacity,
      venue: values.venue.trim(),
      latitude,
      longitude,
    },
    error: null,
  };
}
