"use client";

import { AnimatedIllustration } from "../AnimatedIllustration";

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { errorText } from "../../lib/http";
import { eventPath } from "../events/publicEvent";
import { getMyEventReviews, type MyEventReviewPage } from "./reviews";
import styles from "./Reviews.module.css";

export function MyReviewHistory() {
  const [result, setResult] = useState<MyEventReviewPage | null>(null);
  const [page, setPage] = useState(1);
  const [requestedPage, setRequestedPage] = useState(1);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const requestRef = useRef<AbortController | null>(null);

  const loadPage = useCallback(async (requestedPage: number) => {
    requestRef.current?.abort();
    const controller = new AbortController();
    requestRef.current = controller;
    const { signal } = controller;
    setRequestedPage(requestedPage);
    setLoading(true);
    setError("");
    try {
      const next = await getMyEventReviews(requestedPage, signal);
      if (!signal.aborted) {
        setResult(next);
        setPage(next.page);
      }
    } catch (cause) {
      if (!signal.aborted) setError(errorText(cause));
    } finally {
      if (!signal.aborted) setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadPage(1);
    return () => requestRef.current?.abort();
  }, [loadPage]);

  const pageCount = result ? Math.max(1, Math.ceil(result.total / result.pageSize)) : 1;

  return (
    <section className={styles.section} aria-labelledby="my-review-history-title" aria-busy={loading}>
      <header className={styles.heading}>
        <div>
          <h2 id="my-review-history-title">Мои отзывы</h2>
          <p>Эта история видна только вам. Публичные отзывы появляются на странице события после модерации.</p>
        </div>
      </header>

      {loading && <p className={styles.state} role="status" aria-live="polite">Загружаем историю отзывов…</p>}
      {error && <div className={styles.errorState}>
          <p role="alert">{error}</p>
          <button type="button" onClick={() => void loadPage(requestedPage)}>Повторить</button>
        </div>}
      {result?.items.length ? <>
            <ul className={styles.events}>
              {result.items.map((review) => (
                <li className={styles.event} key={review.id}>
                  <div className={styles.eventHeading}>
                    <div>
                      <h3><Link href={eventPath(review.title, review.eventId)}>{review.title}</Link></h3>
                      <p>{review.category}{formatDate(review.createdAt) ? ` · Оставлен ${formatDate(review.createdAt)}` : ""}</p>
                    </div>
                    <span className={styles.reviewBadges}>
                      <span className={styles.reviewVisibility}>{review.visibility === "Private" ? "Видно только вам" : "Публичный отзыв"}</span>
                      {review.visibility === "Public" && <span className={styles.reviewVisibility}>{moderationLabel(review.moderationStatus)}</span>}
                    </span>
                  </div>
                  <p className={styles.reviewRatings}>Событие: {review.eventRating}/5 <span aria-hidden="true">·</span> Организатор: {review.organizerRating}/5</p>
                  {review.comment && <p className={styles.reviewComment}>{review.comment}</p>}
                </li>
              ))}
            </ul>
            {result.total > result.pageSize && <nav className={styles.pagination} aria-label="Страницы моих отзывов">
              <span>Страница {page} из {pageCount}</span>
              <button type="button" aria-label="Предыдущая страница" disabled={page <= 1 || loading} onClick={() => void loadPage(page - 1)}>Назад</button>
              <button type="button" aria-label="Следующая страница" disabled={page >= pageCount || loading} onClick={() => void loadPage(page + 1)}>Далее</button>
            </nav>}
          </>
            : !loading && !error && <div className={styles.emptyState}>
                <AnimatedIllustration src="/brand/mascots/cutouts/atlas-03/lime-trophy.png" alt="" width={213} height={170} gesture />
                <p>Вы ещё не оставляли отзывы.</p>
              </div>}
    </section>
  );
}

function moderationLabel(status: "Pending" | "Approved" | "Rejected") {
  if (status === "Pending") return "На модерации";
  if (status === "Rejected") return "Не опубликован";
  return "Проверен";
}

function formatDate(value: string) {
  const date = new Date(value);
  if (!Number.isFinite(date.getTime())) return "";
  return new Intl.DateTimeFormat("ru-RU", { day: "numeric", month: "long", year: "numeric" }).format(date);
}
