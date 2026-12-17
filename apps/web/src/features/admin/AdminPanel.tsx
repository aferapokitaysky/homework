"use client";

import { useCallback, useEffect, useRef, useState, type FormEvent } from "react";
import { AlertCircle, Check, ChevronLeft, ChevronRight, Clock3, RefreshCw, X } from "lucide-react";
import { Dialog } from "../Dialog";
import { listReports, moderateReport, reportError, type Decision, type Report } from "./reports";
import { reportCountWord, reportStatusLabel, reportTargetLabel } from "./moderationPresentation";
import { ModerationHistory } from "./ModerationHistory";
import { EventReviewModeration } from "./EventReviewModeration";
import styles from "./AdminPanel.module.css";

const pageSize = 20;

export function AdminPanel({ close }: { close: () => void }) {
  const [activeTab, setActiveTab] = useState<"reports" | "reviews">("reports");
  const [items, setItems] = useState<Report[]>([]);
  const [page, setPage] = useState(1);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState("");
  const [actionError, setActionError] = useState("");
  const [actionMessage, setActionMessage] = useState("");
  const [busyId, setBusyId] = useState("");
  const [reviewBusy, setReviewBusy] = useState(false);
  const decisionPending = useRef(false);
  const [decision, setDecision] = useState<{ id: string; status: Decision } | null>(null);
  const [resolution, setResolution] = useState("");
  const resolutionRef = useRef<HTMLTextAreaElement>(null);
  const reportRefs = useRef(new Map<string, HTMLLIElement>());
  const returnFocusId = useRef("");
  const requestRef = useRef<AbortController | null>(null);

  const refresh = useCallback(async () => {
    requestRef.current?.abort();
    const controller = new AbortController();
    requestRef.current = controller;
    setLoading(true);
    setLoadError("");
    setActionMessage("");
    try {
      const result = await listReports(page, controller.signal);
      if (controller.signal.aborted) return;
      const lastPage = Math.max(1, Math.ceil(result.total / pageSize));
      if (page > lastPage) {
        setPage(lastPage);
        return;
      }
      setItems(result.items);
      setTotal(result.total);
    } catch (error) {
      if (!controller.signal.aborted) setLoadError(reportError(error, "Не удалось загрузить жалобы."));
    } finally {
      if (!controller.signal.aborted) setLoading(false);
    }
  }, [page]);

  useEffect(() => {
    if (activeTab === "reports") void refresh();
    return () => requestRef.current?.abort();
  }, [activeTab, refresh]);

  useEffect(() => {
    if (decision) resolutionRef.current?.focus();
    else if (returnFocusId.current) {
      reportRefs.current.get(returnFocusId.current)?.focus();
      returnFocusId.current = "";
    }
  }, [decision]);

  async function decide(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!decision || decisionPending.current) return;
    decisionPending.current = true;
    setBusyId(decision.id);
    setActionError("");
    setActionMessage("");
    try {
      const updated = await moderateReport(decision.id, decision.status, resolution);
      setItems(current => current.map(report => report.id === updated.id ? updated : report));
      setActionMessage(decision.status === "Resolved" ? "Жалоба рассмотрена." : "Жалоба отклонена.");
      setDecision(null);
      setResolution("");
    } catch (error) {
      setActionError(reportError(error, "Не удалось сохранить решение."));
    } finally {
      decisionPending.current = false;
      setBusyId("");
    }
  }

  function cancelDecision() {
    returnFocusId.current = decision?.id ?? "";
    setDecision(null);
    setResolution("");
    setActionError("");
    setActionMessage("");
  }

  const pageCount = Math.max(1, Math.ceil(total / pageSize));
  const firstItem = total === 0 ? 0 : (page - 1) * pageSize + 1;
  const lastItem = Math.min(page * pageSize, total);

  return (
    <Dialog close={close} closeDisabled={Boolean(busyId) || reviewBusy} title="Модерация">
      <section className={styles.panel} aria-label="Модерация жалоб">
        <header className={styles.heading}>
          <div>
            <h2>{activeTab === "reports" ? "Жалобы" : "Отзывы"}</h2>
            <p className={styles.description}>
              {activeTab === "reports"
                ? "Проверьте обращение и сохраните решение."
                : "Проверяйте отзывы, на которые поступили жалобы."}
            </p>
          </div>
          {activeTab === "reports" && (
            <button
              className={styles.refresh}
              type="button"
              onClick={() => void refresh()}
              disabled={loading || Boolean(busyId)}
              aria-label={loading ? "Обновление списка жалоб" : "Обновить список жалоб"}
            >
              <RefreshCw aria-hidden="true" size={16} className={loading ? styles.spinning : undefined} />
              <span>{loading ? "Обновляем" : "Обновить"}</span>
            </button>
          )}
        </header>

        <div className={styles.adminTabs} aria-label="Разделы модерации">
          <button
            type="button"
            aria-pressed={activeTab === "reports"}
            disabled={Boolean(busyId) || reviewBusy}
            onClick={() => setActiveTab("reports")}
          >
            Жалобы
          </button>
          <button
            type="button"
            aria-pressed={activeTab === "reviews"}
            disabled={Boolean(busyId) || reviewBusy}
            onClick={() => setActiveTab("reviews")}
          >
            Отзывы
          </button>
        </div>

        {activeTab === "reviews" ? (
          <div>
            <EventReviewModeration onBusyChange={setReviewBusy} />
          </div>
        ) : (
        <div>
        <div className={styles.listHeader}>
          <h3>Очередь рассмотрения</h3>
          <span className={styles.total}>{total} {reportCountWord(total)}</span>
        </div>

        {actionMessage && <p className={styles.success} role="status">{actionMessage}</p>}

        {actionError && (
          <div className={styles.alert} role="alert">
            <AlertCircle aria-hidden="true" size={18} />
            <span>{actionError}</span>
          </div>
        )}

        {loading ? (
          <div className={styles.state} role="status" aria-live="polite">
            <span className={styles.spinner} aria-hidden="true" />
            <span>Загружаем жалобы…</span>
          </div>
        ) : loadError ? (
          <div className={styles.state} role="alert">
            <span className={styles.stateIcon}><AlertCircle aria-hidden="true" size={21} /></span>
            <h3>Не удалось загрузить очередь</h3>
            <p>{loadError}</p>
            <button className={styles.retry} type="button" onClick={() => void refresh()}>
              <RefreshCw aria-hidden="true" size={15} /> Повторить
            </button>
          </div>
        ) : items.length === 0 ? (
          <div className={styles.state} role="status">
            <span className={styles.stateIcon}><Check aria-hidden="true" size={21} /></span>
            <h3>Жалоб пока нет</h3>
            <p>Когда появятся обращения, они будут показаны здесь.</p>
          </div>
        ) : (
          <>
            <ol className={styles.reportList} aria-label="Список жалоб">
              {items.map(report => {
                const isEditing = decision?.id === report.id;
                const isBusy = busyId === report.id;
                return (
                  <li
                    className={styles.report}
                    key={report.id}
                    ref={element => {
                      if (element) reportRefs.current.set(report.id, element);
                      else reportRefs.current.delete(report.id);
                    }}
                    tabIndex={-1}
                  >
                    <div className={styles.reportTop}>
                      <span className={`${styles.status} ${report.status === "Open" ? styles.open : styles.closed}`}>
                        {report.status === "Open" ? <Clock3 aria-hidden="true" size={13} /> : <Check aria-hidden="true" size={13} />}
                        {reportStatusLabel(report.status)}
                      </span>
                      <time className={styles.date} dateTime={report.createdAt}>
                        {new Date(report.createdAt).toLocaleString("ru-RU", { dateStyle: "medium", timeStyle: "short" })}
                      </time>
                    </div>
                    <div className={styles.reportMeta}>
                      <span>{reportTargetLabel(report.targetType)}</span>
                      <span className={styles.targetId}>ID: {report.targetId}</span>
                    </div>
                    <p className={styles.reason}>{report.reason}</p>

                    {report.resolution && (
                      <div className={styles.resolution}>
                        <strong>Решение модератора</strong>
                        <p>{report.resolution}</p>
                      </div>
                    )}

                    <ModerationHistory reportId={report.id} />

                    {report.status === "Open" && (isEditing ? (
                      <form className={styles.decisionForm} onSubmit={decide} aria-busy={isBusy}>
                        <label htmlFor={`resolution-${report.id}`}>
                          {decision.status === "Resolved" ? "Решение" : "Причина отклонения"}
                        </label>
                        <textarea
                          ref={resolutionRef}
                          id={`resolution-${report.id}`}
                          value={resolution}
                          onChange={event => setResolution(event.target.value)}
                          minLength={3}
                          maxLength={1000}
                          rows={3}
                          required
                          aria-describedby={`resolution-help-${report.id}`}
                          disabled={isBusy}
                        />
                        <p className={styles.fieldHint} id={`resolution-help-${report.id}`}>
                          Укажите обоснование от 3 до 1000 символов.
                        </p>
                        <div className={styles.formActions}>
                          <button className={styles.submit} type="submit" disabled={isBusy || resolution.trim().length < 3}>
                            {isBusy ? "Сохраняем…" : "Сохранить решение"}
                          </button>
                          <button className={styles.cancel} type="button" onClick={cancelDecision} disabled={Boolean(busyId)}>
                            Отмена
                          </button>
                        </div>
                      </form>
                    ) : (
                      <div className={styles.actions}>
                        <button
                          className={styles.resolve}
                          type="button"
                          disabled={Boolean(busyId)}
                          onClick={() => { returnFocusId.current = report.id; setActionError(""); setActionMessage(""); setResolution(""); setDecision({ id: report.id, status: "Resolved" }); }}
                        >
                          <Check aria-hidden="true" size={16} /> Решить
                        </button>
                        <button
                          className={styles.dismiss}
                          type="button"
                          disabled={Boolean(busyId)}
                          onClick={() => { returnFocusId.current = report.id; setActionError(""); setActionMessage(""); setResolution(""); setDecision({ id: report.id, status: "Dismissed" }); }}
                        >
                          <X aria-hidden="true" size={16} /> Отклонить
                        </button>
                      </div>
                    ))}
                  </li>
                );
              })}
            </ol>

            {total > pageSize && (
              <nav className={styles.pagination} aria-label="Страницы очереди жалоб">
                <p aria-live="polite">Показаны {firstItem}–{lastItem} из {total}</p>
                <div>
                  <button type="button" aria-label="Предыдущая страница" disabled={page <= 1 || loading || Boolean(busyId)} onClick={() => setPage(current => current - 1)}>
                    <ChevronLeft aria-hidden="true" size={18} />
                  </button>
                  <span>Страница {page} из {pageCount}</span>
                  <button type="button" aria-label="Следующая страница" disabled={page >= pageCount || loading || Boolean(busyId)} onClick={() => setPage(current => current + 1)}>
                    <ChevronRight aria-hidden="true" size={18} />
                  </button>
                </div>
              </nav>
            )}
          </>
        )}
        </div>
        )}
      </section>
    </Dialog>
  );
}
