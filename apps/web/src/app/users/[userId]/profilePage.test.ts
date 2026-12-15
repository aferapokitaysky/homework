import { describe, expect, it } from "vitest";
import { metadata } from "./page";

describe("metadata публичного профиля", () => {
  it("запрещает индексирование и не содержит данных пользователя", () => {
    expect(metadata.robots).toEqual({ index: false, follow: false });
    expect(metadata.title).toBe("Профиль участника — Поруч");
    expect(JSON.stringify(metadata)).not.toMatch(/email|телефон|координат|userId/i);
  });
});
