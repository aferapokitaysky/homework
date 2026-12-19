// @vitest-environment jsdom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { beforeEach, expect, it, vi } from "vitest";
import { NotificationInbox } from "./NotificationInbox";
import { requestInbox, requestUnreadCount, type InboxNotification } from "./inboxApi";

vi.mock("./inboxApi", async importOriginal => ({
  ...await importOriginal<typeof import("./inboxApi")>(),
  requestInbox: vi.fn(),
  requestUnreadCount: vi.fn(async () => { throw new Error("Нет связи"); }),
}));
const push = vi.hoisted(() => vi.fn());
vi.mock("next/navigation", () => ({ useRouter: () => ({ push }) }));
vi.mock("./pushSettings", () => ({
  supportsPush: () => false,
  hasPushSubscription: async () => false,
  enablePush: vi.fn(),
  disablePush: vi.fn(),
}));
Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
beforeEach(() => {
  vi.mocked(requestInbox).mockReset().mockResolvedValue([]);
  vi.mocked(requestUnreadCount).mockReset().mockRejectedValue(new Error("Нет связи"));
});

it("показывает серверное число непрочитанных за пределами первой страницы", async () => {
  vi.mocked(requestInbox).mockResolvedValue([]);
  vi.mocked(requestUnreadCount).mockResolvedValue(125);
  const container = document.createElement("div");
  const root = createRoot(container);
  try {
    await act(async () => root.render(<NotificationInbox />));
    expect(container.querySelector('[aria-label="Уведомления, непрочитанных: 125"]')).not.toBeNull();
    expect(container.textContent).toContain("99+");
  } finally {
    act(() => root.unmount());
    vi.mocked(requestInbox).mockReset();
    vi.mocked(requestUnreadCount).mockReset().mockRejectedValue(new Error("Нет связи"));
  }
});

it("сохраняет уведомления при ошибке фонового обновления", async () => {
  const item: InboxNotification = { id: "notice", targetId: "event", kind: "approved", title: null,
    createdAt: "2026-12-16T12:00:00Z", readAt: null };
  const request = vi.mocked(requestInbox);
  request.mockResolvedValueOnce([item]).mockRejectedValueOnce(new Error("Нет связи"));
  const prototype = HTMLDialogElement.prototype;
  const showModal = prototype.showModal, close = prototype.close;
  prototype.showModal = function () { this.open = true; };
  prototype.close = function () { this.open = false; };
  const container = document.createElement("div");
  document.body.append(container);
  const root = createRoot(container);
  try {
    await act(async () => root.render(<NotificationInbox />));
    await act(async () => container.querySelector<HTMLButtonElement>("button")!.click());
    expect(container.querySelector("li")?.textContent).toContain("Заявка одобрена");
    expect(container.textContent).toContain("Показаны предыдущие");
    expect(container.querySelector('[aria-label^="Уведомления,"]')?.getAttribute("aria-label")).toContain("1");
  } finally {
    act(() => root.unmount()); container.remove();
    prototype.showModal = showModal; prototype.close = close;
    request.mockReset();
  }
});

it("очищает ошибку прочтения при повторном открытии уведомлений", async () => {
  const item: InboxNotification = { id: "notice", targetId: "event", kind: "approved", title: null,
    createdAt: "2026-12-16T12:00:00Z", readAt: null };
  const request = vi.mocked(requestInbox);
  request.mockResolvedValueOnce([item]).mockResolvedValueOnce([item]).mockRejectedValueOnce(new Error("Нет связи"))
    .mockResolvedValueOnce([item]);
  const prototype = HTMLDialogElement.prototype;
  const showModal = prototype.showModal, close = prototype.close;
  prototype.showModal = function () { this.open = true; };
  prototype.close = function () { this.open = false; };
  const container = document.createElement("div");
  document.body.append(container);
  const root = createRoot(container);
  try {
    await act(async () => root.render(<NotificationInbox />));
    const trigger = container.querySelector<HTMLButtonElement>('button[aria-label^="Уведомления,"]')!;
    await act(async () => trigger.click());
    await act(async () => container.querySelector<HTMLButtonElement>("li button")!.click());
    expect(container.querySelector('[role="alert"]')).not.toBeNull();
    await act(async () => container.querySelector<HTMLButtonElement>('[aria-label="Закрыть"]')!.click());
    await act(async () => trigger.click());
    expect(container.querySelector('[role="alert"]')).toBeNull();
    expect(container.querySelector("li button")).not.toBeNull();
  } finally {
    act(() => root.unmount()); container.remove();
    prototype.showModal = showModal; prototype.close = close;
    request.mockReset();
  }
});

