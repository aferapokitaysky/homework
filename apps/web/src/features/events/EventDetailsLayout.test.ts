import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const directions = readFileSync(new URL("./MapDirections.module.css", import.meta.url), "utf8");
const styles = readFileSync(new URL("./EventExplorer.module.css", import.meta.url), "utf8");

describe("компоновка деталей события", () => {
  it("размещает управление рядом только при достаточной ширине панели", () => {
    expect(styles).toMatch(/\.managementActions\s*\{[^}]*container-type: inline-size/);
    expect(styles).toMatch(/\.managementButtons\s*\{[^}]*grid-template-columns: minmax\(0, 1fr\)/);
    expect(styles).toMatch(/@container \(min-width: 420px\)\s*\{\s*\.managementButtons\s*\{[^}]*repeat\(2, minmax\(0, 1fr\)\)/);
  });

  it("выделяет отмену события и сохраняет доступный фокус", () => {
    expect(styles).toMatch(/\.managementActions \.cancelAction\s*\{[^}]*min-height: 44px;[^}]*var\(--danger\)/);
    expect(styles).toMatch(/\.cancelAction:focus-visible\s*\{[^}]*outline: 2px solid var\(--danger\)/);
  });

  it("переносит ссылки маршрута по доступной ширине панели", () => {
    expect(directions).toMatch(/\.links\s*\{[^}]*repeat\(auto-fit,minmax\(min\(100%,140px\),1fr\)\)/);
  });

  it("сохраняет закрытие доступным при прокрутке", () => {
    expect(styles).toMatch(/\.detailToolbar\s*\{[^}]*position: sticky;[^}]*top: 0/);
  });

  it("переносит действия на новую строку при нехватке места", () => {
    expect(styles).toMatch(/\.detailActions\s*\{[^}]*display: grid;[^}]*grid-template-columns: minmax\(0, 1fr\)/);
    expect(styles).toMatch(/\.primaryActions\s*\{[^}]*repeat\(auto-fit, minmax\(min\(100%, 200px\), 1fr\)/);
    expect(styles).toMatch(/\.primaryActions > :global\(\.detail-action\)\s*\{[^}]*width: 100%/);
    expect(styles).toMatch(/\.detailActions .reportAction\s*\{[^}]*justify-self: end/);
    expect(styles).toMatch(/\.detailHero:has\(\.detailCover\) \.detailBadges\s*\{[^}]*grid-column: 1 \/ -1/);
  });
});
