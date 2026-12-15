export function publicProfileHref(userId: string) {
  return `/users/${encodeURIComponent(userId)}`;
}
