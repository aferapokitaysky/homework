import { expect, it } from "vitest";
import { countActiveFilters } from "./filterState";

it("учитывает изменённый порядок и скрывает его при рекомендациях", () => {
  const defaults = { day: "", category: "Все события", recommended: false, sort: "earliest" as const };
  expect(countActiveFilters(defaults)).toBe(0);
  expect(countActiveFilters({ ...defaults, sort: "latest" })).toBe(1);
  expect(countActiveFilters({ day: "2026-12-16", category: "Спорт", recommended: true, sort: "latest" })).toBe(3);
});
