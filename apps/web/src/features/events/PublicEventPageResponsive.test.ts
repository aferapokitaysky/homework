import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const stylesheet = readFileSync(new URL("./PublicEventPage.module.css", import.meta.url), "utf8");

describe("responsive public event page layout", () => {
  it("keeps the event card, map, and reviews in a clear responsive order", () => {
    expect(stylesheet).toMatch(/\.eventLayout\s*\{[^}]*grid-template-columns: minmax\(0, 1\.12fr\) minmax\(330px, \.78fr\)/);
    expect(stylesheet).toMatch(/@media \(max-width: 700px\)[\s\S]*?\.eventLayout\s*\{[^}]*grid-template-columns: minmax\(0, 1fr\)/);
    expect(stylesheet).toMatch(/\.reviewList\s*\{[^}]*grid-template-columns: repeat\(3, minmax\(0, 1fr\)\)/);
    expect(stylesheet).toMatch(/@media \(max-width: 700px\)[\s\S]*?\.reviewList\s*\{[^}]*grid-template-columns: minmax\(0, 1fr\)/);
  });

  it("only animates cards, participation changes and capacity when motion is enabled", () => {
    const motion = stylesheet.match(/@media \(prefers-reduced-motion: no-preference\)\s*\{([\s\S]*?)\n\}/)?.[1];
    expect(motion).toContain("animation: appear 200ms");
    expect(motion).toContain("animation: appear 150ms");
    expect(motion).toContain("animation: fill 240ms");
  });

  it("keeps long content, map actions, keyboard focus, and reduced motion usable", () => {
    expect(stylesheet).toMatch(/\.title\s*\{[^}]*overflow-wrap: anywhere/);
    expect(stylesheet).toMatch(/\.fact dd\s*\{[^}]*overflow-wrap: anywhere/);
    expect(stylesheet).toMatch(/\.mapActions\s*\{[^}]*grid-template-columns: minmax\(0, 1fr\) auto/);
    expect(stylesheet).toMatch(/\.page :focus-visible\s*\{[^}]*outline: 3px solid/);
    expect(stylesheet).toMatch(/@media \(prefers-reduced-motion: reduce\)/);
  });
});
