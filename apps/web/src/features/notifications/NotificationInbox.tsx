"use client";

import { Bell, Check, X } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { mergeInboxReadState, notificationEventPath, requestInbox, requestUnreadCount, type InboxNotification } from "./inboxApi";
import styles from "./NotificationInbox.module.css";
import { AnimatedIllustration } from "../AnimatedIllustration";
import { disablePush, enablePush, hasPushSubscription, supportsPush } from "./pushSettings";

export function NotificationInbox() {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [items, setItems] = useState<InboxNotification[]>([]);
  const [unreadCount, setUnreadCount] = useState<number | null>(null);
  const [status, setStatus] = useState<"loading" | "ready" | "error">("loading");
  const [refreshError, setRefreshError] = useState(false);
  const hasLoaded = useRef(false);
  const [error, setError] = useState("");
  const [revision, setRevision] = useState(0);
  const [pendingId, setPendingId] = useState<string | null>(null);
  const [historyOffset, setHistoryOffset] = useState(100);
  const [hasHistory, setHasHistory] = useState(false);
  const [historyLoading, setHistoryLoading] = useState(false);
  const [historyError, setHistoryError] = useState("");
  const historyRequest = useRef<AbortController | null>(null);
  const loadedHistoryOffset = useRef(100);
  const [pushSupported, setPushSupported] = useState(false);
  const [pushEnabled, setPushEnabled] = useState(false);
  const [pushChecking, setPushChecking] = useState(true);
  const [pushCheckFailed, setPushCheckFailed] = useState(false);
  const [pushCheckRevision, setPushCheckRevision] = useState(0);
  const [pushBusy, setPushBusy] = useState(false);
  const [pushMessage, setPushMessage] = useState("");
  const pushOperation = useRef<AbortController | null>(null);
  const readOperation = useRef<AbortController | null>(null);
  useEffect(() => () => { readOperation.current?.abort(); historyRequest.current?.abort(); }, []);
  useEffect(() => {
    const supported = supportsPush();
    setPushSupported(supported);
    let active = true;
    const controller = new AbortController();
    setPushChecking(supported);
    setPushBusy(false);
    setPushCheckFailed(false);
    setPushMessage("");
    void (supported ? hasPushSubscription(controller.signal) : Promise.resolve(false)).then(enabled => { if (active) setPushEnabled(enabled); }).catch(() => {
      if (active) {
        setPushCheckFailed(true);
        setPushMessage("Не удалось проверить подписку на этом устройстве.");
      }
    }).finally(() => {
      if (active) setPushChecking(false);
    });
    return () => {
      active = false;
      controller.abort();
      pushOperation.current?.abort();
      pushOperation.current = null;
    };
  }, [pushCheckRevision]);

  useEffect(() => {
    const url = new URL(window.location.href);
    if (url.searchParams.get("notifications") === "1") {
      setOpen(true);
      url.searchParams.delete("notifications");
      window.history.replaceState(null, "", url);
    }
  }, []);

  async function togglePush() {
    if (pushChecking || pushCheckFailed || pushOperation.current) return;
    const operation = new AbortController();
    pushOperation.current = operation;
    setPushBusy(true);
    setPushMessage("");
    try {
      if (pushEnabled) await disablePush(operation.signal);
      else await enablePush(operation.signal);
      if (operation.signal.aborted) return;
      setPushEnabled(!pushEnabled);
      setPushMessage(pushEnabled ? "Push отключён." : "Push включён.");
    } catch (reason) {
      if (!operation.signal.aborted) {
        setPushMessage(reason instanceof Error ? reason.message : "Не удалось изменить настройки.");
        setPushCheckFailed(true);
      }
    } finally {
      if (pushOperation.current === operation) {
        pushOperation.current = null;
        setPushBusy(false);
      }
    }
  }
  const dialog = useRef<HTMLDialogElement>(null);

  useEffect(() => {
    const controller = new AbortController();
    void requestUnreadCount(controller.signal).then(count => {
      if (!controller.signal.aborted) setUnreadCount(count);
    }).catch(() => {
      // История остаётся доступной при ошибке отдельного счётчика.
    });
    if (!hasLoaded.current) setStatus("loading");
    setRefreshError(false);
    requestInbox(controller.signal).then(result => {
      if (controller.signal.aborted) return;
      setItems(current => {
        const refreshed = mergeInboxReadState(current, result);
        const ids = new Set(refreshed.map(item => item.id));
        return [...refreshed, ...current.filter(item => !ids.has(item.id))];
      });
      setHistoryOffset(loadedHistoryOffset.current);
      if (loadedHistoryOffset.current === 100) setHasHistory(result.length === 100);
      historyRequest.current?.abort();
      historyRequest.current = null;
      setHistoryLoading(false);
      setHistoryError("");
      hasLoaded.current = true;
      setStatus("ready");
    }).catch(() => {
      if (controller.signal.aborted) return;
      if (hasLoaded.current) setRefreshError(true);
      else setStatus("error");
    });
    return () => controller.abort();
  }, [revision]);

  useEffect(() => {
    let timer: number | undefined;
    const refresh = () => {
      window.clearTimeout(timer);
      // SignalR может прийти раньше завершения транзакции записи.
      timer = window.setTimeout(() => setRevision(value => value + 1), 1000);
    };
    window.addEventListener("poruch:notification", refresh);
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener("poruch:notification", refresh);
    };
  }, []);

  useEffect(() => {
    if (!("serviceWorker" in navigator)) return;
    const openFromPush = (event: MessageEvent) => {
      if (event.data?.type !== "poruch:open-notifications") return;
      setOpen(true);
      setRevision(value => value + 1);
    };
    navigator.serviceWorker.addEventListener("message", openFromPush);
    return () => navigator.serviceWorker.removeEventListener("message", openFromPush);
  }, []);


  useEffect(() => {
    const element = dialog.current;
    if (open && !element?.open) element?.showModal();
    if (!open && element?.open) element.close();
  }, [open]);

  async function markRead(id: string, destination?: string) {
    if (readOperation.current) return;
    const operation = new AbortController();
    readOperation.current = operation;
    setPendingId(id);
    setError("");
    try {
      await requestInbox(operation.signal, id);
      if (operation.signal.aborted) return;
      setItems(current => current.map(item => item.id === id ? { ...item, readAt: new Date().toISOString() } : item));
      setUnreadCount(count => count === null ? null : Math.max(0, count - 1));
      setRevision(value => value + 1);
      if (destination) { setOpen(false); router.push(destination); }
    } catch {
      if (!operation.signal.aborted) setError("Не удалось отметить уведомление прочитанным. Повторите попытку.");
    } finally {
      if (!operation.signal.aborted) {
        readOperation.current = null;
        setPendingId(null);
      }
    }
  }

  async function loadHistory() {
    if (historyRequest.current) return;
    const operation = new AbortController();
    historyRequest.current = operation;
    setHistoryLoading(true);
    setHistoryError("");
    try {
      const result = await requestInbox(operation.signal, undefined, historyOffset);
      if (operation.signal.aborted) return;
      setItems(current => {
        const ids = new Set(current.map(item => item.id));
        return [...current, ...result.filter(item => !ids.has(item.id))];
      });
      loadedHistoryOffset.current += 100;
      setHistoryOffset(loadedHistoryOffset.current);
      setHasHistory(result.length === 100);
    } catch {
      if (!operation.signal.aborted) setHistoryError("Не удалось загрузить предыдущие уведомления.");
    } finally {
      if (historyRequest.current === operation) {
        historyRequest.current = null;
        setHistoryLoading(false);
      }
    }
  }

  const unread = unreadCount ?? items.filter(item => !item.readAt).length;
  return <>
    <button className={styles.trigger} type="button" aria-label={`Уведомления, непрочитанных: ${unread}`} onClick={() => {
      setError("");
      setOpen(true);
      setRevision(value => value + 1);
    }}><Bell size={20} aria-hidden="true" />{unread > 0 && <span>{unread > 99 ? "99+" : unread}</span>}</button>
    <dialog ref={dialog} className={styles.dialog} onClose={() => setOpen(false)} onClick={event => {
      if (event.target === event.currentTarget) setOpen(false);
    }} aria-labelledby="notification-title">
      <header>
        <div className={styles.headerCopy}><span>Аккаунт</span><h2 id="notification-title">Уведомления</h2></div>
        <button className={styles.close} type="button" onClick={() => setOpen(false)} aria-label="Закрыть"><X size={20} /></button>
      </header>
      <section className={styles.pushSettings}>
        <div className={styles.pushCopy}><span className={styles.bellIcon}><Bell size={19} aria-hidden="true" /></span>
          <div><strong>Push-уведомления</strong><small>На этом устройстве</small></div>
        </div>
        {pushSupported ? <button type="button" disabled={pushBusy || pushChecking} onClick={() => {
          if (pushCheckFailed) setPushCheckRevision(value => value + 1);
          else void togglePush();
        }}>
          {pushChecking ? "Проверяем…" : pushBusy ? "Подождите…" : pushCheckFailed ? "Повторить проверку" : pushEnabled ? "Отключить" : "Включить"}
        </button> : <small>Недоступны в браузере</small>}
      </section>
      {pushMessage && <p role="status">{pushMessage}</p>}
      {status === "loading" && <p role="status">Загружаем уведомления…</p>}
      {status === "error" && <p role="alert">Не удалось загрузить уведомления. <button onClick={() => setRevision(value => value + 1)}>Повторить</button></p>}
      {refreshError && <p role="status">Не удалось обновить уведомления. Показаны предыдущие. <button onClick={() => setRevision(value => value + 1)}>Повторить</button></p>}
      {status === "ready" && items.length === 0 && <div className={styles.empty}>
        {open && <AnimatedIllustration src="/brand/mascots/cutouts/atlas-03/lime-bell.png" alt="" width={200} height={168} />}
        <div><strong>Уведомлений пока нет</strong><p>Здесь появятся обновления по вашим событиям.</p></div>
      </div>}
      {error && <p role="alert">{error}</p>}
      <ul>{items.map(item => {
        const eventPath = notificationEventPath(item);
        return <li key={item.id} data-unread={!item.readAt}>
        <span>{item.kind === "approved" ? "Заявка одобрена" : item.kind === "rejected" ? "Заявка отклонена" : `Оставьте отзыв о событии «${item.title ?? "Событие"}»`}
          <small>{new Date(item.createdAt).toLocaleString("ru-RU")}</small>
          {eventPath && <Link href={eventPath} onClick={event => {
            if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
            if (item.readAt) { setOpen(false); return; }
            event.preventDefault();
            void markRead(item.id, eventPath);
          }}>Открыть событие</Link>}
        </span>
        {!item.readAt && <button type="button" disabled={pendingId !== null} onClick={() => void markRead(item.id)}><Check size={16} />Прочитано</button>}
      </li>;
      })}</ul>
      {hasHistory && <button type="button" disabled={historyLoading} onClick={() => void loadHistory()}>
        {historyLoading ? "Загружаем…" : historyError ? "Повторить загрузку" : "Предыдущие уведомления"}
      </button>}
      {historyError && <p role="alert">{historyError}</p>}
    </dialog>
  </>;
}
