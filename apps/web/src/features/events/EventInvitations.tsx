"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { X } from "lucide-react";
import { errorText, request } from "@/lib/http";
import { canRespondToInvitation, parseEventInvitations, parseInvitableFriends } from "./invitations";
import type { EventInvitation, InvitableFriend } from "./invitations";
import styles from "./EventInvitations.module.css";

type ManagerProps = {
  eventId: string;
  canInvite: boolean;
};

export function EventInvitations({ eventId, canInvite }: ManagerProps) {
  const [friends, setFriends] = useState<InvitableFriend[]>([]);
  const [selectedFriendId, setSelectedFriendId] = useState("");
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);

  const loadFriends = useCallback(async (signal?: AbortSignal) => {
    setLoading(true);
    setLoadError(null);
    try {
      const payload = await request<unknown>(`/events/${encodeURIComponent(eventId)}/invitations/friends`, "GET", undefined, signal);
      const available = parseInvitableFriends(payload);
      setFriends(available);
      setSelectedFriendId((current) => available.some((friend) => friend.id === current) ? current : "");
    } catch (cause) {
      if (!signal?.aborted) setLoadError(errorText(cause));
    } finally {
      if (!signal?.aborted) setLoading(false);
    }
  }, [eventId]);

  useEffect(() => {
    if (!canInvite) return;
    const controller = new AbortController();
    void loadFriends(controller.signal);
    return () => controller.abort();
  }, [canInvite, loadFriends]);

  const invite = async () => {
    if (!selectedFriendId || busy) return;
    setBusy(true);
    setActionError(null);
    setMessage(null);
    try {
      await request(`/events/${encodeURIComponent(eventId)}/invitations`, "POST", { userId: selectedFriendId });
      const friend = friends.find((item) => item.id === selectedFriendId);
      setFriends((current) => current.filter((item) => item.id !== selectedFriendId));
      setSelectedFriendId("");
      setMessage(friend ? `Приглашение отправлено: ${friend.displayName}.` : "Приглашение отправлено.");
    } catch (cause) {
      setActionError(errorText(cause));
    } finally {
      setBusy(false);
    }
  };

  if (!canInvite) return null;

  return (
    <section className={styles.panel} aria-labelledby="event-invite-heading">
      <h3 id="event-invite-heading">Пригласить друга</h3>
      <p>Доступны друзья организатора, которые ещё не участвуют в событии.</p>
      {loading ? <p className={styles.state} role="status">Загружаем список друзей…</p> : loadError ? (
        <div className={styles.stateError}>
          <p className={styles.error} role="alert">{loadError}</p>
          <button className={styles.retry} type="button" onClick={() => void loadFriends()}>Загрузить ещё раз</button>
        </div>
      ) : friends.length === 0 ? (
        <p className={styles.empty}>Сейчас некому отправить приглашение.</p>
      ) : (
        <div className={styles.inviteForm}>
          <label className="sr-only" htmlFor="event-invite-friend">Друг</label>
          <select id="event-invite-friend" value={selectedFriendId} onChange={(event) => {
            setSelectedFriendId(event.target.value);
            setActionError(null);
          }}>
            <option value="">Выберите друга</option>
            {friends.map((friend) => <option key={friend.id} value={friend.id}>{friend.displayName}</option>)}
          </select>
          <button type="button" disabled={!selectedFriendId || busy} onClick={() => void invite()}>
            {busy ? "Отправляем…" : "Пригласить"}
          </button>
        </div>
      )}
      {actionError && <p className={styles.error} role="alert">{actionError}</p>}
      {message && <p className={styles.message} role="status" aria-live="polite">{message}</p>}
    </section>
  );
}

