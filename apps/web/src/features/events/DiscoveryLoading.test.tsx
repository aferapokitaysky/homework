import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { DiscoveryLoading } from "./DiscoveryLoading";

describe("загрузка событий", () => {
  it("сообщает о загрузке и скрывает декоративный индикатор от диктора", () => {
    const html = renderToStaticMarkup(<DiscoveryLoading />);
    expect(html).toContain('role="status"');
    expect(html).toContain('class="loader" aria-hidden="true"');
    expect(html).toContain("Загружаем события…");
  });

  it("объясняет ожидание рекомендаций", () => {
    expect(renderToStaticMarkup(<DiscoveryLoading recommending />)).toContain("Ищем подходящие события…");
  });

  it("показывает каркас карточек только в списке", () => {
    const html = renderToStaticMarkup(<DiscoveryLoading layout="list" />);
    expect(html).toContain('role="status"');
    expect(html).toContain('class="discovery-loading-cards" aria-hidden="true"');
    expect(html.match(/class="discovery-loading-card"/g)).toHaveLength(3);
    expect(renderToStaticMarkup(<DiscoveryLoading layout="map" />)).not.toContain("discovery-loading-cards");
  });
});
