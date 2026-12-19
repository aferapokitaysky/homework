type MapBounds = Pick<DOMRect, "left" | "right" | "top" | "bottom">;

// Центрируем метку в видимой части карты, если панель перекрывает её справа или снизу.
export function getMapCameraOffset(map: MapBounds, panel: MapBounds | null): [number, number] {
  if (!panel) return [0, 0];
  const left = Math.max(map.left, panel.left);
  const right = Math.min(map.right, panel.right);
  const top = Math.max(map.top, panel.top);
  const bottom = Math.min(map.bottom, panel.bottom);
  if (right <= left || bottom <= top) return [0, 0];

  const width = map.right - map.left;
  const height = map.bottom - map.top;
  if (panel.right >= map.right - 24 && bottom - top >= height * 0.4 && left > map.left) {
    return [-(map.right - left) / 2, 0];
  }
  if (panel.bottom >= map.bottom - 24 && right - left >= width * 0.6 && top > map.top) {
    return [0, -(map.bottom - top) / 2];
  }
  return [0, 0];
}

export function getExplorerCameraOffset(container: HTMLElement | null): [number, number] {
  const layout = container?.closest(".results-layout:not(.results-layout--list-mode):not(.results-layout--list)");
  const panel = layout?.querySelector<HTMLElement>(".event-results");
  if (!container || !panel || !panel.getClientRects().length) return [0, 0];
  return getMapCameraOffset(container.getBoundingClientRect(), panel.getBoundingClientRect());
}
