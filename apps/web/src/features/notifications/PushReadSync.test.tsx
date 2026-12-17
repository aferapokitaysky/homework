// @vitest-environment jsdom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { expect, it, vi } from "vitest";
import { PushReadSync } from "./PushReadSync";
import { requestInbox } from "./inboxApi";

vi.mock("./inboxApi", () => ({ requestInbox: vi.fn() }));
Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

it("отмечает уведомление из URL и удаляет служебный параметр", async () => {
  const id = "11111111-1111-4111-8111-111111111111";
  const worker = new EventTarget();
  Object.defineProperty(navigator, "serviceWorker", { configurable: true, value: worker });
  window.history.replaceState(null, "", `/?readNotification=${id}`);
  vi.mocked(requestInbox).mockResolvedValue([]);
  const root = createRoot(document.createElement("div"));
  try {
    await act(async () => root.render(<PushReadSync />));
    expect(requestInbox).toHaveBeenCalledWith(expect.any(AbortSignal), id);
    expect(window.location.search).toBe("");
    await act(async () => worker.dispatchEvent(new MessageEvent("message", { data: { type: "poruch:read-notification", id: "invalid" } })));
    expect(requestInbox).toHaveBeenCalledOnce();
  } finally {
    act(() => root.unmount());
    Reflect.deleteProperty(navigator, "serviceWorker");
    window.history.replaceState(null, "", "/");
  }
});
