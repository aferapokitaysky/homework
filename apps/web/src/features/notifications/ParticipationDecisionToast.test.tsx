import { describe, expect, it, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { Children, isValidElement } from "react";
import { DecisionToastView, ReviewRequestToastView } from "./ParticipationDecisionToast";

describe("toast решения по заявке", () => {
  it("показывает короткий статус через доступный live region", () => {
    const html = renderToStaticMarkup(<DecisionToastView decision="Approved" text="Заявка одобрена" />);
    expect(html).toContain('role="status"');
    expect(html).toContain('aria-live="polite"');
    expect(html).toContain("Заявка одобрена");
    expect(html).toContain("lucide-check");
    expect(html).not.toContain("indicator");
  });

  it("не путает отказ с подтверждением", () => {
    const html = renderToStaticMarkup(<DecisionToastView decision="Rejected" text="Заявка отклонена" />);
    expect(html).toContain("Заявка отклонена");
    expect(html).not.toContain("Заявка одобрена");
    expect(html).toContain("lucide-x");
  });

  it("показывает отдельный значок для недоступного соединения", () => {
    const html = renderToStaticMarkup(<DecisionToastView text="Уведомления временно недоступны" />);

    expect(html).toContain("lucide-wifi-off");
    expect(html).not.toContain("indicator");
  });
});

describe("toast запроса отзыва", () => {
  it("объясняет причину и показывает переход к существующей форме", () => {
    const onOpen = vi.fn();
    const view = <ReviewRequestToastView text="Событие «Вечер настольных игр» завершилось. Оставьте отзыв." onOpen={onOpen} />;
    const html = renderToStaticMarkup(view);
    expect(html).toContain('role="status"');
    expect(html).toContain("Вечер настольных игр");
    expect(html).toContain("Оставить отзыв");
    expect(html).toContain("<button");

    const element = ReviewRequestToastView({ text: "Оставьте отзыв.", onOpen });
    const action = Children.toArray(element.props.children).find((child) => isValidElement(child) && child.type === "button");
    expect(action).toBeDefined();
    if (isValidElement(action)) (action.props as { onClick: () => void }).onClick();
    expect(onOpen).toHaveBeenCalledOnce();
  });
});
