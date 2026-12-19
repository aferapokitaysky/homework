// @vitest-environment jsdom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { expect, it, vi } from "vitest";
import { connectChat } from "@/lib/chatConnection";
import { EventChat } from "./EventChat";

vi.mock("@/lib/chatConnection", () => ({ connectChat: vi.fn(() => ({ stop: vi.fn(), send: vi.fn(), older: vi.fn() })) }));
Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

it("возвращает фокус к сообщению после ручного подключения", () => {
  const container = document.createElement("div");
  document.body.append(container);
  const root = createRoot(container);
  try {
    act(() => root.render(<EventChat eventId="11111111-1111-1111-1111-111111111111" userId="user" />));
    act(() => container.querySelector("button")!.click());
    const listener = vi.mocked(connectChat).mock.lastCall![1];
    act(() => listener.state({ status: "error", message: "Нет связи" }));
    act(() => container.querySelector<HTMLButtonElement>(".quiet")!.click());
    const retry = vi.mocked(connectChat).mock.lastCall![1];
    act(() => retry.state({ status: "connected" }));
    expect(document.activeElement).toBe(container.querySelector("textarea"));
    act(() => retry.state({ status: "reconnecting" }));
    expect(container.textContent).toContain("Восстанавливаем связь с чатом");
  } finally {
    act(() => root.unmount());
    container.remove();
    vi.mocked(connectChat).mockClear();
  }
});

it("запрашивает предыдущую страницу по дате и ID первого сообщения", async () => {
  const container = document.createElement("div");
  document.body.append(container);
  const root = createRoot(container);
  try {
    act(() => root.render(<EventChat eventId="11111111-1111-1111-1111-111111111111" userId="user" />));
    act(() => container.querySelector("button")!.click());
    const listener = vi.mocked(connectChat).mock.lastCall![1];
    const messages = Array.from({ length: 100 }, (_, index) => ({
      id: String(index), eventId: "event", senderId: "user", clientMessageId: String(index),
      content: "Сообщение", createdAt: new Date(1700000000000 + index * 1000).toISOString(),
    }));
    act(() => { listener.receive(messages); listener.state({ status: "connected" }); });
    const connection = vi.mocked(connectChat).mock.results[0].value;
    vi.mocked(connection.older).mockResolvedValue([]);
    const button = Array.from(container.querySelectorAll("button")).find(element => element.textContent === "Предыдущие сообщения")!;
    await act(async () => button.click());
    expect(connection.older).toHaveBeenCalledWith(messages[0].createdAt, messages[0].id);
    expect(container.textContent).not.toContain("Предыдущие сообщения");
  } finally {
    act(() => root.unmount());
    container.remove();
    vi.mocked(connectChat).mockClear();
  }
});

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

it("отправляет сообщение один раз при повторной отправке формы", async () => {
  const container = document.createElement("div");
  document.body.append(container);
  const root = createRoot(container);
  try {
    act(() => root.render(<EventChat eventId="11111111-1111-1111-1111-111111111111" userId="user" />));
    act(() => container.querySelector("button")!.click());
    const [, listener] = vi.mocked(connectChat).mock.lastCall!;
    const connection = vi.mocked(connectChat).mock.results.at(-1)!.value;
    let finish!: () => void;
    vi.mocked(connection.send).mockReturnValue(new Promise<void>(resolve => { finish = resolve; }));
    act(() => listener.state({ status: "connected" }));
    const input = container.querySelector("textarea")!;
    act(() => {
      Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")!.set!.call(input, "До встречи");
      input.dispatchEvent(new Event("input", { bubbles: true }));
    });
    const form = container.querySelector("form")!;
    await act(async () => {
      form.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
      form.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
      finish();
    });
    expect(connection.send).toHaveBeenCalledOnce();
    expect(input.value).toBe("");
  } finally {
    act(() => root.unmount());
    container.remove();
    vi.mocked(connectChat).mockClear();
  }
});

it("сохраняет черновик после ошибки отправки и повторяет после восстановления связи", async () => {
  const container = document.createElement("div");
  document.body.append(container);
  const root = createRoot(container);
  try {
    act(() => root.render(<EventChat eventId="11111111-1111-1111-1111-111111111111" userId="user" />));
    act(() => container.querySelector("button")!.click());
    const [, listener] = vi.mocked(connectChat).mock.lastCall!;
    const connection = vi.mocked(connectChat).mock.results.at(-1)!.value;
    vi.mocked(connection.send).mockRejectedValueOnce(new Error("offline")).mockResolvedValueOnce();
    act(() => listener.state({ status: "connected" }));
    const input = container.querySelector("textarea")!;
    act(() => {
      Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")!.set!.call(input, "До встречи");
      input.dispatchEvent(new Event("input", { bubbles: true }));
    });
    const submit = () => container.querySelector("form")!.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
    await act(async () => { submit(); });
    expect(input.value).toBe("До встречи");
    expect(container.querySelector('[role="alert"]')).not.toBeNull();
    act(() => listener.state({ status: "reconnecting" }));
    expect(container.textContent).toContain("Черновик сохранён");
    expect(container.querySelector<HTMLButtonElement>('button[type="submit"]')?.disabled).toBe(true);
    act(() => listener.state({ status: "connected" }));
    await act(async () => { submit(); });
    expect(connection.send).toHaveBeenLastCalledWith("До встречи");
    expect(input.value).toBe("");
  } finally {
    act(() => root.unmount());
    container.remove();
    vi.mocked(connectChat).mockClear();
  }
});

it("объясняет назначение чата до подключения и обновляет действие", () => {
  const container = document.createElement("div");
  document.body.append(container);
  const root = createRoot(container);
  try {
    act(() => root.render(<EventChat eventId="11111111-1111-1111-1111-111111111111" userId="user" />));
    const button = container.querySelector("button")!;
    expect(button.textContent).toContain("Общение участников и организатора");
    expect(button.textContent).toContain("Открыть");
    expect(connectChat).not.toHaveBeenCalled();
    act(() => button.click());
    expect(button.textContent).toContain("Свернуть");
    expect(button.querySelector("svg")?.getAttribute("aria-hidden")).toBe("true");
  } finally {
    act(() => root.unmount());
    container.remove();
    vi.mocked(connectChat).mockClear();
  }
});
