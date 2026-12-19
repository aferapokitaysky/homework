// @vitest-environment jsdom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { expect, it, vi } from "vitest";
import { Auth } from "./Account";


Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

it("возвращает фокус к паролю при ошибке регистрации", async () => {
  const prototype = Object.getPrototypeOf(document.createElement("dialog")) as HTMLDialogElement;
  Object.defineProperties(prototype, {
    showModal: { configurable: true, value: function (this: HTMLDialogElement) { this.open = true; } },
    close: { configurable: true, value: function (this: HTMLDialogElement) { this.open = false; } },
  });
  const fetchMock = vi.fn().mockResolvedValue(new Response(JSON.stringify({ google: false })));
  vi.stubGlobal("fetch", fetchMock);
  const container = document.createElement("div");
  document.body.append(container);
  const root = createRoot(container);
  try {
    await act(async () => root.render(<Auth close={vi.fn()} onUser={vi.fn()} />));
    const passwordInput = container.querySelector<HTMLInputElement>("#auth-password")!;
    passwordInput.value = "test password";
    act(() => container.querySelector<HTMLButtonElement>('[aria-label="Показать пароль"]')!.click());
    expect(passwordInput.type).toBe("text");
    expect(passwordInput.value).toBe("test password");
    act(() => container.querySelector<HTMLButtonElement>('[aria-label="Скрыть пароль"]')!.click());
    expect(passwordInput.type).toBe("password");
    expect(container.querySelector('img')?.getAttribute('src')).toContain('friends-party');
    act(() => { [...container.querySelectorAll("button")].find(button => button.textContent === "Создать аккаунт")?.click(); });
    expect(container.querySelector('img')?.getAttribute('src')).toContain('friends-greeting');
    const form = container.querySelector("form")!;
    const password = form.elements.namedItem("password") as HTMLInputElement;
    (form.elements.namedItem("email") as HTMLInputElement).value = "test@example.test";
    (form.elements.namedItem("displayName") as HTMLInputElement).value = "Тест";
    password.value = "lowercaseonly";
    act(() => { form.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true })); });
    expect(document.activeElement).toBe(password);
    expect(container.querySelector('[role="alert"]')?.textContent).toContain("Пароль");
    expect(fetchMock).toHaveBeenCalledTimes(1);
  } finally {
    act(() => root.unmount());
    container.remove();
    Reflect.deleteProperty(prototype, "showModal");
    Reflect.deleteProperty(prototype, "close");
    vi.unstubAllGlobals();
  }
});
