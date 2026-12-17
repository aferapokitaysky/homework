"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { AnimatedIllustration } from "../AnimatedIllustration";
import { errorText } from "../../lib/http";
import { EventReviewForm } from "./EventReviewForm";
import { getPendingEventReviews, type PendingEventReview } from "./reviews";
import styles from "./Reviews.module.css";

export function PendingEventReviews({ refreshKey = 0 }: { refreshKey?: number }) {
  const [events, setEvents] = useState<PendingEventReview[]>([]);
  const [submittedEventIds, setSubmittedEventIds] = useState<Set<string>>(() => new Set());
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const requestRef = useRef<AbortController | null>(null);

  const load = useCallback(async () => {
    requestRef.current?.abort();
    const controller = new AbortController();
    requestRef.current = controller;
    const { signal } = controller;
    setLoading(true);
    setError("");
    try {
      const result = await getPendingEventReviews(signal);
      if (!signal?.aborted) {
        setEvents(result);
        setSubmittedEventIds(new Set());
      }
    } catch (cause) {
      if (!signal?.aborted) setError(errorText(cause));
    } finally {
      if (!signal?.aborted) setLoading(false);
    }
  }, []);

  const markSubmitted = useCallback((eventId: string) => {
    requestRef.current?.abort();
    setLoading(false);
    setSubmittedEventIds((current) => new Set(current).add(eventId));
  }, []);
  const pendingCount = events.length - submittedEventIds.size;

  useEffect(() => {
    void load();
    return () => requestRef.current?.abort();
  }, [load, refreshKey]);

  return (
    <section className={styles.section} aria-labelledby="pending-reviews-title" aria-busy={loading}>
      <header className={styles.heading}>
        <div><h2 id="pending-reviews-title">Отзывы о событиях</h2><p>Оцените событие и организатора. Осталось: {pendingCount}.</p></div>
        {!loading && <button className={styles.refresh} type="button" onClick={() => { setLoading(true); void load(); }}>Обновить</button>}
      </header>

      {loading && <p className={styles.state} role="status">Загружаем события…</p>}
      {error && <div className={styles.errorState}><p role="alert">{error}</p><button type="button" onClick={() => { setLoading(true); void load(); }}>Повторить</button></div>}
      {events.length === 0 ? !loading && !error && (
          <div className={styles.emptyState}>
            <AnimatedIllustration src="/brand/mascots/cutouts/atlas-03/lime-trophy.png" alt="" width={213} height={170} gesture />
            <p>Пока нет событий, которые можно оценить.</p>
          </div>
        ) : <ul className={styles.events}>{events.map((event) => (
            <li className={styles.event} key={event.eventId}>
              <div className={styles.eventHeading}>
                <div><h3>{event.title}</h3><p>{event.category}{event.venue ? ` · ${event.venue}` : ""}</p></div>
                <time dateTime={event.endsAt}>{formatEventDate(event.endsAt)}</time>
              </div>
              <EventReviewForm event={event} onSubmitted={markSubmitted} submitted={submittedEventIds.has(event.eventId)} />
            </li>
          ))}</ul>}
    </section>
  );
}

function formatEventDate(value: string): string {
  const date = new Date(value);
  if (!Number.isFinite(date.getTime())) return "";
  return new Intl.DateTimeFormat("ru-RU", { day: "numeric", month: "long", year: "numeric" }).format(date);
}
