// @vitest-environment jsdom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { expect, it, vi } from "vitest";
import { CancelEventConfirmation } from "./CancelEventConfirmation";

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

it("показывает ошибку рядом с подтверждением и блокирует действия во время отмены", () => {
  const container = document.createElement("div");
  const root = createRoot(container);
  const onConfirm = vi.fn();
  const onDismiss = vi.fn();
  try {
    act(() => root.render(<CancelEventConfirmation busy error={null} onConfirm={onConfirm} onDismiss={onDismiss} />));
    expect([...container.querySelectorAll("button")].every(button => button.disabled)).toBe(true);
    act(() => root.render(<CancelEventConfirmation busy={false} error="Не удалось отменить событие." onConfirm={onConfirm} onDismiss={onDismiss} />));
    expect(container.querySelector('[role="alert"]')?.textContent).toBe("Не удалось отменить событие.");
    const buttons = container.querySelectorAll("button");
    act(() => { buttons[0].click(); buttons[1].click(); });
    expect(onConfirm).toHaveBeenCalledOnce();
    expect(onDismiss).toHaveBeenCalledOnce();
  } finally {
    act(() => root.unmount());
  }
});
