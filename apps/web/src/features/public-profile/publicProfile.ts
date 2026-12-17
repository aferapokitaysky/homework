export const friendshipStatuses = ["None", "PendingIncoming", "PendingOutgoing", "Accepted"] as const;

export type FriendshipStatus = typeof friendshipStatuses[number];
export type PublicProfileEventHistoryItem = {
  eventId: string;
  slug: string;
  title: string;
  category: string;
  startsAt: string;
  role: "Organizer" | "Participant";
  coverUrl?: string | null;
  photoUrls?: string[] | null;
};
export type PublicProfile = {
  id: string;
  displayName: string;
  bio: string | null;
  avatarUrl: string | null;
  interests: string[] | null;
  isFollowing: boolean;
  friendshipStatus: FriendshipStatus;
  organizerRatingAverage: number | null;
  organizerRatingCount: number;
  contactEmail: string | null;
  phone: string | null;
  telegram: string | null;
  eventHistory: PublicProfileEventHistoryItem[] | null;
};

export type PublicProfileAction = {
  id: "follow" | "unfollow" | "request" | "accept" | "reject" | "cancel" | "remove-friend";
  label: string;
  method: "PUT" | "DELETE" | "POST" | "PATCH";
  path: string;
  body?: { decision: "Accept" | "Reject" };
};

export function profileUpdatePayload(displayName: string, interests: string[], showInterestsOnProfile: boolean) {
  return { displayName, interests, showInterestsOnProfile };
}

const statusSet = new Set<string>(friendshipStatuses);

export function publicProfilePath(userId: string) {
  return `/users/${encodeURIComponent(userId)}/profile`;
}

export function parsePublicProfile(value: unknown): PublicProfile {
  if (!value || typeof value !== "object" || Array.isArray(value)) throw new Error("Некорректный профиль.");

  const profile = value as Record<string, unknown>;
  if (
    typeof profile.id !== "string" || !profile.id.trim() ||
    typeof profile.displayName !== "string" || !profile.displayName.trim() ||
    (profile.interests !== null && (!Array.isArray(profile.interests) || !profile.interests.every((item) => typeof item === "string"))) ||
    typeof profile.isFollowing !== "boolean" ||
    typeof profile.friendshipStatus !== "string" || !statusSet.has(profile.friendshipStatus) ||
    (profile.organizerRatingAverage !== null &&
      (typeof profile.organizerRatingAverage !== "number" || !Number.isFinite(profile.organizerRatingAverage) ||
        profile.organizerRatingAverage < 1 || profile.organizerRatingAverage > 5)) ||
    typeof profile.organizerRatingCount !== "number" || !Number.isInteger(profile.organizerRatingCount) || profile.organizerRatingCount < 0 ||
    (profile.bio != null && typeof profile.bio !== "string") ||
    (profile.avatarUrl != null && typeof profile.avatarUrl !== "string") ||
    (profile.contactEmail !== undefined && profile.contactEmail !== null && typeof profile.contactEmail !== "string") ||
    (profile.phone !== undefined && profile.phone !== null && typeof profile.phone !== "string") ||
    (profile.telegram !== undefined && profile.telegram !== null && typeof profile.telegram !== "string") ||
    (profile.eventHistory !== null && (!Array.isArray(profile.eventHistory) || !profile.eventHistory.every(isEventHistoryItem)))
  ) {
    throw new Error("Некорректный профиль.");
  }

  return {
    id: profile.id,
    displayName: profile.displayName,
    bio: profile.bio ?? null,
    avatarUrl: profile.avatarUrl ?? null,
    interests: profile.interests as string[] | null,
    isFollowing: profile.isFollowing,
    friendshipStatus: profile.friendshipStatus as FriendshipStatus,
    organizerRatingAverage: profile.organizerRatingAverage as number | null,
    organizerRatingCount: profile.organizerRatingCount as number,
    contactEmail: typeof profile.contactEmail === "string" ? profile.contactEmail : null,
    phone: typeof profile.phone === "string" ? profile.phone : null,
    telegram: typeof profile.telegram === "string" ? profile.telegram : null,
    eventHistory: profile.eventHistory as PublicProfileEventHistoryItem[] | null,
  };
}

function isEventHistoryItem(value: unknown): value is PublicProfileEventHistoryItem {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  const item = value as Record<string, unknown>;
  return typeof item.eventId === "string" && item.eventId.length > 0 &&
    typeof item.slug === "string" && item.slug.length > 0 &&
    typeof item.title === "string" && item.title.trim().length > 0 &&
    typeof item.category === "string" &&
    (item.coverUrl == null || (typeof item.coverUrl === "string" &&
      item.coverUrl === `/api/v1/events/${item.eventId}/cover`)) &&
    (item.photoUrls == null || (Array.isArray(item.photoUrls) && item.photoUrls.length <= 12 &&
      item.photoUrls.every(url => typeof url === "string" && url === `/api/v1/events/${item.eventId}/photos/${url.split("/").at(-1)}` &&
        /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(url.split("/").at(-1) ?? "")))) &&
    typeof item.startsAt === "string" && Number.isFinite(Date.parse(item.startsAt)) &&
    (item.role === "Organizer" || item.role === "Participant");
}

export function publicProfileActions(profile: PublicProfile): PublicProfileAction[] {
  const actions: PublicProfileAction[] = [profile.isFollowing
    ? { id: "unfollow", label: "Отписаться", method: "DELETE", path: followPath(profile.id) }
    : { id: "follow", label: "Подписаться", method: "PUT", path: followPath(profile.id) }];

  switch (profile.friendshipStatus) {
    case "None":
      actions.push({ id: "request", label: "Добавить в друзья", method: "POST", path: friendRequestPath(profile.id) });
      break;
    case "PendingIncoming":
      actions.push(
        { id: "accept", label: "Принять заявку", method: "PATCH", path: friendRequestDecisionPath(profile.id), body: { decision: "Accept" } },
        { id: "reject", label: "Отклонить", method: "PATCH", path: friendRequestDecisionPath(profile.id), body: { decision: "Reject" } },
      );
      break;
    case "PendingOutgoing":
      actions.push({ id: "cancel", label: "Отменить заявку", method: "DELETE", path: friendRequestDecisionPath(profile.id) });
      break;
    case "Accepted":
      actions.push({ id: "remove-friend", label: "Удалить из друзей", method: "DELETE", path: friendPath(profile.id) });
      break;
  }

  return actions;
}

function followPath(userId: string) {
  return `/users/${encodeURIComponent(userId)}/follow`;
}

function friendRequestPath(userId: string) {
  return `/users/${encodeURIComponent(userId)}/friend-requests`;
}

function friendRequestDecisionPath(userId: string) {
  return `/friend-requests/${encodeURIComponent(userId)}`;
}

function friendPath(userId: string) {
  return `/users/${encodeURIComponent(userId)}/friend`;
}
