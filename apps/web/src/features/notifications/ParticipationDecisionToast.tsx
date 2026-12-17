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
  const [toasts, setToasts] = useState<Toast[]>([]);
  const callback = useRef(onDecision);
  const reviewCallback = useRef(onReviewRequested);

  useEffect(() => { callback.current = onDecision; }, [onDecision]);
  useEffect(() => { reviewCallback.current = onReviewRequested; }, [onReviewRequested]);

  useEffect(() => {
    if (!userId) return;
    const enqueue = (toast: Toast) => {
      if (toast.id !== "connection-unavailable") window.dispatchEvent(new Event("poruch:notification"));
      setToasts((current) => current.some((entry) => entry.id === toast.id) ? current : [...current, toast]);
    };
    const session = connectParticipationDecisionNotifications((decision) => {
      callback.current(decision);
      enqueue({ id: decision.notificationId, decision: decision.decision, text: decision.decision === "Approved" ? "Заявка одобрена" : "Заявка отклонена" });
    }, () => {
      enqueue({ id: "connection-unavailable", text: "Уведомления временно недоступны" });
    }, (review) => {
      enqueue({ id: review.notificationId, review, text: `Событие «${review.title}» завершилось. Оставьте отзыв.` });
    }, () => {
      setToasts(current => current.filter(toast => toast.id !== "connection-unavailable"));
      window.dispatchEvent(new Event("poruch:notification"));
    });

    return () => {
      session.stop();
      setToasts([]);
    };
  }, [userId]);

  const toast = toasts[0];
  const dismiss = () => setToasts((current) => current[0]?.id === toast?.id ? current.slice(1) : current);

  useEffect(() => {
    if (!toast) return;
    const timer = window.setTimeout(() => {
      setToasts((current) => current[0]?.id === toast.id ? current.slice(1) : current);
    }, toast.review ? 12_000 : 6000);
    return () => window.clearTimeout(timer);
  }, [toast]);

  if (!toast) return null;
  if (toast.review) {
    return <ReviewRequestToastView key={toast.id} text={toast.text} onDismiss={dismiss} onOpen={() => {
      reviewCallback.current();
      dismiss();
    }} />;
  }
  return <DecisionToastView key={toast.id} text={toast.text} decision={toast.decision} onDismiss={dismiss} />;
}

export function DecisionToastView({ text, decision, onDismiss }: { text: string; decision?: ParticipationDecision["decision"]; onDismiss?: () => void }) {
  const StatusIcon = decision === "Approved" ? Check : decision === "Rejected" ? X : WifiOff;
  return (
    <div className={styles.toast} role="status" aria-live="polite" aria-atomic="true">
      <StatusIcon className={styles.statusIcon} aria-hidden="true" />
      <span>{text}</span>
      {onDismiss && <button className={styles.dismiss} type="button" onClick={onDismiss} aria-label="Закрыть уведомление"><X size={16} aria-hidden="true" /></button>}
    </div>
  );
}

export function ReviewRequestToastView({ text, onOpen, onDismiss }: { text: string; onOpen: () => void; onDismiss?: () => void }) {
  return (
    <div className={styles.toast} role="status" aria-live="polite" aria-atomic="true">
      <span className={`${styles.indicator} ${styles.approved}`} aria-hidden="true" />
      <span>{text}</span>
      <button className={styles.reviewAction} type="button" onClick={onOpen}>Оставить отзыв</button>
      {onDismiss && <button className={styles.dismiss} type="button" onClick={onDismiss} aria-label="Закрыть уведомление"><X size={16} aria-hidden="true" /></button>}
    </div>
  );
}
