// @vitest-environment jsdom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { expect, it, vi } from "vitest";
import { EventEditor } from "./EventEditor";
import { request } from "@/lib/http";
import type { LocalEvent } from "@/lib/events";

vi.mock("next/dynamic", () => ({ default: () => () => null }));
vi.mock("./EventGallery", () => ({ EventGallery: () => null }));
vi.mock("@/lib/http", () => ({ request: vi.fn(), errorText: () => "Не удалось сохранить событие." }));
Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

it("переводит фокус к ошибке после проверки формы", async () => {
  const showModal = function (this: HTMLDialogElement) { this.open = true; };
  const close = function (this: HTMLDialogElement) { this.open = false; };
  const prototype = Object.getPrototypeOf(document.createElement("dialog")) as HTMLDialogElement;
  Object.defineProperties(prototype, {
    showModal: { configurable: true, value: showModal },
    close: { configurable: true, value: close },
  });
  const container = document.createElement("div");
  document.body.append(container);
  const root = createRoot(container);
  try {
    await act(async () => root.render(<EventEditor save={vi.fn()} close={vi.fn()} />));
    const form = container.querySelector("form")!;
    await act(async () => { form.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true })); });
    const alert = container.querySelector('[role="alert"]');
    expect(alert?.textContent).toContain("время начала");
    expect(document.activeElement).toBe(container.querySelector("#event-start"));
    expect(document.activeElement?.getAttribute("aria-describedby")).toBe(alert?.id);
  } finally {
    act(() => root.unmount());
    container.remove();
    Reflect.deleteProperty(prototype, "showModal");
    Reflect.deleteProperty(prototype, "close");
  }
});

it("блокирует редактор при сохранении и сохраняет поля после ошибки", async () => {
  const prototype = Object.getPrototypeOf(document.createElement("dialog")) as HTMLDialogElement;
  Object.defineProperties(prototype, {
    showModal: { configurable: true, value(this: HTMLDialogElement) { this.open = true; } },
    close: { configurable: true, value(this: HTMLDialogElement) { this.open = false; } },
  });
  let reject: () => void = () => {};
  vi.mocked(request).mockReturnValueOnce(new Promise((_, fail) => { reject = () => fail(new Error("Сбой")); }));
  const event: LocalEvent = {
    id: "event-1", title: "Прогулка", description: "Встреча у входа", category: "Встречи",
    startsAt: "2099-06-01T18:00:00Z", endsAt: "2099-06-01T20:00:00Z",
    venue: "Парк", latitude: 50.45, longitude: 30.52, attendees: 0, capacity: 20,
    visibility: "public", isSaved: false,
  };
  const container = document.createElement("div");
  document.body.append(container);
  const root = createRoot(container);
  try {
    await act(async () => root.render(<EventEditor event={event} save={vi.fn()} close={vi.fn()} />));
    const form = container.querySelector("form")!;
    const submit = () => form.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
    act(() => { submit(); submit(); });
    expect(request).toHaveBeenCalledOnce();
    expect(form.hasAttribute("inert")).toBe(true);
    expect(container.querySelector('[aria-label="Место на карте"]')?.hasAttribute("inert")).toBe(true);
    await act(async () => reject());
    expect(form.hasAttribute("inert")).toBe(false);
    expect(container.querySelector<HTMLInputElement>("#event-title")?.value).toBe("Прогулка");
    expect(container.querySelector('[role="alert"]')?.textContent).toContain("Не удалось сохранить");
  } finally {
    act(() => root.unmount());
    container.remove();
    Reflect.deleteProperty(prototype, "showModal");
    Reflect.deleteProperty(prototype, "close");
    vi.mocked(request).mockReset();
  }
});
