"use client";

import { useState, type FormEvent } from "react";
import { errorText } from "../../lib/http";
import { buildEventReviewPayload, submitEventReview, type PendingEventReview, type ReviewVisibility } from "./reviews";
import { RatingField } from "./RatingField";
import styles from "./Reviews.module.css";

export function EventReviewForm({
  event,
  onSubmitted,
  submitted = false,
}: {
  event: PendingEventReview;
  onSubmitted: (eventId: string) => void;
  submitted?: boolean;
}) {
  const [eventRating, setEventRating] = useState<number | null>(null);
  const [organizerRating, setOrganizerRating] = useState<number | null>(null);
  const [visibility, setVisibility] = useState<ReviewVisibility>("Private");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [success, setSuccess] = useState(false);

  async function submit(formEvent: FormEvent<HTMLFormElement>) {
    formEvent.preventDefault();
    if (busy || eventRating === null || organizerRating === null) return;

    const form = new FormData(formEvent.currentTarget);
    const comment = String(form.get("comment") ?? "");
    setBusy(true);
    setError("");
    try {
      const payload = buildEventReviewPayload(eventRating, organizerRating, comment, visibility);
      await submitEventReview(event.eventId, payload);
      setSuccess(true);
      onSubmitted(event.eventId);
    } catch (cause) {
      setError(errorText(cause));
    } finally {
      setBusy(false);
    }
  }

  if (success || submitted) {
    return <p className={styles.success} role="status">Отзыв отправлен.</p>;
  }

  return (
    <form className={styles.form} onSubmit={submit} aria-busy={busy}>
      <RatingField name={`event-rating-${event.eventId}`} legend="Оценка события" value={eventRating} onChange={setEventRating} disabled={busy} />
      <RatingField name={`organizer-rating-${event.eventId}`} legend="Оценка организатора" value={organizerRating} onChange={setOrganizerRating} disabled={busy} />

      <label className={styles.commentField} htmlFor={`review-comment-${event.eventId}`}>
        Комментарий <span>Необязательно</span>
        <textarea id={`review-comment-${event.eventId}`} name="comment" maxLength={2000} rows={4} disabled={busy} />
        <small>До 2000 символов.</small>
      </label>

      <fieldset className={styles.visibilityField}>
        <legend>Кто увидит отзыв</legend>
        <label>
          <input type="radio" name={`visibility-${event.eventId}`} value="Private" checked={visibility === "Private"} onChange={() => setVisibility("Private")} disabled={busy} />
          <span><strong>Только я</strong><small>Отзыв и оценки останутся приватными.</small></span>
        </label>
        <label>
          <input type="radio" name={`visibility-${event.eventId}`} value="Public" checked={visibility === "Public"} onChange={() => setVisibility("Public")} disabled={busy} />
          <span><strong>Публично</strong><small>Отзыв появится после проверки модерацией.</small></span>
        </label>
      </fieldset>

      {error && <p className={styles.error} role="alert">{error}</p>}
      <button className={styles.submit} type="submit" disabled={busy || eventRating === null || organizerRating === null}>
        {busy ? "Отправляем…" : "Отправить отзыв"}
      </button>
    </form>
  );
}
