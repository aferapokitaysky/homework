import { expect, it } from "vitest";
import { recommendationLocationQuery } from "./recommendationLocation";

it("передаёт приблизительное положение только при корректных координатах", () => {
  expect(recommendationLocationQuery([30.5234, 50.4501])).toBe("?latitude=50.45&longitude=30.52");
  expect(recommendationLocationQuery(null)).toBe("");
  expect(recommendationLocationQuery([NaN, 50])).toBe("");
  expect(recommendationLocationQuery([30, 91])).toBe("");
});
