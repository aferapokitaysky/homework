import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const styles = readFileSync(new URL("./EventExplorer.module.css", import.meta.url), "utf8");

describe("компоновка деталей события", () => {
  it("переносит ссылки маршрута по доступной ширине панели", () => {
    expect(styles).toMatch(/\.mapActions\s*\{[^}]*repeat\(auto-fit, minmax\(min\(140px, 100%\), 1fr\)\)/);
  });

  it("сохраняет закрытие доступным при прокрутке", () => {
    expect(styles).toMatch(/\.detailToolbar\s*\{[^}]*position: sticky;[^}]*top: 0/);
  });
});
