import { afterEach, describe, expect, it, vi } from "vitest";
import type { Map as MapLibreMap } from "maplibre-gl";
import { moveCamera } from "./mapCamera";

describe("перемещение камеры карты", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("перемещает камеру сразу при включённом уменьшении движения", () => {
    vi.stubGlobal("window", { matchMedia: () => ({ matches: true }) });
    const map = { flyTo: vi.fn(), jumpTo: vi.fn() } as unknown as MapLibreMap;

    moveCamera(map, { center: [30.5, 50.4], zoom: 14, pitch: 48, duration: 500 });

    expect(map.jumpTo).toHaveBeenCalledWith({ center: [30.5, 50.4], zoom: 14, pitch: 48 });
    expect(map.flyTo).not.toHaveBeenCalled();
  });

  it("сохраняет плавное перемещение для остальных пользователей", () => {
    vi.stubGlobal("window", { matchMedia: () => ({ matches: false }) });
    const map = { flyTo: vi.fn(), jumpTo: vi.fn() } as unknown as MapLibreMap;
    const options = { center: [30.5, 50.4] as [number, number], zoom: 14, duration: 400 };

    moveCamera(map, options);

    expect(map.flyTo).toHaveBeenCalledWith(options);
    expect(map.jumpTo).not.toHaveBeenCalled();
  });
});
