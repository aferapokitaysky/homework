// @vitest-environment jsdom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { expect, it, vi } from "vitest";
import { ModerationHistory } from "./ModerationHistory";
import { listModerationHistory } from "./reports";

vi.mock("./reports", async importOriginal => ({
  ...await importOriginal<typeof import("./reports")>(),
  listModerationHistory: vi.fn(),
}));
Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

it("возвращается на последнюю доступную страницу при сокращении истории", async () => {
  const first = { items: [{ id: "a", reportId: "r", actorId: "u", oldStatus: "Open" as const, newStatus: "Resolved" as const, createdAt: "2026-01-01T00:00:00Z" }], page: 1, pageSize: 10, total: 11 };
  vi.mocked(listModerationHistory).mockReset().mockResolvedValueOnce(first)
    .mockResolvedValueOnce({ ...first, items: [], page: 2, total: 10 })
    .mockResolvedValueOnce({ ...first, total: 10 });
  const container = document.createElement("div");
  document.body.append(container);
  const root = createRoot(container);
  try {
    await act(async () => root.render(<ModerationHistory reportId="r" />));
    const details = container.querySelector("details")!;
    await act(async () => { details.open = true; details.dispatchEvent(new Event("toggle")); });
    await act(async () => container.querySelector<HTMLButtonElement>('[aria-label="Следующая страница"]')!.click());
    expect(vi.mocked(listModerationHistory).mock.calls.map(call => call[1])).toEqual([1, 2, 1]);
    expect(container.textContent).toContain("ID модератора");
    expect(container.textContent).not.toContain("История решений пока пуста.");
  } finally {
    act(() => root.unmount());
    container.remove();
  }
});

it("повторяет страницу истории после ошибки перехода", async () => {
  const first = { items: [{ id: "a", reportId: "r", actorId: "u", oldStatus: "Open" as const, newStatus: "Resolved" as const, createdAt: "2026-01-01T00:00:00Z" }], page: 1, pageSize: 10, total: 11 };
  vi.mocked(listModerationHistory).mockResolvedValueOnce(first).mockRejectedValueOnce(new Error("offline"))
    .mockResolvedValueOnce({ ...first, page: 2 });
  const container = document.createElement("div");
  document.body.append(container);
  const root = createRoot(container);
  try {
    await act(async () => root.render(<ModerationHistory reportId="r" />));
    const details = container.querySelector("details")!;
    await act(async () => { details.open = true; details.dispatchEvent(new Event("toggle")); });
    await act(async () => container.querySelector<HTMLButtonElement>('[aria-label="Следующая страница"]')!.click());
    const retry = [...container.querySelectorAll("button")].find(button => button.textContent?.includes("Повторить"))!;
    await act(async () => retry.click());
    expect(vi.mocked(listModerationHistory).mock.calls[2]?.[1]).toBe(2);
    expect(container.textContent).toContain("Страница 2 из 2");
  } finally {
    act(() => root.unmount());
    container.remove();
  }
});
