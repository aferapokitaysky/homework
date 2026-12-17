// @vitest-environment jsdom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { expect, it, vi } from "vitest";
import { connectChat } from "@/lib/chatConnection";
import { EventChat } from "./EventChat";

vi.mock("@/lib/chatConnection", () => ({ connectChat: vi.fn(() => ({ stop: vi.fn(), send: vi.fn() })) }));
Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

it("подключает чат при открытии и освобождает соединение при закрытии", () => {
  const container = document.createElement("div");
  document.body.append(container);
  const root = createRoot(container);
  try {
    act(() => root.render(<EventChat eventId="11111111-1111-1111-1111-111111111111" userId="user" />));
    const button = container.querySelector("button")!;
    expect(connectChat).not.toHaveBeenCalled();
    act(() => button.click());
    expect(button.getAttribute("aria-expanded")).toBe("true");
    expect(container.querySelector('[role="log"]')).not.toBeNull();
    const connection = vi.mocked(connectChat).mock.results[0].value;
    act(() => button.click());
    expect(connection.stop).toHaveBeenCalledOnce();
    expect(container.querySelector('[role="log"]')).toBeNull();
  } finally {
    act(() => root.unmount());
    container.remove();
    vi.mocked(connectChat).mockClear();
  }
});
