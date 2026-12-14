export type EventInvitationStatus = "Pending" | "Accepted" | "Declined";

export type InvitableFriend = {
  id: string;
  displayName: string;
};

export type EventInvitation = {
  id: string;
  eventId: string;
  eventTitle: string;
  startsAt: string;
  visibility: "Public" | "Private";
  inviterDisplayName: string;
  status: EventInvitationStatus;
  createdAt: string;
};

export function canRespondToInvitation(invitation: EventInvitation): boolean {
  return invitation.status === "Pending";
}

export function parseInvitableFriends(value: unknown): InvitableFriend[] {
  const rows = readItems(value);
  return rows.flatMap((row): InvitableFriend[] => {
    if (!isRecord(row)) return [];
    const id = readString(row, "id", "Id");
    const displayName = readString(row, "displayName", "DisplayName");
    return id && displayName ? [{ id, displayName }] : [];
  });
}

export function parseEventInvitations(value: unknown): EventInvitation[] {
  return readItems(value).flatMap((row): EventInvitation[] => {
    if (!isRecord(row)) return [];
    const id = readString(row, "id", "Id");
    const eventId = readString(row, "eventId", "EventId");
    const eventTitle = readString(row, "eventTitle", "EventTitle");
    const startsAt = readString(row, "startsAt", "StartsAt");
    const inviterDisplayName = readString(row, "inviterDisplayName", "InviterDisplayName");
    const createdAt = readString(row, "createdAt", "CreatedAt");
    const status = readStatus(row.status ?? row.Status);
    const visibility = readVisibility(row.visibility ?? row.Visibility);
    if (!id || !eventId || !eventTitle || !inviterDisplayName || !status || !visibility ||
        !Number.isFinite(Date.parse(startsAt)) || !Number.isFinite(Date.parse(createdAt))) return [];
    return [{ id, eventId, eventTitle, startsAt, inviterDisplayName, createdAt, status, visibility }];
  });
}

function readItems(value: unknown): unknown[] {
  if (!isRecord(value)) return [];
  const items = value.items ?? value.Items;
  return Array.isArray(items) ? items : [];
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value && typeof value === "object" && !Array.isArray(value));
}

function readString(record: Record<string, unknown>, ...keys: string[]): string {
  for (const key of keys) {
    if (typeof record[key] === "string") return record[key] as string;
  }
  return "";
}

function readStatus(value: unknown): EventInvitationStatus | null {
  if (typeof value !== "string") return null;
  const normalized = value.toLowerCase();
  if (normalized === "pending") return "Pending";
  if (normalized === "accepted") return "Accepted";
  if (normalized === "declined") return "Declined";
  return null;
}

function readVisibility(value: unknown): EventInvitation["visibility"] | null {
  if (typeof value !== "string") return null;
  const normalized = value.toLowerCase();
  if (normalized === "public") return "Public";
  if (normalized === "private") return "Private";
  return null;
}
