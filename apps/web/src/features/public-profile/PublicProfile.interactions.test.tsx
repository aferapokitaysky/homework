// @vitest-environment jsdom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { expect, it, vi } from "vitest";
import { request } from "@/lib/http";
import { PublicProfileView } from "./PublicProfileDialog";

vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn() }) }));
vi.mock("@/lib/http", () => ({ request: vi.fn(), errorText: () => "Нет связи.", RequestError: class extends Error {} }));
Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

it("не повторяет выполненное действие при сбое обновления профиля", async () => {
  const profile = {
    id: "user-1", displayName: "Анна", bio: null, avatarUrl: null, interests: [],
    isFollowing: false, friendshipStatus: "None", organizerRatingAverage: null,
    organizerRatingCount: 0, contactEmail: null, phone: null, telegram: null, eventHistory: null,
  };
  vi.mocked(request).mockResolvedValueOnce(profile).mockResolvedValueOnce(undefined)
    .mockRejectedValueOnce(new Error("Сбой")).mockResolvedValueOnce({ ...profile, isFollowing: true });
  const container = document.createElement("div");
  document.body.append(container);
  const root = createRoot(container);
  try {
    await act(async () => root.render(<PublicProfileView userId="user-1" onLogin={vi.fn()} />));
    const button = (label: string) => [...container.querySelectorAll("button")].find(element => element.textContent === label)!;
    await act(async () => button("Подписаться").click());
    expect(container.querySelector('[aria-label="Подписаться: Анна"]')?.hasAttribute("disabled")).toBe(true);
    expect(container.textContent).toContain("Действие выполнено");
    await act(async () => button("Обновить профиль").click());
    expect(button("Отписаться").disabled).toBe(false);
    expect(vi.mocked(request).mock.calls.filter(([, method]) => method === "PUT")).toHaveLength(1);
  } finally {
    act(() => root.unmount());
    container.remove();
    vi.mocked(request).mockReset();
  }
});

it("игнорирует завершение действия после перехода к другому профилю", async () => {
  const profile = {
    id: "first", displayName: "Анна", bio: null, avatarUrl: null, interests: [],
    isFollowing: false, friendshipStatus: "None", organizerRatingAverage: null,
    organizerRatingCount: 0, contactEmail: null, phone: null, telegram: null, eventHistory: null,
  };
  let finish: () => void = () => {};
  vi.mocked(request).mockResolvedValueOnce(profile)
    .mockReturnValueOnce(new Promise(resolve => { finish = () => resolve(undefined); }))
    .mockResolvedValueOnce({ ...profile, id: "second", displayName: "Иван" });
  const container = document.createElement("div");
  document.body.append(container);
  const root = createRoot(container);
  try {
    await act(async () => root.render(<PublicProfileView userId="first" onLogin={vi.fn()} />));
    await act(async () => container.querySelector<HTMLButtonElement>('[aria-label="Подписаться: Анна"]')!.click());
    const signal = vi.mocked(request).mock.calls[1][3];
    await act(async () => root.render(<PublicProfileView userId="second" onLogin={vi.fn()} />));
    expect(signal?.aborted).toBe(true);
    await act(async () => finish());
    expect(container.textContent).toContain("Иван");
    expect(container.textContent).not.toContain("Анна");
    expect(vi.mocked(request).mock.calls.filter(([, method]) => method === "GET")).toHaveLength(2);
  } finally {
    act(() => root.unmount());
    container.remove();
    vi.mocked(request).mockReset();
  }
});
