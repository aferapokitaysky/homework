// @vitest-environment jsdom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { expect, it, vi } from "vitest";
import { request } from "@/lib/http";
import { SocialRelationships } from "./SocialRelationships";

vi.mock("@/lib/http", () => ({ request: vi.fn(), errorText: () => "Ошибка" }));
Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

it("показывает разные иллюстрации пустых разделов связей", async () => {
  vi.mocked(request).mockResolvedValue({ items: [], page: 1, pageSize: 50, total: 0 });
  const container = document.createElement("div");
  document.body.append(container);
  const root = createRoot(container);
  try {
    await act(async () => root.render(<SocialRelationships userId="user" onOpenProfile={vi.fn()} />));
    const image = () => container.querySelector("img")?.getAttribute("src");
    const first = image();
    expect(first).toContain("friends-greeting");
    act(() => [...container.querySelectorAll("button")].find(button => button.textContent?.includes("Входящие заявки"))?.click());
    expect(image()).toContain("friends-chat");
    expect(image()).not.toBe(first);
  } finally {
    act(() => root.unmount());
    container.remove();
    vi.mocked(request).mockReset();
  }
});

it("отменяет пагинацию старого профиля при смене пользователя", async () => {
  const page = { items: [{ id: "friend", displayName: "Анна", connectedAt: "2026-12-16T10:00:00Z" }], page: 1, pageSize: 50, total: 2 };
  let finish: (value: object) => void = () => {};
  const pending = new Promise<object>(resolve => { finish = resolve; });
  vi.mocked(request).mockResolvedValue(page);
  const container = document.createElement("div");
  document.body.append(container);
  const root = createRoot(container);
  try {
    await act(async () => root.render(<SocialRelationships userId="first" onOpenProfile={vi.fn()} />));
    vi.mocked(request).mockReturnValueOnce(pending);
    act(() => [...container.querySelectorAll("button")].find(button => button.textContent === "Показать ещё")?.click());
    const signal = vi.mocked(request).mock.calls.at(-1)?.[3];
    await act(async () => root.render(<SocialRelationships userId="second" onOpenProfile={vi.fn()} />));
    expect(signal?.aborted).toBe(true);
    await act(async () => { finish({ ...page, page: 2 }); await pending; });
    expect(container.textContent).not.toContain("Ошибка");
    expect(container.querySelectorAll("li")).toHaveLength(1);
  } finally {
    act(() => root.unmount());
    container.remove();
    vi.mocked(request).mockReset();
  }
});