export function EventInvitationInbox({ onAccepted }: { onAccepted: (eventId: string) => void }) {
  const dialogRef = useRef<HTMLDialogElement | null>(null);
  const [open, setOpen] = useState(false);
  const [items, setItems] = useState<EventInvitation[]>([]);
  const [loading, setLoading] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);

  const loadInvitations = useCallback(async (signal?: AbortSignal) => {
    setLoading(true);
    setLoadError(null);
    try {
      const payload = await request<unknown>("/event-invitations?page=1&pageSize=50", "GET", undefined, signal);
      setItems(parseEventInvitations(payload));
    } catch (cause) {
      if (!signal?.aborted) setLoadError(errorText(cause));
    } finally {
      if (!signal?.aborted) setLoading(false);
    }
  }, []);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (open && !dialog.open) dialog.showModal();
    if (!open && dialog.open) dialog.close();
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const controller = new AbortController();
    void loadInvitations(controller.signal);
    return () => controller.abort();
  }, [loadInvitations, open]);

  const decide = async (invitation: EventInvitation, decision: "Accept" | "Decline") => {
    setBusyId(invitation.id);
    setActionError(null);
    setMessage(null);
    try {
      await request(`/event-invitations/${encodeURIComponent(invitation.id)}`, "PATCH", { decision });
      setItems((current) => current.map((item) => item.id === invitation.id
        ? { ...item, status: decision === "Accept" ? "Accepted" : "Declined" }
        : item));
      setMessage(decision === "Accept" ? "Вы приняли приглашение." : "Вы отклонили приглашение.");
      if (decision === "Accept") onAccepted(invitation.eventId);
    } catch (cause) {
      setActionError(errorText(cause));
    } finally {
      setBusyId(null);
    }
  };

  const pendingCount = items.filter((item) => item.status === "Pending").length;

  return (
    <>
      <button className={styles.openButton} type="button" onClick={() => setOpen(true)}>
        Приглашения{pendingCount > 0 ? ` · ${pendingCount}` : ""}
      </button>
      <dialog ref={dialogRef} className={styles.dialog} aria-labelledby="invitation-inbox-heading" onCancel={() => setOpen(false)} onClose={() => setOpen(false)}>
        <div className={styles.dialogHeader}>
          <div>
            <h2 id="invitation-inbox-heading">Приглашения в события</h2>
            <p>Выберите, принять приглашение или отказаться.</p>
          </div>
          <button className={styles.closeButton} type="button" aria-label="Закрыть" onClick={() => setOpen(false)}><X aria-hidden="true" /></button>
        </div>
        {message && <p className={styles.message} role="status" aria-live="polite">{message}</p>}
        {actionError && <p className={styles.error} role="alert">{actionError}</p>}
        {loadError && <div className={styles.stateError}>
          <p className={styles.error} role="alert">{loadError}</p>
          <button className={styles.retry} type="button" onClick={() => void loadInvitations()}>Обновить список</button>
        </div>}
        {loading ? <p className={styles.state} role="status">Загружаем приглашения…</p> : items.length === 0 && !loadError ? (
          <div className={styles.emptyState}>
            <p className={styles.emptyTitle}>Приглашений пока нет</p>
            <p className={styles.empty}>Когда вас пригласят, приглашение появится здесь.</p>
          </div>
        ) : items.length > 0 ? (
          <ul className={styles.list}>
            {items.map((item) => (
              <li className={styles.item} key={item.id}>
                <div className={styles.itemTitle}>
                  <strong>{item.eventTitle}</strong>
                  <span>{invitationStatus(item.status)}</span>
                </div>
                <p>{item.inviterDisplayName} · {item.visibility === "Private" ? "Приватное событие" : "Открытое событие"}</p>
                <time dateTime={item.startsAt}>{new Intl.DateTimeFormat("ru", { dateStyle: "medium", timeStyle: "short" }).format(new Date(item.startsAt))}</time>
                {canRespondToInvitation(item) && (
                  <div className={styles.actions}>
                    <button type="button" disabled={busyId !== null} onClick={() => void decide(item, "Accept")}>
                      {busyId === item.id ? "Сохраняем…" : "Принять"}
                    </button>
                    <button className={styles.decline} type="button" disabled={busyId !== null} onClick={() => void decide(item, "Decline")}>
                      {busyId === item.id ? "Сохраняем…" : "Отклонить"}
                    </button>
                  </div>
                )}
              </li>
            ))}
          </ul>
        ) : null}
      </dialog>
    </>
  );
}

function invitationStatus(status: EventInvitation["status"]): string {
  if (status === "Accepted") return "Принято";
  if (status === "Declined") return "Отклонено";
  return "Ожидает ответа";
}
