import { categoryCode, type EventCategory } from "@/lib/events";

export type EventQuery = {
  category: EventCategory | "Все события";
  day: string;
  query: string;
  viewport: string;
  savedOnly: boolean;
  semantic?: boolean;
  sort?: "earliest" | "latest";
  page: number;
  pageSize?: number;
};

export type EventPage<T> = {
  items: T[];
  page: number;
  pageSize: number;
  total: number;
};

const eventTimeZone = "Europe/Kyiv";

function zonedMidnight(year: number, month: number, day: number): Date {
  const target = Date.UTC(year, month - 1, day);
  const formatter = new Intl.DateTimeFormat("en-US", {
    timeZone: eventTimeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hourCycle: "h23",
  });
  let timestamp = target;

  for (let attempt = 0; attempt < 2; attempt += 1) {
    const parts = Object.fromEntries(formatter.formatToParts(timestamp).map(({ type, value }) => [type, value]));
    const displayed = Date.UTC(
      Number(parts.year), Number(parts.month) - 1, Number(parts.day),
      Number(parts.hour), Number(parts.minute), Number(parts.second),
    );
    timestamp = target - (displayed - timestamp);
  }

  return new Date(timestamp);
}

export function localDayBounds(day: string): { from: string; to: string } | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(day);
  if (!match) return null;

  const [, year, month, date] = match;
  const check = new Date(Date.UTC(Number(year), Number(month) - 1, Number(date)));
  if (check.getUTCFullYear() !== Number(year) || check.getUTCMonth() !== Number(month) - 1 || check.getUTCDate() !== Number(date)) return null;

  const from = zonedMidnight(Number(year), Number(month), Number(date));

  const nextDay = new Date(Date.UTC(Number(year), Number(month) - 1, Number(date) + 1));
  const to = zonedMidnight(nextDay.getUTCFullYear(), nextDay.getUTCMonth() + 1, nextDay.getUTCDate());
  to.setMilliseconds(to.getMilliseconds() - 1);
  return { from: from.toISOString(), to: to.toISOString() };
}

export function buildEventQuery(input: EventQuery): URLSearchParams {
  const params = new URLSearchParams();
  params.set("page", String(Math.max(1, Math.floor(input.page))));
  params.set("pageSize", String(Math.min(50, Math.max(1, Math.floor(input.pageSize ?? 20)))));
  if (input.sort === "latest") params.set("sort", "latest");
  if (input.savedOnly) params.set("scope", "saved");
  if (input.category !== "Все события") params.set("category", categoryCode(input.category));

  const query = input.query.trim();
  if (query) {
    params.set("q", query);
    if (input.semantic && input.sort !== "latest" && query.length >= 3 && !input.savedOnly) params.set("semantic", "true");
  }

  const bounds = localDayBounds(input.day);
  if (bounds) {
    params.set("from", bounds.from);
    params.set("to", bounds.to);
  }

  if (input.viewport && !input.savedOnly) {
    const values = input.viewport.split(",").map(Number);
    if (values.length === 4 && values.every(Number.isFinite)) {
      const [minLongitude, minLatitude, maxLongitude, maxLatitude] = values;
      params.set("minLongitude", String(minLongitude));
      params.set("minLatitude", String(minLatitude));
      params.set("maxLongitude", String(maxLongitude));
      params.set("maxLatitude", String(maxLatitude));
    }
  }

  return params;
}

export function parseEventPage<T>(payload: unknown, parseItems: (value: unknown) => T[]): EventPage<T> {
  const record = payload && typeof payload === "object" && !Array.isArray(payload)
    ? payload as Record<string, unknown>
    : {};
  const items = parseItems(payload);
  const page = typeof record.page === "number" && Number.isSafeInteger(record.page) && record.page > 0 ? record.page : 1;
  const pageSize = typeof record.pageSize === "number" && Number.isSafeInteger(record.pageSize) && record.pageSize > 0
    ? record.pageSize : Math.max(1, items.length);
  const total = typeof record.total === "number" && Number.isSafeInteger(record.total) && record.total >= 0 ? record.total : items.length;
  return { items, page, pageSize, total };
}

export function eventCatalogScope(savedOnly: boolean, userId?: string): string {
  return savedOnly ? `saved:${userId ?? "guest"}` : "nearby";
}
