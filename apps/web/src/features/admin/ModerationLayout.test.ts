import { readFileSync } from "node:fs";
import { expect, it } from "vitest";

it("разрешает перенос пагинации во всех очередях модерации", () => {
  for (const file of ["AdminPanel", "EventReviewModeration", "ModerationHistory"]) {
    const css = readFileSync(new URL(`./${file}.module.css`, import.meta.url), "utf8");
    expect(css).toMatch(/\.pagination\s*\{[^}]*flex-wrap:\s*wrap/);
  }
});
