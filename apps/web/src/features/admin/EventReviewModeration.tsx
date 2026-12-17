"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { AlertCircle, Check, ChevronLeft, ChevronRight, RefreshCw, Star, X } from "lucide-react";
import {
  eventReviewError,
  eventReviewPageSize,
  listEventReviews,
  moderateEventReview,
  type EventReview,
  type EventReviewStatus,
} from "./eventReviews";
import { eventReviewCountWord, eventReviewStatusLabel, formatRating } from "./eventReviewPresentation";
import styles from "./EventReviewModeration.module.css";

type Decision = { review: EventReview; status: "Approved" | "Rejected" };

export function EventReviewModeration({ onBusyChange }: { onBusyChange?: (busy: boolean) => void }) {
  const [status, setStatus] = useState<EventReviewStatus>("Pending");
  const [page, setPage] = useState(1);
  const [items, setItems] = useState<EventReview[]>([]);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState("");
  const [actionError, setActionError] = useState("");
  const [notice, setNotice] = useState("");
  const [decision, setDecision] = useState<Decision | null>(null);
  const [busyId, setBusyId] = useState("");
  const decisionPending = useRef(false);
  const requestRef = useRef<AbortController | null>(null);

  const refresh = useCallback(async () => {
    requestRef.current?.abort();
    const controller = new AbortController();
    requestRef.current = controller;
    setLoading(true);
    setLoadError("");
    try {
      const result = await listEventReviews(status, page, controller.signal);
      if (controller.signal.aborted) return;
      const lastPage = Math.max(1, Math.ceil(result.total / eventReviewPageSize));
      if (page > lastPage) {
        setPage(lastPage);
        return;
      }
      setItems(result.items);
      setTotal(result.total);
    } catch (error) {
      if (!controller.signal.aborted) setLoadError(eventReviewError(error, "Не удалось загрузить отзывы."));
    } finally {
      if (!controller.signal.aborted) setLoading(false);
    }
  }, [page, status]);

  useEffect(() => {
    void refresh();
    return () => requestRef.current?.abort();
  }, [refresh]);

  async function decide() {
    if (!decision || decisionPending.current) return;
    decisionPending.current = true;
    onBusyChange?.(true);
    setBusyId(decision.review.id);
    setActionError("");
    setNotice("");
    try {
      await moderateEventReview(decision.review.id, decision.status);
      setNotice(decision.status === "Approved" ? "Отзыв одобрен." : "Отзыв отклонён.");
      setDecision(null);
      await refresh();
    } catch (error) {
      setActionError(eventReviewError(error, "Не удалось сохранить решение."));
      setDecision(null);
      await refresh();
    } finally {
      decisionPending.current = false;
      onBusyChange?.(false);
      setBusyId("");
    }
  }

  const pageCount = Math.max(1, Math.ceil(total / eventReviewPageSize));
  const firstItem = total === 0 ? 0 : (page - 1) * eventReviewPageSize + 1;
  const lastItem = Math.min(page * eventReviewPageSize, total);

  function changeStatus(next: EventReviewStatus) {
    setStatus(next);
    setPage(1);
    setDecision(null);
    setActionError("");
    setNotice("");
  }

  return (
    <section className={styles.panel} aria-label="Модерация отзывов">
      <header className={styles.toolbar}>
        <div>
          <h3>Публичные отзывы</h3>
          <p>Проверьте текст и оценки перед публикацией.</p>
        </div>
        <button className={styles.refresh} type="button" onClick={() => void refresh()} disabled={loading || Boolean(busyId)}>
          <RefreshCw aria-hidden="true" size={16} className={loading ? styles.spinning : undefined} />
          <span>{loading ? "Обновляем" : "Обновить"}</span>
        </button>
      </header>

      <div className={styles.filters}>
        <label htmlFor="event-review-status">Статус</label>
        <select id="event-review-status" value={status} onChange={event => changeStatus(event.target.value as EventReviewStatus)} disabled={loading || Boolean(busyId)}>
          <option value="Pending">На проверке</option>
          <option value="Approved">Одобрены</option>
          <option value="Rejected">Отклонены</option>
        </select>
        <span className={styles.total}>{total} {eventReviewCountWord(total)}</span>
      </div>

      {actionError && <div className={styles.alert} role="alert"><AlertCircle aria-hidden="true" size={17} />{actionError}</div>}
      {notice && <p className={styles.notice} role="status">{notice}</p>}

      {loading ? (
        <div className={styles.state} role="status" aria-live="polite">
          <span className={styles.spinner} aria-hidden="true" /> Загружаем отзывы…
        </div>
      ) : loadError ? (
        <div className={styles.state}>
          <span className={styles.stateIcon}><AlertCircle aria-hidden="true" size={20} /></span>
          <h4>Не удалось загрузить отзывы</h4>
          <p>{loadError}</p>
          <button className={styles.retry} type="button" onClick={() => void refresh()}><RefreshCw aria-hidden="true" size={15} />Повторить</button>
        </div>
      ) : items.length === 0 ? (
        <div className={styles.state}>
          <span className={styles.stateIcon}><Check aria-hidden="true" size={20} /></span>
          <h4>{status === "Pending" ? "Новых отзывов нет" : `Отзывов со статусом «${eventReviewStatusLabel(status)}» нет`}</h4>
          <p>{status === "Pending" ? "Публичные отзывы, ожидающие проверки, появятся здесь." : "Попробуйте выбрать другой статус."}</p>
        </div>
      ) : (
        <>
          <ol className={styles.list} aria-label="Список публичных отзывов">
            {items.map(review => {
              const activeDecision = decision?.review.id === review.id ? decision : null;
              const statusClass = review.moderationStatus === "Approved"
                ? styles.approved
                : review.moderationStatus === "Rejected" ? styles.rejected : "";
              return (
                <li className={styles.review} key={review.id}>
                  <div className={styles.reviewHeader}>
                    <div>
                      <h4>{review.displayName || "Пользователь"}</h4>
                      <p>Событие · <code>{review.eventId}</code></p>
                    </div>
                    <div className={styles.reviewMeta}>
                      <span className={`${styles.status} ${statusClass}`}>
                        {eventReviewStatusLabel(review.moderationStatus)}
                      </span>
                      <time dateTime={review.createdAt}>{new Date(review.createdAt).toLocaleString("ru-RU", { dateStyle: "medium", timeStyle: "short" })}</time>
                    </div>
                  </div>

                  <div className={styles.ratings} aria-label="Оценки отзыва">
                    <Rating label="Событие" value={review.eventRating} />
                    <Rating label="Организатор" value={review.organizerRating} />
                  </div>

                  <div className={styles.comment}>
                    <span>Комментарий</span>
                    <p>{review.comment?.trim() || "Без комментария"}</p>
                  </div>

                  {review.moderationStatus === "Pending" && (activeDecision ? (
                    <div className={styles.confirmation} role="group" aria-label="Подтверждение решения">
                      <p>{activeDecision.status === "Approved"
                        ? "Одобрить отзыв? Он станет доступен в публичном списке."
                        : "Отклонить отзыв? Он не появится в публичном списке."}</p>
                      <div>
                        <button className={activeDecision.status === "Approved" ? styles.approve : styles.reject} type="button" onClick={() => void decide()} disabled={Boolean(busyId)}>
                          {busyId === review.id ? "Сохраняем…" : activeDecision.status === "Approved" ? "Подтвердить одобрение" : "Подтвердить отклонение"}
                        </button>
                        <button className={styles.cancel} type="button" onClick={() => setDecision(null)} disabled={Boolean(busyId)}>Назад</button>
                      </div>
                    </div>
                  ) : (
                    <div className={styles.actions}>
                      <button className={styles.approve} type="button" disabled={Boolean(busyId)} onClick={() => setDecision({ review, status: "Approved" })}>
                        <Check aria-hidden="true" size={16} /> Одобрить
                      </button>
                      <button className={styles.reject} type="button" disabled={Boolean(busyId)} onClick={() => setDecision({ review, status: "Rejected" })}>
                        <X aria-hidden="true" size={16} /> Отклонить
                      </button>
                    </div>
                  ))}
                </li>
              );
            })}
          </ol>

          {total > eventReviewPageSize && (
            <nav className={styles.pagination} aria-label="Страницы отзывов">
              <p aria-live="polite">Показаны {firstItem}–{lastItem} из {total}</p>
              <div>
                <button type="button" aria-label="Предыдущая страница" disabled={page <= 1 || loading || Boolean(busyId)} onClick={() => setPage(current => current - 1)}><ChevronLeft aria-hidden="true" size={18} /></button>
                <span>Страница {page} из {pageCount}</span>
                <button type="button" aria-label="Следующая страница" disabled={page >= pageCount || loading || Boolean(busyId)} onClick={() => setPage(current => current + 1)}><ChevronRight aria-hidden="true" size={18} /></button>
              </div>
            </nav>
          )}
        </>
      )}
    </section>
  );
}

function Rating({ label, value }: { label: string; value: number }) {
  return (
    <div className={styles.rating}>
      <span>{label}</span>
      <strong><Star aria-hidden="true" size={15} fill="currentColor" />{formatRating(value)}</strong>
    </div>
  );
}
