// @vitest-environment jsdom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { expect, it, vi } from "vitest";
import { Dialog } from "./Dialog";

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

it("не закрывает окно во время отправки", () => {
  const prototype = Object.getPrototypeOf(document.createElement("dialog")) as HTMLDialogElement;
  Object.defineProperties(prototype, {
    showModal: { configurable: true, value(this: HTMLDialogElement) { this.open = true; } },
    close: { configurable: true, value(this: HTMLDialogElement) { this.open = false; } },
  });
  const container = document.createElement("div");
  document.body.append(container);
  const root = createRoot(container);
  const close = vi.fn();
  try {
    act(() => root.render(<Dialog title="Проверка" close={close} closeDisabled>Содержимое</Dialog>));
    const dialog = container.querySelector("dialog")!;
    const button = container.querySelector("button")!;
    act(() => {
      button.click();
      dialog.dispatchEvent(new Event("cancel", { cancelable: true }));
      dialog.click();
    });
    expect(button.disabled).toBe(true);
    expect(close).not.toHaveBeenCalled();
    act(() => root.render(<Dialog title="Проверка" close={close}>Содержимое</Dialog>));
    act(() => button.click());
    expect(close).toHaveBeenCalledOnce();
  } finally {
    act(() => root.unmount());
    container.remove();
    Reflect.deleteProperty(prototype, "showModal");
    Reflect.deleteProperty(prototype, "close");
  }
});

it("закрывает окно по Escape и возвращает фокус к открывшей кнопке", () => {
  const prototype = Object.getPrototypeOf(document.createElement("dialog")) as HTMLDialogElement;
  const showModal = vi.fn(function (this: HTMLDialogElement) { this.open = true; });
  const closeDialog = vi.fn(function (this: HTMLDialogElement) { this.open = false; });
  Object.defineProperties(prototype, {
    showModal: { configurable: true, value: showModal },
    close: { configurable: true, value: closeDialog },
  });
  const opener = document.createElement("button");
  const container = document.createElement("div");
  document.body.append(opener, container);
  opener.focus();
  const restoreFocus = vi.spyOn(opener, "focus");
  const root = createRoot(container);
  const close = vi.fn();
  try {
    act(() => root.render(<Dialog title="Проверка" close={close}>Содержимое</Dialog>));
    const dialog = container.querySelector("dialog")!;
    expect(dialog.open).toBe(true);
    const cancel = new Event("cancel", { cancelable: true });
    act(() => { dialog.dispatchEvent(cancel); });
    expect(cancel.defaultPrevented).toBe(true);
    expect(close).toHaveBeenCalledOnce();
    act(() => root.render(null));
    expect(document.activeElement).toBe(opener);
    expect(restoreFocus).toHaveBeenCalledWith({ preventScroll: true });
    expect(closeDialog).toHaveBeenCalledOnce();
  } finally {
    act(() => root.unmount());
    opener.remove();
    restoreFocus.mockRestore();
    container.remove();
    Reflect.deleteProperty(prototype, "showModal");
    Reflect.deleteProperty(prototype, "close");
  }
});
