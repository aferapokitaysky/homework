import { describe, expect, it } from "vitest";
import { profileContactsUpdatePayload } from "./profilePayload";

describe("PATCH контактов профиля", () => {
  it("отправляет все значения текущего редактора и сохраняет соответствие phone/contactPhone", () => {
    expect(profileContactsUpdatePayload({
      displayName: "Данило",
      interests: ["music"],
      showInterestsOnProfile: false,
    }, {
      contactEmail: " hello@example.test ",
      contactPhone: " +380501234567 ",
      contactTelegram: "poruch_user",
      showContactsToFriendsAndParticipants: true,
    })).toEqual({
      displayName: "Данило",
      interests: ["music"],
      showInterestsOnProfile: false,
      contacts: {
        contactEmail: "hello@example.test",
        phone: "+380501234567",
        telegram: "poruch_user",
      },
      showContactsToFriendsAndParticipants: true,
    });
  });

  it("использует null только для тех контактов, которые владелец очистил", () => {
    const payload = profileContactsUpdatePayload({ displayName: "Данило", interests: [], showInterestsOnProfile: false }, {
      contactEmail: "events@example.test",
      contactPhone: "",
      contactTelegram: "games_user",
      showContactsToFriendsAndParticipants: false,
    });

    expect(payload.contacts).toEqual({ contactEmail: "events@example.test", phone: null, telegram: "games_user" });
  });
});
