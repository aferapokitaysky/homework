import { afterEach, describe, expect, it, vi } from "vitest";
import {
  apiBase, chatError, getHistoryUrl, getHubUrl, isGuid, loadHistory, mergeChatMessages,
  parseChatMessage, realtimeToken, utf8Length,
} from "./chat";
import { connectChat } from "./chatConnection";

const hub = vi.hoisted(() => ({
  start: vi.fn(), invoke: vi.fn(), send: vi.fn(), stop: vi.fn(), off: vi.fn(),
  on: vi.fn(), onreconnecting: vi.fn(), onreconnected: vi.fn(), onclose: vi.fn(),
  withUrl: vi.fn().mockReturnThis(), withAutomaticReconnect: vi.fn().mockReturnThis(),
  configureLogging: vi.fn().mockReturnThis(), state: "Connected",
}));

vi.mock("@microsoft/signalr", () => ({
  HubConnectionBuilder: class {
    withUrl = hub.withUrl;
    withAutomaticReconnect = hub.withAutomaticReconnect;
    configureLogging = hub.configureLogging;
    build() { return hub; }
  },
  LogLevel: { None: 6 },
  HubConnectionState: { Connected: "Connected" },
}));

const eventId = "5a8f15aa-5d49-4cbd-b23b-d87c95a8ea3d";
const first = {
  id: "11111111-1111-4111-8111-111111111111",
  eventId,
  senderId: "user-1",
  clientMessageId: "11111111-1111-4111-8111-111111111112",
  content: "Привет",
  createdAt: "2026-12-13T10:00:00Z",
};
const signal = new AbortController().signal;
const csrf = () => Response.json({ token: "csrf" });
const grant = (accessToken: string) => Response.json({ accessToken, expiresAt: new Date(Date.now() + 60_000) });
const factory = (): Promise<string> => hub.withUrl.mock.calls[0][1].accessTokenFactory();

it("передаёт дату и идентификатор для продолжения истории", () => {
  const url = new URL(getHistoryUrl("https://example.com/api/v1", eventId, first.createdAt, first.id));
  expect(url.searchParams.get("before")).toBe(first.createdAt);
  expect(url.searchParams.get("beforeId")).toBe(first.id);
  expect(url.searchParams.get("take")).toBe("100");
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  vi.clearAllMocks();
});

describe("Контракт чата", () => {
  it("сохраняет сообщения разных участников с одинаковым clientMessageId", () => {
    const other = { ...first, id: crypto.randomUUID(), senderId: "user-2" };
    expect(mergeChatMessages([first], [first, other])).toEqual([first, other]);
    expect(() => parseChatMessage({ ...first, createdAt: "invalid" })).toThrow();
    expect(isGuid("demo")).toBe(false);
    expect(utf8Length("я🙂")).toBe(6);
  });

  it("использует единый адрес для транспорта и истории", () => {
    vi.stubEnv("NEXT_PUBLIC_REALTIME_BASE_URL", "");
    expect(getHubUrl("/api/v1")).toBe("/hubs/events");
    expect(getHubUrl("https://example.org/api/v1")).toBe("https://example.org/hubs/events");
    vi.stubEnv("NEXT_PUBLIC_REALTIME_BASE_URL", "https://chat.example.org/");
    expect(getHistoryUrl("/api/v1", eventId)).toBe(`https://chat.example.org/hubs/events/${eventId}/messages?take=100`);
  });

  it("отправляет CSRF и cookie при получении токена, а в историю только bearer", async () => {
    const request = vi.fn<typeof fetch>().mockResolvedValueOnce(csrf()).mockResolvedValueOnce(grant("jwt"))
      .mockResolvedValueOnce(Response.json([first, { ...first, eventId: crypto.randomUUID() }]));
    vi.stubGlobal("fetch", request);
    const token = await realtimeToken(signal);
    expect(request.mock.calls[0][0]).toBe(`${apiBase}/auth/csrf`);
    const [url, options] = request.mock.calls[1];
    expect(url).toBe(`${apiBase}/auth/realtime-token`);
    expect(options).toMatchObject({ method: "POST", credentials: "include", cache: "no-store" });
    expect(new Headers(options?.headers).get("X-CSRF-TOKEN")).toBe("csrf");
    expect(await loadHistory(eventId, token.accessToken, signal)).toEqual([first]);
    expect(request.mock.calls[2][1]).toMatchObject({ credentials: "omit", headers: { Authorization: "Bearer jwt" } });
  });

  it("отклоняет просроченный токен и различает ошибки доступа", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValueOnce(csrf())
      .mockResolvedValueOnce(Response.json({ accessToken: "expired", expiresAt: first.createdAt.replace("2026", "2000") }))
      .mockResolvedValueOnce(new Response(null, { status: 403 })));
    await expect(realtimeToken(signal)).rejects.toThrow("токен");
    await expect(loadHistory(eventId, "jwt", signal)).rejects.toThrow("участникам");
    expect(chatError(new Error("Unable to verify event membership."), "")).toContain("проверить");
    expect(chatError(new Error("Message limit reached."), "")).toContain("минуту");
  });
});

