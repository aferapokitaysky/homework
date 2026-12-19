import { describe, expect, it } from "vitest";
import {
  buildDemandQuery,
  mergeDemandPages,
  parseDemandPage,
  parseEventDemand,
  toggleDemandVote,
  validateDemandDraft,
  type EventDemand,
} from "./eventDemand";

const demand: EventDemand = {
  id: "demand-1",
  title: "Настольные игры",
  category: "gathering",
  city: "Кременчуг",
  voteCount: 18,
  hasVoted: false,
  createdAt: "2026-12-14T10:00:00Z",
};

describe("event demand contract", () => {
  it("отличает повреждённый ответ от пустой страницы и удаляет дубли", () => {
    expect(() => parseDemandPage(null)).toThrow("Не удалось прочитать список идей.");
    expect(() => parseDemandPage({ items: null })).toThrow();
    expect(parseDemandPage({ items: [demand, demand] }).items).toEqual([demand]);
    const next = { ...demand, id: "demand-2" };
    expect(mergeDemandPages([demand], [demand, next, next])).toEqual([demand, next]);
  });
  it("builds the API query with optional filters", () => {
    const params = buildDemandQuery(" Кременчуг ", "gathering", 2);
    expect(params.get("page")).toBe("2");
    expect(params.get("pageSize")).toBe("20");
    expect(params.get("city")).toBe("Кременчуг");
    expect(params.get("category")).toBe("gathering");
  });

  it("omits blank city and the all categories filter", () => {
    expect(buildDemandQuery(" ", "all", 0).toString()).toBe("page=1&pageSize=20");
  });

  it("parses only complete demand records", () => {
    expect(parseEventDemand(demand)).toEqual(demand);
    expect(parseEventDemand({ ...demand, hasVoted: 1 })).toBeNull();
    expect(parseEventDemand({ ...demand, voteCount: -1 })).toBeNull();
  });

  it("drops invalid rows and applies safe pagination defaults", () => {
    expect(parseDemandPage({ items: [demand, { id: "bad" }], total: 30 })).toEqual({
      items: [demand], page: 1, pageSize: 20, total: 30,
    });
  });

  it("toggles the current user's vote without a negative total", () => {
    expect(toggleDemandVote(demand)).toMatchObject({ hasVoted: true, voteCount: 19 });
    expect(toggleDemandVote({ ...demand, hasVoted: true, voteCount: 1 })).toMatchObject({ hasVoted: false, voteCount: 0 });
  });

  it("validates title and city before submitting", () => {
    expect(validateDemandDraft({ title: "  ", city: "Кременчуг" })).toEqual({ title: expect.stringContaining("Название") });
    expect(validateDemandDraft({ title: "Футбол", city: " " })).toEqual({ city: expect.stringContaining("город") });
    expect(validateDemandDraft({ title: "Футбол", city: "Полтава" })).toEqual({});
  });
});
