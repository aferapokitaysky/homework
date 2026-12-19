// @vitest-environment jsdom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { expect, it, vi } from "vitest";
import { NotificationInbox } from "./NotificationInbox";
import { disablePush, hasPushSubscription } from "./pushSettings";

vi.mock("./inboxApi", () => ({ requestInbox: async () => [], requestUnreadCount: async () => 0, mergeInboxReadState: (_: unknown, next: unknown) => next }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn() }) }));
vi.mock("./pushSettings", () => ({
  supportsPush: () => true,
  hasPushSubscription: vi.fn(),
  enablePush: vi.fn(),
  disablePush: vi.fn(),
}));
Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

it("перепроверяет подписку после частичного сбоя отключения", async () => {
  vi.mocked(hasPushSubscription).mockResolvedValueOnce(true).mockResolvedValueOnce(false);
  vi.mocked(disablePush).mockRejectedValueOnce(new Error("Не удалось удалить подписку в браузере."));
  const container = document.createElement("div");
  document.body.append(container);
  const root = createRoot(container);
  try {
    await act(async () => root.render(<NotificationInbox />));
    const button = (label: string) => [...container.querySelectorAll("button")].find(element => element.textContent === label)!;
    await act(async () => button("Отключить").click());
    expect(container.textContent).toContain("Не удалось удалить подписку");
    await act(async () => button("Повторить проверку").click());
    expect(button("Включить")).toBeDefined();
    expect(disablePush).toHaveBeenCalledOnce();
  } finally {
    act(() => root.unmount());
    container.remove();
    vi.clearAllMocks();
  }
});

it("повторяет проверку push после ошибки и отключает найденную подписку", async () => {
  vi.mocked(hasPushSubscription).mockRejectedValueOnce(new Error("Сбой")).mockResolvedValueOnce(true);
  vi.mocked(disablePush).mockResolvedValueOnce(undefined);
  const container = document.createElement("div");
  document.body.append(container);
  const root = createRoot(container);
  try {
    await act(async () => root.render(<NotificationInbox />));
    const button = () => [...container.querySelectorAll("button")].find(element => element.textContent === "Повторить проверку" || element.textContent === "Отключить")!;
    expect(button().textContent).toBe("Повторить проверку");
    await act(async () => button().click());
    expect(button().textContent).toBe("Отключить");
    await act(async () => { button().click(); button().click(); });
    expect(disablePush).toHaveBeenCalledOnce();
    expect(container.textContent).toContain("Push отключён.");
  } finally {
    act(() => root.unmount());
    container.remove();
    vi.clearAllMocks();
  }
});

it("позволяет повторить действие после отмены push при размонтировании", async () => {
  let finish: () => void = () => {};
  vi.mocked(hasPushSubscription).mockResolvedValueOnce(true).mockResolvedValueOnce(true);
  vi.mocked(disablePush).mockReturnValueOnce(new Promise(resolve => { finish = resolve; })).mockResolvedValueOnce(undefined);
  const container = document.createElement("div");
  document.body.append(container);
  let root = createRoot(container);
  try {
    await act(async () => root.render(<NotificationInbox />));
    const button = () => [...container.querySelectorAll("button")].find(element => element.textContent === "Отключить")!;
    await act(async () => button().click());
    const signal = vi.mocked(disablePush).mock.calls[0][0];
    act(() => root.unmount());
    expect(signal.aborted).toBe(true);
    root = createRoot(container);
    await act(async () => root.render(<NotificationInbox />));
    await act(async () => finish());
    await act(async () => button().click());
    expect(disablePush).toHaveBeenCalledTimes(2);
    expect(container.textContent).toContain("Push отключён.");
  } finally {
    act(() => root.unmount());
    container.remove();
    vi.clearAllMocks();
  }
});