function openRoom() {
  hub.start.mockImplementation(async () => { await factory(); });
  hub.invoke.mockResolvedValue(undefined);
  hub.stop.mockResolvedValue(undefined);
  hub.send.mockResolvedValue(undefined);
  const listener = { state: vi.fn(), receive: vi.fn() };
  const session = connectChat(eventId, listener);
  return { session, listener };
}

describe("Соединение SignalR", () => {
  it("после обрыва получает новый токен, вступает заново и догружает историю", async () => {
    const request = vi.fn<typeof fetch>()
      .mockResolvedValueOnce(csrf()).mockResolvedValueOnce(grant("one")).mockResolvedValueOnce(Response.json([]))
      .mockResolvedValueOnce(csrf()).mockResolvedValueOnce(grant("two")).mockResolvedValueOnce(Response.json([first]));
    vi.stubGlobal("fetch", request);
    const { session, listener } = openRoom();
    await vi.waitFor(() => expect(listener.state).toHaveBeenCalledWith({ status: "connected" }));
    expect(hub.on.mock.calls[0][0]).toBe("NewMessage");
    hub.on.mock.calls[0][1]({ ...first, eventId: crypto.randomUUID() });
    expect(listener.receive).toHaveBeenCalledTimes(1);
    hub.onreconnecting.mock.calls[0][0]();
    expect(listener.state).toHaveBeenLastCalledWith({ status: "reconnecting" });
    expect(await factory()).toBe("two");
    await hub.onreconnected.mock.calls[0][0]();
    expect(hub.invoke.mock.calls).toEqual([["JoinEvent", eventId], ["JoinEvent", eventId]]);
    expect(request.mock.calls[5][1]?.headers).toMatchObject({ Authorization: "Bearer two" });
    expect(listener.receive).toHaveBeenLastCalledWith([first]);
    session.stop();
    expect(hub.send).toHaveBeenCalledWith("LeaveEvent", eventId);
    expect(hub.stop).toHaveBeenCalledOnce();
    expect(hub.off).toHaveBeenCalledWith("NewMessage");
  });

  it("блокирует превышение 4 КиБ, повторяет отправку с исходным UUID и закрывает доступ при отзыве", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValueOnce(csrf()).mockResolvedValueOnce(grant("jwt"))
      .mockResolvedValueOnce(Response.json([])));
    const { session, listener } = openRoom();
    await vi.waitFor(() => expect(listener.state).toHaveBeenCalledWith({ status: "connected" }));
    await expect(session.send("я".repeat(2049))).rejects.toThrow("4096");
    hub.invoke.mockRejectedValueOnce(new Error("offline"));
    await expect(session.send(first.content)).rejects.toThrow("offline");
    const sent = hub.invoke.mock.calls[1];
    expect(sent.slice(0, 3)).toEqual(["SendMessage", eventId, first.content]);
    expect(isGuid(sent[3])).toBe(true);
    hub.invoke.mockResolvedValueOnce({ ...first, clientMessageId: sent[3] });
    await session.send(first.content);
    expect(hub.invoke.mock.calls[2]).toEqual(sent);
    hub.invoke.mockRejectedValueOnce(new Error("You do not have access to this event chat."));
    await expect(session.send("Другое")).rejects.toThrow();
    expect(listener.state).toHaveBeenLastCalledWith({ status: "restricted", message: expect.stringContaining("участникам") });
    expect(hub.stop).toHaveBeenCalledOnce();
  });
});
