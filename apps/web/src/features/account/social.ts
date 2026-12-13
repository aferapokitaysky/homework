export type SocialUser = { id: string; displayName: string; connectedAt: string };
export type SocialPage = { items: SocialUser[]; page: number; pageSize: number; total: number };
export type SocialList = "followers" | "following" | "friends";
export type FriendRequestDirection = "incoming" | "outgoing";
export type SocialSection = SocialList | FriendRequestDirection;
export type SocialPages = Record<SocialSection, SocialPage>;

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
  const items = Array.isArray(page.items) ? page.items.flatMap((item): SocialUser[] => {
    if (!item || typeof item !== "object") return [];
    const user = item as Record<string, unknown>;
    if (typeof user.id !== "string" || typeof user.displayName !== "string" || typeof user.connectedAt !== "string") return [];
    return [{ id: user.id, displayName: user.displayName, connectedAt: user.connectedAt }];
  }) : [];
  return {
    items,
    page: typeof page.page === "number" && page.page >= 1 ? page.page : 1,
    pageSize: typeof page.pageSize === "number" && page.pageSize >= 1 ? page.pageSize : 50,
    total: typeof page.total === "number" && page.total >= 0 ? page.total : items.length,
  };
}
