"use client";

import { useEffect, useRef, useState, type SyntheticEvent } from "react";
import { AlertCircle, ChevronDown, ChevronLeft, ChevronRight, History, RefreshCw } from "lucide-react";
import { listModerationHistory, reportError, type ModerationDecisionAudit, type ModerationHistoryPage } from "./reports";
import { reportStatusLabel } from "./moderationPresentation";
import styles from "./ModerationHistory.module.css";

export function ModerationHistory({ reportId }: { reportId: string }) {
  const [open, setOpen] = useState(false);
  const [page, setPage] = useState(1);
  const [requestedPage, setRequestedPage] = useState(1);
  const [result, setResult] = useState<ModerationHistoryPage | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const controllerRef = useRef<AbortController | null>(null);
  const cacheRef = useRef(new Map<number, ModerationHistoryPage>());

  useEffect(() => () => controllerRef.current?.abort(), []);

  async function loadHistory(requestedPage: number, force = false) {
    setRequestedPage(requestedPage);
    if (!force && cacheRef.current.has(requestedPage)) {
      controllerRef.current?.abort();
      setLoading(false);
      setError("");
      setResult(cacheRef.current.get(requestedPage)!);
      setPage(requestedPage);
      return;
    }
    controllerRef.current?.abort();
    const controller = new AbortController();
    controllerRef.current = controller;
    setLoading(true);
    setError("");
    try {
      const data = await listModerationHistory(reportId, requestedPage, controller.signal);
      if (controller.signal.aborted) return;
      const lastPage = Math.max(1, Math.ceil(data.total / data.pageSize));
      if (requestedPage > lastPage) {
        cacheRef.current.clear();
        await loadHistory(lastPage, true);
        return;
      }
      cacheRef.current.set(requestedPage, data);
      setResult(data);
      setPage(requestedPage);
    } catch (reason) {
      if (!controller.signal.aborted) setError(reportError(reason, "Не удалось загрузить историю."));
    } finally {
      if (!controller.signal.aborted) setLoading(false);
    }
  }

  function onToggle(event: SyntheticEvent<HTMLDetailsElement>) {
    const isOpen = event.currentTarget.open;
    setOpen(isOpen);
    if (isOpen && !result && !loading && !error) void loadHistory(1);
  }

  const pageCount = result ? Math.max(1, Math.ceil(result.total / result.pageSize)) : 1;

  return (
    <details className={styles.history} onToggle={onToggle}>
      <summary>
        <History aria-hidden="true" size={15} />
        <span>История решений</span>
        <ChevronDown aria-hidden="true" size={15} />
      </summary>
      {open && (
        <div className={styles.content} aria-busy={loading}>
          {loading ? (
            <p className={styles.state} role="status" aria-live="polite">
              <span className={styles.spinner} aria-hidden="true" /> Загружаем историю…
            </p>
          ) : error ? (
            <div className={styles.state}>
              <p role="alert"><AlertCircle aria-hidden="true" size={15} /> {error}</p>
              <button type="button" onClick={() => void loadHistory(requestedPage, true)}>
                <RefreshCw aria-hidden="true" size={14} /> Повторить
              </button>
            </div>
          ) : result?.items.length ? (
            <>
              <ol className={styles.timeline} aria-label="Изменения статуса жалобы">
                {result.items.map(item => <HistoryEntry key={item.id} item={item} />)}
              </ol>
              {result.total > result.pageSize && (
                <nav className={styles.pagination} aria-label="Страницы истории решений">
                  <span>Страница {page} из {pageCount}</span>
                  <button type="button" aria-label="Предыдущая страница" disabled={page <= 1 || loading} onClick={() => void loadHistory(page - 1)}>
                    <ChevronLeft aria-hidden="true" size={16} />
                  </button>
                  <button type="button" aria-label="Следующая страница" disabled={page >= pageCount || loading} onClick={() => void loadHistory(page + 1)}>
                    <ChevronRight aria-hidden="true" size={16} />
                  </button>
                </nav>
              )}
            </>
          ) : (
            <p className={styles.empty}>История решений пока пуста.</p>
          )}
        </div>
      )}
    </details>
  );
}

function HistoryEntry({ item }: { item: ModerationDecisionAudit }) {
  return (
    <li>
      <p><strong>{reportStatusLabel(item.oldStatus)}</strong><span aria-hidden="true"> → </span><strong>{reportStatusLabel(item.newStatus)}</strong></p>
      <time dateTime={item.createdAt}>{new Date(item.createdAt).toLocaleString("ru-RU", { dateStyle: "medium", timeStyle: "short" })}</time>
      <span className={styles.actor}>ID модератора: <code>{item.actorId}</code></span>
    </li>
  );
}
