import { isGuid } from "../../lib/chat";
import type { LocalEvent } from "../../lib/events";

export type ParticipationDecision = {
  notificationId: string;
  requestId: string;
  decision: "Approved" | "Rejected";
  occurredAt: string;
};

export const notificationDeduplicationWindow = 500;

export function parseParticipationDecision(value: unknown): ParticipationDecision | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const record = value as Record<string, unknown>;
  const notificationId = record.notificationId ?? record.NotificationId;
  const requestId = record.requestId ?? record.RequestId;
  const decision = record.decision ?? record.Decision;
  const occurredAt = record.occurredAt ?? record.OccurredAt;

  if (typeof notificationId !== "string" || !isGuid(notificationId)
    || typeof requestId !== "string" || !isGuid(requestId)
    || (decision !== "Approved" && decision !== "Rejected")
    || typeof occurredAt !== "string"
    || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:\d{2})$/i.test(occurredAt)
    || !Number.isFinite(Date.parse(occurredAt))) {
    return null;
  }

  return { notificationId, requestId, decision, occurredAt };
}

export function createNotificationDeduplicator() {
  const seen = new Set<string>();

  return (notificationId: string) => {
    const key = notificationId.toLowerCase();
    if (seen.has(key)) return false;
    seen.add(key);
    if (seen.size > notificationDeduplicationWindow) {
      seen.delete(seen.values().next().value!);
    }
    return true;
  };
}

export function applyParticipationDecision(
  events: LocalEvent[],
  eventId: string,
  decision: ParticipationDecision["decision"],
) {
  return events.map((event) => {
    if (event.id !== eventId) return event;
    const alreadyApproved = event.participationStatus?.toLowerCase() === "approved";
    return {
      ...event,
      participationStatus: decision,
      attendees: event.attendees + (decision === "Approved" && !alreadyApproved ? 1 : 0),
    };
  });
}
