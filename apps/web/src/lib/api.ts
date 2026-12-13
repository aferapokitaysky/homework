export type FetchLike = typeof fetch;

export async function fetchWithCsrf(
  apiBase: string,
  url: string,
  init: RequestInit,
  fetcher: FetchLike = fetch,
): Promise<Response> {
  const csrfResponse = await fetcher(`${apiBase}/auth/csrf`, {
    credentials: "include",
    headers: { Accept: "application/json" },
    cache: "no-store",
  });

  if (!csrfResponse.ok) throw new Error("Не удалось получить CSRF-токен");

  const payload: unknown = await csrfResponse.json();
  const token = payload && typeof payload === "object" && "token" in payload && typeof payload.token === "string"
    ? payload.token
    : "";

  if (!token) throw new Error("Сервер не вернул CSRF-токен");

  const headers = new Headers(init.headers);
  headers.set("X-CSRF-TOKEN", token);

  return fetcher(url, { ...init, credentials: "include", headers });
}

export function eventBoundsParams(bounds: string): URLSearchParams | null {
  const values = bounds.split(",").map(Number);
  if (values.length !== 4 || values.some((value) => !Number.isFinite(value))) return null;

  const [west, south, east, north] = values;
  if (west > east || south > north) return null;

  return new URLSearchParams({
    minLongitude: String(west),
    minLatitude: String(south),
    maxLongitude: String(east),
    maxLatitude: String(north),
  });
}
