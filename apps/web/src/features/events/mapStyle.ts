import type { Map as MapLibreMap } from "maplibre-gl";

export function removeExtrusionLayers(map: Pick<MapLibreMap, "getStyle" | "removeLayer">) {
  // Стиль поставщика может включать объёмные здания по умолчанию.
  for (const layer of map.getStyle().layers ?? []) {
    if (layer.type === "fill-extrusion") map.removeLayer(layer.id);
  }
}
