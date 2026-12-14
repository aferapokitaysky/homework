export type VenueSuggestion = {
  label: string;
  coordinates: [longitude: number, latitude: number];
};

export function toEventLocation(suggestion: VenueSuggestion) {
  return { venue: suggestion.label, point: suggestion.coordinates };
}

type PhotonFeature = {
  geometry?: { coordinates?: unknown; type?: unknown };
  properties?: Record<string, unknown>;
};

const defaultEndpoint = "https://photon.komoot.io/api/";
const minimumIntervalMs = 1_000;
let lastRequestAt = 0;
let requestQueue: Promise<void> = Promise.resolve();

export function buildPhotonUrl(query: string, endpoint = process.env.NEXT_PUBLIC_GEOCODING_URL || defaultEndpoint) {
  const normalizedQuery = query.trim();
  if (normalizedQuery.length < 3) throw new Error("Введите не менее трёх символов адреса.");

  let url: URL;
  try {
    url = new URL(endpoint);
  } catch {
    throw new Error("Адрес сервиса поиска настроен некорректно.");
  }

  if ((url.protocol !== "https:" && url.protocol !== "http:") || url.username || url.password) {
    throw new Error("Адрес сервиса поиска должен быть HTTP(S)-адресом без учётных данных.");
  }

  url.searchParams.set("q", normalizedQuery);
  url.searchParams.set("limit", "5");
  url.searchParams.set("lang", "uk");
  return url;
}

function readLabel(properties: Record<string, unknown>) {
  const street = [properties.street, properties.housenumber].filter((value) => typeof value === "string" && value.trim()).join(" ");
  const parts = [properties.name, street, properties.city ?? properties.locality, properties.state, properties.country]
    .filter((value): value is string => typeof value === "string" && Boolean(value.trim()));
  return [...new Set(parts)].join(", ");
}

export function parsePhotonResponse(payload: unknown): VenueSuggestion[] {
  if (!payload || typeof payload !== "object" || !Array.isArray((payload as { features?: unknown }).features)) {
    throw new Error("Сервис поиска вернул некорректный ответ.");
  }

  const features = (payload as { features: unknown[] }).features as PhotonFeature[];
  return features.flatMap((feature) => {
    const coordinates = feature?.geometry?.coordinates;
    const properties = feature?.properties;
    if (feature?.geometry?.type !== "Point" || !Array.isArray(coordinates) || !properties) return [];

    const [longitude, latitude] = coordinates;
    if (typeof longitude !== "number" || typeof latitude !== "number"
      || !Number.isFinite(longitude) || !Number.isFinite(latitude)
      || longitude < -180 || longitude > 180 || latitude < -90 || latitude > 90) return [];

    const label = readLabel(properties);
    return label ? [{ label, coordinates: [longitude, latitude] as [number, number] }] : [];
  }).slice(0, 5);
}

function wait(milliseconds: number, signal: AbortSignal) {
  if (signal.aborted) return Promise.reject(new DOMException("Search aborted", "AbortError"));
  return new Promise<void>((resolve, reject) => {
    const timer = globalThis.setTimeout(() => {
      signal.removeEventListener("abort", abort);
      resolve();
    }, milliseconds);
    const abort = () => {
      globalThis.clearTimeout(timer);
      signal.removeEventListener("abort", abort);
      reject(new DOMException("Search aborted", "AbortError"));
    };
    signal.addEventListener("abort", abort, { once: true });
  });
}

async function respectRateLimit(signal: AbortSignal) {
  let release!: () => void;
  const previous = requestQueue;
  requestQueue = new Promise<void>((resolve) => { release = resolve; });
  await previous;
  try {
    const remaining = minimumIntervalMs - (Date.now() - lastRequestAt);
    if (lastRequestAt && remaining > 0) await wait(remaining, signal);
    if (signal.aborted) throw new DOMException("Search aborted", "AbortError");
    lastRequestAt = Date.now();
  } finally {
    release();
  }
}

export async function searchVenues(
  query: string,
  signal: AbortSignal,
  fetcher: typeof fetch = fetch,
): Promise<VenueSuggestion[]> {
  const url = buildPhotonUrl(query);
  await respectRateLimit(signal);

  let response: Response;
  try {
    response = await fetcher(url, { signal, headers: { Accept: "application/json" } });
  } catch (error) {
    if (signal.aborted || (error instanceof DOMException && error.name === "AbortError")) throw error;
    throw new Error("Не удалось связаться с поиском адресов. Проверьте соединение и повторите попытку.");
  }

  if (!response.ok) throw new Error("Сервис поиска адресов временно недоступен. Попробуйте позже.");
  try {
    return parsePhotonResponse(await response.json());
  } catch (error) {
    if (error instanceof Error && error.message === "Сервис поиска вернул некорректный ответ.") throw error;
    throw new Error("Не удалось прочитать ответ сервиса поиска.");
  }
}
