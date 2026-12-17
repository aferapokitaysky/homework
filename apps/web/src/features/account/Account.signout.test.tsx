// @vitest-environment jsdom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, expect, it, vi } from "vitest";
import { ProfileView } from "./Account";

vi.mock("@/features/notifications/pushSettings", () => ({
  hasPushSubscription: async () => true,
  disablePush: async () => { throw new Error("Нет связи"); },
}));

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
afterEach(() => vi.unstubAllGlobals());

it("позволяет выйти после ошибки отключения push только по явному выбору", async () => {
  const fetchMock = vi.fn(async (url: string) => new Response(JSON.stringify(
    url.endsWith("/csrf") ? { token: "test" } : {},
  ), { headers: { "Content-Type": "application/json" } }));
  vi.stubGlobal("fetch", fetchMock);
  const onUser = vi.fn();
  const container = document.createElement("div");
  document.body.append(container);
  const root = createRoot(container);
  try {
    await act(async () => root.render(<ProfileView
      user={{ id: "user-1", displayName: "Данило", email: "test@example.test", roles: [] }}
      onUser={onUser} onOpenPublicProfile={vi.fn()}
    />));
    const button = (label: string) => [...container.querySelectorAll("button")].find(element => element.textContent === label)!;
    await act(async () => button("Выйти из аккаунта").click());
    expect(onUser).not.toHaveBeenCalled();
    expect(container.querySelector('[role="alert"]')?.textContent).toContain("push");
    await act(async () => button("Выйти без отключения push").click());
    expect(onUser).toHaveBeenCalledWith(null);
    expect(fetchMock.mock.calls.some(([url]) => url.endsWith("/auth/logout"))).toBe(true);
  } finally {
    act(() => root.unmount());
    container.remove();
  }
});
