import { fetchWithCsrf } from "./api";

export type ChatMessage = {
  id: string;
  eventId: string;
  senderId: string;
  clientMessageId: string;
  content: string;
  createdAt: string;
};

export const maxMessageBytes = 4096;
export const apiBase = process.env.NEXT_PUBLIC_API_BASE_URL?.replace(/\/+$/, "") || "/api/v1";

export function isGuid(value: string) {
  return /^[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}$/i.test(value)
    && value !== "00000000-0000-0000-0000-000000000000";
}

export function utf8Length(value: string) {
  return new TextEncoder().encode(value).length;
}

export function getHubUrl(base: string) {
  const origin = process.env.NEXT_PUBLIC_REALTIME_BASE_URL?.trim().replace(/\/+$/, "")
    || (base.startsWith("/") ? "" : new URL(base).origin);
  return `${origin}/hubs/events`;
}

export function getHistoryUrl(base: string, eventId: string, before?: string, beforeId?: string) {
  const url = `${getHubUrl(base)}/${encodeURIComponent(eventId)}/messages?take=100`;
  if (!before) return url;
  return `${url}&before=${encodeURIComponent(before)}${beforeId ? `&beforeId=${encodeURIComponent(beforeId)}` : ""}`;
}

export function parseChatMessage(value: unknown): ChatMessage {
  if (value && typeof value === "object"
    && "id" in value && typeof value.id === "string" && isGuid(value.id)
    && "eventId" in value && typeof value.eventId === "string" && isGuid(value.eventId)
    && "clientMessageId" in value && typeof value.clientMessageId === "string" && isGuid(value.clientMessageId)
    && "senderId" in value && typeof value.senderId === "string" && value.senderId.trim()
    && "content" in value && typeof value.content === "string" && value.content.trim()
    && "createdAt" in value && typeof value.createdAt === "string" && Number.isFinite(Date.parse(value.createdAt))) {
    const { id, eventId, clientMessageId, senderId, content, createdAt } = value;
    return { id, eventId, clientMessageId, senderId, content, createdAt };
  }
  throw new ChatError("Не удалось прочитать сообщение. Обновите чат.");
}

export function mergeChatMessages(current: ChatMessage[], incoming: ChatMessage[]) {
  const messages = new Map(current.map(message => [message.id, message]));
  for (const message of incoming) messages.set(message.id, message);
  return Array.from(messages.values()).sort((a, b) => Date.parse(a.createdAt) - Date.parse(b.createdAt));
}

export class ChatError extends Error {}
export class ChatAccessError extends ChatError {}

export function chatError(reason: unknown, fallback: string) {
  if (reason instanceof ChatError) return reason.message;
  const message = reason instanceof Error ? reason.message : "";
  if (/\b401\b|Core bearer token is required/.test(message)) return "Сессия истекла. Войдите снова.";
  if (/\b403\b|do not have access to this event chat/.test(message)) return "Чат доступен организатору и подтверждённым участникам.";
  if (message.includes("Unable to verify event membership")) return "Не удалось проверить участие в событии. Попробуйте позже.";
  if (message.includes("Message limit reached")) return "Слишком много сообщений. Подождите минуту.";
  return fallback;
}

function checkResponse(response: Response, fallback: string) {
  if (response.status === 403) throw new ChatAccessError("Чат доступен организатору и подтверждённым участникам.");
  if (!response.ok) throw new ChatError(chatError(new Error(String(response.status)), fallback));
}

export async function realtimeToken(signal: AbortSignal) {
  const response = await fetchWithCsrf(apiBase, `${apiBase}/auth/realtime-token`, {
    method: "POST", headers: { Accept: "application/json" }, cache: "no-store", signal,
  });
  checkResponse(response, "Не удалось получить доступ к чату. Повторите попытку.");
  const body: unknown = await response.json();
  if (body && typeof body === "object"
    && "accessToken" in body && typeof body.accessToken === "string" && body.accessToken.trim()
    && "expiresAt" in body && typeof body.expiresAt === "string" && Date.parse(body.expiresAt) > Date.now()) {
    return { accessToken: body.accessToken, expiresAt: Date.parse(body.expiresAt) };
  }
  throw new ChatError("Сервер не выдал действующий токен чата. Повторите попытку.");
}

export async function loadHistory(eventId: string, token: string, signal: AbortSignal, before?: string, beforeId?: string) {
  const response = await fetch(getHistoryUrl(apiBase, eventId, before, beforeId), {
    headers: { Accept: "application/json", Authorization: `Bearer ${token}` },
    cache: "no-store", credentials: "omit", signal,
  });
  checkResponse(response, "Не удалось загрузить историю чата. Повторите попытку.");
  const body: unknown = await response.json();
  if (!Array.isArray(body)) throw new ChatError("Не удалось прочитать историю чата.");
  return body.map(parseChatMessage).filter(message => message.eventId === eventId);
}
