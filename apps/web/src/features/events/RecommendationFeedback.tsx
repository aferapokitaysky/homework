"use client";

import { useEffect, useState } from "react";
import { ThumbsDown, ThumbsUp } from "lucide-react";
import { saveRecommendationFeedback } from "./recommendationFeedbackApi";
import { recommendationReasonLabels, type RecommendationFeedback, type RecommendationItem } from "./recommendations";
import styles from "./RecommendationFeedback.module.css";

type Props = {
  item: RecommendationItem;
  apiBase?: string;
  onChange?: (feedback: RecommendationFeedback | null) => void;
  onUnauthorized?: () => void;
};

export function RecommendationFeedbackControl({
  item,
  apiBase = process.env.NEXT_PUBLIC_API_BASE_URL?.replace(/\/$/, "") ?? "",
  onChange,
  onUnauthorized,
}: Props) {
  const [feedback, setFeedback] = useState(item.feedback);
  const [pending, setPending] = useState(false);
  const [message, setMessage] = useState("");
  const reasons = recommendationReasonLabels(item);

  useEffect(() => {
    setFeedback(item.feedback);
    setMessage("");
  }, [item.event.id, item.feedback]);

  async function updateFeedback(next: RecommendationFeedback | null) {
    if (!apiBase || pending) return;
    setPending(true);
    setMessage("");
    try {
      const response = await saveRecommendationFeedback(apiBase, item.event.id, next);
      if (response.status === 401) {
        onUnauthorized?.();
        setMessage("Войдите в аккаунт, чтобы сохранить ответ.");
        return;
      }
      if (!response.ok) throw new Error("Не удалось сохранить ответ. Попробуйте ещё раз.");
      setFeedback(next);
      onChange?.(next);
      setMessage(next === "Interested" ? "Ответ сохранён." : next === "NotInterested" ? "Учтём это в следующих подборках." : "Ответ удалён.");
    } catch {
      setMessage("Не удалось сохранить ответ. Попробуйте ещё раз.");
    } finally {
      setPending(false);
    }
  }

  return (
    <section className={styles.control} aria-label={`Рекомендация: ${item.event.title}`}>
      {reasons.length > 0 && <p className={styles.reasons}>{reasons.join(" · ")}</p>}
      <div className={styles.actions} role="group" aria-label="Оцените рекомендацию">
        <button
          type="button"
          aria-pressed={feedback === "Interested"}
          disabled={pending || !apiBase}
          onClick={() => void updateFeedback(feedback === "Interested" ? null : "Interested")}
        >
          <ThumbsUp aria-hidden="true" /> Интересно
        </button>
        <button
          type="button"
          aria-pressed={feedback === "NotInterested"}
          disabled={pending || !apiBase}
          onClick={() => void updateFeedback(feedback === "NotInterested" ? null : "NotInterested")}
        >
          <ThumbsDown aria-hidden="true" /> Не интересно
        </button>
      </div>
      {message && <p className={styles.message} role="status">{message}</p>}
    </section>
  );
}
