import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

describe("углы поверхностей", () => {
  it("не накладывает стандартную иконку MapLibre на значок информации", () => {
    const stylesheet = readFileSync(new URL("../../app/globals.css", import.meta.url), "utf8");
    expect(stylesheet).toMatch(/\.maplibregl-ctrl-attrib \.maplibregl-ctrl-attrib-button\s*\{[^}]*background-image: none !important/);
  });
  it.each([
    "../../app/globals.css",
    "../account/Account.module.css",
    "../account/SocialRelationships.module.css",
    "../profile/ProfilePageFrame.module.css",
    "../profile/ProfileBasicsSection.module.css",
    "../profile/ProfileContactsSection.module.css",
    "../public-profile/PublicProfileDialog.module.css",
    "./EventChat.module.css",
    "./EventExplorer.module.css",
    "../reviews/Reviews.module.css",
  ])("сохраняет равномерное скругление в %s", (path) => {
    const stylesheet = readFileSync(new URL(path, import.meta.url), "utf8");
    expect(stylesheet).not.toMatch(/border-radius:\s*(\d+px)\s+\1\s+\1\s+\d+px\s*;/);
  });
});
