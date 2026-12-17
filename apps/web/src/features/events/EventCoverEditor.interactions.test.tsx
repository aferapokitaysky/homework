// @vitest-environment jsdom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { expect, it, vi } from "vitest";
import { EventCoverEditor } from "./EventCoverEditor";

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

it("сохраняет выбранную обложку и позволяет удалить её", async () => {
  const createUrl = vi.spyOn(URL, "createObjectURL").mockReturnValue("blob:cover-preview");
  const revokeUrl = vi.spyOn(URL, "revokeObjectURL").mockImplementation(() => {});
  const fetchMock = vi.fn(async (url: RequestInfo | URL, init?: RequestInit) => {
    if (String(url).endsWith("/auth/csrf")) return Response.json({ token: "test" });
    if (init?.method === "POST") return Response.json({ coverUrl: "/api/v1/events/test/cover" });
    if (init?.method === "DELETE") return Response.json({ coverUrl: null });
    throw new Error("Неожиданный запрос");
  });
  vi.stubGlobal("fetch", fetchMock);
  const container = document.createElement("div");
  const root = createRoot(container);
  const busy = vi.fn();
  try {
    await act(async () => root.render(<EventCoverEditor eventId="test" onBusyChange={busy} />));
    const input = container.querySelector("input")!;
    Object.defineProperty(input, "files", { configurable: true, value: [new File(["image"], "cover.png", { type: "image/png" })] });
    await act(async () => { input.dispatchEvent(new Event("change", { bubbles: true })); });
    expect(container.querySelector("img")?.getAttribute("src")).toBe("blob:cover-preview");
    const button = (label: string) => [...container.querySelectorAll("button")].find(element => element.textContent === label)!;
    await act(async () => { button("Сохранить обложку").click(); });
    expect(revokeUrl).toHaveBeenCalledWith("blob:cover-preview");
    expect(container.querySelector("img")?.getAttribute("src")).toContain("/api/v1/events/test/cover");
    await act(async () => { button("Удалить обложку").click(); });
    expect(container.querySelector("img")).toBeNull();
    expect(busy.mock.calls).toEqual([[true], [false], [true], [false]]);
  } finally {
    await act(async () => root.unmount());
    vi.unstubAllGlobals();
    createUrl.mockRestore();
    revokeUrl.mockRestore();
  }
});
