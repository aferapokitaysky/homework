import { renderToStaticMarkup } from "react-dom/server";
import { readFileSync } from "node:fs";
import { describe, expect, it, vi } from "vitest";
import { DiscoveryState } from "./DiscoveryState";

describe("состояния выдачи на карте", () => {
  it("резервирует отдельную колонку для закрытия сообщения", () => {
    const styles = readFileSync(new URL("./EventExplorer.module.css", import.meta.url), "utf8");
    expect(styles).toContain("grid-template-columns: minmax(0, 1fr) 40px");
    expect(styles).toContain("grid-template-columns: auto minmax(0, 1fr) 40px");
    expect(styles).toMatch(/\.discovery-state-close\)\s*\{[^}]*grid-column: -2 \/ -1/);
  });

  it("показывает ошибку и явное действие повтора компактным сообщением", () => {
    const html = renderToStaticMarkup(
      <DiscoveryState
        title="Не удалось загрузить события"
        message="Сервис событий пока недоступен."
        actionLabel="Повторить"
        onAction={vi.fn()}
        role="alert"
      />,
    );

    expect(html).toContain('class="discovery-state"');
    expect(html).toContain('role="alert"');
    expect(html).toContain("Сервис событий пока недоступен.");
    expect(html).toContain(">Повторить</button>");
  });

  it("позволяет сбросить фильтры, если совпадений нет", () => {
    const html = renderToStaticMarkup(
      <DiscoveryState
        title="Не нашли событий"
        message="Измените дату, категорию или запрос."
        actionLabel="Сбросить фильтры"
        onAction={vi.fn()}
      />,
    );

    expect(html).toContain('role="status"');
    expect(html).toContain("Сбросить фильтры");
  });

  it("выделяет отдельную разметку для сообщения с иллюстрацией", () => {
    const html = renderToStaticMarkup(<DiscoveryState title="Нет событий" message="Измените фильтры."
      actionLabel="Сбросить" onAction={vi.fn()} onDismiss={vi.fn()}
      illustration={{ src: "/brand/mascots/cutouts/atlas-04/friends-hug.png", width: 247, height: 196 }} />);
    expect(html).toContain('class="discovery-state discovery-state--illustrated"');
    expect(html).toContain('aria-label="Закрыть сообщение"');
    expect(html).toContain('class="discovery-state-art"');
  });
});
