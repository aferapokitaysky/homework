"use client";

import { useCallback, useEffect, useState } from "react";
import { Dialog } from "../Dialog";
import { listReports, moderateReport, reportError, type Decision, type Report } from "./reports";

export function AdminPanel({ close }: { close: () => void }) {
  const [items, setItems] = useState<Report[]>([]);
  const [page, setPage] = useState(1);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(true);
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState("");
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
  async function decide(id: string, status: Decision) {
    const resolution = window.prompt(status === "Resolved" ? "Опишите принятое решение" : "Укажите причину отклонения");
    if (resolution === null) return;
    setBusy(id); setMessage("");
    try {
      await moderateReport(id, status, resolution);
      setItems(current => current.map(report => report.id === id
        ? { ...report, status, resolution, resolvedAt: new Date().toISOString() }
        : report));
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
      {report.status === "Open" && <div className="pair"><button className="primary" disabled={Boolean(busy)} onClick={() => void decide(report.id, "Resolved")}>Решить</button><button className="quiet" disabled={Boolean(busy)} onClick={() => void decide(report.id, "Dismissed")}>Отклонить</button></div>}
    </article>)}
    {!loading && total > 20 && <nav className="pair" aria-label="Страницы жалоб">
      <button className="quiet" disabled={page <= 1} onClick={() => setPage(current => current - 1)}>Назад</button>
      <span>Страница {page} из {Math.ceil(total / 20)}</span>
      <button className="quiet" disabled={page >= Math.ceil(total / 20)} onClick={() => setPage(current => current + 1)}>Дальше</button>
    </nav>}
  </div></Dialog>;
}
