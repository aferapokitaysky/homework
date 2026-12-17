import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it, vi } from "vitest";
import { LegalPage, SupportContact } from "./LegalPage";
import { cookiesDocument, privacyDocument, termsDocument } from "./legalDocuments";
import { CookieSettings } from "./CookieSettings";

afterEach(() => vi.unstubAllEnvs());

describe("информация о сервисе", () => {
  it("описывает актуальные ограничения геолокации и AI", () => {
    const text = privacyDocument.sections.flatMap((section) => section.paragraphs ?? section.bullets ?? []).join(" ");

    expect(text).toContain("Текущие координаты посетителя браузер не запрашивает");
    expect(text).toContain("Gemini");
    expect(text).toContain("не отправляются модели");
    expect(text).toContain("не настроен");
  });

  it("сообщает, что аналитика отключена и необязательных cookies нет", () => {
    const text = cookiesDocument.sections.flatMap((section) => section.paragraphs ?? []).join(" ");
    const html = renderToStaticMarkup(<CookieSettings />);

    expect(text).toContain("не включены");
    expect(html).toContain("Не используются");
    expect(html).not.toContain("checkbox");
    expect(html).toContain("Настройки cookies");
  });

  it("показывает владельцу необходимость подтвердить условия до запуска", () => {
    const html = renderToStaticMarkup(<LegalPage path="/terms" document={termsDocument} />);

    expect(html).toContain("перед публичным запуском владелец должен подтвердить контакты");
    expect(html).toContain('aria-current="page" href="/terms"');
    expect(html).toContain("Правила сообщества");
    expect(html).toContain("Конфиденциальность");
  });

  it("не выдумывает адрес поддержки, если он не настроен", () => {
    vi.stubEnv("NEXT_PUBLIC_SUPPORT_EMAIL", "");
    const html = renderToStaticMarkup(<SupportContact />);

    expect(html).toContain("Контакт поддержки пока не настроен");
    expect(html).not.toContain("mailto:");
  });
});
