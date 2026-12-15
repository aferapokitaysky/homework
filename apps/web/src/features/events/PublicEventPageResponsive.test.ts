import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const stylesheet = readFileSync(new URL("./PublicEventPage.module.css", import.meta.url), "utf8");

describe("responsive public event page layout", () => {
  it("keeps tablet and mobile layouts, long text, route actions, and keyboard focus usable", () => {
    expect(stylesheet).toMatch(/@media \(max-width: 1100px\)[\s\S]*?grid-template-columns: minmax\(0, 1fr\) minmax\(280px, \.84fr\)/);
    expect(stylesheet).toMatch(/@media \(max-width: 700px\)[\s\S]*?grid-template-columns: minmax\(0, 1fr\)/);
    expect(stylesheet).toMatch(/\.title\s*\{[^}]*overflow-wrap: anywhere/);
    expect(stylesheet).toMatch(/\.addressHeading strong\s*\{[^}]*overflow-wrap: anywhere/);
    expect(stylesheet).toMatch(/\.mapActions\s*\{[^}]*flex-wrap: wrap/);
    expect(stylesheet).toMatch(/\.page :focus-visible\s*\{[^}]*outline: 3px solid/);
  });
});
