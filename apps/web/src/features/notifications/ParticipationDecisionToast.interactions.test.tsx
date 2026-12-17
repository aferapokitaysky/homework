// @vitest-environment jsdom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { expect, it, vi } from "vitest";
import { ParticipationDecisionToast } from "./ParticipationDecisionToast";
import { connectParticipationDecisionNotifications } from "./participationDecisionConnection";

vi.mock("./participationDecisionConnection", () => ({
  connectParticipationDecisionNotifications: vi.fn(() => ({ stop: vi.fn() })),
}));
Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

it("закрывает только текущий toast и показывает следующий до его таймера", () => {
  vi.useFakeTimers();
  const container = document.createElement("div");
  document.body.append(container);
  const root = createRoot(container);
  try {
    act(() => root.render(<ParticipationDecisionToast userId="user" onDecision={vi.fn()} onReviewRequested={vi.fn()} />));
    const receive = vi.mocked(connectParticipationDecisionNotifications).mock.calls[0][0];
    act(() => {
      receive({ notificationId: "first", requestId: "a", decision: "Approved", occurredAt: "" });
      receive({ notificationId: "second", requestId: "b", decision: "Rejected", occurredAt: "" });
    });
    expect(container.textContent).toContain("Заявка одобрена");
    act(() => container.querySelector("button")!.click());
    expect(container.textContent).toContain("Заявка отклонена");
    act(() => vi.advanceTimersByTime(5999));
    expect(container.textContent).toContain("Заявка отклонена");
    act(() => vi.advanceTimersByTime(1));
    expect(container.textContent).toBe("");
  } finally {
    act(() => root.unmount());
    container.remove();
    vi.useRealTimers();
  }
});
