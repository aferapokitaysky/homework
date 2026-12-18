// @vitest-environment jsdom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { expect, it, vi } from "vitest";
import { connectChat } from "@/lib/chatConnection";
import { EventChat } from "./EventChat";

vi.mock("@/lib/chatConnection", () => ({ connectChat: vi.fn(() => ({ stop: vi.fn(), send: vi.fn() })) }));
Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

it("сохраняет черновик при сворачивании чата", () => {
  const container = document.createElement("div");
  document.body.append(container);
  const root = createRoot(container);
  try {
    act(() => root.render(<EventChat eventId="11111111-1111-1111-1111-111111111111" userId="user" />));
    const disclosure = container.querySelector("button")!;
    act(() => disclosure.click());
    const input = container.querySelector("textarea")!;
    act(() => {
      Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")!.set!.call(input, "До встречи");
      input.dispatchEvent(new Event("input", { bubbles: true }));
    });
    act(() => disclosure.click());
    act(() => disclosure.click());
    expect(container.querySelector("textarea")?.value).toBe("До встречи");
  } finally {
    act(() => root.unmount());
    container.remove();
    vi.mocked(connectChat).mockClear();
  }
});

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

it("обновляет подсказку отправки при подключении и потере связи", () => {
  const container = document.createElement("div");
  document.body.append(container);
  const root = createRoot(container);
  try {
    act(() => root.render(<EventChat eventId="11111111-1111-1111-1111-111111111111" userId="user" />));
    const disclosure = container.querySelector("button")!;
    expect(document.getElementById(disclosure.getAttribute("aria-controls")!)).not.toBeNull();
    act(() => disclosure.click());
    const listener = vi.mocked(connectChat).mock.lastCall![1];
    expect(container.textContent).toContain("Отправка станет доступна после подключения");
    act(() => listener.state({ status: "connected" }));
    expect(container.textContent).toContain("Здесь пока нет сообщений");
    expect(container.textContent).toContain("0 из 4096 байт");
    act(() => listener.state({ status: "reconnecting" }));
    expect(container.textContent).toContain("Отправка станет доступна после подключения");
    expect(container.querySelector('button[type="submit"]')?.hasAttribute("disabled")).toBe(true);
  } finally {
    act(() => root.unmount());
    container.remove();
    vi.mocked(connectChat).mockClear();
  }
});
