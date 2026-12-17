// @vitest-environment jsdom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { expect, it, vi } from "vitest";
import { ParticipationManagement } from "./ParticipationManagement";
import { request } from "@/lib/http";

vi.mock("@/lib/http", () => ({
  request: vi.fn(),
  errorText: () => "Ошибка",
  RequestError: class extends Error {},
}));
Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

it("не отправляет второе решение до завершения первого", async () => {
  let finish: (value: object) => void = () => {};
  const pending = new Promise<object>(resolve => { finish = resolve; });
  vi.mocked(request).mockResolvedValueOnce({
    items: [{ id: "request-1", userId: "user-1", displayName: "Анна", status: "Pending", createdAt: "2026-12-16T10:00:00Z" }],
    total: 1,
  }).mockReturnValueOnce(pending);
  const container = document.createElement("div");
  document.body.append(container);
  const root = createRoot(container);
  try {
    await act(async () => root.render(<ParticipationManagement eventId="event-1" attendees={0} onApproved={vi.fn()} />));
    const approve = [...container.querySelectorAll("button")].find(button => button.textContent === "Одобрить")!;
    act(() => { approve.click(); approve.click(); });
    expect(request).toHaveBeenCalledTimes(2);
    await act(async () => { finish({}); await pending; });
    expect(container.textContent).toContain("Новых заявок нет");
  } finally {
    act(() => root.unmount());
    container.remove();
    vi.mocked(request).mockReset();
  }
});

it("запрашивает только ожидающие заявки и обновляет число после решения", async () => {
  vi.mocked(request).mockResolvedValueOnce({
    items: [{ id: "request-1", userId: "user-1", displayName: "Анна", status: "Pending", createdAt: "2026-12-16T10:00:00Z" }],
    total: 1,
  }).mockResolvedValueOnce({});
  const container = document.createElement("div");
  document.body.append(container);
  const root = createRoot(container);
  try {
    await act(async () => root.render(<ParticipationManagement eventId="event-1" attendees={0} onApproved={vi.fn()} />));
    expect(vi.mocked(request).mock.calls[0]?.[0]).toContain("pendingOnly=true");
    await act(async () => { [...container.querySelectorAll("button")].find(button => button.textContent === "Одобрить")?.click(); });
    expect(container.textContent).toContain("Новых заявок нет");
    expect(container.textContent).toContain("0 заявок всего");
  } finally {
    act(() => root.unmount());
    container.remove();
    vi.mocked(request).mockReset();
  }
});
