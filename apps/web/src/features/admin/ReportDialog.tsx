"use client";

import { useState, type FormEvent } from "react";
import { Dialog } from "../Dialog";
import { reportError, reportEvent } from "./reports";

export function ReportDialog({ eventId, close, onSubmitted }: {
  eventId: string;
  close: () => void;
  onSubmitted: () => void;
}) {
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    const reason = String(new FormData(event.currentTarget).get("reason") ?? "").trim();
    setBusy(true);
    setError("");
    try {
      await reportEvent(eventId, reason);
      onSubmitted();
    } catch (cause) {
      setError(reportError(cause, "Не удалось отправить жалобу. Попробуйте ещё раз."));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Dialog close={close} title="Пожаловаться на событие">
      <form className="stack" onSubmit={submit}>
        <label htmlFor="report-reason">Что произошло?</label>
        <textarea id="report-reason" name="reason" minLength={5} maxLength={1000} required rows={5} />
        {error && <p className="error" role="alert">{error}</p>}
        <button className="primary" disabled={busy}>{busy ? "Отправляем…" : "Отправить жалобу"}</button>
      </form>
    </Dialog>
  );
}
