import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { normalizeProfileContacts, ProfileContactsSection, type ProfileContactsValue } from "./ProfileContactsSection";

const emptyContacts: ProfileContactsValue = {
  contactEmail: "",
  contactPhone: "",
  contactTelegram: "",
  showContactsToFriendsAndParticipants: false,
};

describe("редактирование контактов профиля", () => {
  it("нормализует пробелы и префикс Telegram перед передачей на сохранение", () => {
    expect(normalizeProfileContacts({
      contactEmail: " hello@example.test ",
      contactPhone: " +380501234567 ",
      contactTelegram: " @poruch_user ",
      showContactsToFriendsAndParticipants: true,
    })).toEqual({
      contactEmail: "hello@example.test",
      contactPhone: "+380501234567",
      contactTelegram: "poruch_user",
      showContactsToFriendsAndParticipants: true,
    });
  });

  it("оставляет контакты скрытыми и объясняет, кому они будут доступны", () => {
    const html = renderToStaticMarkup(
      <ProfileContactsSection value={emptyContacts} onSave={vi.fn()} isSaving={false} />,
    );

    expect(html).toContain('type="email"');
    expect(html).toContain('type="tel"');
    expect(html).toContain('name="contactTelegram"');
    expect(html).toContain('name="showContactsToFriendsAndParticipants"');
    expect(html).not.toMatch(/type="checkbox" checked=""/);
    expect(html).toContain("Email для входа в аккаунт здесь не меняется.");
    expect(html).toContain("Только принятым друзьям и подтверждённым участникам моих опубликованных публичных событий.");
    expect(html).toContain("Сохранить контакты");
  });

  it("показывает переданные значения и состояние сохранения", () => {
    const html = renderToStaticMarkup(
      <ProfileContactsSection
        value={{
          contactEmail: "hello@example.test",
          contactPhone: "+380501234567",
          contactTelegram: "poruch_user",
          showContactsToFriendsAndParticipants: true,
        }}
        onSave={vi.fn()}
        isSaving
      />,
    );

    expect(html).toContain('value="hello@example.test"');
    expect(html).toContain('value="+380501234567"');
    expect(html).toContain('value="poruch_user"');
    expect(html).toMatch(/name="showContactsToFriendsAndParticipants" checked=""/);
    expect(html).toContain("Сохраняем…");
    expect(html).toContain("disabled=\"\"");
  });
});
