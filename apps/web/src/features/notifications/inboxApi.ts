import { apiBase, getHubUrl, isGuid, realtimeToken } from "@/lib/chat";

export type InboxNotification = {
  id: string;
  kind: "approved" | "rejected" | "review";
  targetId: string;
  eventId?: string | null;
  title: string | null;
  createdAt: string;
  readAt: string | null;
};

export function notificationEventPath(item: InboxNotification): string | null {
  const eventId = item.kind === "review" ? item.targetId : item.eventId;
  return eventId && isGuid(eventId) ? `/events/${encodeURIComponent(eventId)}` : null;
}

export function mergeInboxReadState(current: InboxNotification[], incoming: InboxNotification[]): InboxNotification[] {
  const readTimes = new Map(current.filter(item => item.readAt).map(item => [item.id, item.readAt]));
  return incoming.map(item => item.readAt ? item : { ...item, readAt: readTimes.get(item.id) ?? null });
}

export function parseInboxNotifications(value: unknown): InboxNotification[] {
  if (!Array.isArray(value)) throw new Error("Не удалось прочитать уведомления.");
  const valid = value.filter((entry): entry is InboxNotification => {
    if (!entry || typeof entry !== "object") return false;
    return typeof entry.id === "string" && isGuid(entry.id)
      && typeof entry.targetId === "string" && isGuid(entry.targetId)
      && (entry.eventId == null || (typeof entry.eventId === "string" && isGuid(entry.eventId)))
      && ["approved", "rejected", "review"].includes(entry.kind)
      && (entry.title === null || typeof entry.title === "string")
      && typeof entry.createdAt === "string" && Number.isFinite(Date.parse(entry.createdAt))
      && (entry.readAt === null || (typeof entry.readAt === "string" && Number.isFinite(Date.parse(entry.readAt))));
  });
  const unique = new Map<string, InboxNotification>();
  for (const entry of valid) {
    const previous = unique.get(entry.id);
    if (!previous) unique.set(entry.id, entry);
    else if (!previous.readAt && entry.readAt) unique.set(entry.id, { ...previous, readAt: entry.readAt });
  }
  return [...unique.values()];
}

export async function requestInbox(signal: AbortSignal, readId?: string, offset = 0) {
  const token = await realtimeToken(signal);
  const url = `${getHubUrl(apiBase)}/notifications${readId ? `/${encodeURIComponent(readId)}/read` : offset ? `?offset=${offset}` : ""}`;
  const response = await fetch(url, {
    method: readId ? "PUT" : "GET",
    headers: { Authorization: `Bearer ${token.accessToken}`, Accept: "application/json" },
    cache: "no-store", credentials: "omit", signal,
  });
  if (!response.ok) throw new Error("Не удалось обновить уведомления.");
  return readId ? [] : parseInboxNotifications(await response.json());
}

export async function requestUnreadCount(signal: AbortSignal): Promise<number> {
  const token = await realtimeToken(signal);
  const response = await fetch(`${getHubUrl(apiBase)}/notifications/unread-count`, {
    headers: { Authorization: `Bearer ${token.accessToken}`, Accept: "application/json" },
    cache: "no-store", credentials: "omit", signal,
  });
  if (!response.ok) throw new Error("Не удалось проверить число уведомлений.");
  const body: unknown = await response.json();
  if (!body || typeof body !== "object" || !("count" in body) ||
    typeof body.count !== "number" || !Number.isSafeInteger(body.count) || body.count < 0) {
    throw new Error("Не удалось прочитать число уведомлений.");
  }
  return body.count;
}
