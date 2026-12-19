"use client";

import { useRef, useState, type FormEvent } from "react";
import { Dialog } from "@/features/Dialog";
import { fetchWithCsrf } from "@/lib/api";
import styles from "./EventAssistant.module.css";

export function EventAssistant({ close, apiBase, signedIn, signIn }: {
  close: () => void;
  apiBase: string | undefined;
  signedIn: boolean;
  signIn: () => void;
}) {
  const [question, setQuestion] = useState("");
  const [history, setHistory] = useState<{ question: string; answer: string }[]>([]);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const sending = useRef(false);

  async function ask(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const text = question.trim();
    if (!text || !apiBase || sending.current) return;
    sending.current = true;
    setBusy(true);
    setError("");

    try {
      const response = await fetchWithCsrf(apiBase, `${apiBase}/assistant`, {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ text, history }), signal: AbortSignal.timeout(20000),
      });
      if (response.status === 401) {
        setError("Войдите снова, чтобы задать вопрос.");
        return;
      }
      if (response.status === 429) {
        setError("Слишком много запросов. Попробуйте позже.");
        return;
      }
      if (!response.ok) throw new Error("Assistant unavailable");
      const payload: unknown = await response.json();
      if (!payload || typeof payload !== "object" || !("answer" in payload) ||
        typeof payload.answer !== "string" || !payload.answer.trim()) throw new Error("Invalid answer");
      const answer = payload.answer;
      setHistory(previous => [...previous, { question: text, answer }].slice(-5));
      setQuestion("");
    } catch {
      setError("Помощник недоступен. Попробуйте позже.");
    } finally {
      sending.current = false;
      setBusy(false);
    }
  }

  return <Dialog title="Помощник по событиям" close={close}>
    <div className={styles.body}>
      <p>Спросите о публичных событиях в городе.</p>
      {!signedIn ? <button className="primary" onClick={signIn}>Войти</button> :
        <>
        <div className={styles.history} aria-live="polite">
          {history.map((turn, index) => <div key={index} className={styles.turn}>
            <strong>Вы</strong><p>{turn.question}</p>
            <strong>Помощник</strong><div className={styles.answer}>{turn.answer}</div>
          </div>)}
        </div>
        <form className="stack" onSubmit={ask}>
          <label htmlFor="assistant-question">Ваш вопрос</label>
          <textarea id="assistant-question" value={question} onChange={event => setQuestion(event.target.value)}
            placeholder="Какие встречи проходят на выходных?" maxLength={1000} rows={3} required disabled={busy} />
          <button className="primary" disabled={busy || !question.trim() || !apiBase}>
            {busy ? "Ищем ответ…" : "Спросить"}
          </button>
        </form>
        </>}
      {error && <p role="alert">{error}</p>}

    </div>
  </Dialog>;
}
