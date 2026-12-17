// @vitest-environment jsdom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { expect, it, vi } from "vitest";
import { EventInvitations } from "./EventInvitations";
import { request } from "@/lib/http";

vi.mock("@/lib/http", () => ({
  request: vi.fn(),
  errorText: () => "Ошибка загрузки",
}));
Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

it("приглашает выбранного друга после перехода на другую страницу", async () => {
  vi.mocked(request)
    .mockResolvedValueOnce({ items: [{ id: "first", displayName: "Анна" }], total: 51 })
    .mockResolvedValueOnce({ items: [{ id: "last", displayName: "Богдан" }], total: 51 })
    .mockResolvedValueOnce({})
    .mockResolvedValueOnce({ items: [{ id: "last", displayName: "Богдан" }], total: 50 });
  const container = document.createElement("div");
  document.body.append(container);
  const root = createRoot(container);
  try {
    await act(async () => root.render(<EventInvitations eventId="event-1" canInvite />));
    const select = container.querySelector("select")!;
    act(() => {
      select.value = "first";
      select.dispatchEvent(new Event("change", { bubbles: true }));
    });
    await act(async () => { [...container.querySelectorAll("button")].find(b => b.textContent === "Дальше")?.click(); });
    expect(select.value).toBe("first");
    expect(select.selectedOptions[0]?.textContent).toBe("Анна");
    await act(async () => { [...container.querySelectorAll("button")].find(b => b.textContent === "Пригласить")?.click(); });
    expect(vi.mocked(request).mock.calls[2]).toEqual(["/events/event-1/invitations", "POST", { userId: "first" }]);
    expect(container.textContent).toContain("Приглашение отправлено: Анна");
    expect(vi.mocked(request).mock.calls[1]?.[0]).toContain("page=2");
  } finally {
    act(() => root.unmount());
    container.remove();
    vi.mocked(request).mockReset();
  }
});
