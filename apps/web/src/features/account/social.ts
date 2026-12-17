export type SocialUser = { id: string; displayName: string; connectedAt: string };
export type SocialPage = { items: SocialUser[]; page: number; pageSize: number; total: number };
export type SocialList = "followers" | "following" | "friends";
export type FriendRequestDirection = "incoming" | "outgoing";
export type SocialSection = SocialList | FriendRequestDirection;
export type SocialPages = Record<SocialSection, SocialPage>;
export type SocialAction = {
  id: "follow" | "unfollow" | "request-friendship" | "cancel-request" | "accept-request" | "reject-request" | "remove-friend";
  label: string;
  accessibleLabel: string;
  style: "primary" | "secondary";
  method: "PUT" | "POST" | "PATCH" | "DELETE";
  path: string;
  body?: { decision: "Accept" | "Reject" };
};
export type RelationshipState = {
  following: boolean;
  friend: boolean;
  incomingRequest: boolean;
  outgoingRequest: boolean;
};

export function relationshipListsComplete(pages: SocialPages, failed: SocialSection[]): boolean {
  return failed.length === 0 && (["following", "friends", "incoming", "outgoing"] as const)
    .every(section => pages[section].items.length >= pages[section].total);
}

export function socialEmptyState(section: SocialSection): string {
  switch (section) {
    case "followers": return "Когда кто-то подпишется на вас, его профиль появится здесь.";
    case "following": return "Здесь будут люди, на которых вы подписались.";
    case "friends": return "Друзья появятся здесь после того, как вы примете заявку.";
    case "incoming": return "Входящих заявок пока нет.";
    case "outgoing": return "Вы пока не отправляли заявки в друзья.";
  }
}

export function relationshipState(userId: string, pages: SocialPages): RelationshipState {
  return {
    following: pages.following.items.some(person => person.id === userId),
    friend: pages.friends.items.some(person => person.id === userId),
    incomingRequest: pages.incoming.items.some(person => person.id === userId),
    outgoingRequest: pages.outgoing.items.some(person => person.id === userId),
  };
}

export function relationshipActions(section: SocialSection, userId: string, displayName: string, state: RelationshipState): SocialAction[] {
  const action = (
    id: SocialAction["id"], label: string, accessibleLabel: string, style: SocialAction["style"],
    method: SocialAction["method"], path: string, body?: SocialAction["body"],
  ): SocialAction => ({ id, label, accessibleLabel, style, method, path, ...(body ? { body } : {}) });

  if (section === "incoming") return [
    action("accept-request", "Принять", `Принять заявку от ${displayName}`, "primary", "PATCH", friendRequestDecisionPath(userId), { decision: "Accept" }),
    action("reject-request", "Отклонить", `Отклонить заявку от ${displayName}`, "secondary", "PATCH", friendRequestDecisionPath(userId), { decision: "Reject" }),
  ];
  if (section === "outgoing") return [
    action("cancel-request", "Отменить заявку", `Отменить заявку для ${displayName}`, "secondary", "DELETE", friendRequestDecisionPath(userId)),
  ];
  if (section === "friends") return [
    action("remove-friend", "Удалить из друзей", `Удалить ${displayName} из друзей`, "secondary", "DELETE", friendPath(userId)),
  ];

  const actions: SocialAction[] = [];
  if (section === "followers" && !state.following) {
    actions.push(action("follow", "Подписаться", `Подписаться на ${displayName}`, "primary", "PUT", followPath(userId)));
  }
  if (section === "following") {
    actions.push(action("unfollow", "Отписаться", `Отписаться от ${displayName}`, "secondary", "DELETE", followPath(userId)));
  }
  if (!state.friend && !state.outgoingRequest && !state.incomingRequest) {
    actions.push(action("request-friendship", "Добавить в друзья", `Добавить ${displayName} в друзья`, "secondary", "POST", friendRequestPath(userId)));
  }
  return actions;
}

export function relationshipStatus(state: RelationshipState): string | null {
  if (state.friend) return "Вы друзья";
  if (state.outgoingRequest) return "Заявка отправлена";
  if (state.incomingRequest) return "Есть входящая заявка";
  return null;
}

export function mergeSocialPageResults(
  current: SocialPages,
  results: ReadonlyArray<readonly [SocialSection, PromiseSettledResult<SocialPage>]>,
): { pages: SocialPages; failed: SocialSection[] } {
  const pages = { ...current };
  const failed: SocialSection[] = [];
  for (const [section, result] of results) {
    if (result.status === "fulfilled") pages[section] = result.value;
    else failed.push(section);
  }
  return { pages, failed };
}

export function appendSocialPage(current: SocialPage, next: SocialPage): SocialPage | null {
  if (next.page !== current.page + 1) return null;

  const seen = new Set(current.items.map(person => person.id));
  const newItems = next.items.filter(person => {
    if (seen.has(person.id)) return false;
    seen.add(person.id);
    return true;
  });

  return { ...next, items: [...current.items, ...newItems] };
}

export function socialListPath(userId: string, list: SocialList, page = 1) {
  return `/users/${encodeURIComponent(userId)}/${list}?page=${page}&pageSize=50`;
}

export function friendRequestsPath(direction: FriendRequestDirection, page = 1) {
  return `/friend-requests?direction=${direction}&page=${page}&pageSize=50`;
}

export function followPath(userId: string) {
  return `/users/${encodeURIComponent(userId)}/follow`;
}

export function friendRequestPath(userId: string) {
  return `/users/${encodeURIComponent(userId)}/friend-requests`;
}

export function friendRequestDecisionPath(userId: string) {
  return `/friend-requests/${encodeURIComponent(userId)}`;
}

export function friendPath(userId: string) {
  return `/users/${encodeURIComponent(userId)}/friend`;
}

export function parseSocialPage(value: unknown): SocialPage {
  if (!value || typeof value !== "object") return { items: [], page: 1, pageSize: 50, total: 0 };
  const page = value as Record<string, unknown>;
  const validPagination = Number.isSafeInteger(page.page)
    && Number(page.page) >= 1
    && Number.isSafeInteger(page.pageSize)
    && Number(page.pageSize) >= 1
    && Number.isSafeInteger(page.total)
    && Number(page.total) >= 0;
  if (!Array.isArray(page.items) || !validPagination) {
    return { items: [], page: 1, pageSize: 50, total: 0 };
  }

  const items = page.items.flatMap((item): SocialUser[] => {
    if (!item || typeof item !== "object") return [];
    const user = item as Record<string, unknown>;
    if (typeof user.id !== "string" || typeof user.displayName !== "string" || typeof user.connectedAt !== "string") return [];
    return [{ id: user.id, displayName: user.displayName, connectedAt: user.connectedAt }];
  });
  const seen = new Set<string>();
  const uniqueItems = items.filter(item => {
    if (seen.has(item.id)) return false;
    seen.add(item.id);
    return true;
  });

  return {
    items: uniqueItems,
    page: Number(page.page),
    pageSize: Number(page.pageSize),
    total: Number(page.total),
  };
}
