import { describe, expect, it, vi } from "vitest";
import { buildPhotonUrl, parsePhotonResponse, searchVenues, toEventLocation } from "./photonSearch";

describe("buildPhotonUrl", () => {
  it("normalizes the query and asks Photon for five Ukrainian results", () => {
    const url = buildPhotonUrl("  вул. Соборна, Кременчук  ", "https://geo.example/search");
    expect(url.origin + url.pathname).toBe("https://geo.example/search");
    expect(url.searchParams.get("q")).toBe("вул. Соборна, Кременчук");
    expect(url.searchParams.get("limit")).toBe("5");
    expect(url.searchParams.get("lang")).toBe("uk");
  });

  it("rejects short queries and endpoints with credentials or unsafe protocols", () => {
    expect(() => buildPhotonUrl("  ")).toThrow("не менее трёх");
    expect(() => buildPhotonUrl("улица", "javascript:alert(1)")).toThrow("HTTP(S)");
    expect(() => buildPhotonUrl("улица", "https://user:pass@geo.example/api")).toThrow("учётных данных");
  });
});

describe("parsePhotonResponse", () => {
  it("keeps valid points in GeoJSON longitude-latitude order and formats addresses", () => {
    expect(parsePhotonResponse({ features: [{
      geometry: { type: "Point", coordinates: [33.41, 49.06] },
      properties: { name: "Кафе", street: "Соборна", housenumber: "22", city: "Кременчук", country: "Україна" },
    }] })).toEqual([{ label: "Кафе, Соборна 22, Кременчук, Україна", coordinates: [33.41, 49.06] }]);
  });

  it("ignores invalid and unlabeled points and limits the result count", () => {
    const features = Array.from({ length: 8 }, (_, index) => ({
      geometry: { type: "Point", coordinates: [30 + index, 49] },
      properties: { name: `Place ${index}` },
    }));
    features.push({ geometry: { type: "Point", coordinates: [300, 49] }, properties: { name: "Invalid" } });
    expect(parsePhotonResponse({ features })).toHaveLength(5);
    expect(() => parsePhotonResponse({})).toThrow("некорректный ответ");
  });
});

describe("searchVenues", () => {
  it("returns an explicit provider error for unsuccessful responses", async () => {
    const fetcher = vi.fn<typeof fetch>().mockResolvedValue(new Response("", { status: 503 }));
    await expect(searchVenues("Кременчук", new AbortController().signal, fetcher)).rejects.toThrow("временно недоступен");
    expect(fetcher).toHaveBeenCalledOnce();
  });

  it("maps the selected result to the existing event venue and map coordinate contract", () => {
    const suggestion = parsePhotonResponse({ features: [{
      geometry: { type: "Point", coordinates: [30.52, 50.45] },
      properties: { name: "Подол" },
    }] })[0];
    expect(toEventLocation(suggestion)).toEqual({ venue: "Подол", point: [30.52, 50.45] });
  });

  it("spaces provider requests by at least one second", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2100-01-01T00:00:00Z"));
    const fetcher = vi.fn<typeof fetch>().mockImplementation(async () => new Response(JSON.stringify({ features: [] }), { status: 200 }));
    try {
      await searchVenues("Кременчук", new AbortController().signal, fetcher);
      const nextSearch = searchVenues("Полтава", new AbortController().signal, fetcher);
      await vi.advanceTimersByTimeAsync(999);
      expect(fetcher).toHaveBeenCalledOnce();
      await vi.advanceTimersByTimeAsync(1);
      await nextSearch;
      expect(fetcher).toHaveBeenCalledTimes(2);
    } finally {
      vi.useRealTimers();
    }
  });
});
