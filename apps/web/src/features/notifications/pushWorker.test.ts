import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import { describe, expect, it, vi } from "vitest";

describe("нажатие на push", () => {
  it("передаёт идентификатор прочитанного push только вкладке своего события", async () => {
    type Click = { notification: { close: () => void; data: { path: string; notificationId: string } }; waitUntil: (task: Promise<unknown>) => void };
    let click: ((event: Click) => void) | undefined;
    const path = "/events/33333333-3333-4333-8333-333333333333";
    const id = "11111111-1111-4111-8111-111111111111";
    const client = { url: `https://poruch.test${path}`, postMessage: vi.fn(), focus: vi.fn() };
    const self = { location: { origin: "https://poruch.test" },
      addEventListener: (name: string, handler: typeof click) => { if (name === "notificationclick") click = handler; },
      clients: { matchAll: async () => [client] } };
    runInNewContext(readFileSync(new URL("../../../public/push-worker.js", import.meta.url), "utf8"), { self, URL });
    let task: Promise<unknown> | undefined;
    click?.({ notification: { close: vi.fn(), data: { path, notificationId: id } }, waitUntil: promise => { task = promise; } });
    await task;
    expect(client.postMessage).toHaveBeenCalledWith({ type: "poruch:read-notification", id });
    expect(client.focus).toHaveBeenCalledOnce();
  });

  it("передаёт идентификатор новой вкладке без потери маршрута события", async () => {
    type Click = { notification: { close: () => void; data: { path: string; notificationId: string } }; waitUntil: (task: Promise<unknown>) => void };
    let click: ((event: Click) => void) | undefined;
    const openWindow = vi.fn(async () => {});
    const self = { location: { origin: "https://poruch.test" },
      addEventListener: (_name: string, handler: typeof click) => { click = handler; },
      clients: { matchAll: async () => [], openWindow } };
    runInNewContext(readFileSync(new URL("../../../public/push-worker.js", import.meta.url), "utf8"), { self, URL });
    const path = "/events/33333333-3333-4333-8333-333333333333";
    const id = "11111111-1111-4111-8111-111111111111";
    let task: Promise<unknown> | undefined;
    click?.({ notification: { close: vi.fn(), data: { path, notificationId: id } }, waitUntil: promise => { task = promise; } });
    await task;
    expect(openWindow).toHaveBeenCalledWith(`${path}?readNotification=${id}`);
  });
  it("фокусирует карту без перезагрузки открытой страницы", async () => {
    const handlers = new Map<string, (event: { notification: { close: () => void }; waitUntil: (task: Promise<unknown>) => void }) => void>();
    const client = { url: "https://poruch.test/", postMessage: vi.fn(), focus: vi.fn(), navigate: vi.fn() };
    const openWindow = vi.fn();
    const self = {
      location: { origin: "https://poruch.test" },
      addEventListener: (name: string, handler: Parameters<typeof handlers.set>[1]) => handlers.set(name, handler),
      clients: { matchAll: async () => [client], openWindow },
    };
    const source = readFileSync(new URL("../../../public/push-worker.js", import.meta.url), "utf8");
    runInNewContext(source, { self, URL });
    const close = vi.fn();
    let task: Promise<unknown> | undefined;
    handlers.get("notificationclick")?.({ notification: { close }, waitUntil: promise => { task = promise; } });
    expect(task).toBeDefined();
    await task;
    expect(close).toHaveBeenCalledOnce();
    expect(client.postMessage).toHaveBeenCalledWith({ type: "poruch:open-notifications" });
    expect(client.focus).toHaveBeenCalledOnce();
    expect(client.navigate).not.toHaveBeenCalled();
    expect(openWindow).not.toHaveBeenCalled();
  });
});

describe("получение push", () => {
  it("показывает уведомление с тегом для устранения дублей и отклоняет повреждённые данные", async () => {
    type PushEvent = { data?: { json: () => unknown }; waitUntil: (task: Promise<unknown>) => void };
    let receive: ((event: PushEvent) => void) | undefined;
    const showNotification = vi.fn(async () => {});
    const self = {
      addEventListener: (name: string, handler: (event: PushEvent) => void) => {
        if (name === "push") receive = handler;
      },
      registration: { showNotification },
    };
    const source = readFileSync(new URL("../../../public/push-worker.js", import.meta.url), "utf8");
    runInNewContext(source, { self, URL });
    expect(receive).toBeDefined();
    let task: Promise<unknown> | undefined;
    const waitUntil = (promise: Promise<unknown>) => { task = promise; };
    receive?.({ data: { json: () => { throw new Error("JSON"); } }, waitUntil });
    receive?.({ data: { json: () => ({ id: 42, body: "Ошибка" }) }, waitUntil });
    expect(showNotification).not.toHaveBeenCalled();
    receive?.({ data: { json: () => ({ id: "notice-1", body: "Заявка одобрена" }) }, waitUntil });
    await task;
    expect(showNotification).toHaveBeenCalledWith("Поруч", {
      body: "Заявка одобрена", tag: "notice-1", data: { path: "/?notifications=1", notificationId: null },
    });
    const eventId = "33333333-3333-4333-8333-333333333333";
    receive?.({ data: { json: () => ({ id: "notice-2", body: "Оцените событие", eventId }) }, waitUntil });
    await task;
    expect(showNotification).toHaveBeenLastCalledWith("Поруч", {
      body: "Оцените событие", tag: "notice-2", data: { path: `/events/${eventId}`, notificationId: null },
    });
    receive?.({ data: { json: () => ({ id: "notice-3", body: "Текст", eventId: "../other" }) }, waitUntil });
    await task;
    expect(showNotification).toHaveBeenLastCalledWith("Поруч", {
      body: "Текст", tag: "notice-3", data: { path: "/?notifications=1", notificationId: null },
    });
  });

  it("открывает центр уведомлений, если вкладка карты закрыта", async () => {
    let click: ((event: { notification: { close: () => void }; waitUntil: (task: Promise<unknown>) => void }) => void) | undefined;
    const openWindow = vi.fn(async () => {});
    const self = {
      location: { origin: "https://poruch.test" },
      addEventListener: (name: string, handler: typeof click) => { if (name === "notificationclick") click = handler; },
      clients: { matchAll: async () => [{ url: "https://other.test/" }], openWindow },
    };
    const source = readFileSync(new URL("../../../public/push-worker.js", import.meta.url), "utf8");
    runInNewContext(source, { self, URL });
    let task: Promise<unknown> | undefined;
    click?.({ notification: { close: vi.fn() }, waitUntil: promise => { task = promise; } });
    await task;
    expect(openWindow).toHaveBeenCalledWith("/?notifications=1");
  });

  it("открывает только внутренний маршрут события из push", async () => {
    type Click = { notification: { close: () => void; data: { path: string } }; waitUntil: (task: Promise<unknown>) => void };
    let click: ((event: Click) => void) | undefined;
    const openWindow = vi.fn(async () => {});
    const self = {
      location: { origin: "https://poruch.test" },
      addEventListener: (name: string, handler: (event: Click) => void) => { if (name === "notificationclick") click = handler; },
      clients: { openWindow, matchAll: async () => [] },
    };
    runInNewContext(readFileSync(new URL("../../../public/push-worker.js", import.meta.url), "utf8"), { self, URL });
    const path = "/events/33333333-3333-4333-8333-333333333333";
    let task: Promise<unknown> | undefined;
    click?.({ notification: { close: vi.fn(), data: { path } }, waitUntil: promise => { task = promise; } });
    await task;
    expect(openWindow).toHaveBeenCalledWith(path);
  });
});
