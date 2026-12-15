import { describe, expect, it } from "vitest";
import { metadata } from "./page";

describe("metadata личного профиля", () => {
  it("не индексируется поисковиками", () => {
    expect(metadata.robots).toEqual({ index: false, follow: false });
    expect(metadata.title).toBe("Ваш профиль — Поруч");
  });
});
