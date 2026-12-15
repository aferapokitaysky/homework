import { describe, expect, it } from "vitest";
import { publicProfileHref } from "./profileNavigation";

describe("переходы между профилем и картой", () => {
  it("строит адрес публичного профиля с безопасным кодированием ID", () => {
    expect(publicProfileHref("member/14?x=1")).toBe("/users/member%2F14%3Fx%3D1");
  });

});
