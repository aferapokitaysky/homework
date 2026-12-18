export const categories = { music:"Музыка", sport:"Спорт", it:"IT", food:"Еда", art:"Искусство", party:"Вечеринки",festival:"Фестивали", gathering:"Встречи", social:"Общение" } as const;
export type EventCategory = typeof categories[keyof typeof categories] | "Другое";
export function categoryCode(name:string) { return Object.entries(categories).find(([,label])=>label===name)?.[0] ?? name; }

export type LocalEvent = {
  id: string;
  organizerId?: string;
  capacity?: number;
  endsAt?: string;
  participationStatus?: string;
  title: string;
  description: string;
  category: EventCategory;
  startsAt: string;
  venue: string;
  latitude: number;
  longitude: number;
  attendees: number;
  visibility: "public" | "private";
  isSaved: boolean;
  coverUrl?: string;
};

export type EventFilters = {
  category: EventCategory | "Все события";
  query: string;
  day: string;
};

const categoryAliases: Record<string, EventCategory> = {
  ...categories,
  concert: "Музыка",
  sport: "Спорт",
  sports: "Спорт",
  it: "IT",
  meetup: "IT",
  gathering: "Встречи",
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

export function normalizeEvent(value: unknown): LocalEvent | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;

  const record = value as Record<string, unknown>;
  const locationValue = readField(record, "location", "Location");
  const location = locationValue && typeof locationValue === "object"
    ? locationValue as Record<string, unknown>
    : {};
  const categoryInput = readString(readField(record, "category", "Category"), "");
  const category = categoryAliases[categoryInput.toLowerCase()] ??
    (Object.values<string>(categories).includes(categoryInput)
      ? categoryInput as EventCategory
      : "Другое");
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

  const id = readString(readField(record, "id", "eventId", "Id", "EventId"));
  if(!id || !Number.isFinite(Date.parse(startsAt))) return null;
  const visibilityInput = readString(readField(record, "visibility", "Visibility"), "public").toLowerCase();

  return {
    id,
    organizerId: readString(record.organizerId) || undefined,
    endsAt: readString(record.endsAt) || undefined,
    capacity: typeof record.capacity==="number" ? record.capacity : undefined,
    participationStatus: readString(record.participationStatus) || undefined,
    title: readString(readField(record, "title", "name", "Title", "Name"), "Событие"),
    description: readString(readField(record, "description", "Description")),
    category,
    startsAt,
    venue: readString(readField(record, "venue", "address", "Venue", "Address")) || "Место уточняется",
    latitude,
    longitude,
    attendees: Math.max(0, readNumber(readField(record, "attendeesCount", "AttendeesCount"), 0)),
    visibility: visibilityInput === "private" ? "private" : "public",
    isSaved: readField(record, "isSaved", "IsSaved") === true,
    coverUrl: typeof record.coverUrl === "string" && record.coverUrl === `/api/v1/events/${id}/cover` ? record.coverUrl : undefined,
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

export const demoEvents: LocalEvent[] = [];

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

export function formatEventSchedule(startsAt: string, endsAt?: string): { start: string; end?: string } {
  const start = formatEventDate(startsAt);
  if (!endsAt || !Number.isFinite(Date.parse(startsAt)) || !Number.isFinite(Date.parse(endsAt))
    || Date.parse(endsAt) <= Date.parse(startsAt)) return { start: start.full };

  const startDate = new Date(startsAt);
  const endDate = new Date(endsAt);
  const sameDay = startDate.toDateString() === endDate.toDateString();
  const end = formatEventDate(endsAt);
  const differentYear = startDate.getFullYear() !== endDate.getFullYear();
  return {
    start: differentYear ? `${start.full} ${startDate.getFullYear()}` : start.full,
    end: sameDay ? end.time : differentYear ? `${end.full} ${endDate.getFullYear()}` : end.full,
  };
}
