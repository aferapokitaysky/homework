import { describe, expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { DecisionToastView } from "./ParticipationDecisionToast";

describe("toast решения по заявке", () => {
  it("показывает короткий статус через доступный live region", () => {
    const html = renderToStaticMarkup(<DecisionToastView decision="Approved" text="Заявка одобрена" />);
    expect(html).toContain('role="status"');
    expect(html).toContain('aria-live="polite"');
    expect(html).toContain("Заявка одобрена");
  });

  it("не путает отказ с подтверждением", () => {
    const html = renderToStaticMarkup(<DecisionToastView decision="Rejected" text="Заявка отклонена" />);
    expect(html).toContain("Заявка отклонена");
    expect(html).not.toContain("Заявка одобрена");
  });
});
