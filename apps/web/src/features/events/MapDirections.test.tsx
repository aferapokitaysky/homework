// @vitest-environment jsdom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { expect, it } from "vitest";
import { MapDirections } from "./MapDirections";

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

it("показывает оба маршрута с логотипами и не создаёт ссылки для неверных координат", () => {
  const container = document.createElement("div");
  const root = createRoot(container);
  try {
    act(() => root.render(<MapDirections event={{ latitude: 50.45, longitude: 30.52 }} />));
    const links = [...container.querySelectorAll("a")];
    expect(links.map(link => link.textContent)).toEqual(["Google Maps", "Apple Карты"]);
    expect(links[0].href).toContain("google.com/maps");
    expect(links[1].href).toContain("maps.apple.com");
    expect(links[0].getAttribute("aria-label")).toBe("Google Maps — открыть маршрут в новой вкладке");
    expect(links[1].getAttribute("rel")).toBe("noopener noreferrer");
    expect(links[0].querySelector("span")?.getAttribute("translate")).toBe("no");
    expect(container.querySelectorAll("img")).toHaveLength(2);
    act(() => root.render(<MapDirections event={{ latitude: 91, longitude: 30 }} />));
    expect(container.querySelectorAll("a")).toHaveLength(0);
    expect(container.textContent).toContain("координаты");
  } finally { act(() => root.unmount()); }
});
