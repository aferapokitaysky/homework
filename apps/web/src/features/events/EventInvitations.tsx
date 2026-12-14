"use client";

import { useCallback, useEffect, useRef, useState } from "react";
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
  const [loading, setLoading] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!canInvite) return;
    const controller = new AbortController();
    setLoading(true);
    void request<unknown>(`/events/${encodeURIComponent(eventId)}/invitations/friends`, "GET", undefined, controller.signal)
      .then((payload) => {
        const available = parseInvitableFriends(payload);
        setFriends(available);
        setSelectedFriendId((current) => available.some((friend) => friend.id === current) ? current : "");
        setError(null);
      })
      .catch((cause: unknown) => {
        if (!controller.signal.aborted) setError(errorText(cause));
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });
    return () => controller.abort();
  }, [canInvite, eventId]);

  const invite = async () => {
    if (!selectedFriendId || busy) return;
    setBusy(true);
    setError(null);
    setMessage(null);
    try {
      await request(`/events/${encodeURIComponent(eventId)}/invitations`, "POST", { userId: selectedFriendId });
      const friend = friends.find((item) => item.id === selectedFriendId);
      setFriends((current) => current.filter((item) => item.id !== selectedFriendId));
      setSelectedFriendId("");
      setMessage(friend ? `Приглашение отправлено: ${friend.displayName}.` : "Приглашение отправлено.");
    } catch (cause) {
      setError(errorText(cause));
    } finally {
      setBusy(false);
    }
  };

  if (!canInvite) return null;

  return (
    <section className={styles.panel} aria-labelledby="event-invite-heading">
      <h3 id="event-invite-heading">Пригласить друга</h3>
      <p>Доступны друзья организатора, которые ещё не участвуют в событии.</p>
      {loading ? <p role="status">Загружаем друзей…</p> : error ? <p className={styles.error} role="alert">{error}</p> : friends.length === 0 ? (
        <p>Свободных друзей для приглашения нет.</p>
      ) : (
        <div className={styles.inviteForm}>
          <label className="sr-only" htmlFor="event-invite-friend">Друг</label>
          <select id="event-invite-friend" value={selectedFriendId} onChange={(event) => setSelectedFriendId(event.target.value)}>
            <option value="">Выберите друга</option>
            {friends.map((friend) => <option key={friend.id} value={friend.id}>{friend.displayName}</option>)}
          </select>
          <button type="button" disabled={!selectedFriendId || busy} onClick={() => void invite()}>
            {busy ? "Отправляем…" : "Пригласить"}
          </button>
        </div>
      )}
      {message && <p className={styles.message} role="status">{message}</p>}
    </section>
  );
}

export function EventInvitationInbox({ onAccepted }: { onAccepted: (eventId: string) => void }) {
  const dialogRef = useRef<HTMLDialogElement | null>(null);
  const [open, setOpen] = useState(false);
  const [items, setItems] = useState<EventInvitation[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);

  const loadInvitations = useCallback(async (signal?: AbortSignal) => {
    setLoading(true);
    setError(null);
    try {
      const payload = await request<unknown>("/event-invitations?page=1&pageSize=50", "GET", undefined, signal);
      setItems(parseEventInvitations(payload));
    } catch (cause) {
      if (!signal?.aborted) setError(errorText(cause));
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
    setError(null);
    try {
      await request(`/event-invitations/${encodeURIComponent(invitation.id)}`, "PATCH", { decision });
      setItems((current) => current.map((item) => item.id === invitation.id
        ? { ...item, status: decision === "Accept" ? "Accepted" : "Declined" }
        : item));
      if (decision === "Accept") onAccepted(invitation.eventId);
    } catch (cause) {
      setError(errorText(cause));
      void loadInvitations();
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
      <dialog ref={dialogRef} className={styles.dialog} aria-labelledby="invitation-inbox-heading" onClose={() => setOpen(false)}>
        <div className={styles.dialogHeader}>
          <div>
            <h2 id="invitation-inbox-heading">Приглашения в события</h2>
            <p>Ответить можно только на приглашения, адресованные вам.</p>
          </div>
          <button className={styles.closeButton} type="button" aria-label="Закрыть" onClick={() => setOpen(false)}>×</button>
        </div>
        {error && <p className={styles.error} role="alert">{error}</p>}
        {loading ? <p role="status">Загружаем приглашения…</p> : items.length === 0 ? <p>Приглашений пока нет.</p> : (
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
                    <button className={styles.decline} type="button" disabled={busyId !== null} onClick={() => void decide(item, "Decline")}>Отклонить</button>
                  </div>
                )}
              </li>
            ))}
          </ul>
        )}
      </dialog>
    </>
  );
}

function invitationStatus(status: EventInvitation["status"]): string {
  if (status === "Accepted") return "Принято";
  if (status === "Declined") return "Отклонено";
  return "Ожидает ответа";
}
