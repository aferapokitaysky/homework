import { fetchWithCsrf } from "../../lib/api";

const apiBase = process.env.NEXT_PUBLIC_API_BASE_URL?.replace(/\/+$/, "") || "/api/v1";

export type Decision = "Resolved" | "Dismissed";
export type Report = {
  id: string;
  reporterId: string;
  targetType: "Event" | "Profile";
  targetId: string;
  reason: string;
  status: "Open" | Decision;
  moderatorId: string | null;
  resolution: string | null;
  createdAt: string;
  resolvedAt: string | null;
};

export type ReportPage = { items: Report[]; page: number; pageSize: number; total: number };
export type ModerationDecisionAudit = {
  id: string;
  reportId: string;
  actorId: string;
  oldStatus: Report["status"];
  newStatus: Decision;
  createdAt: string;
};
export type ModerationHistoryPage = {
  items: ModerationDecisionAudit[];
  page: number;
  pageSize: number;
  total: number;
};

export class ReportError extends Error {
  constructor(message: string, readonly status?: number) {
    super(message);
  }
}

export function reportError(reason: unknown, fallback: string) {
  return reason instanceof ReportError ? reason.message : fallback;
}

const errors: Record<number, string> = {
  400: "Проверьте данные и повторите попытку.",
  401: "Сессия истекла. Войдите снова.",
  403: "У вас нет доступа к этому действию.",
  409: "Жалобу уже рассмотрели. Обновите список, чтобы увидеть решение.",
  429: "Слишком много запросов. Попробуйте позже.",
};

async function read(response: Response, missing: string): Promise<unknown> {
  if (!response.ok) {
    const message = response.status === 404 ? missing : errors[response.status];
    throw new ReportError(message ?? "Сервис жалоб временно недоступен.", response.status);
  }
  return response.json();
}

function isReport(value: unknown): value is Report {
  if (!value || typeof value !== "object") return false;
  const report = value as Record<string, unknown>;
  return typeof report.id === "string" && Boolean(report.id)
    && typeof report.targetId === "string" && typeof report.reporterId === "string"
    && (report.targetType === "Event" || report.targetType === "Profile")
    && typeof report.reason === "string"
    && (report.status === "Open" || report.status === "Resolved" || report.status === "Dismissed")
    && (report.resolution === null || typeof report.resolution === "string")
    && (report.moderatorId === null || typeof report.moderatorId === "string")
    && typeof report.createdAt === "string" && Number.isFinite(Date.parse(report.createdAt))
    && (report.resolvedAt === null || (typeof report.resolvedAt === "string" && Number.isFinite(Date.parse(report.resolvedAt))));
}

export async function listReports(page: number, signal: AbortSignal): Promise<ReportPage> {
  const response = await fetch(`${apiBase}/admin/reports?page=${page}&pageSize=20`, {
    signal, cache: "no-store", credentials: "include", headers: { Accept: "application/json" },
  });
  const body = await read(response, "Список жалоб недоступен.");
  if (body && typeof body === "object"
    && "items" in body && Array.isArray(body.items) && body.items.every(isReport)
    && "page" in body && body.page === page
    && "pageSize" in body && body.pageSize === 20
    && "total" in body && typeof body.total === "number" && Number.isSafeInteger(body.total) && body.total >= 0) {
    return { items: body.items, page, pageSize: body.pageSize, total: body.total };
  }
  throw new ReportError("Не удалось прочитать список жалоб.");
}

function isModerationDecisionAudit(value: unknown): value is ModerationDecisionAudit {
  if (!value || typeof value !== "object") return false;
  const item = value as Record<string, unknown>;
  return typeof item.id === "string" && typeof item.reportId === "string"
    && typeof item.actorId === "string"
    && (item.oldStatus === "Open" || item.oldStatus === "Resolved" || item.oldStatus === "Dismissed")
    && (item.newStatus === "Resolved" || item.newStatus === "Dismissed")
    && typeof item.createdAt === "string" && Number.isFinite(Date.parse(item.createdAt));
}

export async function listModerationHistory(
  reportId: string,
  page: number,
  signal: AbortSignal,
): Promise<ModerationHistoryPage> {
  const pageSize = 10;
  const response = await fetch(
    `${apiBase}/admin/reports/${encodeURIComponent(reportId)}/history?page=${page}&pageSize=${pageSize}`,
    { signal, cache: "no-store", credentials: "include", headers: { Accept: "application/json" } },
  );
  const body = await read(response, "Жалоба не найдена.");
  if (body && typeof body === "object"
    && "items" in body && Array.isArray(body.items) && body.items.every(isModerationDecisionAudit)
    && body.items.every(item => item.reportId === reportId)
    && "page" in body && body.page === page
    && "pageSize" in body && body.pageSize === pageSize
    && "total" in body && typeof body.total === "number" && Number.isSafeInteger(body.total) && body.total >= 0) {
    return { items: body.items, page, pageSize, total: body.total };
  }
  throw new ReportError("Не удалось прочитать историю решений.");
}

async function mutate(path: string, method: "POST" | "PATCH", payload: object) {
  const response = await fetchWithCsrf(apiBase, `${apiBase}/${path}`, {
    method,
    headers: { Accept: "application/json", "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
  const report = await read(response, method === "POST" ? "Событие не найдено." : "Жалоба не найдена.");
  if (!isReport(report)) throw new ReportError("Не удалось подтвердить результат. Обновите страницу.");
  return report;
}

export function reportReasonError(reason: string): string {
  const length = reason.trim().length;
  return length < 5 || length > 1000 ? "Опишите причину в 5–1000 символах." : "";
}

export async function reportEvent(eventId: string, reason: string) {
  const text = reason.trim();
  const error = reportReasonError(text);
  if (error) throw new ReportError(error);
  return mutate("reports", "POST", { targetType: "Event", targetId: eventId, reason: text });
}

export async function moderateReport(id: string, status: Decision, resolution: string) {
  const text = resolution.trim();
  if (text.length < 3 || text.length > 1000) throw new ReportError("Укажите обоснование в 3–1000 символах.");
  const updated = await mutate(`admin/reports/${encodeURIComponent(id)}`, "PATCH", { status, resolution: text });
  if (updated.id !== id || updated.status !== status) throw new ReportError("Обновите список, чтобы проверить решение.");
  return updated;
}
