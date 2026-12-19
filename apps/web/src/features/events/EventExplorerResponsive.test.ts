import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const stylesheet = readFileSync(new URL("./EventExplorer.module.css", import.meta.url), "utf8");
const editorStyles = readFileSync(new URL("./EventEditor.module.css", import.meta.url), "utf8");
const discoveryStyles = readFileSync(new URL("./DiscoveryBar.module.css", import.meta.url), "utf8");

describe("адаптивная карта событий", () => {
  it("сворачивает фильтры после закрытия и учитывает ограничение движения", () => {
    expect(discoveryStyles).toMatch(/\.panel\s*\{[^}]*transition:[^}]*display 180ms allow-discrete/);
    expect(discoveryStyles).toMatch(/\.panel:popover-open\s*\{[^}]*opacity: 1/);
    expect(discoveryStyles).toMatch(/@starting-style\s*\{\s*\.panel:popover-open/);
    expect(discoveryStyles).toMatch(/@media \(prefers-reduced-motion: reduce\)\s*\{[^}]*\.panel[^}]*transition: none/);
  });
  it("переносит управление картой выше предпросмотра выбранного события", () => {
    expect(stylesheet).toMatch(/\.mapApp:has\(:global\(\.map-selected\)\) :global\(\.maplibregl-ctrl-bottom-right\)\s*\{[^}]*top: 92px;[^}]*bottom: auto/);
  });
  it("оставляет место для управления рядом с планшетной выдачей", () => {
    expect(stylesheet).toMatch(/@container \(min-width:761px\) and \(max-width:1050px\)\s*\{\s*\.mapApp :global\(\.maplibregl-ctrl-bottom-right\)\s*\{[^}]*right: 358px/);
  });
  it("оставляет быстрым датам и календарю отдельные строки", () => {
    expect(discoveryStyles).toMatch(/\.panel \.dateFieldset\s*\{[^}]*display: block/);
    expect(discoveryStyles).toMatch(/\.dateChoices\s*\{[^}]*repeat\(3, minmax\(0, 1fr\)\)/);
  });
  it("выделяет жалобу как второстепенное действие события", () => {
    expect(stylesheet).toMatch(/\.detailActions \.reportAction\s*\{[^}]*justify-self: end;[^}]*min-height: 40px;[^}]*border:/);
    expect(stylesheet).toMatch(/\.detailActions \.reportAction:focus-visible\s*\{[^}]*outline:/);
  });
  it("сохраняет размер кнопки закрытия в компактной выдаче", () => {
    expect(stylesheet).toMatch(/\.discovery-state-close\)\s*\{[^}]*width: 40px;[^}]*min-height: 40px/);
    expect(stylesheet).toMatch(/\.discovery-state-close\):focus-visible\s*\{[^}]*outline:/);
    expect(stylesheet).toMatch(/\.results-layout--map-state \.discovery-state > button:not\(\.discovery-state-close\)/);
  });
  it("сохраняет заголовок и действия фильтров при прокрутке", () => {
    expect(discoveryStyles).toMatch(/\.panel \.title\s*\{[^}]*position: sticky;[^}]*top: -16px/);
    expect(discoveryStyles).toMatch(/\.panel \.actions\s*\{[^}]*position: sticky;[^}]*bottom: -16px/);
    expect(discoveryStyles).toMatch(/@media \(max-width: 640px\)[\s\S]*?\.panel \.actions\s*\{ bottom: -12px/);
  });
  it("оставляет прокрутку редактора диалогу и закрепляет публикацию", () => {
    expect(editorStyles).not.toMatch(/\.editor\s*\{[^}]*overflow-y/);
    expect(editorStyles).toMatch(/\.editor > button\[type="submit"\]\s*\{[^}]*position: sticky;[^}]*bottom: 0/);
    expect(editorStyles).toMatch(/:global\(dialog\):has\(\.editor\)\s*\{[^}]*scroll-padding-block/);
  });
  it("выделяет заголовку события всю ширину на телефоне", () => {
    expect(stylesheet).toMatch(/@media \(max-width: 540px\)[\s\S]*?\.detailSheet \.detailHero h2\s*\{[^}]*grid-column: 1 \/ -1;[^}]*margin: 0/);
    expect(stylesheet).toMatch(/\.detailMascot\s*\{\s*grid-column: 2;\s*grid-row: 2;/);
  });
  it("удерживает навигацию в границах страницы при прокрутке к футеру", () => {
    expect(stylesheet).toMatch(/\.documentPage\s*\{[^}]*height: auto;[^}]*overflow: visible/);
    expect(stylesheet).toMatch(/\.mapApp\.documentPage :global\(\.rail\)\s*\{[^}]*position: sticky;[^}]*height: calc\(100dvh - 36px\)/);
    expect(stylesheet).toMatch(/\.documentPage :global\(\.workspace\)\s*\{[^}]*min-width: 0/);
  });

  it("использует короткие подписи навигации на телефоне", () => {
    expect(stylesheet).toMatch(/@media \(max-width: 640px\)[\s\S]*?\.rail-button span\[data-mobile-label\]::after\)\s*\{\s*content: attr\(data-mobile-label\)/);
  });

  it("показывает длинные названия и адреса карточек целиком", () => {
    expect(stylesheet).toMatch(/\.event-title\)\s*\{[^}]*white-space: normal;[^}]*overflow-wrap: anywhere/);
    expect(stylesheet).toMatch(/\.event-subtitle\)\s*\{[^}]*white-space: normal/);
    expect(stylesheet).toMatch(/\.event-subtitle > span\)\s*\{[^}]*overflow-wrap: anywhere/);
    expect(stylesheet).not.toMatch(/\.event-(?:title|subtitle > span)\)\s*\{[^}]*line-clamp/);
  });
  it("показывает подпись входа или профиля в мобильной навигации", () => {
    expect(stylesheet).toMatch(/\.account-shortcut-mobile-label\)\s*\{\s*display: none/);
    expect(stylesheet).toMatch(/@media \(max-width: 640px\)[\s\S]*?\.account-shortcut-mobile-label\)\s*\{\s*display: block/);
  });
  it("рассчитывает правую панель от ширины самой карты", () => {
    expect(stylesheet).toMatch(/container-type: inline-size/);
    expect(stylesheet).toMatch(/\.event-results\)\s*\{[^}]*width: min\(var\(--results-width\), calc\(100cqi/);
    expect(stylesheet).toMatch(/@container \(max-width: 1050px\)/);
    expect(stylesheet).toMatch(/@container \(max-width: 760px\)/);
  });

  it("сохраняет правое выравнивание компактной выдачи на планшете", () => {
    expect(stylesheet).toMatch(/@media\(min-width:641px\)\s*\{\s*\.mapApp :global\(\.results-layout--map-state \.event-results\)\s*\{[^}]*left: auto;[^}]*right: 14px;/);
  });

  it("оставляет заголовок списка целым в узкой панели", () => {
    expect(stylesheet).toMatch(/@media \(min-width: 641px\) and \(max-width: 1040px\)[\s\S]*?\.results-layout--list-mode \.event-results\)\s*\{\s*top: 140px/);
    expect(stylesheet).toMatch(/\.results-layout--list-mode \.event-results\)\s*\{\s*top: 124px/);
    expect(stylesheet).toMatch(/\.results-heading > div\)\s*\{\s*min-width: 0/);
    expect(stylesheet).toMatch(/\.sort-label\)\s*\{[^}]*flex: none;[^}]*white-space: nowrap/);
    expect(stylesheet).toMatch(/\.sort-control\)\s*\{[^}]*width: max-content;[^}]*max-width: 100%/);
    expect(stylesheet).toMatch(/\.sort-select\)\s*\{[^}]*appearance: none;[^}]*background-image: none/);
    expect(stylesheet).toMatch(/\.results-heading > div\)\s*\{\s*flex: 1 1 120px/);
    expect(stylesheet).toMatch(/\.sort-select\)\s*\{[^}]*appearance: none;[^}]*width: auto;[^}]*padding-inline: 12px 34px/);
  });

  it("сохраняет короткие переходы и поддержку reduced motion", () => {
    expect(stylesheet).toMatch(/\.event-card\)\s*\{[^}]*transition: background 150ms ease, border-color 150ms ease, transform 170ms ease, box-shadow 170ms ease/);
    expect(stylesheet).toMatch(/@media \(prefers-reduced-motion: reduce\)/);
  });

  it("анимирует общую ширину навигации для зависимых панелей", () => {
    const discoveryStyles = readFileSync(new URL("./DiscoveryBar.module.css", import.meta.url), "utf8");
    expect(stylesheet).toMatch(/@property --rail-width\s*\{[^}]*inherits: true/);
    expect(stylesheet).toMatch(/transition: --rail-width 220ms/);
    expect(stylesheet).toMatch(/--discovery-left: calc\(var\(--rail-width\) \+ 28px\)/);
    expect(discoveryStyles).toMatch(/left: var\(--discovery-left, 100px\)/);
    expect(discoveryStyles).toMatch(/\.dock\s*\{\s*position: absolute/);
  });

  it("удерживает обе версии логотипа на одной высоте при смене ширины", () => {
    for (const selector of ["brand-mark", "brand-lockup-image"]) {
      const rule = stylesheet.match(new RegExp(`\\.mapApp :global\\(\\.${selector}\\) \\{([^}]+)`))?.[1];
      expect(rule).toContain("position: absolute");
      expect(rule).toContain("top: 50%");
      expect(rule).toContain("transform: translateY(-50%)");
    }
  });

  it("сохраняет доступ к результатам под открытыми фильтрами на узком экране", () => {
    expect(stylesheet).toMatch(/@media \(min-width: 641px\) and \(max-width: 856px\)[\s\S]*?#event-filters:popover-open[\s\S]*?top: min\(440px, 66dvh\)/);
    expect(stylesheet).toMatch(/#event-filters:popover-open\)\) :global\(\.results-layout .event-results\)\s*\{[^}]*top: calc\(80px \+ 45dvh\)/);
    const discoveryStyles = readFileSync(new URL("./DiscoveryBar.module.css", import.meta.url), "utf8");
    expect(discoveryStyles).toMatch(/\.panel\s*\{[^}]*max-height: 45dvh/);
  });

  it("размещает результаты ниже фильтров при раскрытой навигации на планшете", () => {
    expect(stylesheet).toMatch(/@media \(min-width: 857px\) and \(max-width: 1080px\)[\s\S]*?\.rail:focus-within[\s\S]*?#event-filters:popover-open[\s\S]*?top: min\(440px, 66dvh\)/);
  });

  it("позволяет прокручивать навигацию в низком окне", () => {
    expect(stylesheet).toMatch(/\.mapApp\s*\{[^}]*min-height: 0/);
    expect(stylesheet).toMatch(/@media \(min-width: 641px\) and \(max-height: 560px\)[\s\S]*?\.rail\)\s*\{[^}]*overflow-y: auto/);
  });
});

it("оставляет панели фильтров доступную высоту на телефоне и коротком экране", () => {
  const styles = readFileSync(new URL("./DiscoveryBar.module.css", import.meta.url), "utf8");
  expect(styles).toContain("max-height: calc(100dvh - 82px - env(safe-area-inset-bottom, 0px))");
  expect(styles).toContain("max-height: calc(100dvh - var(--discovery-panel-top, 82px) - 12px)");
});

it("не перекрывает поля редактора закреплённой кнопкой на узких экранах", () => {
  expect(editorStyles).toMatch(/@media \(max-width: 640px\), \(max-height: 600px\)\s*\{\s*\.editor > button\[type="submit"\]\s*\{[^}]*position: static/);
});
