// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import { MyReviewHistory } from "./MyReviewHistory";


Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

let root: Root | undefined;
let container: HTMLDivElement | undefined;

afterEach(() => {
  if (root) act(() => root?.unmount());
  root = undefined;
  container?.remove();
  container = undefined;
  vi.unstubAllGlobals();
});

describe("история личных отзывов", () => {
  it("показывает состояние загрузки до ответа сервера", async () => {
    const response = deferred<Response>();
    vi.stubGlobal("fetch", vi.fn(() => response.promise));
    await mount();

    expect(container?.textContent).toContain("Загружаем историю отзывов…");
    expect(container?.querySelector("section")?.getAttribute("aria-busy")).toBe("true");

    await act(async () => response.resolve(pageResponse([], 1, 0)));
  });

  it("сообщает об ошибке и даёт повторить запрос", async () => {
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(new Response("{}", { status: 503, headers: { "Content-Type": "application/json" } }))
      .mockResolvedValueOnce(pageResponse([], 1, 0));
    vi.stubGlobal("fetch", fetchMock);
    await mount();
    await flush();

    expect(container?.querySelector('[role="alert"]')?.textContent).toContain("Не удалось выполнить запрос");
    await click('button:not([aria-label])');
    await flush();
    expect(container?.textContent).toContain("Вы ещё не оставляли отзывы.");
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it("показывает empty state для пустой личной истории", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(pageResponse([], 1, 0)));
    await mount();
    await flush();

    expect(container?.textContent).toContain("Вы ещё не оставляли отзывы.");
    expect(container?.querySelector('[aria-label="Страницы моих отзывов"]')).toBeNull();
  });

  it("переходит на следующую страницу и отображает личные оценки отдельно от публичного каталога", async () => {
    const tenReviews = Array.from({ length: 10 }, (_, index) => makeReview(`review-${index}`, `Отзыв ${index}`));
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(pageResponse(tenReviews, 1, 11))
      .mockResolvedValueOnce(pageResponse([makeReview("review-10", "Личная запись")], 2, 11));
    vi.stubGlobal("fetch", fetchMock);
    await mount();
    await flush();

    expect(container?.textContent).toContain("Видно только вам");
    expect(container?.textContent).toContain("Событие: 4/5");
    expect(container?.textContent).toContain("Организатор: 5/5");
    expect(container?.textContent).not.toContain("На модерации");
    expect(container?.querySelector("h3 a")?.getAttribute("href")).toContain("/events/");
    expect(container?.textContent).toContain("Страница 1 из 2");
    await click('[aria-label="Следующая страница"]');
    await flush();

    expect(fetchMock.mock.calls[1]?.[0]).toBe("/api/v1/me/reviews?page=2&pageSize=10");
    expect(container?.textContent).toContain("Личная запись");
    expect(container?.textContent).toContain("Страница 2 из 2");
    expect(container?.querySelector('[aria-label="Следующая страница"]')?.hasAttribute("disabled")).toBe(true);
  });

  it("повторяет запрошенную страницу после ошибки перехода", async () => {
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(pageResponse([makeReview("first", "Первая запись")], 1, 11))
      .mockResolvedValueOnce(new Response("{}", { status: 503 }))
      .mockResolvedValueOnce(pageResponse([makeReview("last", "Последняя запись")], 2, 11));
    vi.stubGlobal("fetch", fetchMock);
    await mount();
    await flush();
    await click('[aria-label="Следующая страница"]');
    await flush();
    expect(container?.querySelector('[role="alert"]')).not.toBeNull();
    expect(container?.textContent).toContain("Первая запись");
    await click('button:not([aria-label])');
    await flush();
    expect(fetchMock.mock.calls[2]?.[0]).toBe("/api/v1/me/reviews?page=2&pageSize=10");
    expect(container?.textContent).toContain("Последняя запись");
  });
});

async function mount() {
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
  await act(async () => root?.render(<MyReviewHistory />));
}

async function flush() {
  await act(async () => {
    await Promise.resolve();
    await Promise.resolve();
  });
}

async function click(selector: string) {
  const button = container?.querySelector<HTMLButtonElement>(selector);
  if (!button) throw new Error(`Не найдена кнопка ${selector}`);
  await act(async () => button.click());
}

function pageResponse(items: unknown[], page: number, total: number) {
  return new Response(JSON.stringify({ items, page, pageSize: 10, total }), {
    headers: { "Content-Type": "application/json" },
  });
}

function makeReview(id: string, title: string) {
  return {
    id,
    eventId: `event-${id}`,
    title,
    category: "Настольные игры",
    startsAt: "2026-12-12T16:00:00Z",
    eventRating: 4,
    organizerRating: 5,
    comment: "Хорошая организация",
    visibility: "Private",
    moderationStatus: "Pending",
    createdAt: "2026-12-13T10:00:00Z",
    updatedAt: "2026-12-13T10:00:00Z",
  };
}

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((complete) => { resolve = complete; });
  return { promise, resolve };
}
