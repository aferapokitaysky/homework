// @vitest-environment jsdom
import { expect, it } from "vitest";
import { createPickedMarkerElement } from "./mapMarkerArt";

it("использует пин места без дублирования подписи для диктора", () => {
  const marker = createPickedMarkerElement();
  expect(marker.getAttribute("aria-hidden")).toBe("true");
  expect(marker.querySelector("img")?.getAttribute("src")).toBe("/brand/mascots/map-markers/lime-pin.png");
  expect(marker.querySelector("img")?.alt).toBe("");
});
