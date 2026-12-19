// @vitest-environment jsdom
import { act, createRef, useState } from "react";
import { createRoot } from "react-dom/client";
import { expect, it } from "vitest";
import { DiscoverySearch } from "./DiscoverySearch";

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

it("очищает поиск клавишей Escape и возвращает фокус", () => {
  const container = document.createElement("div");
  document.body.append(container);
  const root = createRoot(container);
  const inputRef = createRef<HTMLInputElement>();
  function Search() {
    const [value, setValue] = useState("Джаз");
    return <DiscoverySearch value={value} onChange={setValue} inputRef={inputRef} savedOnly={false} />;
  }
  try {
    act(() => root.render(<Search />));
    act(() => inputRef.current!.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true })));
    expect(inputRef.current!.value).toBe("");
    expect(document.activeElement).toBe(inputRef.current);
    expect(container.querySelector("button")).toBeNull();
  } finally {
    act(() => root.unmount());
    container.remove();
  }
});
