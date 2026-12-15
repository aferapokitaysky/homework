import { isGuid } from "../../lib/chat";

export type ReviewRequested = {
  notificationId: string;
  eventId: string;
  title: string;
  endsAt: string;
};

export function parseReviewRequested(value: unknown): ReviewRequested | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const record = value as Record<string, unknown>;
  const notificationId = record.notificationId ?? record.NotificationId;
  const eventId = record.eventId ?? record.EventId;
  const title = record.title ?? record.Title;
  const endsAt = record.endsAt ?? record.EndsAt;
  const allowedKeys = new Set(["notificationid", "eventid", "title", "endsat"]);

  if (Object.keys(record).some((key) => !allowedKeys.has(key.toLowerCase()))
    || typeof notificationId !== "string" || !isGuid(notificationId)
    || typeof eventId !== "string" || !isGuid(eventId)
    || typeof title !== "string" || title.trim().length === 0 || title.length > 120
    || typeof endsAt !== "string"
    || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:\d{2})$/i.test(endsAt)
    || !Number.isFinite(Date.parse(endsAt))) {
    return null;
  }

  return { notificationId, eventId, title, endsAt };
}
