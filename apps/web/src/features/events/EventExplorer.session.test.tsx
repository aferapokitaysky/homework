// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import { EventExplorer } from "./EventExplorer";

vi.hoisted(() => { vi.stubEnv("NEXT_PUBLIC_API_BASE_URL", "/api/v1"); });
vi.mock("next/dynamic", () => ({ default: () => () => null }));
vi.mock("@/features/notifications/NotificationInbox", () => ({ NotificationInbox: () => null }));
vi.mock("@/features/notifications/ParticipationDecisionToast", () => ({ ParticipationDecisionToast: () => null }));
vi.mock("@/features/account/Account", () => ({
  Auth: ({ onUser }: { onUser: (user: { id: string; displayName: string; email: string; roles: string[] }) => void }) =>
    <button onClick={() => onUser({ id: "user-1", displayName: "Анна", email: "a@example.test", roles: [] })}>Войти сейчас</button>,
  Profile: () => null,
}));

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
let root: Root | undefined;
let container: HTMLDivElement | undefined;

afterEach(() => {
  if (root) act(() => root?.unmount());
  container?.remove();
  root = undefined;
  container = undefined;
  vi.unstubAllGlobals();
});

describe("сессия каталога", () => {
  it("возвращает фокус на сохранённую карточку после закрытия", async () => {
    const prototype = HTMLDialogElement.prototype;
    const showModal = prototype.showModal;
    const close = prototype.close;
    prototype.showModal = function () { this.open = true; };
    prototype.close = function () { this.open = false; };
    const event = { id: "event-1", title: "Встреча", category: "gathering", startsAt: "2099-06-01T18:00:00Z", venue: "Парк", latitude: 50, longitude: 30, isSaved: true };
    vi.stubGlobal("fetch", vi.fn(async (url: string) => url.endsWith("/me")
      ? new Response(JSON.stringify({ id: "user-1", displayName: "Анна", email: "a@example.test", roles: [] }))
      : new Response(JSON.stringify({ items: [event], page: 1, pageSize: 20, total: 1 }))));
    container = document.createElement("div");
    document.body.append(container);
    root = createRoot(container);
    try {
      await act(async () => root?.render(<EventExplorer />));
      await act(async () => container?.querySelector<HTMLButtonElement>('[aria-label="Сохранённое"]')?.click());
      const card = container.querySelector<HTMLButtonElement>(".event-card")!;
      card.focus();
      await act(async () => card.click());
      expect(container.querySelector("dialog[open]")).not.toBeNull();
      await act(async () => container?.querySelector<HTMLButtonElement>('dialog[open] [aria-label="Закрыть"]')?.click());
      expect(document.activeElement).toBe(card);
    } finally {
      prototype.showModal = showModal;
      prototype.close = close;
    }
  });

  it("сохраняет заголовок списка при переключении во время загрузки", async () => {
    let finishEvents!: (response: Response) => void;
    const pendingEvents = new Promise<Response>(resolve => { finishEvents = resolve; });
    vi.stubGlobal("fetch", vi.fn((url: string) => url.endsWith("/me")
      ? Promise.resolve(new Response(null, { status: 401 })) : pendingEvents));
    container = document.createElement("div");
    document.body.append(container);
    root = createRoot(container);
    await act(async () => root?.render(<EventExplorer />));
    await act(async () => container?.querySelector<HTMLButtonElement>('[aria-label="Список"]')?.click());
    expect(container.querySelector(".results-layout--map-state")).toBeNull();
    expect(container.querySelector(".results-heading h2")?.textContent).toBe("События рядом");
    expect(container.querySelector('.state-card[role="status"]')?.textContent).toContain("Загружаем события");
    await act(async () => finishEvents(new Response(JSON.stringify({ items: [], page: 1, pageSize: 20, total: 0 }))));
  });

  it("показывает пустое состояние после повторной загрузки с теми же условиями", async () => {
    vi.stubGlobal("fetch", vi.fn(async (url: string) => url.endsWith("/me")
      ? new Response(null, { status: 401 })
      : new Response(JSON.stringify({ items: [], page: 1, pageSize: 20, total: 0 }))));
    container = document.createElement("div");
    document.body.append(container);
    root = createRoot(container);
    await act(async () => root?.render(<EventExplorer />));
    const close = () => container?.querySelector<HTMLButtonElement>('[aria-label="Закрыть сообщение"]');
    expect(close()).not.toBeNull();
    await act(async () => close()?.click());
    expect(close()).toBeNull();
    const sort = container.querySelector<HTMLSelectElement>('[aria-label="Сортировка событий"]')!;
    await act(async () => {
      sort.value = "latest";
      sort.dispatchEvent(new Event("change", { bubbles: true }));
    });
    expect(close()).not.toBeNull();
  });

  it("переключает карту и список с сохранением состояния переключателя", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response(null, { status: 401 })));
    container = document.createElement("div");
    document.body.append(container);
    root = createRoot(container);
    await act(async () => root?.render(<EventExplorer />));
    const map = container.querySelector<HTMLButtonElement>('[aria-label="Карта"]');
    const list = container.querySelector<HTMLButtonElement>('[aria-label="Список"]');
    expect(map?.getAttribute("aria-pressed")).toBe("true");
    await act(async () => list?.click());
    expect(list?.getAttribute("aria-pressed")).toBe("true");
    expect(container.querySelector(".results-layout--list-mode")).not.toBeNull();
    await act(async () => map?.click());
    expect(map?.getAttribute("aria-pressed")).toBe("true");
    expect(container.querySelector(".results-layout--list-mode")).toBeNull();
  });

  it("возвращает фокус к поиску из раздела идей", async () => {
    const scrollTo = vi.spyOn(window, "scrollTo").mockImplementation(() => {});
    vi.stubGlobal("fetch", vi.fn(async () => new Response(null, { status: 401 })));
    container = document.createElement("div");
    document.body.append(container);
    root = createRoot(container);
    await act(async () => root?.render(<EventExplorer />));
    await act(async () => container?.querySelector<HTMLButtonElement>('[aria-label="Идеи для города"]')?.click());
    expect(container.querySelector('[aria-label="Поиск событий"]')).toBeNull();
    await act(async () => {
      window.dispatchEvent(new KeyboardEvent("keydown", { key: "k", ctrlKey: true, cancelable: true }));
    });
    expect(document.activeElement).toBe(container.querySelector('input[aria-label="Поиск событий"]'));
    scrollTo.mockRestore();
  });

  it("не сбрасывает вход при позднем ответе проверки сессии", async () => {
    let finishSession!: (response: Response) => void;
    const pendingSession = new Promise<Response>(resolve => { finishSession = resolve; });
    vi.stubGlobal("fetch", vi.fn((url: string) => {
      if (url.endsWith("/me")) return pendingSession;
      return Promise.resolve(new Response(JSON.stringify({ items: [], page: 1, pageSize: 20, total: 0 })));
    }));
    container = document.createElement("div");
    document.body.append(container);
    root = createRoot(container);
    await act(async () => root?.render(<EventExplorer />));
    await act(async () => container?.querySelector<HTMLButtonElement>('[aria-label="Войти в аккаунт"]')?.click());
    const login = Array.from(container.querySelectorAll("button")).find(button => button.textContent === "Войти сейчас");
    expect(login).toBeDefined();
    await act(async () => login?.click());
    await act(async () => finishSession(new Response(null, { status: 401 })));
    expect(container.querySelector('[aria-label="Открыть профиль Анна"]')).not.toBeNull();
  });
});
