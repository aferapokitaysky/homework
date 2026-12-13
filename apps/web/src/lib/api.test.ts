import { describe, expect, it, vi } from "vitest";
import { eventBoundsParams, fetchWithCsrf } from "./api";

describe("Core API request helpers", () => {
  it("fetches and sends the CSRF token with credentials", async () => {
    const fetcher = vi.fn< typeof fetch>()
      .mockResolvedValueOnce(new Response(JSON.stringify({ token: "csrf-value" }), { status: 200 }))
      .mockResolvedValueOnce(new Response(null, { status: 201 }));

    const response = await fetchWithCsrf("http://localhost:8080/api/v1", "http://localhost:8080/api/v1/auth/register", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ displayName: "Danilo" }),
    }, fetcher);

    expect(response.status).toBe(201);
    expect(fetcher).toHaveBeenNthCalledWith(1, "http://localhost:8080/api/v1/auth/csrf", expect.objectContaining({ credentials: "include" }));
    expect(fetcher.mock.calls[1][0]).toBe("http://localhost:8080/api/v1/auth/register");
    const request = fetcher.mock.calls[1][1] as RequestInit;
    expect(request.credentials).toBe("include");
    expect(new Headers(request.headers).get("X-CSRF-TOKEN")).toBe("csrf-value");
    expect(JSON.parse(String(request.body))).toHaveProperty("displayName", "Danilo");
  });

  it("does not send a mutation when the CSRF endpoint fails", async () => {
    const fetcher = vi.fn<typeof fetch>().mockResolvedValue(new Response(null, { status: 503 }));

    await expect(fetchWithCsrf("http://localhost:8080/api/v1", "http://localhost:8080/api/v1/auth/login", { method: "POST" }, fetcher))
      .rejects.toThrow("Не удалось получить CSRF-токен");
    expect(fetcher).toHaveBeenCalledTimes(1);
  });

  it("maps map bounds to Core API latitude and longitude filters", () => {
    expect(Object.fromEntries(eventBoundsParams("30.1,50.2,30.9,50.8") ?? []))
      .toEqual({ minLongitude: "30.1", minLatitude: "50.2", maxLongitude: "30.9", maxLatitude: "50.8" });
  });

  it("skips invalid and antimeridian-crossing map bounds", () => {
    expect(eventBoundsParams("30,50,30.5" )).toBeNull();
    expect(eventBoundsParams("170,-20,-170,20")).toBeNull();
  });
});
