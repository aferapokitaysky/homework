// @vitest-environment jsdom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { expect, it, vi } from "vitest";
import { ProfileBasicsEditor } from "./ProfileBasicsEditor";

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

it("повторяет только загрузку фото после сохранения описания", async () => {
  let uploads = 0;
  const fetchMock = vi.fn(async (url: RequestInfo | URL, init?: RequestInit) => {
    const path = String(url);
    if (path.endsWith("/auth/csrf")) return Response.json({ token: "test-token" });
    if (path.endsWith("/me/profile") && init?.method === "PATCH") return Response.json({ bio: "Новое описание" });
    if (path.endsWith("/me/profile/avatar") && init?.method === "POST") {
      uploads += 1;
      return uploads === 1 ? new Response(null, { status: 500 }) : Response.json({ avatarUrl: "/api/v1/users/test/avatar" });
    }
    throw new Error("Неожиданный запрос");
  });
  vi.stubGlobal("fetch", fetchMock);
  const createUrl = vi.spyOn(URL, "createObjectURL").mockReturnValue("blob:preview");
  const revokeUrl = vi.spyOn(URL, "revokeObjectURL").mockImplementation(() => {});
  const container = document.createElement("div");
  document.body.append(container);
  const root = createRoot(container);
  const onAvatarSaved = vi.fn();
  try {
    await act(async () => root.render(<ProfileBasicsEditor userId="test" initialBio="" avatarUrl={null}
      onAvatarSaved={onAvatarSaved} busy={false} saving={false} onBusyChange={vi.fn()} onUnauthorized={vi.fn()} />));
    const textarea = container.querySelector("textarea")!;
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")!.set!.call(textarea, "Новое описание");
      textarea.dispatchEvent(new Event("input", { bubbles: true }));
    });
    const input = container.querySelector<HTMLInputElement>('input[type="file"]')!;
    Object.defineProperty(input, "files", { configurable: true, value: [new File(["image"], "photo.png", { type: "image/png" })] });
    await act(async () => { input.dispatchEvent(new Event("change", { bubbles: true })); });
    const form = container.querySelector("form")!;
    const submit = () => form.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
    await act(async () => { submit(); submit(); });
    expect(container.querySelector('[role="alert"]')?.textContent).toContain("Описание сохранено. Фото не обновлено.");
    expect(uploads).toBe(1);
    await act(async () => { submit(); });
    expect(fetchMock.mock.calls.filter(([url, init]) => String(url).endsWith("/me/profile") && init?.method === "PATCH")).toHaveLength(1);
    expect(onAvatarSaved).toHaveBeenCalledTimes(1);
    expect(container.querySelector('[role="status"]')?.textContent).toContain("Изменения сохранены");
  } finally {
    await act(async () => root.unmount());
    container.remove();
    createUrl.mockRestore();
    revokeUrl.mockRestore();
    vi.unstubAllGlobals();
  }
});
