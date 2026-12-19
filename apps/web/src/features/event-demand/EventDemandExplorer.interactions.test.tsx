// @vitest-environment jsdom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { expect, it, vi } from "vitest";
import { request, type User } from "@/lib/http";
import { EventDemandExplorer } from "./EventDemandExplorer";

vi.mock("@/lib/http", () => ({ request: vi.fn(), errorText: () => "Не удалось сохранить голос.", RequestError: class extends Error {} }));
Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

it("не показывает устаревший ответ после смены категории", async () => {
  let finishOld: () => void = () => {};
  vi.mocked(request).mockReturnValueOnce(new Promise(resolve => {
    finishOld = () => resolve({ items: [{ id: "old", title: "Устаревшая идея", category: "gathering", city: "Киев", voteCount: 0, hasVoted: false, createdAt: "2026-01-01T00:00:00Z" }], page: 1, pageSize: 20, total: 1 });
  }));
  vi.mocked(request).mockResolvedValueOnce({ items: [], page: 1, pageSize: 20, total: 0 });
  const container = document.createElement("div");
  document.body.append(container);
  const root = createRoot(container);
  try {
    await act(async () => root.render(<EventDemandExplorer user={null} onRequestAuth={vi.fn()} />));
    const category = container.querySelector<HTMLSelectElement>("#demand-category-filter")!;
    await act(async () => {
      category.value = "music";
      category.dispatchEvent(new Event("change", { bubbles: true }));
    });
    const signal = vi.mocked(request).mock.calls[0][3] as AbortSignal;
    expect(signal.aborted).toBe(true);
    await act(async () => finishOld());
    expect(container.textContent).toContain("Пока таких идей нет");
    expect(container.textContent).not.toContain("Устаревшая идея");
  } finally {
    act(() => root.unmount());
    container.remove();
    vi.mocked(request).mockReset();
  }
});

it("сохраняет черновик идеи после ошибки и не отправляет его дважды", async () => {
  let reject: () => void = () => {};
  vi.mocked(request).mockResolvedValueOnce({ items: [], page: 1, pageSize: 20, total: 0 });
  vi.mocked(request).mockReturnValueOnce(new Promise((_, fail) => { reject = () => fail(new Error("Сбой")); }));
  vi.mocked(request).mockResolvedValueOnce({});
  const container = document.createElement("div");
  document.body.append(container);
  const root = createRoot(container);
  try {
    await act(async () => root.render(<EventDemandExplorer user={{ id: "user-1" } as User} onRequestAuth={vi.fn()} />));
    const form = container.querySelector("form")!;
    const title = form.querySelector<HTMLInputElement>("#demand-title")!;
    const city = form.querySelector<HTMLInputElement>("#demand-city")!;
    const change = (input: HTMLInputElement, value: string) => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(input, value);
      input.dispatchEvent(new Event("input", { bubbles: true }));
    };
    const submit = () => form.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
    act(() => { change(title, "Настольные игры"); change(city, "Киев"); });
    act(() => { submit(); submit(); });
    expect(title.disabled && city.disabled).toBe(true);
    expect(vi.mocked(request).mock.calls.filter(([, method]) => method === "POST")).toHaveLength(1);
    await act(async () => reject());
    expect(title.disabled).toBe(false);
    expect(title.value).toBe("Настольные игры");
    expect(city.value).toBe("Киев");
    expect(form.querySelector('[role="alert"]')).not.toBeNull();
    await act(async () => { submit(); });
    expect(title.value).toBe("");
  } finally {
    act(() => root.unmount());
    container.remove();
    vi.mocked(request).mockReset();
  }
});

