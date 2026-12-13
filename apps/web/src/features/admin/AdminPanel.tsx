"use client";

import { useCallback, useEffect, useState, type FormEvent } from "react";
import { Dialog } from "../Dialog";
import { listReports, moderateReport, reportError, type Decision, type Report } from "./reports";

export function AdminPanel({ close }: { close: () => void }) {
  const [items, setItems] = useState<Report[]>([]);
  const [page, setPage] = useState(1);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(true);
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState("");
  const [decision, setDecision] = useState<{ id: string; status: Decision } | null>(null);
  const [resolution, setResolution] = useState("");
  const refresh = useCallback(async (signal: AbortSignal) => {
    setLoading(true);
    try {
      const result = await listReports(page, signal);
      setItems(result.items);
      setTotal(result.total);
      setMessage("");
    }
    catch (error) { if (!signal.aborted) setMessage(reportError(error, "Не удалось загрузить жалобы.")); }
    finally { if (!signal.aborted) setLoading(false); }
  }, [page]);
  useEffect(() => { const controller = new AbortController(); void refresh(controller.signal); return () => controller.abort(); }, [refresh]);
  async function decide(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!decision || busy) return;
    setBusy(decision.id); setMessage("");
    try {
      const updated = await moderateReport(decision.id, decision.status, resolution);
      setItems(current => current.map(report => report.id === decision.id ? updated : report));
      setDecision(null);
      setResolution("");
    }
    catch (error) { setMessage(reportError(error, "Не удалось сохранить решение.")); }
    finally { setBusy(""); }
  }
  return <Dialog close={close} title="Очередь модерации"><div className="stack">
    <button className="quiet" disabled={loading} onClick={() => { const controller = new AbortController(); void refresh(controller.signal); }}>Обновить список</button>
    {message && <p className="error" role="alert">{message}</p>}
    {loading ? <p>Загружаем жалобы…</p> : items.length === 0 ? <p>Жалоб пока нет.</p> : items.map(report => <article className="moderation-card" key={report.id}>
      <p>{report.reason}</p>
      <small>{report.targetType} · {report.targetId} · {new Date(report.createdAt).toLocaleString("ru-RU")}</small>
      <p>Статус: {report.status === "Open" ? "Открыта" : report.status === "Resolved" ? "Решена" : "Отклонена"}</p>
      {report.resolution && <p>Решение: {report.resolution}</p>}
      {report.status === "Open" && (decision?.id === report.id ? <form className="stack" onSubmit={decide}>
        <label htmlFor={`resolution-${report.id}`}>{decision.status === "Resolved" ? "Принятое решение" : "Причина отклонения"}</label>
        <textarea id={`resolution-${report.id}`} value={resolution} onChange={event => setResolution(event.target.value)} minLength={3} maxLength={1000} rows={3} required />
        <div className="pair"><button className="primary" disabled={Boolean(busy)}>{busy ? "Сохраняем…" : "Сохранить решение"}</button><button type="button" className="quiet" disabled={Boolean(busy)} onClick={() => { setDecision(null); setResolution(""); }}>Отмена</button></div>
      </form> : <div className="pair"><button className="primary" disabled={Boolean(busy)} onClick={() => setDecision({ id: report.id, status: "Resolved" })}>Решить</button><button className="quiet" disabled={Boolean(busy)} onClick={() => setDecision({ id: report.id, status: "Dismissed" })}>Отклонить</button></div>)}
    </article>)}
    {!loading && total > 20 && <nav className="pair" aria-label="Страницы жалоб">
      <button className="quiet" disabled={page <= 1} onClick={() => setPage(current => current - 1)}>Назад</button>
      <span>Страница {page} из {Math.ceil(total / 20)}</span>
      <button className="quiet" disabled={page >= Math.ceil(total / 20)} onClick={() => setPage(current => current + 1)}>Дальше</button>
    </nav>}
  </div></Dialog>;
}