it("сохраняет непрочитанное уведомление при ошибке и отмечает только выбранное", async () => {
  const item: InboxNotification = {
    id: "notice-1", targetId: "event-1", kind: "approved", title: null,
    createdAt: "2026-12-16T12:00:00Z", readAt: null,
  };
  const request = vi.mocked(requestInbox);
  request.mockResolvedValueOnce([item, { ...item, id: "notice-2" }]).mockResolvedValueOnce([item, { ...item, id: "notice-2" }])
    .mockRejectedValueOnce(new Error("Нет связи")).mockResolvedValueOnce([]);
  const prototype = Object.getPrototypeOf(document.createElement("dialog")) as HTMLDialogElement;
  Object.defineProperties(prototype, {
    showModal: { configurable: true, value(this: HTMLDialogElement) { this.open = true; } },
    close: { configurable: true, value(this: HTMLDialogElement) { this.open = false; } },
  });
  const container = document.createElement("div");
  document.body.append(container);
  const root = createRoot(container);
  try {
    await act(async () => root.render(<NotificationInbox />));
    await act(async () => container.querySelector("button")!.click());
    const buttons = () => [...container.querySelectorAll<HTMLButtonElement>("li button")];
    expect(buttons()).toHaveLength(2);
    await act(async () => buttons()[0].click());
    expect(container.querySelector('[role="alert"]')).not.toBeNull();
    expect(buttons()).toHaveLength(2);
    await act(async () => buttons()[0].click());
    expect(buttons()).toHaveLength(1);
    expect(container.querySelector("button")?.getAttribute("aria-label")).toContain("1");
    await act(async () => container.querySelector<HTMLButtonElement>('[aria-label="Закрыть"]')!.click());
    expect(container.querySelector("dialog")?.open).toBe(false);
    expect(buttons()).toHaveLength(1);
  } finally {
    act(() => root.unmount());
    container.remove();
    Reflect.deleteProperty(prototype, "showModal");
    Reflect.deleteProperty(prototype, "close");
    request.mockReset();
  }
});

it("загружает предыдущие уведомления и повторяет запрос после ошибки", async () => {
  const items: InboxNotification[] = Array.from({ length: 100 }, (_, index) => ({
    id: String(index), targetId: "event", kind: "approved", title: null,
    createdAt: "2026-12-16T12:00:00Z", readAt: null,
  }));
  const request = vi.mocked(requestInbox);
  request.mockResolvedValueOnce(items).mockResolvedValueOnce(items)
    .mockRejectedValueOnce(new Error("Нет связи")).mockResolvedValueOnce([{ ...items[0], id: "older" }]);
  const prototype = HTMLDialogElement.prototype;
  const showModal = prototype.showModal, close = prototype.close;
  prototype.showModal = function () { this.open = true; };
  prototype.close = function () { this.open = false; };
  const container = document.createElement("div");
  document.body.append(container);
  const root = createRoot(container);
  try {
    await act(async () => root.render(<NotificationInbox />));
    await act(async () => container.querySelector("button")!.click());
    const more = () => [...container.querySelectorAll("button")].find(button => /Предыдущие уведомления|Повторить загрузку/.test(button.textContent ?? ""))!;
    await act(async () => more().click());
    expect(container.querySelector('[role="alert"]')?.textContent).toContain("предыдущие");
    await act(async () => more().click());
    expect(request).toHaveBeenLastCalledWith(expect.any(AbortSignal), undefined, 100);
    expect(container.querySelectorAll("li")).toHaveLength(101);
    expect(more()).toBeUndefined();
  } finally {
    act(() => root.unmount()); container.remove();
    prototype.showModal = showModal; prototype.close = close;
    request.mockReset();
  }
});

it("сохраняет загруженную историю при обновлении первой страницы", async () => {
  const items: InboxNotification[] = Array.from({ length: 100 }, (_, index) => ({
    id: String(index), targetId: "event", kind: "approved", title: null,
    createdAt: "2026-12-16T12:00:00Z", readAt: null,
  }));
  const request = vi.mocked(requestInbox);
  request.mockResolvedValueOnce(items).mockResolvedValueOnce(items)
    .mockResolvedValueOnce([{ ...items[0], id: "older" }]).mockResolvedValueOnce(items);
  const prototype = HTMLDialogElement.prototype;
  const showModal = prototype.showModal, close = prototype.close;
  prototype.showModal = function () { this.open = true; };
  prototype.close = function () { this.open = false; };
  const container = document.createElement("div");
  document.body.append(container);
  const root = createRoot(container);
  try {
    await act(async () => root.render(<NotificationInbox />));
    const trigger = container.querySelector("button")!;
    await act(async () => trigger.click());
    const more = [...container.querySelectorAll("button")].find(button => button.textContent === "Предыдущие уведомления")!;
    await act(async () => more.click());
    await act(async () => trigger.click());
    expect(container.querySelectorAll("li")).toHaveLength(101);
  } finally {
    act(() => root.unmount()); container.remove();
    prototype.showModal = showModal; prototype.close = close;
    request.mockReset();
  }
});

it("отмечает уведомление прочитанным перед переходом к событию", async () => {
  const eventId = "11111111-1111-4111-8111-111111111111";
  const item: InboxNotification = { id: "notice", targetId: "request", eventId, kind: "approved", title: null,
    createdAt: "2026-12-16T12:00:00Z", readAt: null };
  const request = vi.mocked(requestInbox);
  request.mockResolvedValueOnce([item]).mockResolvedValueOnce([item]).mockResolvedValueOnce([]);
  const prototype = HTMLDialogElement.prototype;
  const showModal = prototype.showModal, close = prototype.close;
  prototype.showModal = function () { this.open = true; };
  prototype.close = function () { this.open = false; };
  const container = document.createElement("div");
  document.body.append(container);
  const root = createRoot(container);
  try {
    await act(async () => root.render(<NotificationInbox />));
    await act(async () => container.querySelector("button")!.click());
    await act(async () => container.querySelector("a")!.click());
    expect(request).toHaveBeenCalledWith(expect.any(AbortSignal), "notice");
    expect(push).toHaveBeenCalledWith(`/events/${eventId}`);
    expect(container.querySelector("dialog")?.open).toBe(false);
  } finally {
    act(() => root.unmount()); container.remove();
    prototype.showModal = showModal; prototype.close = close;
    request.mockReset(); push.mockReset();
  }
});
