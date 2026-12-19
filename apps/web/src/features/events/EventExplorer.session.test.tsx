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
  it("повторяет загрузку оценок после ошибки", async () => {
    const id = "11111111-1111-4111-8111-111111111111";
    const event = { id, title: "Встреча", category: "music", startsAt: "2099-06-01T18:00:00Z",
      endsAt: "2099-06-01T20:00:00Z", venue: "Парк", latitude: 50, longitude: 30,
      visibility: "Public", status: "Published", capacity: 10, organizerId: "22222222-2222-4222-8222-222222222222" };
    let attempts = 0;
    vi.stubGlobal("fetch", vi.fn(async (url: string) => {
      if (url.endsWith("/me")) return new Response(null, { status: 401 });
      if (url.includes("/reviews?")) return ++attempts === 1
        ? new Response(null, { status: 503 }) : Response.json({ items: [], total: 0, eventRatingCount: 0 });
      if (url.endsWith(`/events/${id}`)) return Response.json(event);
      return Response.json({ items: [event], page: 1, pageSize: 20, total: 1 });
    }));
    const prototype = HTMLDialogElement.prototype;
    const showModal = prototype.showModal;
    const close = prototype.close;
    prototype.showModal = function () { this.open = true; };
    prototype.close = function () { this.open = false; };
    container = document.createElement("div");
    document.body.append(container);
    root = createRoot(container);
    try {
      await act(async () => root?.render(<EventExplorer />));
      await act(async () => container?.querySelector<HTMLButtonElement>(".event-card")?.click());
      await act(async () => container?.querySelector<HTMLButtonElement>(".mini-open")?.click());
      const dialog = container.querySelector("dialog.detail-backdrop")!;
      expect(dialog.textContent).toContain("Не удалось загрузить оценки.");
      const retry = [...dialog.querySelectorAll("button")].find(button => button.textContent === "Повторить");
      expect(retry).toBeDefined();
      await act(async () => retry?.click());
      expect(attempts).toBe(2);
      expect(dialog.textContent).not.toContain("Не удалось загрузить оценки.");
    } finally {
      prototype.showModal = showModal;
      prototype.close = close;
    }
  });
  it("не запрашивает сохранённые события без сессии", async () => {
    const fetcher = vi.fn(async (url: string) => url.endsWith("/me")
      ? new Response(null, { status: 401 }) : Response.json({ items: [], page: 1, pageSize: 20, total: 0 }));
    vi.stubGlobal("fetch", fetcher);
    container = document.createElement("div");
    document.body.append(container);
    root = createRoot(container);
    await act(async () => root?.render(<EventExplorer />));
    await act(async () => container?.querySelector<HTMLButtonElement>('[aria-label="Сохранённое"]')?.click());
    expect(fetcher.mock.calls.some(([url]) => url.includes("scope=saved"))).toBe(false);
    expect(container.textContent).toContain("Войдите, чтобы открыть сохранённые события.");
  });

  it("повторяет неудачную страницу без потери предыдущих событий", async () => {
    const event = (id: string) => ({ id, title: id, category: "music", startsAt: "2099-06-01T18:00:00Z",
      latitude: 50, longitude: 30, venue: "Парк", visibility: "Public" });
    let attempts = 0;
    let paginationStarted = false;
    const fetchEvents = vi.fn(async (url: string) => {
      if (url.endsWith("/me")) return new Response(null, { status: 401 });
      if (new URL(url, "http://localhost").searchParams.get("page") === "2") {
        if (!paginationStarted) return new Response(null, { status: 503 });
        attempts += 1;
        return attempts === 1 ? new Response(null, { status: 503 })
          : Response.json({ items: [event("Второе")], page: 2, pageSize: 1, total: 2 });
      }
      return Response.json({ items: [event("Первое")], page: 1, pageSize: 1, total: 2 });
    });
    vi.stubGlobal("fetch", fetchEvents);
    container = document.createElement("div");
    document.body.append(container);
    root = createRoot(container);
    await act(async () => root?.render(<EventExplorer />));
    const button = (label: string) => Array.from(container!.querySelectorAll("button")).find(element => element.textContent === label)!;
    paginationStarted = true;
    await act(async () => button("Показать ещё").click());
    expect(container.textContent).toContain("Не удалось загрузить следующую страницу.");
    await act(async () => button("Повторить").click());
    expect(attempts).toBe(2);
    expect(container.textContent).toContain("Первое");
    expect(container.textContent).toContain("Второе");
  });
  it("закрывает фильтры перед переходом к поиску с клавиатуры", async () => {
    vi.stubGlobal("fetch", vi.fn(async (url: string) => url.endsWith("/me")
      ? new Response(null, { status: 401 }) : Response.json({ items: [], page: 1, pageSize: 20, total: 0 })));
    container = document.createElement("div");
    document.body.append(container);
    root = createRoot(container);
    await act(async () => root?.render(<EventExplorer />));
    const panel = container.querySelector<HTMLElement>("#event-filters")!;
    const hide = vi.fn();
    const matches = vi.spyOn(panel, "matches").mockReturnValue(true);
    Object.defineProperty(panel, "hidePopover", { value: hide });
    await act(async () => window.dispatchEvent(new KeyboardEvent("keydown", { key: "k", ctrlKey: true, cancelable: true })));
    expect(hide).toHaveBeenCalledOnce();
    expect(document.activeElement).toBe(container.querySelector('input[aria-label="Поиск событий"]'));
    matches.mockRestore();
  });

  it("разделяет закрытие фильтров и сброс выбранной категории", async () => {
    vi.stubGlobal("fetch", vi.fn(async (url: string) => url.endsWith("/me")
      ? new Response(null, { status: 401 }) : Response.json({ items: [], page: 1, pageSize: 20, total: 0 })));
    container = document.createElement("div");
    document.body.append(container);
    root = createRoot(container);
    await act(async () => root?.render(<EventExplorer />));
    const panel = container.querySelector("#event-filters")!;
    const button = (label: string) => [...panel.querySelectorAll("button")].find(element => element.textContent === label)!;
    await act(async () => button("Спорт").click());
    const close = panel.querySelector<HTMLButtonElement>('[aria-label="Закрыть фильтры"]')!;
    expect(close.getAttribute("popovertargetaction")).toBe("hide");
    await act(async () => close.click());
    expect(button("Спорт").getAttribute("aria-pressed")).toBe("true");
    await act(async () => button("Сбросить фильтры").click());
    expect(button("Все события").getAttribute("aria-pressed")).toBe("true");
    expect(button("Сбросить фильтры").disabled).toBe(true);
  });

  it("сбрасывает поиск отдельно от пустого каталога", async () => {
    vi.stubGlobal("fetch", vi.fn(async (url: string) => url.endsWith("/me")
      ? new Response(null, { status: 401 }) : Response.json({ items: [], page: 1, pageSize: 20, total: 0 })));
    container = document.createElement("div");
    document.body.append(container);
    root = createRoot(container);
    await act(async () => root?.render(<EventExplorer />));
    const input = container.querySelector<HTMLInputElement>('input[aria-label="Поиск событий"]')!;
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(input, "джаз");
      input.dispatchEvent(new Event("input", { bubbles: true }));
      await new Promise(resolve => setTimeout(resolve, 350));
    });
    expect(container.textContent).toContain("По запросу ничего не найдено");
    const reset = Array.from(container.querySelectorAll("button")).find(element => element.textContent === "Сбросить фильтры")!;
    await act(async () => reset.click());
    expect(input.value).toBe("");
  });

  it("применяет категорию к подборке", async () => {
    const event = { id: "recommended", title: "Концерт", category: "music", startsAt: "2099-06-01T18:00:00Z",
      latitude: 50, longitude: 30, visibility: "Public" };
    vi.stubGlobal("fetch", vi.fn(async (url: string) => url.endsWith("/recommendations")
      ? Response.json([{ event, reasons: [] }]) : url.endsWith("/me") ? new Response(null, { status: 401 })
        : Response.json({ items: [], page: 1, pageSize: 20, total: 0 })));
    container = document.createElement("div");
    document.body.append(container);
    root = createRoot(container);
    await act(async () => root?.render(<EventExplorer />));
    const button = Array.from(container.querySelectorAll("button")).find(element => element.textContent === "Подборка для меня")!;
    await act(async () => button.click());
    expect(container.textContent).toContain("Концерт");
    const sport = Array.from(container.querySelectorAll("button")).find(element => element.textContent === "Спорт")!;
    await act(async () => sport.click());
    expect(container.querySelector(".event-card")).toBeNull();
    await act(async () => button.click());
    expect(button.textContent).toBe("Подборка для меня");
  });

  it("объясняет пустую подборку и возвращает к событиям", async () => {
    vi.stubGlobal("fetch", vi.fn(async (url: string) => url.endsWith("/recommendations")
      ? Response.json([]) : url.endsWith("/me") ? new Response(null, { status: 401 })
        : Response.json({ items: [], page: 1, pageSize: 20, total: 0 })));
    container = document.createElement("div");
    document.body.append(container);
    root = createRoot(container);
    await act(async () => root?.render(<EventExplorer />));
    const button = Array.from(container.querySelectorAll("button")).find(element => element.textContent === "Подборка для меня")!;
    await act(async () => button.click());
    expect(container.textContent).toContain("Пока нет подходящих рекомендаций");
    const back = Array.from(container.querySelectorAll("button")).find(element => element.textContent === "К событиям рядом")!;
    await act(async () => back.click());
    expect(button.textContent).toBe("Подборка для меня");
  });

  it("предлагает вход при истёкшей сессии подборки", async () => {
    vi.stubGlobal("fetch", vi.fn(async (url: string) => url.endsWith("/recommendations") || url.endsWith("/me")
      ? new Response(null, { status: 401 })
      : Response.json({ items: [], page: 1, pageSize: 20, total: 0 })));
    container = document.createElement("div");
    document.body.append(container);
    root = createRoot(container);
    await act(async () => root?.render(<EventExplorer />));
    const button = Array.from(container.querySelectorAll("button")).find(element => element.textContent === "Подборка для меня")!;
    await act(async () => button.click());
    expect(container.textContent).toContain("Войдите снова, чтобы открыть подборку.");
    expect(Array.from(container.querySelectorAll("button")).some(element => element.textContent === "Войти")).toBe(true);
  });

  it("показывает причины и события подборки вне загруженной страницы", async () => {
    const event = { id: "recommended", title: "Концерт", category: "music", startsAt: "2099-06-01T18:00:00Z",
      latitude: 50, longitude: 30, visibility: "Public" };
    vi.stubGlobal("fetch", vi.fn(async (url: string) => url.endsWith("/recommendations")
      ? Response.json([{ event, reasons: [{ code: "category_match" }], feedback: null }])
      : url.endsWith("/me") ? new Response(null, { status: 401 })
        : Response.json({ items: [], page: 1, pageSize: 20, total: 0 })));
    container = document.createElement("div");
    document.body.append(container);
    root = createRoot(container);
    await act(async () => root?.render(<EventExplorer />));
    const button = Array.from(container.querySelectorAll("button")).find(element => element.textContent === "Подборка для меня")!;
    await act(async () => button.click());
    expect(container.textContent).toContain("Концерт");
    expect(container.textContent).toContain("Совпадает с вашим интересом: Музыка");
    expect(container.textContent).toContain("Не интересно");
  });

  it("отменяет подборку при возврате ко всем событиям", async () => {
    let signal: AbortSignal | undefined;
    let finish: ((response: Response) => void) | undefined;
    vi.stubGlobal("fetch", vi.fn((url: string, options?: RequestInit) => {
      if (url.endsWith("/recommendations")) {
        signal = options?.signal ?? undefined;
        return new Promise<Response>(resolve => { finish = resolve; });
      }
      return Promise.resolve(url.endsWith("/me") ? new Response(null, { status: 401 })
        : Response.json({ items: [], page: 1, pageSize: 20, total: 0 }));
    }));
    container = document.createElement("div");
    document.body.append(container);
    root = createRoot(container);
    await act(async () => root?.render(<EventExplorer />));
    const button = Array.from(container.querySelectorAll("button")).find(element => element.textContent === "Подборка для меня")!;
    await act(async () => button.click());
    await act(async () => button.click());
    expect(signal?.aborted).toBe(true);
    await act(async () => finish?.(Response.json([{ event: { id: "old" } }])));
    expect(button.textContent).toBe("Подборка для меня");
    expect(button.getAttribute("aria-pressed")).toBe("false");
  });
  it("возвращает фокус к переключателю карты после закрытия предпросмотра", async () => {
    const event = { id: "event-1", title: "Встреча", category: "gathering", startsAt: "2099-06-01T18:00:00Z", venue: "Парк", latitude: 50, longitude: 30 };
    vi.stubGlobal("fetch", vi.fn(async (url: string) => url.endsWith("/me")
      ? new Response(null, { status: 401 })
      : Response.json({ items: [event], page: 1, pageSize: 20, total: 1 })));
    container = document.createElement("div");
    document.body.append(container);
    root = createRoot(container);
    await act(async () => root?.render(<EventExplorer />));
    const card = container.querySelector<HTMLButtonElement>(".event-card")!;
    vi.spyOn(card, "getClientRects").mockReturnValue({ length: 0 } as DOMRectList);
    await act(async () => card.click());
    const close = container.querySelector<HTMLButtonElement>('[aria-label="Закрыть предпросмотр"]')!;
    close.focus();
    await act(async () => close.click());
    expect(container.querySelector(".map-selected")).toBeNull();
    expect(document.activeElement).toBe(container.querySelector('[aria-label="Карта"]'));
    vi.restoreAllMocks();
  });

  it("не предлагает участие в заполненном событии", async () => {
    const event = { id: "full", title: "Встреча", category: "gathering", startsAt: "2099-06-01T18:00:00Z",
      endsAt: "2099-06-01T20:00:00Z", venue: "Парк", latitude: 50, longitude: 30, attendeesCount: 5, capacity: 5 };
    const prototype = HTMLDialogElement.prototype;
    const showModal = prototype.showModal;
    const close = prototype.close;
    prototype.showModal = function () { this.open = true; };
    prototype.close = function () { this.open = false; };
    vi.stubGlobal("fetch", vi.fn(async (url: string) => url.endsWith("/me")
      ? new Response(null, { status: 401 })
      : new Response(JSON.stringify({ items: [event], page: 1, pageSize: 20, total: 1 }))));
    container = document.createElement("div");
    document.body.append(container);
    root = createRoot(container);
    try {
      await act(async () => root?.render(<EventExplorer />));
      await act(async () => container?.querySelector<HTMLButtonElement>(".event-card")?.click());
      await act(async () => container?.querySelector<HTMLButtonElement>(".mini-open")?.click());
      const dialog = container.querySelector("dialog.detail-backdrop");
      expect(dialog?.textContent).toContain("Свободных мест нет.");
      expect(dialog?.textContent).not.toContain("Запросить участие");
    } finally {
      prototype.showModal = showModal;
      prototype.close = close;
    }
  });

  it("применяет порядок из фильтров к списку событий", async () => {
    const fetchEvents = vi.fn(async (url: string) => url.endsWith("/me")
      ? new Response(null, { status: 401 })
      : new Response(JSON.stringify({ items: [], page: 1, pageSize: 20, total: 0 })));
    vi.stubGlobal("fetch", fetchEvents);
    container = document.createElement("div");
    document.body.append(container);
    root = createRoot(container);
    await act(async () => root?.render(<EventExplorer />));
    const sort = container.querySelector<HTMLSelectElement>("#event-filters select")!;
    expect(sort.closest("label")?.textContent).toContain("Порядок событий");
    await act(async () => {
      sort.value = "latest";
      sort.dispatchEvent(new Event("change", { bubbles: true }));
    });
    expect(fetchEvents.mock.calls.some(([url]) => new URL(url, "http://localhost").searchParams.get("sort") === "latest")).toBe(true);
    expect(container.querySelector<HTMLSelectElement>('[aria-label="Сортировка событий"]')?.value).toBe("latest");
  });

  it("после сброса поиска возвращает результаты и убирает пустое состояние", async () => {
    const event = { id: "event-1", title: "Встреча", category: "gathering", startsAt: "2099-06-01T18:00:00Z", venue: "Парк", latitude: 50, longitude: 30 };
    const fetchEvents = vi.fn(async (url: string) => {
      if (url.endsWith("/me")) return new Response(null, { status: 401 });
      const query = new URL(url, "http://localhost").searchParams.get("q");
      return new Response(JSON.stringify({ items: query ? [] : [event], page: 1, pageSize: 20, total: query ? 0 : 1 }));
    });
    vi.stubGlobal("fetch", fetchEvents);
    container = document.createElement("div");
    document.body.append(container);
    root = createRoot(container);
    await act(async () => root?.render(<EventExplorer />));
    const input = container.querySelector<HTMLInputElement>('input[aria-label="Поиск событий"]')!;
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(input, "нет совпадений");
      input.dispatchEvent(new Event("input", { bubbles: true }));
    });
    await act(async () => { await new Promise(resolve => setTimeout(resolve, 350)); });
    const reset = Array.from(container.querySelectorAll<HTMLButtonElement>("button")).find(button => button.textContent === "Сбросить фильтры");
    expect(reset).toBeDefined();
    await act(async () => reset?.click());
    expect(input.value).toBe("");
    expect(container.querySelector(".event-card")?.textContent).toContain("Встреча");
    expect(container.textContent).not.toContain("Не нашли событий по этим условиям");
    expect(fetchEvents.mock.calls.some(([url]) => url.includes("q="))).toBe(true);
  });

  it("закрывает пустую плашку без сброса категории и показывает её при смене фильтра", async () => {
    vi.stubGlobal("fetch", vi.fn(async (url: string) => {
      if (url.endsWith("/me")) return new Response(null, { status: 401 });
      return new Response(JSON.stringify({ items: [], page: 1, pageSize: 20, total: 0 }));
    }));
    container = document.createElement("div");
    document.body.append(container);
    root = createRoot(container);
    await act(async () => root?.render(<EventExplorer />));
    const button = (label: string) => Array.from(container!.querySelectorAll<HTMLButtonElement>("button")).find(element => element.textContent === label);
    await act(async () => button("Спорт")?.click());
    const close = container.querySelector<HTMLButtonElement>('button[aria-label="Закрыть сообщение"]')!;
    expect(close).toBeTruthy();
    await act(async () => close.click());
    expect(container.querySelector(".discovery-state")).toBeNull();
    expect(button("Спорт")?.getAttribute("aria-pressed")).toBe("true");
    await act(async () => button("Музыка")?.click());
    expect(container.querySelector(".discovery-state")).toBeTruthy();
    expect(button("Музыка")?.getAttribute("aria-pressed")).toBe("true");
  });

  it("сбрасывает категорию и повторно загружает события", async () => {
    const event = { id: "event-1", title: "Встреча", category: "gathering", startsAt: "2099-06-01T18:00:00Z", venue: "Парк", latitude: 50, longitude: 30 };
    vi.stubGlobal("fetch", vi.fn(async (url: string) => {
      if (url.endsWith("/me")) return new Response(null, { status: 401 });
      const filtered = new URL(url, "http://localhost").searchParams.has("category");
      return new Response(JSON.stringify({ items: filtered ? [] : [event], page: 1, pageSize: 20, total: filtered ? 0 : 1 }));
    }));
    container = document.createElement("div");
    document.body.append(container);
    root = createRoot(container);
    await act(async () => root?.render(<EventExplorer />));
    const button = (label: string) => Array.from(container!.querySelectorAll<HTMLButtonElement>("button")).find(element => element.textContent === label);
    await act(async () => button("Спорт")?.click());
    expect(container.textContent).toContain("Не нашли событий по этим условиям");
    await act(async () => button("Сбросить фильтры")?.click());
    expect(button("Все события")?.getAttribute("aria-pressed")).toBe("true");
    expect(container.querySelector(".event-card")?.textContent).toContain("Встреча");
  });

  it("обновляет сохранённую выдачу после удаления события", async () => {
    const prototype = HTMLDialogElement.prototype;
    const showModal = prototype.showModal;
    const close = prototype.close;
    prototype.showModal = function () { this.open = true; };
    prototype.close = function () { this.open = false; };
    const event = { id: "first", title: "Первая встреча", category: "gathering", startsAt: "2099-06-01T18:00:00Z", latitude: 50, longitude: 30, isSaved: true };
    const next = { ...event, id: "next", title: "Следующая встреча" };
    let removed = false;
    const fetcher = vi.fn(async (url: string, options?: RequestInit) => {
      if (url.endsWith("/me")) return Response.json({ id: "user-1", displayName: "Анна", email: "a@example.test", roles: [] });
      if (url.endsWith("/auth/csrf")) return Response.json({ token: "token" });
      if (url.endsWith("/saved") && options?.method === "DELETE") {
        removed = true;
        return new Response(null, { status: 204 });
      }
      return Response.json({ items: removed ? [next] : [event], page: 1, pageSize: 1, total: removed ? 1 : 2 });
    });
    vi.stubGlobal("fetch", fetcher);
    container = document.createElement("div");
    document.body.append(container);
    root = createRoot(container);
    try {
      await act(async () => root?.render(<EventExplorer />));
      await act(async () => container?.querySelector<HTMLButtonElement>('[aria-label="Сохранённое"]')?.click());
      await act(async () => container?.querySelector<HTMLButtonElement>(".event-card")?.click());
      const remove = Array.from(container.querySelectorAll("button")).find(button => button.textContent === "Убрать из сохранённого")!;
      await act(async () => remove.click());
      expect(container.querySelector(".event-card")?.textContent).toContain("Следующая встреча");
      expect(container.querySelector(".results-heading")?.textContent).toContain("Показано 1 из 1");
      expect(container.querySelector('dialog[open]')?.textContent).toContain("Сохранить событие");
    } finally {
      prototype.showModal = showModal;
      prototype.close = close;
    }
  });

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
      vi.spyOn(card, "getClientRects").mockReturnValue([{}] as unknown as DOMRectList);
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

  it("возвращает фокус в поиск, если открывшая кнопка скрылась", async () => {
    const prototype = HTMLDialogElement.prototype;
    const showModal = prototype.showModal;
    const close = prototype.close;
    prototype.showModal = function () { this.open = true; };
    prototype.close = function () { this.open = false; };
    const event = { id: "event-1", title: "Встреча", category: "gathering", startsAt: "2099-06-01T18:00:00Z", venue: "Парк", latitude: 50, longitude: 30 };
    vi.stubGlobal("fetch", vi.fn(async (url: string) => url.endsWith("/me")
      ? new Response(null, { status: 401 })
      : Response.json({ items: [event], page: 1, pageSize: 20, total: 1 })));
    container = document.createElement("div");
    document.body.append(container);
    root = createRoot(container);
    try {
      await act(async () => root?.render(<EventExplorer />));
      const card = container.querySelector<HTMLButtonElement>(".event-card")!;
      card.focus();
      await act(async () => card.click());
      await act(async () => container?.querySelector<HTMLButtonElement>(".mini-open")?.click());
      await act(async () => container?.querySelector<HTMLButtonElement>('dialog[open] [aria-label="Закрыть"]')?.click());
      expect(document.activeElement).toBe(container.querySelector('input[aria-label="Поиск событий"]'));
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
    expect(container.querySelector('.discovery-loading-list[role="status"]')?.textContent).toContain("Загружаем события");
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
    expect(document.activeElement).toBe(container.querySelector('input[aria-label="Поиск событий"]'));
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
