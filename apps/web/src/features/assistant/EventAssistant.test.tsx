// @vitest-environment jsdom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { expect, it, vi } from "vitest";
import { EventAssistant } from "./EventAssistant";

vi.mock("@/features/Dialog", () => ({
  Dialog: ({ children }: { children: React.ReactNode }) => <section>{children}</section>,
}));
Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

it("предлагает вход гостю и не показывает форму вопроса", () => {
  const container = document.createElement("div");
  const root = createRoot(container);
  const signIn = vi.fn();
  try {
    act(() => root.render(<EventAssistant close={vi.fn()} apiBase="/api/v1" signedIn={false} signIn={signIn} />));
    expect(container.querySelector("textarea")).toBeNull();
    act(() => container.querySelector("button")!.click());
    expect(signIn).toHaveBeenCalledOnce();
  } finally {
    act(() => root.unmount());
  }
});

it("показывает недоступность сервиса при ошибке запроса", async () => {
  const container = document.createElement("div");
  const root = createRoot(container);
  const fetchMock = vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(
    new Response(JSON.stringify({ token: "csrf" }), { status: 200 }),
  ).mockResolvedValueOnce(new Response(null, { status: 503 }));
  try {
    act(() => root.render(<EventAssistant close={vi.fn()} apiBase="/api/v1" signedIn signIn={vi.fn()} />));
    const field = container.querySelector("textarea")!;
    act(() => {
      Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")!.set!.call(field, "Что сегодня?");
      field.dispatchEvent(new Event("input", { bubbles: true }));
    });
    await act(async () => { container.querySelector("form")!.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true })); });
    expect(container.textContent).toContain("Помощник недоступен");
  } finally {
    act(() => root.unmount());
    fetchMock.mockRestore();
  }
});
