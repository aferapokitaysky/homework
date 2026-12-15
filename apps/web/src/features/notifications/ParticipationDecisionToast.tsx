"use client";

import { useEffect, useRef, useState } from "react";
import { Check, WifiOff, X } from "lucide-react";
import { connectParticipationDecisionNotifications } from "./participationDecisionConnection";
import type { ParticipationDecision } from "./participationDecision";
import type { ReviewRequested } from "./reviewRequested";
import styles from "./ParticipationDecisionToast.module.css";

type Props = {
  userId: string;
  onDecision: (decision: ParticipationDecision) => void;
  onReviewRequested: () => void;
};

type Toast = { id: string; text: string; decision?: ParticipationDecision["decision"]; review?: ReviewRequested };

export function ParticipationDecisionToast({ userId, onDecision, onReviewRequested }: Props) {
  const [toast, setToast] = useState<Toast | null>(null);
  const callback = useRef(onDecision);
  const reviewCallback = useRef(onReviewRequested);

  useEffect(() => { callback.current = onDecision; }, [onDecision]);
  useEffect(() => { reviewCallback.current = onReviewRequested; }, [onReviewRequested]);

  useEffect(() => {
    if (!userId) return;
    const timer = { current: 0 };
    const session = connectParticipationDecisionNotifications((decision) => {
      callback.current(decision);
      setToast({ id: decision.notificationId, decision: decision.decision, text: decision.decision === "Approved" ? "Заявка одобрена" : "Заявка отклонена" });
      window.clearTimeout(timer.current);
      timer.current = window.setTimeout(() => setToast(null), 6000);
    }, () => {
      setToast({ id: "connection-unavailable", text: "Уведомления временно недоступны" });
      window.clearTimeout(timer.current);
      timer.current = window.setTimeout(() => setToast(null), 6000);
    }, (review) => {
      setToast({ id: review.notificationId, review, text: `Событие «${review.title}» завершилось. Оставьте отзыв.` });
      window.clearTimeout(timer.current);
      timer.current = window.setTimeout(() => setToast(null), 12_000);
    });

    return () => {
      window.clearTimeout(timer.current);
      session.stop();
      setToast(null);
    };
  }, [userId]);

  if (!toast) return null;
  if (toast.review) {
    return <ReviewRequestToastView key={toast.id} text={toast.text} onOpen={() => {
      reviewCallback.current();
      setToast(null);
    }} />;
  }
  return <DecisionToastView key={toast.id} text={toast.text} decision={toast.decision} />;
}

export function DecisionToastView({ text, decision }: { text: string; decision?: ParticipationDecision["decision"] }) {
  const StatusIcon = decision === "Approved" ? Check : decision === "Rejected" ? X : WifiOff;
  return (
    <div className={styles.toast} role="status" aria-live="polite" aria-atomic="true">
      <StatusIcon className={styles.statusIcon} aria-hidden="true" />
      <span>{text}</span>
    </div>
  );
}

export function ReviewRequestToastView({ text, onOpen }: { text: string; onOpen: () => void }) {
  return (
    <div className={styles.toast} role="status" aria-live="polite" aria-atomic="true">
      <span className={`${styles.indicator} ${styles.approved}`} aria-hidden="true" />
      <span>{text}</span>
      <button className={styles.reviewAction} type="button" onClick={onOpen}>Оставить отзыв</button>
    </div>
  );
}
