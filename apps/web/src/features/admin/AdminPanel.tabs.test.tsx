// @vitest-environment jsdom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { expect, it, vi } from "vitest";
import { AdminPanel } from "./AdminPanel";
import { listReports, moderateReport, type Report } from "./reports";

vi.mock("../Dialog", () => ({ Dialog: ({ children }: { children: React.ReactNode }) => <div>{children}</div> }));
vi.mock("./reports", async importOriginal => ({
  ...await importOriginal<typeof import("./reports")>(),
  listReports: vi.fn(async () => ({ items: [], total: 0, page: 1, pageSize: 20 })),
  moderateReport: vi.fn(),
}));
vi.mock("./EventReviewModeration", () => ({ EventReviewModeration: () => <div>Отзывы</div> }));
Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

it("возвращается на последнюю доступную страницу жалоб", async () => {
  const report = {
    id: "report", reporterId: "user", targetType: "Event" as const, targetId: "event",
    reason: "Причина жалобы", status: "Open" as const, moderatorId: null, resolution: null,
    createdAt: "2026-12-16T12:00:00Z", resolvedAt: null,
  };
  vi.mocked(listReports)
    .mockResolvedValueOnce({ items: [report], total: 21, page: 1, pageSize: 20 })
    .mockResolvedValueOnce({ items: [report], total: 21, page: 2, pageSize: 20 })
    .mockResolvedValueOnce({ items: [], total: 20, page: 2, pageSize: 20 })
    .mockResolvedValueOnce({ items: [report], total: 20, page: 1, pageSize: 20 });
  const container = document.createElement("div");
  document.body.append(container);
  const root = createRoot(container);
  try {
    await act(async () => root.render(<AdminPanel close={() => {}} />));
    await act(async () => container.querySelector<HTMLButtonElement>('[aria-label="Следующая страница"]')?.click());
    await act(async () => container.querySelector<HTMLButtonElement>('[aria-label="Обновить список жалоб"]')?.click());
    expect(vi.mocked(listReports).mock.calls.slice(-4).map(call => call[0])).toEqual([1, 2, 2, 1]);
    expect(container.textContent).toContain("Причина жалобы");
  } finally {
    act(() => root.unmount());
    container.remove();
    vi.mocked(listReports).mockReset().mockResolvedValue({ items: [], total: 0, page: 1, pageSize: 20 });
  }
});

it("загружает жалобы только при открытом разделе", async () => {
  const container = document.createElement("div");
  document.body.append(container);
  const root = createRoot(container);
  try {
    await act(async () => root.render(<AdminPanel close={() => {}} />));
    expect(listReports).toHaveBeenCalledTimes(1);
    const tab = (label: string) => [...container.querySelectorAll("button")].find(button => button.textContent?.trim() === label)!;
    await act(async () => tab("Отзывы").click());
    expect(listReports).toHaveBeenCalledTimes(1);
    await act(async () => tab("Жалобы").click());
    expect(listReports).toHaveBeenCalledTimes(2);
  } finally {
    act(() => root.unmount());
    container.remove();
  }
});

it("не показывает ответ отменённой загрузки после смены раздела", async () => {
  let finishFirst: (value: { items: never[]; total: number; page: number; pageSize: number }) => void = () => {};
  const first = new Promise<{ items: never[]; total: number; page: number; pageSize: number }>(resolve => { finishFirst = resolve; });
  vi.mocked(listReports).mockReturnValueOnce(first).mockResolvedValueOnce({ items: [], total: 2, page: 1, pageSize: 20 });
  const container = document.createElement("div");
  document.body.append(container);
  const root = createRoot(container);
  try {
    await act(async () => root.render(<AdminPanel close={() => {}} />));
    const tab = (label: string) => [...container.querySelectorAll("button")].find(button => button.textContent?.trim() === label)!;
    await act(async () => tab("Отзывы").click());
    await act(async () => tab("Жалобы").click());
    expect(container.textContent).toContain("2 жалобы");
    await act(async () => finishFirst({ items: [], total: 0, page: 1, pageSize: 20 }));
    expect(container.textContent).toContain("2 жалобы");
  } finally {
    act(() => root.unmount());
    container.remove();
  }
});

it("блокирует переходы и повторную отправку до сохранения решения", async () => {
  const report = {
    id: "report", reporterId: "user", targetType: "Event" as const, targetId: "event",
    reason: "Причина жалобы", status: "Open" as const, moderatorId: null, resolution: null,
    createdAt: "2026-12-16T12:00:00Z", resolvedAt: null,
  };
  vi.mocked(listReports).mockResolvedValueOnce({ items: [report], total: 1, page: 1, pageSize: 20 });
  let finish: (value: Report) => void = () => {};
  vi.mocked(moderateReport).mockReturnValueOnce(new Promise<Report>(resolve => { finish = resolve; }));
  const container = document.createElement("div");
  document.body.append(container);
  const root = createRoot(container);
  try {
    await act(async () => root.render(<AdminPanel close={() => {}} />));
    const button = (label: string) => [...container.querySelectorAll("button")].find(element => element.textContent?.trim() === label)!;
    await act(async () => button("Решить").click());
    const field = container.querySelector("textarea")!;
    act(() => {
      Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")!.set!.call(field, "Проверено");
      field.dispatchEvent(new Event("input", { bubbles: true }));
    });
    const form = container.querySelector("form")!;
    act(() => {
      form.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
      form.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
    });
    expect(moderateReport).toHaveBeenCalledTimes(1);
    expect(button("Отзывы").disabled).toBe(true);
    await act(async () => finish({ ...report, status: "Resolved" }));
    expect(button("Отзывы").disabled).toBe(false);
  } finally {
    act(() => root.unmount());
    container.remove();
    vi.mocked(moderateReport).mockReset();
  }
});
