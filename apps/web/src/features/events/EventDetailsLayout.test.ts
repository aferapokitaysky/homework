import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const directions = readFileSync(new URL("./MapDirections.module.css", import.meta.url), "utf8");
const styles = readFileSync(new URL("./EventExplorer.module.css", import.meta.url), "utf8");

describe("компоновка деталей события", () => {
  it("переносит ссылки маршрута по доступной ширине панели", () => {
    expect(directions).toMatch(/\.links\s*\{[^}]*repeat\(auto-fit,minmax\(min\(100%,140px\),1fr\)\)/);
  });

  it("сохраняет закрытие доступным при прокрутке", () => {
    expect(styles).toMatch(/\.detailToolbar\s*\{[^}]*position: sticky;[^}]*top: 0/);
  });
});
