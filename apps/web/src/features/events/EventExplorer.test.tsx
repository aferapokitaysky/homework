import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { EventExplorer } from "./EventExplorer";

describe("навигация каталога событий", () => {
  it("показывает отдельный раздел идей для города", () => {
    const html = renderToStaticMarkup(<EventExplorer />);

    expect(html).toContain("Идеи для города");
    expect(html).toContain('aria-label="Главная навигация"');
  });
});
