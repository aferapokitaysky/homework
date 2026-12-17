import { describe, expect, it } from "vitest";
import { buildEventQuery, eventCatalogScope, localDayBounds, parseEventPage } from "./eventQuery";

describe("event query parameters", () => {
  it("разделяет каталог и сохранённые события разных аккаунтов", () => {
    const scopes = [eventCatalogScope(false), eventCatalogScope(true), eventCatalogScope(true, "a"), eventCatalogScope(true, "b")];
    expect(new Set(scopes).size).toBe(4);
    expect(eventCatalogScope(false, "a")).toBe(eventCatalogScope(false, "b"));
  });

  it("uses API category codes, exact local-day bounds, map bounds, and pagination", () => {
    const params = buildEventQuery({
      category: "Музыка",
      day: "2026-05-19",
      query: "  концерт  ",
      viewport: "30,50,31,51",
      savedOnly: false,
      semantic: true,
      page: 2,
      pageSize: 20,
    });

    expect(params.get("category")).toBe("music");
    expect(params.get("q")).toBe("концерт");
    expect(params.get("semantic")).toBe("true");
    expect(params.get("page")).toBe("2");
    expect(params.get("pageSize")).toBe("20");
    expect(params.get("minLongitude")).toBe("30");
    expect(params.get("maxLatitude")).toBe("51");
    expect(params.get("from")).toBe(localDayBounds("2026-05-19")?.from);
    expect(params.get("to")).toBe(localDayBounds("2026-05-19")?.to);
  });

  it("requests chronological sorting without semantic ranking for latest results", () => {
    const params = buildEventQuery({ category: "Все события", day: "", query: "концерт", viewport: "", savedOnly: false, semantic: true, sort: "latest", page: 2 });
    expect(params.get("sort")).toBe("latest");
    expect(params.get("q")).toBe("концерт");
    expect(params.has("semantic")).toBe(false);
    expect(params.get("page")).toBe("2");
  });

  it("ignores invalid dates and malformed map bounds", () => {
    const params = buildEventQuery({ category: "Все события", day: "2026-02-30", query: "", viewport: "1,2,3", savedOnly: true, semantic: true, page: 0 });
    expect(params.has("from")).toBe(false);
    expect(params.has("minLatitude")).toBe(false);
    expect(params.get("page")).toBe("1");
    expect(params.get("scope")).toBe("saved");
    expect(params.has("semantic")).toBe(false);
  });

  it("keeps short queries on exact text search", () => {
    const params = buildEventQuery({
      category: "Все события",
      day: "",
      query: "it",
      viewport: "",
      savedOnly: false,
      semantic: true,
      page: 1,
    });

    expect(params.get("q")).toBe("it");
    expect(params.has("semantic")).toBe(false);
  });

  it("keeps selected dates aligned with Kyiv daylight-saving changes", () => {
    const spring = localDayBounds("2026-03-29");
    const autumn = localDayBounds("2026-10-25");

    expect(Date.parse(spring!.to) - Date.parse(spring!.from) + 1).toBe(23 * 60 * 60 * 1000);
    expect(Date.parse(autumn!.to) - Date.parse(autumn!.from) + 1).toBe(25 * 60 * 60 * 1000);
  });

  it("reads the server's page metadata", () => {
    expect(parseEventPage({ items: [1, 2], page: 3, pageSize: 20, total: 48 }, (value) => (value as { items: number[] }).items))
      .toEqual({ items: [1, 2], page: 3, pageSize: 20, total: 48 });
  });
});
