"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { errorText, request, RequestError } from "@/lib/http";
import {
  parseParticipationRequestPage,
  type ParticipationRequest,
} from "./participation";
import styles from "./ParticipationManagement.module.css";

type Props = {
  eventId: string;
  attendees: number;
  onApproved: () => void;
};

const pageSize = 50;

export function ParticipationManagement({ eventId, attendees, onApproved }: Props) {
  const [items, setItems] = useState<ParticipationRequest[]>([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [actionMessage, setActionMessage] = useState<string | null>(null);
  const requestRef = useRef<AbortController | null>(null);
  const moderationPending = useRef(false);

  const loadRequests = useCallback(async () => {
    requestRef.current?.abort();
    const controller = new AbortController();
    requestRef.current = controller;
    setLoading(true);
    setError(null);
    try {
      const response = await request<unknown>(
        `/events/${encodeURIComponent(eventId)}/participation-requests?page=${page}&pageSize=${pageSize}&pendingOnly=true`,
        "GET",
        undefined,
        controller.signal,
      );
      if (controller.signal.aborted) return;
      const result = parseParticipationRequestPage(response);
      setItems(result.items);
      setTotal(result.total);
    } catch (cause) {
      if (controller.signal.aborted) return;
      setError(errorText(cause));
    } finally {
      if (!controller.signal.aborted) setLoading(false);
    }
  }, [eventId, page]);

  useEffect(() => {
    void loadRequests();
    return () => requestRef.current?.abort();
  }, [loadRequests]);

  const moderate = async (item: ParticipationRequest, status: "Approved" | "Rejected") => {
    if (moderationPending.current) return;
    moderationPending.current = true;
    setBusyId(item.id);
    setActionError(null);
    setActionMessage(null);
    try {
      await request(`/participation-requests/${encodeURIComponent(item.id)}`, "PATCH", { status });
      setItems((current) => current.filter((requestItem) => requestItem.id !== item.id));
      setTotal(current => Math.max(0, current - 1));
      if (items.length === 1 && page > 1) setPage(current => current - 1);
      setActionMessage(status === "Approved"
        ? `Заявка от ${item.displayName} одобрена.`
        : `Заявка от ${item.displayName} отклонена.`);
      if (status === "Approved") onApproved();
    } catch (cause) {
      setActionError(errorText(cause));
      if (cause instanceof RequestError && cause.status === 409) {
        void loadRequests();
      }
    } finally {
      moderationPending.current = false;
      setBusyId(null);
    }
  };

  const pageCount = Math.max(1, Math.ceil(total / pageSize));

  return (
    <section className={styles.panel} aria-labelledby="participation-heading" aria-busy={loading || busyId !== null}>
      <div className={styles.heading}>
        <div>
          <h3 id="participation-heading">Участники</h3>
          <p>{attendees} подтверждено · {total} заявок всего</p>
        </div>
        <button className={styles.refresh} type="button" onClick={() => void loadRequests()} disabled={loading}>
          Обновить
        </button>
      </div>

      {actionError && <p className={styles.error} role="alert">{actionError}</p>}
      {actionMessage && <p className={styles.success} role="status" aria-live="polite">{actionMessage}</p>}
      {loading ? (
        <p className={styles.state} role="status">Загружаем заявки…</p>
      ) : error ? (
        <div className={styles.empty} role="alert">
          <p>{error}</p>
          <button className={styles.retry} onClick={() => void loadRequests()}>Повторить</button>
        </div>
      ) : items.length === 0 ? (
        <div className={styles.emptyState}>
          <p className={styles.emptyTitle}>Новых заявок нет</p>
          <p className={styles.state}>Новые заявки появятся здесь.</p>
        </div>
      ) : (
        <ul className={styles.list}>
          {items.map((item) => (
            <li className={styles.item} key={item.id}>
              <div className={styles.person}>
                <span className={styles.avatar} aria-hidden="true">{item.displayName.trim().charAt(0).toLocaleUpperCase("ru")}</span>
                <span className={styles.identity}>
                  <strong>{item.displayName}</strong>
                  <time dateTime={item.createdAt}>{new Intl.DateTimeFormat("ru", { dateStyle: "medium" }).format(new Date(item.createdAt))}</time>
                </span>
              </div>
              <div className={styles.actions}>
                <button className={styles.approve} type="button" disabled={busyId !== null} onClick={() => void moderate(item, "Approved")}>
                  {busyId === item.id ? "Сохраняем…" : "Одобрить"}
                </button>
                <button className={styles.reject} type="button" disabled={busyId !== null} onClick={() => void moderate(item, "Rejected")}>
                  {busyId === item.id ? "Сохраняем…" : "Отклонить"}
                </button>
              </div>
            </li>
          ))}
        </ul>
      )}

      {pageCount > 1 && (
        <nav className={styles.pagination} aria-label="Страницы заявок">
          <span>Страница {page} из {pageCount}</span>
          <div>
            <button type="button" onClick={() => setPage((current) => Math.max(1, current - 1))} disabled={page === 1 || loading}>Назад</button>
            <button type="button" onClick={() => setPage((current) => Math.min(pageCount, current + 1))} disabled={page === pageCount || loading}>Дальше</button>
          </div>
        </nav>
      )}
    </section>
  );
}
