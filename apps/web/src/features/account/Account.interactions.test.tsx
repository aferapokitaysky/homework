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

describe("фото и описание профиля", () => {
  const avatarUrl = "/api/v1/users/user-1/avatar";

  async function openEditor(avatar: string | null = avatarUrl) {
    const fetchMock = vi.fn().mockResolvedValueOnce(jsonResponse({
      interests: [], bio: "Описание", avatarUrl: avatar,
    }));
    vi.stubGlobal("fetch", fetchMock);
    container = document.createElement("div");
    document.body.append(container);
    root = createRoot(container);
    const onUser = vi.fn();
    await act(async () => root?.render(<ProfileView
      user={{ id: "user-1", displayName: "Данило", email: "danilo@example.test", roles: [] }}
      onUser={onUser}
      onOpenPublicProfile={vi.fn()}
    />));
    const description = container.querySelector("textarea#profile-description") as HTMLTextAreaElement;
    const save = description.form!.querySelector<HTMLButtonElement>('button[type="submit"]')!;
    return { fetchMock, description, save, onUser };
  }

  function editBio(field: HTMLTextAreaElement, value: string) {
    act(() => {
      Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")!.set!.call(field, value);
      field.dispatchEvent(new Event("input", { bubbles: true }));
    });
  }

  it("очищает био и повторяет только неудавшееся удаление фото", async () => {
    const { fetchMock, description, save } = await openEditor();
    expect(description.value).toBe("Описание");
    expect(save.disabled).toBe(true);
    editBio(description, "");
    const remove = Array.from(description.form!.querySelectorAll("button")).find(button => button.textContent === "Удалить");
    act(() => remove!.click());
    fetchMock.mockResolvedValueOnce(jsonResponse({ token: "csrf" }))
      .mockResolvedValueOnce(jsonResponse({ bio: null }))
      .mockResolvedValueOnce(jsonResponse({ token: "csrf" }))
      .mockResolvedValueOnce(new Response(null, { status: 409 }))
      .mockResolvedValueOnce(jsonResponse({ token: "csrf" }))
      .mockResolvedValueOnce(new Response(null, { status: 204 }));
    await act(async () => save.click());
    expect(fetchMock.mock.calls[2]).toMatchObject(["/api/v1/me/profile", { method: "PATCH", body: '{"bio":""}' }]);
    expect(description.form!.textContent).toContain("Описание сохранено. Фото не обновлено.");
    await act(async () => save.click());
    expect(fetchMock.mock.calls[6]).toMatchObject(["/api/v1/me/profile/avatar", { method: "DELETE" }]);
    expect(container!.querySelector("img")).toBeNull();
    expect(save.disabled).toBe(true);
  });

  it("загружает файл с CSRF и заменяет локальное превью серверным фото", async () => {
    const revoke = vi.fn();
    vi.stubGlobal("URL", class extends URL {
      static createObjectURL = () => "blob:preview";
      static revokeObjectURL = revoke;
    });
    const { fetchMock, description, save } = await openEditor(null);
    const input = description.form!.querySelector('input[type="file"]')!;
    const file = new File(["photo"], "avatar.png", { type: "image/png" });
    Object.defineProperty(input, "files", { value: [file] });
    act(() => { input.dispatchEvent(new Event("change", { bubbles: true })); });
    expect(description.form!.querySelector("img")?.src).toBe("blob:preview");
    fetchMock.mockResolvedValueOnce(jsonResponse({ token: "csrf" }))
      .mockResolvedValueOnce(jsonResponse({ avatarUrl }));
    await act(async () => save.click());
    const [url, init] = fetchMock.mock.calls[2];
    expect(url).toBe("/api/v1/me/profile/avatar");
    expect(init.method).toBe("POST");
    expect(init.headers.get("X-CSRF-TOKEN")).toBe("csrf");
    expect(init.headers.has("Content-Type")).toBe(false);
    expect(init.body.get("file")).toBe(file);
    expect(revoke).toHaveBeenCalledWith("blob:preview");
    expect(description.form!.querySelector("img")?.src).toContain(avatarUrl);
    expect(description.form!.textContent).toContain("Изменения сохранены");
  });

  it("показывает ошибку ограничений сервера и оставляет выбранное фото для повтора", async () => {
    vi.stubGlobal("URL", class extends URL {
      static createObjectURL = () => "blob:preview";
      static revokeObjectURL = vi.fn();
    });
    const { fetchMock, description, save } = await openEditor(null);
    const input = description.form!.querySelector<HTMLInputElement>('input[type="file"]')!;
    const file = new File(["photo"], "avatar.png", { type: "image/png" });
    Object.defineProperty(input, "files", { value: [file] });
    act(() => input.dispatchEvent(new Event("change", { bubbles: true })));
    fetchMock.mockResolvedValueOnce(jsonResponse({ token: "csrf" }))
      .mockResolvedValueOnce(new Response(JSON.stringify({ title: "Payload too large" }), {
        status: 413,
        headers: { "Content-Type": "application/json" },
      }));

    await act(async () => save.click());

    expect(description.form!.querySelector('[role="alert"]')?.textContent)
      .toContain("Выберите другое фото в формате JPEG, PNG или WebP до 5 МБ.");
    expect(description.form!.querySelector("img")?.src).toBe("blob:preview");
    expect(save.disabled).toBe(false);
    expect(description.form!.textContent).not.toContain("Изменения сохранены");
  });

  it("считает символы Unicode и обрабатывает завершение сессии", async () => {
    const { fetchMock, description, save, onUser } = await openEditor();
    editBio(description, "🌿".repeat(281));
    expect(description.value).toBe("🌿".repeat(280));
    fetchMock.mockResolvedValueOnce(jsonResponse({ token: "csrf" }))
      .mockResolvedValueOnce(new Response(null, { status: 401 }));
    await act(async () => save.click());
    expect(onUser).toHaveBeenCalledWith(null);
  });
});
