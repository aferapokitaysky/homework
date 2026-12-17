// @vitest-environment jsdom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { expect, it, vi } from "vitest";
import { ReportDialog } from "./ReportDialog";
import { reportEvent } from "./reports";

vi.mock("../Dialog", () => ({ Dialog: ({ children }: { children: React.ReactNode }) => <section>{children}</section> }));
vi.mock("./reports", async importOriginal => ({
  ...await importOriginal<typeof import("./reports")>(),
  reportEvent: vi.fn(),
}));
Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

it("сохраняет текст жалобы после ошибки и позволяет повторить отправку", async () => {
  const send = vi.mocked(reportEvent);
  send.mockRejectedValueOnce(new Error("Нет связи")).mockResolvedValueOnce({
    id: "report-1", reporterId: "user-1", targetType: "Event", targetId: "event-1",
    reason: "Место проведения закрыто", status: "Open", moderatorId: null, resolution: null,
    createdAt: "2026-12-16T12:00:00Z", resolvedAt: null,
  });
  const onSubmitted = vi.fn();
  const container = document.createElement("div");
  document.body.append(container);
  const root = createRoot(container);
  try {
    await act(async () => root.render(<ReportDialog eventId="event-1" close={vi.fn()} onSubmitted={onSubmitted} />));
    const reason = container.querySelector("textarea")!;
    const form = container.querySelector("form")!;
    reason.value = "Место проведения закрыто";
    const submit = () => form.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
    await act(async () => { submit(); });
    expect(container.querySelector('[role="alert"]')).not.toBeNull();
    expect(reason.value).toBe("Место проведения закрыто");
    expect(onSubmitted).not.toHaveBeenCalled();
    await act(async () => { submit(); });
    expect(send).toHaveBeenLastCalledWith("event-1", "Место проведения закрыто");
    expect(onSubmitted).toHaveBeenCalledOnce();
  } finally {
    act(() => root.unmount());
    container.remove();
  }
});
