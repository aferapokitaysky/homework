import { request, type User } from "../../lib/http";
import { parseParticipationStatus } from "./participation";
import type { EventStatus } from "./eventPresentation";

export type ParticipationState = "none" | "pending" | "approved" | "rejected";
export type ParticipationAction = "login" | "request" | "retry" | "pending" | "joined" | "full" | "closed" | "organizer";

export function getParticipationAction(
  eventStatus: EventStatus | null,
  participationState: ParticipationState | null,
  isOrganizer: boolean,
  isAuthenticated: boolean,
  isFull = eventStatus === "full",
): ParticipationAction {
  if (isOrganizer) return "organizer";
  if (eventStatus === "completed") return "closed";
  if (participationState === "approved") return "joined";
  if (participationState === "pending") return "pending";
  if (isFull) return "full";
  if (!isAuthenticated) return "login";
  return participationState === "rejected" ? "retry" : "request";
}

export function parseParticipationState(value: unknown): ParticipationState | null {
  if (value == null) return "none";
  switch (parseParticipationStatus(value)) {
    case "Pending": return "pending";
    case "Approved": return "approved";
    case "Rejected": return "rejected";
    default: return null;
  }
}

export async function loadParticipation(eventId: string, signal: AbortSignal, signedInUserId?: string) {
  const userId = signedInUserId ?? (await request<User>("/me", "GET", undefined, signal)).id;
  const details = await request<{ participationStatus?: unknown; attendeesCount: number; capacity: number }>(
    `/events/${encodeURIComponent(eventId)}`, "GET", undefined, signal,
  );
  const participation = parseParticipationState(details.participationStatus);
  if (!userId || !participation || !Number.isSafeInteger(details.capacity) || details.capacity < 1
    || !Number.isSafeInteger(details.attendeesCount) || details.attendeesCount < 0) {
    throw new Error("Не удалось определить статус участия.");
  }
  return { userId, participation, attendees: details.attendeesCount, capacity: details.capacity };
}
