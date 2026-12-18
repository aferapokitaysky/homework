// @vitest-environment jsdom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { expect, it, vi } from "vitest";
import { EventGallery } from "./EventGallery";
import { request } from "@/lib/http";

vi.mock("@/lib/http", () => ({ request: vi.fn(), errorText: () => "Ошибка" }));
Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

it("закрывает просмотр при переходе к другому событию", async () => {
  const prototype = HTMLDialogElement.prototype;
  const showModal = prototype.showModal;
  const close = prototype.close;
  prototype.showModal = function () { this.open = true; };
  prototype.close = function () { this.open = false; };
  vi.mocked(request).mockResolvedValueOnce(["/first.webp"]).mockResolvedValueOnce(["/other.webp"]);
  const container = document.createElement("div");
  document.body.append(container);
  const root = createRoot(container);
  try {
    await act(async () => root.render(<EventGallery eventId="first" />));
    act(() => container.querySelector("button")!.click());
    expect(container.querySelector("dialog")).not.toBeNull();
    await act(async () => root.render(<EventGallery eventId="other" />));
    expect(container.querySelector("dialog")).toBeNull();
    expect(container.querySelector("img")?.getAttribute("src")).toBe("/other.webp");
  } finally {
    act(() => root.unmount());
    container.remove();
    prototype.showModal = showModal;
    prototype.close = close;
  }
});

it("показывает фото и удаляет выбранное после ответа сервера", async () => {
  const photo = "/api/v1/events/event/photos/photo";
  vi.mocked(request).mockResolvedValueOnce([photo]).mockResolvedValueOnce([]);
  const container = document.createElement("div");
  const root = createRoot(container);
  try {
    await act(async () => root.render(<EventGallery eventId="event" editable />));
    expect(container.querySelector("img")?.getAttribute("src")).toBe(photo);
    await act(async () => [...container.querySelectorAll("button")].find(button => button.textContent === "Удалить фото")!.click());
    expect(request).toHaveBeenLastCalledWith("/events/event/photos/photo", "DELETE", undefined, expect.any(AbortSignal));
    expect(container.querySelector("img")).toBeNull();
    expect(container.textContent).toContain("Фото удалено");
  } finally { act(() => root.unmount()); }
});

it("переключает фотографии стрелками и закрывает просмотр", async () => {
  const prototype = HTMLDialogElement.prototype;
  const showModal = prototype.showModal;
  const close = prototype.close;
  prototype.showModal = function () { this.open = true; };
  prototype.close = function () { this.open = false; };
  vi.mocked(request).mockResolvedValueOnce(["/first.webp", "/second.webp"]);
  const container = document.createElement("div");
  document.body.append(container);
  const root = createRoot(container);
  try {
    await act(async () => root.render(<EventGallery eventId="event" />));
    act(() => container.querySelector("button")!.click());
    expect(container.querySelector("dialog")?.textContent).toContain("Фото 1 из 2");
    act(() => document.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowRight", bubbles: true })));
    expect(container.querySelector("dialog")?.textContent).toContain("Фото 2 из 2");
    act(() => container.querySelector<HTMLButtonElement>('button[aria-label="Закрыть"]')!.click());
    expect(container.querySelector("dialog")).toBeNull();
  } finally {
    act(() => root.unmount());
    container.remove();
    prototype.showModal = showModal;
    prototype.close = close;
  }
});
