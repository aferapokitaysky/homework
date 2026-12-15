import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { AdminPanel } from "./AdminPanel";

describe("панель модерации", () => {
  it("объявляет загрузку и действия понятными русскими названиями", () => {
    const html = renderToStaticMarkup(<AdminPanel close={vi.fn()} />);

    expect(html).toContain('aria-label="Модерация жалоб"');
    expect(html).toContain("Отзывы");
    expect(html).toContain('role="status"');
    expect(html).toContain("Загружаем жалобы");
    expect(html).toContain('aria-label="Обновление списка жалоб"');
  });

  it("не добавляет декоративную нумерацию и служебные заголовки", () => {
    const html = renderToStaticMarkup(<AdminPanel close={vi.fn()} />);

    expect(html).not.toContain("РАБОЧЕЕ ПРОСТРАНСТВО");
    expect(html).not.toMatch(/\b0[12]\b/);
  });
});
