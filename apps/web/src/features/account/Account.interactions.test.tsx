// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ProfileView } from "./Account";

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

describe("настройка видимости истории событий", () => {
  it("отправляет полный контракт PATCH при включении истории", async () => {
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(jsonResponse({
        displayName: "Данило",
        interests: ["Music", "Sport"],
        showInterestsOnProfile: false,
        showEventHistoryOnProfile: false,
        contactEmail: null,
        phone: null,
        telegram: null,
        showContactsToFriendsAndParticipants: false,
      }))
      .mockResolvedValueOnce(jsonResponse({ token: "csrf-token" }))
      .mockResolvedValueOnce(jsonResponse({}));
    vi.stubGlobal("fetch", fetchMock);

    container = document.createElement("div");
    document.body.append(container);
    root = createRoot(container);
    await act(async () => root?.render(<ProfileView
      user={{ id: "user-1", displayName: "Данило", email: "danilo@example.test", roles: ["User"] }}
      onUser={vi.fn()}
      onOpenPublicProfile={vi.fn()}
    />));
    await flush();

    const checkbox = container.querySelector<HTMLInputElement>('input[name="showEventHistoryOnProfile"]');
    expect(checkbox).not.toBeNull();
    expect(checkbox?.checked).toBe(false);
    await act(async () => checkbox?.click());
    await flush();

    expect(fetchMock.mock.calls[2]?.[0]).toBe("/api/v1/me/profile");
    expect(fetchMock.mock.calls[2]?.[1]).toMatchObject({
      method: "PATCH",
      body: JSON.stringify({
        displayName: "Данило",
        interests: ["Music", "Sport"],
        showInterestsOnProfile: false,
        showEventHistoryOnProfile: true,
      }),
    });
    expect(checkbox?.checked).toBe(true);
  });
});

async function flush() {
  await act(async () => {
    await Promise.resolve();
    await Promise.resolve();
  });
}

function jsonResponse(value: unknown) {
  return new Response(JSON.stringify(value), { headers: { "Content-Type": "application/json" } });
}
