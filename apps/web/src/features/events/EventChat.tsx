"use client";

import { ChevronDown, MessageCircle, MessagesSquare, Send } from "lucide-react";
import { useEffect, useId, useRef, useState, type FormEvent } from "react";
import { chatError, isGuid, maxMessageBytes, mergeChatMessages, utf8Length, type ChatMessage } from "../../lib/chat";
import { connectChat, type ChatState } from "../../lib/chatConnection";
import styles from "./EventChat.module.css";

export type EventChatProps = { eventId: string; userId: string; onSignIn?: () => void };

const statusLabels = {
  connecting: "Подключаемся…",
  connected: "В сети",
  reconnecting: "Восстанавливаем связь…",
  error: "Нет связи",
  restricted: "Доступ ограничен",
};

const time = new Intl.DateTimeFormat("ru-RU", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });

export function EventChat({ eventId, userId, onSignIn }: EventChatProps) {
  const signInRequested = useRef(false);
  const chatEntry = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (userId && signInRequested.current) {
      signInRequested.current = false;
      chatEntry.current?.focus({ preventScroll: true });
    }
  }, [userId]);
  if (!userId || !isGuid(eventId)) return (
    <section className={styles.room} aria-label="Чат события">
      <header className={styles.heading}><h3><MessagesSquare size={19} aria-hidden="true" />Чат события</h3></header>
      <p className={styles.notice} role="status">{!userId ? "Войдите, чтобы открыть чат события." : "Чат для этого события недоступен."}</p>
      {!userId && onSignIn && <button type="button" className="quiet" onClick={() => {
        signInRequested.current = true;
        onSignIn();
      }}>Войти</button>}
    </section>
  );
  return <ChatDisclosure key={`${eventId}:${userId}`} eventId={eventId.toLowerCase()} userId={userId} entryRef={chatEntry} />;
}

function ChatDisclosure({ eventId, userId, entryRef }: EventChatProps & { entryRef: React.RefObject<HTMLButtonElement | null> }) {
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState("");
  const contentId = useId();
  return (
    <section className={styles.room} aria-label="Чат события">
      <button
        ref={entryRef}
        type="button"
        className={styles.disclosure}
        aria-expanded={open}
        aria-controls={contentId}
        onClick={() => setOpen(value => !value)}
      >
        <span className={styles.disclosureTitle}>
          <MessagesSquare size={19} aria-hidden="true" />
          <span><strong>Чат события</strong><small>Общение участников и организатора</small></span>
        </span>
        <span className={styles.disclosureAction}>
          {open ? "Свернуть" : "Открыть"}<ChevronDown size={16} aria-hidden="true" />
        </span>
      </button>
      <div id={contentId} hidden={!open}>
        {open && <ChatRoom eventId={eventId} userId={userId} draft={draft} onDraftChange={setDraft} />}
      </div>
    </section>
  );
}

