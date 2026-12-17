import { readFileSync } from "node:fs";
import { expect, it } from "vitest";

const motion = readFileSync(new URL("./IllustrationMotion.module.css", import.meta.url), "utf8");

it("ограничивает анимацию появлением и учитывает уменьшенное движение", () => {
  expect(motion).toMatch(/prefers-reduced-motion: no-preference[\s\S]*animation: appear 420ms/);
  expect(motion).toMatch(/prefers-reduced-motion: reduce[\s\S]*animation: none/);
  expect(motion).toContain("@keyframes appear");
  expect(motion).toMatch(/\.gesture\s*\{\s*animation-name: gesture/);
  expect(motion).toContain("@keyframes gesture");
});
