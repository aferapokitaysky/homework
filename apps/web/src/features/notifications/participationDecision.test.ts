import { describe, expect, it } from "vitest";
import { applyParticipationDecision, createNotificationDeduplicator, parseParticipationDecision } from "./participationDecision";

const payload = {
  notificationId: "11111111-1111-4111-8111-111111111111",
  requestId: "22222222-2222-4222-8222-222222222222",
  decision: "Approved",
  occurredAt: "2026-12-14T10:00:00Z",
};

describe("уведомление о решении по заявке", () => {
  it("проверяет идентификаторы, статус и время, поддерживая формат SignalR в PascalCase", () => {
    expect(parseParticipationDecision(payload)).toEqual(payload);
    expect(parseParticipationDecision({
      NotificationId: payload.notificationId,
      RequestId: payload.requestId,
      Decision: "Rejected",
      OccurredAt: payload.occurredAt,
    })?.decision).toBe("Rejected");
    expect(parseParticipationDecision({ ...payload, decision: "Pending" })).toBeNull();
    expect(parseParticipationDecision({ ...payload, requestId: "not-a-guid" })).toBeNull();
    expect(parseParticipationDecision({ ...payload, occurredAt: "invalid" })).toBeNull();
    expect(parseParticipationDecision({ ...payload, notificationId: { toString: () => payload.notificationId } })).toBeNull();
  });

  it("не принимает at-least-once дубль, пока ID находится в окне", () => {
    const accept = createNotificationDeduplicator();
    expect(accept(payload.notificationId)).toBe(true);
    expect(accept(payload.notificationId)).toBe(false);
    expect(accept("second")).toBe(true);
    expect(accept("third")).toBe(true);
    expect(accept(payload.notificationId)).toBe(false);
    expect(accept(payload.notificationId.toUpperCase())).toBe(false);
  });

  it("вытесняет самый старый ID после заполнения окна из 500 уведомлений", () => {
    const accept = createNotificationDeduplicator();
    for (let index = 0; index < 500; index += 1) {
      expect(accept(`notification-${index}`)).toBe(true);
    }

    expect(accept("notification-0")).toBe(false);
    expect(accept("notification-overflow")).toBe(true);
    expect(accept("notification-0")).toBe(true);
    expect(accept("notification-overflow")).toBe(false);
  });

  it("обновляет нужное событие и не увеличивает участников повторно", () => {
    const event = { id: "event-1", title: "Встреча", description: "", category: "IT" as const, startsAt: "2026-12-15T10:00:00Z", venue: "Киев", latitude: 50, longitude: 30, attendees: 4, visibility: "public" as const, isSaved: false, participationStatus: "Pending" };
    const approved = applyParticipationDecision([event], event.id, "Approved");
    expect(approved[0]).toMatchObject({ participationStatus: "Approved", attendees: 5 });
    expect(applyParticipationDecision(approved, event.id, "Approved")[0].attendees).toBe(5);
  });
});
