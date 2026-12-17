"use client";

import { useRef, useState, type FormEvent } from "react";
import { Dialog } from "../Dialog";
import { reportError, reportEvent, reportReasonError } from "./reports";

export function ReportDialog({ eventId, close, onSubmitted }: {
  eventId: string;
  close: () => void;
  onSubmitted: () => void;
}) {
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const submitting = useRef(false);
  const reasonField = useRef<HTMLTextAreaElement>(null);
  const [reasonError, setReasonError] = useState("");

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (submitting.current) return;
    const reason = String(new FormData(event.currentTarget).get("reason") ?? "").trim();
    const validationError = reportReasonError(reason);
    if (validationError) {
      setReasonError(validationError);
      reasonField.current?.focus();
      return;
    }
    setReasonError("");
    submitting.current = true;
    setBusy(true);
    setError("");
    try {
      await reportEvent(eventId, reason);
      onSubmitted();
    } catch (cause) {
      setError(reportError(cause, "Не удалось отправить жалобу. Попробуйте ещё раз."));
    } finally {
      submitting.current = false;
      setBusy(false);
    }
  }

  return (
    <Dialog close={close} closeDisabled={busy} title="Пожаловаться на событие">
      <form className="stack" onSubmit={submit}>
        <label htmlFor="report-reason">Что произошло?</label>
        <textarea ref={reasonField} id="report-reason" name="reason" minLength={5} maxLength={1000} required rows={5} disabled={busy}
          aria-invalid={Boolean(reasonError)} aria-describedby={reasonError ? "report-reason-error" : undefined}
          onChange={() => { if (reasonError) setReasonError(""); }} />
        {reasonError && <p id="report-reason-error" className="error" role="alert">{reasonError}</p>}
        {error && <p className="error" role="alert">{error}</p>}
        <button className="primary" disabled={busy}>{busy ? "Отправляем…" : "Отправить жалобу"}</button>
      </form>
    </Dialog>
  );
}
