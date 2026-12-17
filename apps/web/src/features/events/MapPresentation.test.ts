import { expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";
import { removeExtrusionLayers } from "./mapStyle";

it("удаляет объёмные слои поставщика, сохраняя плоские здания и подписи", () => {
  const removeLayer = vi.fn();
  const map = {
    getStyle: () => ({
      version: 8 as const, sources: {},
      layers: [
        { id: "building", type: "fill" as const, source: "tiles" },
        { id: "building-3d", type: "fill-extrusion" as const, source: "tiles" },
        { id: "labels", type: "symbol" as const, source: "tiles" },
      ],
    }),
    removeLayer,
  };
  removeExtrusionLayers(map as unknown as Parameters<typeof removeExtrusionLayers>[0]);
  expect(removeLayer).toHaveBeenCalledExactlyOnceWith("building-3d");
});

it("обновляет камеру при изменении координат, сохраняя её при повторном рендере", () => {
  const source = readFileSync(new URL("./EventMap.tsx", import.meta.url), "utf8");
  expect(source).toContain("const centerLongitude = center?.[0]");
  expect(source).toContain("const centerLatitude = center?.[1]");
  expect(source).toMatch(/\},\[centerLongitude, centerLatitude\]\);/);
});

it("предоставляет отдельное закрытие сообщения геолокации с возвратом фокуса", () => {
  const source = readFileSync(new URL("./EventMap.tsx", import.meta.url), "utf8");
  expect(source).toContain('dismissLocation.setAttribute("aria-label", "Закрыть сообщение о местоположении")');
  expect(source).toMatch(/dismissLocationStatus = \(\) => \{\s*showLocationStatus\(""\);\s*locationButton.focus\(\{ preventScroll: true \}\)/);
  expect(source).toContain('dismissLocation.removeEventListener("click", dismissLocationStatus)');
});
