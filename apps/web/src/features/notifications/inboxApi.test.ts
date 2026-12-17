import { describe, expect, it } from "vitest";
import { mergeInboxReadState, notificationEventPath, parseInboxNotifications, type InboxNotification } from "./inboxApi";

const notification: InboxNotification = {
  id: "11111111-1111-4111-8111-111111111111",
  targetId: "22222222-2222-4222-8222-222222222222",
  kind: "approved",
  title: null,
  createdAt: "2026-12-16T12:00:00Z",
  readAt: null,
};

describe("уведомления", () => {
  it("ссылается на событие по его ID и пропускает старые решения без ID", () => {
    expect(notificationEventPath({ ...notification, kind: "review" })).toBe(`/events/${notification.targetId}`);
    expect(notificationEventPath({ ...notification, eventId: "33333333-3333-4333-8333-333333333333" }))
      .toBe("/events/33333333-3333-4333-8333-333333333333");
    expect(notificationEventPath({ ...notification, eventId: "../other" })).toBeNull();
    expect(notificationEventPath(notification)).toBeNull();
    expect(notificationEventPath({ ...notification, kind: "rejected" })).toBeNull();
    expect(notificationEventPath({ ...notification, kind: "review", targetId: "../other" })).toBeNull();
  });

  it("не отменяет прочтение устаревшим ответом обновления", () => {
    const readAt = "2026-12-16T13:00:00Z";
    expect(mergeInboxReadState([{ ...notification, readAt }], [notification, { ...notification, id: "other" }]))
      .toEqual([{ ...notification, readAt }, { ...notification, id: "other" }]);
  });
  it("сохраняет статус прочтения и отклоняет неизвестные записи", () => {
    expect(parseInboxNotifications([notification, { ...notification, kind: "unknown" }, null])).toEqual([notification]);
    expect(() => parseInboxNotifications({})).toThrow();
  });
  it("объединяет дубли по идентификатору и сохраняет прочтение", () => {
    const readAt = "2026-12-16T13:00:00Z";
    expect(parseInboxNotifications([notification, { ...notification, readAt }, { ...notification, readAt: "invalid" }]))
      .toEqual([{ ...notification, readAt }]);
    expect(parseInboxNotifications([{ ...notification, readAt: "invalid" }])).toEqual([]);
  });
});
