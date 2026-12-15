import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const stylesheet = readFileSync(new URL("./PublicEventPage.module.css", import.meta.url), "utf8");

describe("responsive public event page layout", () => {
  it("keeps the event card, map, and reviews in a clear responsive order", () => {
    expect(stylesheet).toMatch(/@media \(max-width: 1100px\)[\s\S]*?\.mapScene\s*\{[^}]*grid-template-columns: minmax\(0, 1fr\) minmax\(280px, \.84fr\)/);
    expect(stylesheet).toMatch(/@media \(max-width: 1100px\)[\s\S]*?\.side\s*\{[^}]*grid-column: 2;[^}]*grid-row: 1 \/ span 2/);
    expect(stylesheet).toMatch(/@media \(max-width: 700px\)[\s\S]*?\.mapScene\s*\{[^}]*grid-template-columns: minmax\(0, 1fr\)/);
    expect(stylesheet).toMatch(/@media \(max-width: 700px\)[\s\S]*?\.eventCard,\s*\.address,\s*\.side\s*\{[^}]*grid-column: 1;[^}]*grid-row: auto/);
    expect(stylesheet).toMatch(/\.reviewList\s*\{[^}]*display: grid/);
  });

  it("disables button transitions when reduced motion is requested", () => {
    expect(stylesheet).toMatch(/\.button\s*\{[^}]*transition: background-color \.16s ease, border-color \.16s ease, color \.16s ease/);
    expect(stylesheet).toMatch(/@media \(prefers-reduced-motion: reduce\)\s*\{[^}]*\.button\s*\{[^}]*transition: none/);
  });

  it("keeps long content, map actions, keyboard focus, and reduced motion usable", () => {
    expect(stylesheet).toMatch(/\.title\s*\{[^}]*overflow-wrap: anywhere/);
    expect(stylesheet).toMatch(/\.fact dd\s*\{[^}]*overflow-wrap: anywhere/);
    expect(stylesheet).toMatch(/\.mapActions\s*\{[^}]*display: flex;[^}]*flex-wrap: wrap/);
    expect(stylesheet).toMatch(/\.page :focus-visible\s*\{[^}]*outline: 3px solid/);
    expect(stylesheet).toMatch(/@media \(prefers-reduced-motion: reduce\)/);
  });
});
