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
});
