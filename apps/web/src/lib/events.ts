export type EventCategory = "Музыка" | "Спорт" | "IT" | "Еда" | "Искусство";

export type LocalEvent = {
  id: string;
  title: string;
  description: string;
  category: EventCategory;
  startsAt: string;
  venue: string;
  latitude: number;
  longitude: number;
  attendees: number;
  visibility: "public" | "private";
};

export type EventFilters = {
  category: EventCategory | "Все события";
  query: string;
  day: string;
};

const categoryAliases: Record<string, EventCategory> = {
  music: "Музыка",
  concert: "Музыка",
  sport: "Спорт",
  sports: "Спорт",
  it: "IT",
  meetup: "IT",
  food: "Еда",
  art: "Искусство",
};

function readString(value: unknown, fallback = ""): string {
  return typeof value === "string" ? value : fallback;
}

function readNumber(value: unknown, fallback: number): number {
  return typeof value === "number" && Number.isFinite(value) ? value : fallback;
}

function readField(record: Record<string, unknown>, ...keys: string[]): unknown {
  for (const key of keys) {
    if (key in record) return record[key];
  }
  return undefined;
}

export function normalizeEvent(value: unknown, index = 0): LocalEvent | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;

  const record = value as Record<string, unknown>;
  const locationValue = readField(record, "location", "Location");
  const location = locationValue && typeof locationValue === "object"
    ? locationValue as Record<string, unknown>
    : {};
  const categoryInput = readString(readField(record, "category", "Category"), "IT");
  const category = categoryAliases[categoryInput.toLowerCase()] ??
    (["Музыка", "Спорт", "IT", "Еда", "Искусство"].includes(categoryInput)
      ? categoryInput as EventCategory
      : "IT");
  const startsAt = readString(readField(record, "startsAt", "StartsAt", "startAt", "StartAt"));
  const latitude = readNumber(
    readField(record, "latitude", "Latitude") ?? readField(location, "latitude", "Latitude"),
    Number.NaN,
  );
  const longitude = readNumber(
    readField(record, "longitude", "Longitude") ?? readField(location, "longitude", "Longitude"),
    Number.NaN,
  );

  if (!Number.isFinite(latitude) || !Number.isFinite(longitude) || !startsAt) return null;
  if (latitude < -90 || latitude > 90 || longitude < -180 || longitude > 180) return null;

  const visibilityInput = readString(readField(record, "visibility", "Visibility"), "public").toLowerCase();

  return {
    id: readString(readField(record, "id", "eventId", "Id", "EventId"), `event-${index}`),
    title: readString(readField(record, "title", "name", "Title", "Name"), "Событие"),
    description: readString(readField(record, "description", "Description")),
    category,
    startsAt,
    venue: readString(readField(record, "venue", "address", "Venue", "Address"), "Место уточняется"),
    latitude,
    longitude,
    attendees: Math.max(0, readNumber(readField(record, "attendeesCount", "AttendeesCount"), 0)),
    visibility: visibilityInput === "private" ? "private" : "public",
  };
}

export function parseEventResponse(payload: unknown): LocalEvent[] {
  const records = Array.isArray(payload)
    ? payload
    : payload && typeof payload === "object" && Array.isArray((payload as { items?: unknown }).items)
      ? (payload as { items: unknown[] }).items
      : payload && typeof payload === "object" && Array.isArray((payload as { events?: unknown }).events)
        ? (payload as { events: unknown[] }).events
        : [];

  return records.map(normalizeEvent).filter((event): event is LocalEvent => event !== null);
}

export function filterEvents(events: LocalEvent[], filters: EventFilters, now = new Date()): LocalEvent[] {
  const query = filters.query.trim().toLocaleLowerCase("ru");

  return events.filter((event) => {
    if (filters.category !== "Все события" && event.category !== filters.category) return false;
    if (query && !`${event.title} ${event.description} ${event.venue}`.toLocaleLowerCase("ru").includes(query)) return false;

    if (filters.day) {
      const date = new Date(event.startsAt);
      if (Number.isNaN(date.getTime()) || formatLocalDay(date) !== filters.day) return false;
    }

    return new Date(event.startsAt).getTime() >= now.getTime();
  });
}

function formatLocalDay(date: Date): string {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

export function formatEventDate(value: string): { day: string; time: string; full: string } {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return { day: "Дата уточняется", time: "", full: "Дата уточняется" };

  return {
    day: new Intl.DateTimeFormat("ru-RU", { day: "numeric", month: "short" }).format(date),
    time: new Intl.DateTimeFormat("ru-RU", { hour: "2-digit", minute: "2-digit" }).format(date),
    full: new Intl.DateTimeFormat("ru-RU", {
      weekday: "long",
      day: "numeric",
      month: "long",
      hour: "2-digit",
      minute: "2-digit",
    }).format(date),
  };
}

export const demoEvents: LocalEvent[] = [
  {
    id: "demo-1",
    title: "Вечерний джаз во дворе",
    description: "Живой звук, винил и небольшой бар под открытым небом.",
    category: "Музыка",
    startsAt: "2027-07-18T18:30:00+03:00",
    venue: "Двор на Рейтарской",
    latitude: 50.4517,
    longitude: 30.5114,
    attendees: 42,
    visibility: "public",
  },
  {
    id: "demo-2",
    title: "Утренняя пробежка у Днепра",
    description: "Лёгкий темп на пять километров. После — кофе вместе.",
    category: "Спорт",
    startsAt: "2027-07-19T09:00:00+03:00",
    venue: "Почтовая площадь",
    latitude: 50.4588,
    longitude: 30.5251,
    attendees: 18,
    visibility: "public",
  },
  {
    id: "demo-3",
    title: "Frontend без слайдов",
    description: "Небольшой митап: делимся тем, что действительно сработало.",
    category: "IT",
    startsAt: "2027-07-20T19:00:00+03:00",
    venue: "Креативное пространство «Час»",
    latitude: 50.4385,
    longitude: 30.5163,
    attendees: 31,
    visibility: "public",
  },
  {
    id: "demo-4",
    title: "Бранч и обмен книгами",
    description: "Приносите книгу, которую хочется передать дальше.",
    category: "Еда",
    startsAt: "2027-07-21T11:00:00+03:00",
    venue: "Кофейня на Ярославовом Валу",
    latitude: 50.4551,
    longitude: 30.5075,
    attendees: 12,
    visibility: "public",
  },
  {
    id: "demo-5",
    title: "Открытая мастерская керамики",
    description: "Первое знакомство с глиной и ручной лепкой.",
    category: "Искусство",
    startsAt: "2027-07-22T15:00:00+03:00",
    venue: "Мастерская на Подоле",
    latitude: 50.4669,
    longitude: 30.5137,
    attendees: 9,
    visibility: "public",
  },
];
