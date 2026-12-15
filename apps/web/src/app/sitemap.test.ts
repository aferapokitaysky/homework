import { afterEach, describe, expect, it, vi } from "vitest";
import sitemap from "./sitemap";

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

describe("public event sitemap", () => {
  it("includes only published public events and uses configured site origin", async () => {
    vi.stubEnv("CORE_API_BASE_URL", "http://core-api:8080/api/v1/");
    vi.stubEnv("SITE_URL", "https://events.example.test");
    const fetchMock = vi.fn().mockResolvedValue(new Response(JSON.stringify({
      items: [
        {
          id: "46b72b3a-42d7-49fa-86e9-72ee742f09ba",
          organizerId: "bcd0dc4c-cdd6-4a81-934a-63d8ef62c033",
          title: "Нічна музика",
          description: "Зустріч біля сцени",
          category: "Музыка",
          startsAt: "2026-12-20T18:00:00Z",
          endsAt: "2026-12-20T21:00:00Z",
          visibility: "Public",
          status: "Published",
          capacity: 30,
          latitude: 49.444,
          longitude: 32.059,
        },
        { id: "private", visibility: "Private", status: "Published" },
        { id: "cancelled", visibility: "Public", status: "Cancelled" },
      ],
      total: 3,
    })));
    vi.stubGlobal("fetch", fetchMock);

    const entries = await sitemap();

    expect(entries).toHaveLength(8);
    expect(entries.map((entry) => new URL(entry.url).pathname)).toContain("/privacy");
    expect(entries.map((entry) => new URL(entry.url).pathname)).toContain("/community-guidelines");
    const eventEntry = entries.find((entry) => new URL(entry.url).pathname.startsWith("/events/"));
    expect(eventEntry).toBeDefined();
    expect(decodeURIComponent(new URL(eventEntry!.url).pathname)).toBe("/events/нічна-музика-46b72b3a-42d7-49fa-86e9-72ee742f09ba");
    expect(fetchMock).toHaveBeenCalledWith(
      "http://core-api:8080/api/v1/events?page=1&pageSize=50",
      expect.objectContaining({ headers: { Accept: "application/json" } }),
    );
  });

  it("does not silently return an empty sitemap during a Core API outage", async () => {
    vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new Error("offline")));

    await expect(sitemap()).rejects.toThrow("offline");
  });
});
