import type { Map as MapLibreMap, LngLatLike } from "maplibre-gl";

type CameraOptions = {
  center?: LngLatLike;
  duration?: number;
  pitch?: number;
  zoom?: number;
};

export function moveCamera(map: MapLibreMap, options: CameraOptions): void {
  if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
    map.jumpTo({ center: options.center, zoom: options.zoom, pitch: options.pitch });
    return;
  }

  map.flyTo(options);
}
