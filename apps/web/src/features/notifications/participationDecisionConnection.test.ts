import { afterEach, describe, expect, it, vi } from "vitest";
import { connectParticipationDecisionNotifications } from "./participationDecisionConnection";

const hub = vi.hoisted(() => ({
  start: vi.fn(), stop: vi.fn(), off: vi.fn(), on: vi.fn(), onreconnecting: vi.fn(), onreconnected: vi.fn(), onclose: vi.fn(),
  withUrl: vi.fn().mockReturnThis(), withAutomaticReconnect: vi.fn().mockReturnThis(),
  configureLogging: vi.fn().mockReturnThis(),
}));

vi.mock("@microsoft/signalr", () => ({
  HubConnectionBuilder: class {
    withUrl = hub.withUrl;
    withAutomaticReconnect = hub.withAutomaticReconnect;
    configureLogging = hub.configureLogging;
    build() { return hub; }
  },
  LogLevel: { None: 6 },
}));

const notification = {
  notificationId: "11111111-1111-4111-8111-111111111111",
  requestId: "22222222-2222-4222-8222-222222222222",
  decision: "Approved",
  occurredAt: "2026-12-14T10:00:00Z",
};

afterEach(() => {
  vi.unstubAllGlobals();
  vi.clearAllMocks();
});

describe("SignalR-уведомления об участии", () => {
  it("валидирует событие, игнорирует at-least-once дубль и обновляет токен при reconnect", async () => {
    const request = vi.fn<typeof fetch>()
      .mockResolvedValueOnce(Response.json({ token: "csrf" }))
      .mockResolvedValueOnce(Response.json({ accessToken: "one", expiresAt: new Date(Date.now() + 60_000) }))
      .mockResolvedValueOnce(Response.json({ token: "csrf" }))
      .mockResolvedValueOnce(Response.json({ accessToken: "two", expiresAt: new Date(Date.now() + 60_000) }));
    vi.stubGlobal("fetch", request);
    hub.start.mockImplementation(async () => { await hub.withUrl.mock.calls[0][1].accessTokenFactory(); });
    hub.stop.mockResolvedValue(undefined);
    const onDecision = vi.fn();
    const onUnavailable = vi.fn();
    const subscription = connectParticipationDecisionNotifications(onDecision, onUnavailable);
    await vi.waitFor(() => expect(request).toHaveBeenCalledTimes(2));

    const receive = hub.on.mock.calls[0][1];
    receive(notification);
    receive(notification);
    receive({ ...notification, decision: "Pending" });
    expect(onDecision).toHaveBeenCalledOnce();

    hub.onreconnecting.mock.calls[0][0]();
    expect(await hub.withUrl.mock.calls[0][1].accessTokenFactory()).toBe("two");
    expect(request).toHaveBeenCalledTimes(4);

    subscription.stop();
    receive(notification);
    expect(onDecision).toHaveBeenCalledOnce();
    expect(hub.off).toHaveBeenCalledWith("ParticipationRequestDecision", receive);
    expect(hub.stop).toHaveBeenCalledOnce();
    expect(onUnavailable).not.toHaveBeenCalled();
  });

  it("сообщает о недоступности после окончательного закрытия, но не после cleanup", async () => {
    hub.start.mockResolvedValue(undefined);
    hub.stop.mockResolvedValue(undefined);
    const onUnavailable = vi.fn();
    const subscription = connectParticipationDecisionNotifications(vi.fn(), onUnavailable);
    await hub.start.mock.results[0].value;
    hub.onclose.mock.calls[0][0]();
    expect(onUnavailable).toHaveBeenCalledOnce();
    subscription.stop();
    hub.onclose.mock.calls[0][0]();
    expect(onUnavailable).toHaveBeenCalledOnce();
  });

  it("повторяет подключение после сбоя и отменяет повтор при выходе", async () => {
    vi.useFakeTimers();
    try {
      hub.start.mockRejectedValueOnce(new Error("offline")).mockResolvedValueOnce(undefined);
      hub.stop.mockResolvedValue(undefined);
      const unavailable = vi.fn();
      const available = vi.fn();
      const session = connectParticipationDecisionNotifications(vi.fn(), unavailable, undefined, available);
      await Promise.resolve();
      expect(unavailable).toHaveBeenCalledOnce();
      await vi.advanceTimersByTimeAsync(1000);
      expect(available).toHaveBeenCalledOnce();
      session.stop();
      await vi.advanceTimersByTimeAsync(30_000);
      expect(hub.start).toHaveBeenCalledTimes(2);
    } finally {
      vi.useRealTimers();
    }
  });

  it("получает адресный запрос отзыва по той же connection и игнорирует дубликаты", async () => {
    hub.start.mockResolvedValue(undefined);
    hub.stop.mockResolvedValue(undefined);
    const onReviewRequested = vi.fn();
    const subscription = connectParticipationDecisionNotifications(vi.fn(), vi.fn(), onReviewRequested);
    const registration = hub.on.mock.calls.find(([name]) => name === "ReviewRequested");
    expect(registration).toBeDefined();
    const receive = registration![1];
    const event = {
      notificationId: "11111111-1111-4111-8111-111111111111",
      eventId: "22222222-2222-4222-8222-222222222222",
      title: "Вечер настольных игр",
      endsAt: "2026-12-14T20:00:00Z",
    };

    receive(event);
    receive(event);
    receive({ ...event, organizerEmail: "private@example.com" });

    expect(onReviewRequested).toHaveBeenCalledOnce();
    expect(onReviewRequested).toHaveBeenCalledWith(event);
    expect(hub.withUrl).toHaveBeenCalledOnce();
    subscription.stop();
    expect(hub.off).toHaveBeenCalledWith("ReviewRequested", receive);
  });
});
