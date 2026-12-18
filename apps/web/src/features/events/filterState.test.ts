import { expect, it } from "vitest";
import { countActiveFilters, localDateOffset } from "./filterState";

it("переходит на следующий месяц и год по местной дате", () => {
  expect(localDateOffset(0, new Date(2026, 11, 31, 23, 59))).toBe("2026-12-31");
  expect(localDateOffset(1, new Date(2026, 11, 31, 23, 59))).toBe("2027-01-01");
  expect(localDateOffset(1, new Date(2028, 1, 28))).toBe("2028-02-29");
});

it("учитывает изменённый порядок и скрывает его при рекомендациях", () => {
  const defaults = { day: "", category: "Все события", recommended: false, sort: "earliest" as const };
  expect(countActiveFilters(defaults)).toBe(0);
  expect(countActiveFilters({ ...defaults, sort: "latest" })).toBe(1);
  expect(countActiveFilters({ day: "2026-12-16", category: "Спорт", recommended: true, sort: "latest" })).toBe(3);
});
