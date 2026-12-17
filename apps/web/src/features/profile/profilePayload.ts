import type { ProfileContactsValue } from "./ProfileContactsSection";

export function profileContactsUpdatePayload(contacts: ProfileContactsValue) {
  return {
    contacts: {
      contactEmail: contacts.contactEmail.trim() || null,
      phone: contacts.contactPhone.trim() || null,
      telegram: contacts.contactTelegram.trim() || null,
    },
    showContactsToFriendsAndParticipants: contacts.showContactsToFriendsAndParticipants,
  };
}