it("блокирует все голоса до ответа и восстанавливает счётчик при ошибке", async () => {
  const demands = ["first", "second"].map(id => ({ id, title: id, category: "music", city: "Киев", voteCount: 2, hasVoted: false, createdAt: "2026-01-01T00:00:00Z" }));
  let fail: () => void = () => {};
  vi.mocked(request).mockResolvedValueOnce({ items: demands, page: 1, pageSize: 20, total: 2 });
  vi.mocked(request).mockReturnValueOnce(new Promise((_, reject) => { fail = () => reject(new Error("Сбой")); }));
  const container = document.createElement("div");
  document.body.append(container);
  const root = createRoot(container);
  try {
    await act(async () => root.render(<EventDemandExplorer user={{ id: "user-1" } as User} onRequestAuth={vi.fn()} />));
    const votes = () => [...container.querySelectorAll<HTMLButtonElement>('button[aria-pressed]')];
    expect(votes()).toHaveLength(2);
    act(() => { votes()[0].click(); votes()[1].click(); });
    expect(vi.mocked(request).mock.calls.filter(([, method]) => method === "PUT")).toHaveLength(1);
    expect(votes().every(button => button.disabled)).toBe(true);
    expect(votes()[0].getAttribute("aria-pressed")).toBe("true");
    await act(async () => fail());
    expect(votes().every(button => !button.disabled)).toBe(true);
    expect(votes()[0].getAttribute("aria-pressed")).toBe("false");
    expect(container.querySelector('[role="alert"]')?.textContent).toContain("Не удалось сохранить голос");
  } finally {
    act(() => root.unmount());
    container.remove();
    vi.mocked(request).mockReset();
  }
});

it("не переносит ошибку голоса в новую категорию", async () => {
  const demand = { id: "first", title: "Встреча", category: "music", city: "Киев", voteCount: 2, hasVoted: false, createdAt: "2026-01-01T00:00:00Z" };
  let fail: () => void = () => {};
  vi.mocked(request).mockResolvedValueOnce({ items: [demand], page: 1, pageSize: 20, total: 1 });
  vi.mocked(request).mockReturnValueOnce(new Promise((_, reject) => { fail = () => reject(new Error("Сбой")); }));
  vi.mocked(request).mockResolvedValueOnce({ items: [], page: 1, pageSize: 20, total: 0 });
  const container = document.createElement("div");
  document.body.append(container);
  const root = createRoot(container);
  try {
    await act(async () => root.render(<EventDemandExplorer user={{ id: "user-1" } as User} onRequestAuth={vi.fn()} />));
    await act(async () => container.querySelector<HTMLButtonElement>("button[aria-pressed]")!.click());
    const signal = vi.mocked(request).mock.calls[1][3] as AbortSignal;
    const category = container.querySelector<HTMLSelectElement>("#demand-category-filter")!;
    await act(async () => { category.value = "sport"; category.dispatchEvent(new Event("change", { bubbles: true })); });
    expect(signal.aborted).toBe(true);
    await act(async () => fail());
    expect(container.querySelector('[role="alert"]')).toBeNull();
    expect(container.textContent).toContain("Пока таких идей нет");
  } finally {
    act(() => root.unmount());
    container.remove();
    vi.mocked(request).mockReset();
  }
});

it("показывает ошибки рядом с полями и фокусирует первое неверное поле", async () => {
  vi.mocked(request).mockResolvedValueOnce({ items: [], page: 1, pageSize: 20, total: 0 });
  const container = document.createElement("div");
  document.body.append(container);
  const root = createRoot(container);
  try {
    await act(async () => root.render(<EventDemandExplorer user={{ id: "user-1" } as User} onRequestAuth={vi.fn()} />));
    const form = container.querySelector("form")!;
    await act(async () => { form.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true })); });
    const title = form.querySelector<HTMLInputElement>("#demand-title")!;
    const city = form.querySelector<HTMLInputElement>("#demand-city")!;
    expect(document.activeElement).toBe(title);
    for (const field of [title, city]) {
      expect(field.getAttribute("aria-invalid")).toBe("true");
      expect(document.getElementById(field.getAttribute("aria-describedby")!)).not.toBeNull();
    }
    expect(vi.mocked(request).mock.calls.filter(([, method]) => method === "POST")).toHaveLength(0);
  } finally {
    act(() => root.unmount());
    container.remove();
    vi.mocked(request).mockReset();
  }
});
