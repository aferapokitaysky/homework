import { describe, expect, it } from "vitest";
import { profileContactsUpdatePayload } from "./profilePayload";

describe("PATCH контактов профиля", () => {
  it("отправляет все значения текущего редактора и сохраняет соответствие phone/contactPhone", () => {
    expect(profileContactsUpdatePayload({
      contactEmail: " hello@example.test ",
      contactPhone: " +380501234567 ",
      contactTelegram: "poruch_user",
      showContactsToFriendsAndParticipants: true,
    })).toEqual({
      contacts: {
        contactEmail: "hello@example.test",
        phone: "+380501234567",
        telegram: "poruch_user",
      },
      showContactsToFriendsAndParticipants: true,
    });
  });

  it("использует null только для тех контактов, которые владелец очистил", () => {
    const payload = profileContactsUpdatePayload({
      contactEmail: "events@example.test",
      contactPhone: "",
      contactTelegram: "games_user",
      showContactsToFriendsAndParticipants: false,
    });

    expect(payload.contacts).toEqual({ contactEmail: "events@example.test", phone: null, telegram: "games_user" });
  });
});