function ChatRoom({ eventId, userId, draft, onDraftChange }: EventChatProps & {
  draft: string;
  onDraftChange: (draft: string) => void;
}) {
  const [state, setState] = useState<ChatState>({ status: "connecting" });
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [attempt, setAttempt] = useState(0);
  const [sending, setSending] = useState(false);
  const [sendError, setSendError] = useState("");
  const [olderLoading, setOlderLoading] = useState(false);
  const [olderError, setOlderError] = useState("");
  const [historyExhausted, setHistoryExhausted] = useState(false);
  const previousHeight = useRef<number | null>(null);
  const sendingRequest = useRef(false);
  const historyRequest = useRef(false);
  const session = useRef<ReturnType<typeof connectChat> | null>(null);
  const log = useRef<HTMLDivElement>(null);
  const follow = useRef(true);
  const retryFocus = useRef(false);
  const composer = useRef<HTMLTextAreaElement>(null);
  const hint = useId();

  useEffect(() => {
    if (state.status === "connected" && retryFocus.current) {
      retryFocus.current = false;
      composer.current?.focus({ preventScroll: true });
    }
  }, [state.status]);

  useEffect(() => {
    const chat = connectChat(eventId, {
      state: next => {
        setState(next);
        if (next.status === "error" || next.status === "restricted") {
          setMessages([]);
          setSending(false);
          setSendError("");
        }
      },
      receive: batch => setMessages(current => mergeChatMessages(current, batch)),
    });
    session.current = chat;
    return () => {
      session.current = null;
      chat.stop();
    };
  }, [eventId, attempt]);

  useEffect(() => {
    if (!log.current) return;
    if (previousHeight.current !== null) {
      log.current.scrollTop += log.current.scrollHeight - previousHeight.current;
      previousHeight.current = null;
    } else if (follow.current) log.current.scrollTop = log.current.scrollHeight;
  }, [messages]);

  async function loadOlder() {
    const chat = session.current;
    if (!chat || state.status !== "connected" || historyRequest.current || !messages.length) return;
    historyRequest.current = true;
    setOlderLoading(true);
    setOlderError("");
    try {
      const batch = await chat.older(messages[0].createdAt, messages[0].id);
      if (session.current !== chat) return;
      if (batch.length < 100) setHistoryExhausted(true);
      if (batch.length) {
        follow.current = false;
        previousHeight.current = log.current?.scrollHeight ?? null;
        setMessages(current => mergeChatMessages(current, batch));
      }
    } catch (reason) {
      if (session.current === chat) setOlderError(chatError(reason, "Не удалось загрузить предыдущие сообщения."));
    } finally {
      historyRequest.current = false;
      if (session.current === chat) setOlderLoading(false);
    }
  }

  const bytes = utf8Length(draft.trim());
  const tooLong = bytes > maxMessageBytes;
  const canSend = state.status === "connected" && !sending && bytes > 0 && !tooLong;

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const chat = session.current;
    if (!chat || !canSend || sendingRequest.current) return;
    sendingRequest.current = true;
    setSending(true);
    setSendError("");
    try {
      await chat.send(draft);
      if (session.current === chat) {
        follow.current = true;
        onDraftChange("");
      }
    } catch (reason) {
      if (session.current === chat) setSendError(chatError(reason, "Не удалось отправить сообщение. Попробуйте ещё раз."));
    } finally {
      sendingRequest.current = false;
      if (session.current === chat) setSending(false);
    }
  }

  return (
    <div className={styles.roomContent}>
      <header className={styles.heading}>
        <strong>Сообщения участников</strong>
        <span role="status" data-status={state.status}>{statusLabels[state.status]}</span>
      </header>
      {state.status === "restricted" ? (
        <p className={styles.notice} role="status">{state.message}</p>
      ) : state.status === "error" ? (
        <div className={styles.problem}>
          <p className="error" role="alert">{state.message}</p>
          <button type="button" className="quiet" onClick={() => {
            retryFocus.current = true;
            setState({ status: "connecting" });
            setAttempt(value => value + 1);
          }}>Подключиться снова</button>
        </div>
      ) : (
        <>
          <div
            ref={log}
            className={styles.log}
            role="log"
            aria-label="Сообщения участников"
            aria-relevant="additions"
            aria-busy={state.status === "connecting" || state.status === "reconnecting"}
            tabIndex={0}
            onScroll={({ currentTarget }) => {
              follow.current = currentTarget.scrollHeight - currentTarget.scrollTop - currentTarget.clientHeight < 36;
            }}
          >
            {!historyExhausted && messages.length >= 100 && (
              <button type="button" className="quiet" disabled={olderLoading || state.status !== "connected"} onClick={() => void loadOlder()}>
                {olderLoading ? "Загружаем…" : "Предыдущие сообщения"}
              </button>
            )}
            {olderError && <p className="error" role="alert">{olderError}</p>}
            {messages.length === 0 && (state.status === "connecting" || state.status === "reconnecting") && (
              <p className={styles.empty} role="status">{state.status === "reconnecting" ? "Восстанавливаем связь с чатом…" : "Подключаемся к чату…"}</p>
            )}
            {messages.length === 0 && state.status === "connected" && (
              <p className={styles.empty}>
                <MessageCircle size={24} aria-hidden="true" />
                Здесь пока нет сообщений. Напишите первым.
              </p>
            )}
            {messages.map(message => {
              const own = message.senderId === userId;
              return (
                <article key={message.id} className={styles.bubble} data-own={own}>
                  <header>
                    <strong>{own ? "Вы" : "Участник"}</strong>
                    <time dateTime={message.createdAt}>{time.format(new Date(message.createdAt))}</time>
                  </header>
                  <p>{message.content}</p>
                </article>
              );
            })}
          </div>
          <form className={styles.composer} onSubmit={submit}>
            <label className="field">Сообщение
              <textarea
                ref={composer}
                rows={2}
                required
                value={draft}
                readOnly={sending}
                aria-describedby={hint}
                aria-invalid={tooLong}
                placeholder="Напишите участникам"
                onChange={event => { onDraftChange(event.target.value); setSendError(""); }}
              />
            </label>
            <div className={styles.actions}>
              <span id={hint} role={tooLong ? "alert" : undefined}>
                {tooLong ? `Сообщение длиннее лимита на ${bytes - maxMessageBytes} байт` : state.status !== "connected" ? (draft ? "Черновик сохранён. Отправка станет доступна после подключения." : "Отправка станет доступна после подключения.") : `${bytes} из ${maxMessageBytes} байт`}
              </span>
              <button className="primary" type="submit" disabled={!canSend}>
                <Send size={16} aria-hidden="true" />
                {sending ? "Отправляем…" : "Отправить"}
              </button>
            </div>
            {sendError && <p role="alert" className="error">{sendError}</p>}
          </form>
        </>
      )}
    </div>
  );
}
