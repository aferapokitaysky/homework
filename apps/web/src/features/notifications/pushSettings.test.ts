import { afterEach, describe, expect, it, vi } from "vitest";
import { enablePush, hasPushSubscription } from "./pushSettings";

vi.mock("@/lib/chat", () => ({
  apiBase: "/api/v1",
  getHubUrl: () => "/hubs/events",
  realtimeToken: async () => ({ accessToken: "test" }),
}));

afterEach(() => vi.unstubAllGlobals());

describe("push-подписка", () => {
  it("учитывает привязку подписки к текущему аккаунту на сервере", async () => {
    vi.stubGlobal("window", { isSecureContext: true, PushManager: class {}, Notification: {} });
    vi.stubGlobal("navigator", { serviceWorker: { getRegistration: async () => ({
      pushManager: { getSubscription: async () => ({ endpoint: "https://example.test/push" }) },
    }) } });
    const fetchStatus = vi.fn().mockResolvedValue({ ok: true, json: async () => ({ enabled: false }) });
    vi.stubGlobal("fetch", fetchStatus);
    await expect(hasPushSubscription(new AbortController().signal)).resolves.toBe(false);
    expect(fetchStatus).toHaveBeenCalledWith("/hubs/events/push/status", expect.objectContaining({ method: "POST" }));
  });
  it("не запрашивает разрешение повторно после блокировки", async () => {
    const permission = vi.fn();
    vi.stubGlobal("window", { isSecureContext: true, PushManager: class {}, Notification: {} });
    vi.stubGlobal("navigator", { serviceWorker: {} });
    vi.stubGlobal("Notification", { permission: "denied", requestPermission: permission });
    await expect(enablePush(new AbortController().signal)).rejects.toThrow("заблокированы");
    expect(permission).not.toHaveBeenCalled();
  });

  it.each([false, true])("сохраняет старую подписку при ошибке сервера — существовала: %s", async existing => {
    const unsubscribe = vi.fn().mockResolvedValue(true);
    const subscription = {
      endpoint: "https://example.test/push",
      toJSON: () => ({ keys: { p256dh: "key", auth: "auth" } }),
      unsubscribe,
    };
    const subscribe = vi.fn().mockResolvedValue(subscription);
    const registration = { pushManager: {
      getSubscription: async () => existing ? subscription : null,
      subscribe,
    } };
    vi.stubGlobal("window", { isSecureContext: true, PushManager: class {}, Notification: {} });
    vi.stubGlobal("navigator", { serviceWorker: {
      register: async () => registration, ready: Promise.resolve(registration),
    } });
    vi.stubGlobal("Notification", { permission: "default", requestPermission: async () => "granted" });
    vi.stubGlobal("fetch", vi.fn()
      .mockResolvedValueOnce({ ok: true, json: async () => ({ publicKey: "YWJj" }) })
      .mockResolvedValueOnce({ ok: false }));
    await expect(enablePush(new AbortController().signal)).rejects.toThrow();
    expect(subscribe).toHaveBeenCalledTimes(existing ? 0 : 1);
    expect(unsubscribe).toHaveBeenCalledTimes(existing ? 0 : 1);
  });

  it("сообщает, если браузер не удалил новую подписку после ошибки сервера", async () => {
    const subscription = {
      endpoint: "https://example.test/push",
      toJSON: () => ({ keys: { p256dh: "key", auth: "auth" } }),
      unsubscribe: async () => false,
    };
    const registration = { pushManager: { getSubscription: async () => null, subscribe: async () => subscription } };
    vi.stubGlobal("window", { isSecureContext: true, PushManager: class {}, Notification: {} });
    vi.stubGlobal("navigator", { serviceWorker: { register: async () => registration, ready: Promise.resolve(registration) } });
    vi.stubGlobal("Notification", { permission: "granted" });
    vi.stubGlobal("fetch", vi.fn()
      .mockResolvedValueOnce({ ok: true, json: async () => ({ publicKey: "YWJj" }) })
      .mockResolvedValueOnce({ ok: false }));
    await expect(enablePush(new AbortController().signal)).rejects.toThrow("удалить её в браузере");
  });
});
