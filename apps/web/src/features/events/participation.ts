export type ParticipationStatus = "Pending" | "Approved" | "Rejected";

export type ParticipationRequest = {
  id: string;
  userId: string;
  displayName: string;
  status: ParticipationStatus;
  createdAt: string;
};

export type ParticipationRequestPage = {
  items: ParticipationRequest[];
  total: number;
};

export function parseParticipationStatus(value: unknown): ParticipationStatus | null {
  if (typeof value !== "string") return null;
  const normalized = value.toLowerCase();
  if (normalized === "pending") return "Pending";
  if (normalized === "approved") return "Approved";
  if (normalized === "rejected") return "Rejected";
  return null;
}

export function hasActiveParticipation(status: unknown): boolean {
  const parsed = parseParticipationStatus(status);
  return parsed === "Pending" || parsed === "Approved";
}

export function canManageEvent(
  organizerId: string | undefined,
  userId: string | undefined,
  roles: string[] = [],
): boolean {
  return Boolean(userId && (
    organizerId === userId || roles.some((role) => role.toLowerCase() === "admin")
  ));
}

export function participationStatusLabel(status: unknown): string | null {
  switch (parseParticipationStatus(status)) {
    case "Pending": return "Заявка на рассмотрении";
    case "Approved": return "Вы участвуете";
    case "Rejected": return "Заявка отклонена";
    default: return null;
  }
}

export function parseParticipationRequestPage(value: unknown): ParticipationRequestPage {
  if (!value || typeof value !== "object" || Array.isArray(value)) return { items: [], total: 0 };
  const record = value as Record<string, unknown>;
  const rawItems = Array.isArray(record.items) ? record.items : Array.isArray(record.Items) ? record.Items : [];
  const items = rawItems.flatMap((item): ParticipationRequest[] => {
    if (!item || typeof item !== "object" || Array.isArray(item)) return [];
    const row = item as Record<string, unknown>;
    const id = readString(row, "id", "Id");
    const userId = readString(row, "userId", "UserId");
    const displayName = readString(row, "displayName", "DisplayName");
    const status = parseParticipationStatus(row.status ?? row.Status);
    const createdAt = readString(row, "createdAt", "CreatedAt");
    if (!id || !userId || !displayName || !status || !Number.isFinite(Date.parse(createdAt))) return [];
    return [{ id, userId, displayName, status, createdAt }];
  });
  const totalValue = record.total ?? record.Total;
  const total = typeof totalValue === "number" && Number.isInteger(totalValue) && totalValue >= 0
    ? totalValue
    : items.length;
  return { items, total };
}

function readString(record: Record<string, unknown>, ...keys: string[]): string {
  for (const key of keys) {
    if (typeof record[key] === "string") return record[key] as string;
  }
  return "";
}
