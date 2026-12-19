import { describe, expect, it } from "vitest";
import { getMapCameraOffset } from "./mapCameraOffset";

const map = { left: 0, top: 0, right: 1000, bottom: 700 };

describe("смещение камеры карты", () => {
  it("оставляет центр без изменений без перекрытия", () => {
    expect(getMapCameraOffset(map, null)).toEqual([0, 0]);
    expect(getMapCameraOffset(map, { left: 1000, right: 1300, top: 0, bottom: 700 })).toEqual([0, 0]);
  });

  it("размещает метку в свободной части карты слева от панели", () => {
    expect(getMapCameraOffset(map, { left: 650, right: 1000, top: 80, bottom: 690 })).toEqual([-175, 0]);
  });

  it("учитывает нижнюю панель на узком экране", () => {
    expect(getMapCameraOffset(map, { left: 0, right: 1000, top: 530, bottom: 700 })).toEqual([0, -85]);
  });

  it("игнорирует небольшие всплывающие элементы", () => {
    expect(getMapCameraOffset(map, { left: 800, right: 980, top: 20, bottom: 100 })).toEqual([0, 0]);
  });
});
