import type { ProfileContactsValue } from "./ProfileContactsSection";

export type ProfileBasics = {
  displayName: string;
  interests: string[];
  showInterestsOnProfile: boolean;
};

export function profileContactsUpdatePayload(profile: ProfileBasics, contacts: ProfileContactsValue) {
  return {
    ...profile,
    contacts: {
      contactEmail: contacts.contactEmail.trim() || null,
      phone: contacts.contactPhone.trim() || null,
      telegram: contacts.contactTelegram.trim() || null,
    },
    showContactsToFriendsAndParticipants: contacts.showContactsToFriendsAndParticipants,
  };
}
