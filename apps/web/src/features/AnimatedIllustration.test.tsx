// @vitest-environment jsdom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { expect, it, vi } from "vitest";
import { AnimatedIllustration } from "./AnimatedIllustration";

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

it("останавливает иллюстрацию вне экрана и отключает наблюдение при удалении", () => {
  let notify: IntersectionObserverCallback = () => {};
  const observe = vi.fn();
  const disconnect = vi.fn();
  vi.stubGlobal("IntersectionObserver", class {
    constructor(callback: IntersectionObserverCallback) { notify = callback; }
    observe = observe;
    disconnect = disconnect;
  });
  const container = document.createElement("div");
  document.body.append(container);
  const root = createRoot(container);
  try {
    act(() => root.render(<AnimatedIllustration src="/test.png" alt="" width={100} height={100} />));
    const image = container.querySelector("img")!;
    const frame = image.parentElement;
    expect(observe).toHaveBeenCalledWith(frame);
    act(() => notify([{ isIntersecting: false } as IntersectionObserverEntry], {} as IntersectionObserver));
    expect(frame?.getAttribute("data-visible")).toBe("false");
    act(() => notify([{ isIntersecting: true } as IntersectionObserverEntry], {} as IntersectionObserver));
    expect(frame?.getAttribute("data-visible")).toBe("true");
  } finally {
    act(() => root.unmount());
    expect(disconnect).toHaveBeenCalledOnce();
    container.remove();
    vi.unstubAllGlobals();
  }
});

it("показывает локальную анимацию без стороннего проигрывателя", () => {
  const container = document.createElement("div");
  const root = createRoot(container);
  try {
    act(() => root.render(<AnimatedIllustration src="/brand/mascots/cutouts/atlas-03/lime-trophy.png" alt="" width={213} height={170} />));
    expect(container.querySelector("[data-motion]")?.getAttribute("data-motion")).toBe("reviews");
    expect(container.querySelector("canvas")).toBeNull();
    expect(container.querySelector("img")).not.toBeNull();
  } finally {
    act(() => root.unmount());
  }
});
