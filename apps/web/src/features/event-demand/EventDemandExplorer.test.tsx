import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { EventDemandExplorer } from "./EventDemandExplorer";

vi.mock("@/lib/http", () => ({
  request: vi.fn(() => new Promise(() => undefined)),
  errorText: () => "Не удалось выполнить запрос.",
  RequestError: class RequestError extends Error {
    status = 401;
  },
}));

describe("EventDemandExplorer", () => {
  it("renders the city/category filters and a clear idea form", () => {
    const html = renderToStaticMarkup(<EventDemandExplorer user={null} onRequestAuth={vi.fn()} />);
    expect(html).toContain("Чего не хватает рядом?");
    expect(html).toContain("Все категории");
    expect(html).toContain("Предложить идею");
    expect(html).toContain("Что устроить?");
    expect(html).toContain("Добавить идею");
    expect(html).toContain("войдите в аккаунт");
  });

  it("does not ask for device location or expose votes by person", () => {
    const html = renderToStaticMarkup(<EventDemandExplorer user={null} onRequestAuth={vi.fn()} />);
    expect(html).not.toContain("geolocation");
    expect(html).not.toContain("navigator");
    expect(html).not.toContain("совместимость");
    expect(html).not.toContain("участники проголосовали");
  });
});
