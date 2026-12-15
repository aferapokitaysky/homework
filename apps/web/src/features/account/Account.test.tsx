import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { Auth, isRegistrationPasswordValid, profileHistoryVisibilityPayload, ProfileView } from "./Account";

const user = {
  id: "user-1",
  email: "danilo@example.test",
  displayName: "Данило",
  roles: ["User"],
};

describe("экран входа и регистрации", () => {
  it("оставляет доступный вход по email, Google-провайдеру и показывает ошибку входа", () => {
    const html = renderToStaticMarkup(
      <Auth close={vi.fn()} onUser={vi.fn()} initialError="Сессия завершилась. Войдите снова." />,
    );

    expect(html).toContain('type="email"');
    expect(html).toContain('autoComplete="current-password"');
    expect(html).toContain("Проверяем способы входа…");
    expect(html).toContain('role="alert"');
    expect(html).toContain("Сессия завершилась. Войдите снова.");
  });

  it("принимает только пароль от 12 символов с цифрой и буквами обоих регистров", () => {
    expect(isRegistrationPasswordValid("MvpPassword2026")).toBe(true);
    expect(isRegistrationPasswordValid("MvpPass2026")).toBe(false);
    expect(isRegistrationPasswordValid("mvppassword2026")).toBe(false);
    expect(isRegistrationPasswordValid("MvpPasswordOnly")).toBe(false);
  });
});

describe("профиль пользователя", () => {
  it("отправляет обязательные поля профиля вместе с настройкой истории", () => {
    expect(profileHistoryVisibilityPayload(" Данило ", ["Music", "Sport"], false, true)).toEqual({
      displayName: " Данило ",
      interests: ["Music", "Sport"],
      showInterestsOnProfile: false,
      showEventHistoryOnProfile: true,
    });
  });

  it("показывает состояния аккаунта и сохраняет приватность интересов при загрузке", () => {
    const html = renderToStaticMarkup(
      <ProfileView user={user} onUser={vi.fn()} onOpenPublicProfile={vi.fn()} />,
    );

    expect(html).toContain("danilo@example.test");
    expect(html).toContain("Загружаем интересы…");
    expect(html).toContain('aria-label="Разделы профиля"');
    expect(html).toContain("Связи");
    expect(html).toContain("Оценить события");
    expect(html).toContain("Личные данные");
    expect(html).toContain("Email используется для входа и остаётся приватным.");
    expect(html).toContain("По умолчанию их видите только вы.");
    expect(html).toContain("Email для входа в аккаунт здесь не меняется.");
    expect(html).toContain("Только принятым друзьям и подтверждённым участникам моих опубликованных публичных событий.");
    expect(html).toContain("Показывать историю в публичном профиле");
    expect(html).toContain("По умолчанию история скрыта.");
    expect(html).toContain('id="profile-contact-email"');
    expect(html).toContain('name="contactPhone"');
    expect(html).toContain('name="contactTelegram"');
    expect(html).not.toMatch(/name="showContactsToFriendsAndParticipants" checked=""/);
    expect(html).not.toMatch(/name="showEventHistoryOnProfile" checked=""/);
    expect(html).toContain('aria-pressed="true"');
    expect(html).not.toMatch(/type="checkbox" checked=""/);
  });
});
