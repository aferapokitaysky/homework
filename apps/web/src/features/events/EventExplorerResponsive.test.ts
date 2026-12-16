import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const stylesheet = readFileSync(new URL("./EventExplorer.module.css", import.meta.url), "utf8");

describe("адаптивная карта событий", () => {
  it("рассчитывает правую панель от ширины самой карты", () => {
    expect(stylesheet).toMatch(/container-type: inline-size/);
    expect(stylesheet).toMatch(/\.event-results\)\s*\{[^}]*width: min\(var\(--results-width\), calc\(100cqi/);
    expect(stylesheet).toMatch(/@container \(max-width: 1050px\)/);
    expect(stylesheet).toMatch(/@container \(max-width: 760px\)/);
  });

  it("оставляет заголовок списка целым в узкой панели", () => {
    expect(stylesheet).toMatch(/\.results-heading > div\)\s*\{\s*min-width: 0/);
    expect(stylesheet).toMatch(/\.sort-label\)\s*\{\s*flex: none;\s*white-space: nowrap/);
  });

  it("сохраняет короткие переходы и поддержку reduced motion", () => {
    expect(stylesheet).toMatch(/\.event-card\)\s*\{[^}]*transition: background 150ms ease, transform 170ms ease/);
    expect(stylesheet).toMatch(/@media \(prefers-reduced-motion: reduce\)/);
  });
});
