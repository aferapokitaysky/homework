// @vitest-environment jsdom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { expect, it, vi } from "vitest";
import { VenueSearch } from "./VenueSearch";
import { searchVenues, type VenueSuggestion } from "./photonSearch";

vi.mock("./photonSearch", () => ({ searchVenues: vi.fn() }));
Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

it("отменяет старый поиск при изменении адреса и игнорирует поздний ответ", async () => {
  let finish: (results: VenueSuggestion[]) => void = () => {};
  vi.mocked(searchVenues).mockReturnValueOnce(new Promise(resolve => { finish = resolve; }));
  const container = document.createElement("div");
  document.body.append(container);
  const root = createRoot(container);
  try {
    act(() => root.render(<VenueSearch value="" onChange={vi.fn()} onSelect={vi.fn()} />));
    const input = container.querySelector<HTMLInputElement>("#event-venue-search")!;
    const change = (value: string) => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(input, value);
      input.dispatchEvent(new Event("input", { bubbles: true }));
    };
    act(() => change("Киев"));
    act(() => container.querySelector("button")!.click());
    const signal = vi.mocked(searchVenues).mock.calls[0]?.[1];
    expect(signal?.aborted).toBe(false);
    act(() => change("Львов"));
    expect(signal?.aborted).toBe(true);
    await act(async () => finish([{ label: "Старый адрес", coordinates: [30, 50] }]));
    expect(container.textContent).not.toContain("Старый адрес");
    expect(container.querySelector("button")?.disabled).toBe(false);
  } finally {
    act(() => root.unmount());
    container.remove();
    vi.mocked(searchVenues).mockReset();
  }
});
