"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { X } from "lucide-react";
import Image from "next/image";
import { errorText, request } from "@/lib/http";
import { canRespondToInvitation, parseEventInvitations, parseInvitableFriends } from "./invitations";
import type { EventInvitation, InvitableFriend } from "./invitations";
import styles from "./EventInvitations.module.css";
import { AnimatedIllustration } from "../AnimatedIllustration";

type ManagerProps = {
  eventId: string;
  canInvite: boolean;
};

export function EventInvitations({ eventId, canInvite }: ManagerProps) {
  const [friends, setFriends] = useState<InvitableFriend[]>([]);
  const [friendPage, setFriendPage] = useState(1);
  const [friendTotal, setFriendTotal] = useState(0);
  const [selectedFriendId, setSelectedFriendId] = useState("");
  const [selectedFriend, setSelectedFriend] = useState<InvitableFriend | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const friendsRequest = useRef<AbortController | null>(null);
  const invitationPending = useRef(false);

  const loadFriends = useCallback(async () => {
    friendsRequest.current?.abort();
    const controller = new AbortController();
    friendsRequest.current = controller;
    setLoading(true);
    setLoadError(null);
    try {
      const payload = await request<{ total: number }>(`/events/${encodeURIComponent(eventId)}/invitations/friends?page=${friendPage}&pageSize=50`, "GET", undefined, controller.signal);
      if (controller.signal.aborted) return;
      const available = parseInvitableFriends(payload);
      const total = Number.isSafeInteger(payload.total) && payload.total >= 0 ? payload.total : available.length;
      if (friendPage > Math.max(1, Math.ceil(total / 50))) {
        setFriendPage(Math.max(1, Math.ceil(total / 50)));
        return;
      }
      setFriends(available);
      setFriendTotal(total);
    } catch (cause) {
      if (!controller.signal.aborted) setLoadError(errorText(cause));
    } finally {
      if (!controller.signal.aborted) setLoading(false);
    }
  }, [eventId, friendPage]);

  useEffect(() => {
    if (!canInvite) return;
    void loadFriends();
    return () => friendsRequest.current?.abort();
  }, [canInvite, loadFriends]);

  const invite = async () => {
    if (!selectedFriendId || invitationPending.current) return;
    invitationPending.current = true;
    setBusy(true);
    setActionError(null);
    setMessage(null);
    try {
      await request(`/events/${encodeURIComponent(eventId)}/invitations`, "POST", { userId: selectedFriendId });
      const friend = selectedFriend;
      setFriends((current) => current.filter((item) => item.id !== selectedFriendId));
      setFriendTotal(current => Math.max(0, current - 1));
      setSelectedFriendId("");
      setSelectedFriend(null);
      setMessage(friend ? `Приглашение отправлено: ${friend.displayName}.` : "Приглашение отправлено.");
      void loadFriends();
    } catch (cause) {
      setActionError(errorText(cause));
    } finally {
      invitationPending.current = false;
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
      ) : friends.length === 0 && friendTotal === 0 ? (
        <p className={styles.empty}>Сейчас некому отправить приглашение.</p>
      ) : (
        <div className={styles.inviteForm}>
          <label className="sr-only" htmlFor="event-invite-friend">Друг</label>
          <select id="event-invite-friend" value={selectedFriendId} onChange={(event) => {
            setSelectedFriendId(event.target.value);
            setSelectedFriend(friends.find(friend => friend.id === event.target.value) ?? null);
            setActionError(null);
          }}>
            <option value="">Выберите друга</option>
            {selectedFriend && !friends.some(friend => friend.id === selectedFriend.id) && <option value={selectedFriend.id}>{selectedFriend.displayName}</option>}
            {friends.map((friend) => <option key={friend.id} value={friend.id}>{friend.displayName}</option>)}
          </select>
          <button type="button" disabled={!selectedFriendId || busy} onClick={() => void invite()}>
            {busy ? "Отправляем…" : "Пригласить"}
          </button>
        </div>
      )}
      {!loading && !loadError && friendTotal > 50 && (
        <nav className={styles.pagination} aria-label="Страницы друзей">
          <span>Страница {friendPage} из {Math.ceil(friendTotal / 50)}</span>
          <div>
            <button type="button" disabled={friendPage === 1 || busy} onClick={() => setFriendPage(current => current - 1)}>Назад</button>
            <button type="button" disabled={friendPage >= Math.ceil(friendTotal / 50) || busy} onClick={() => setFriendPage(current => current + 1)}>Дальше</button>
          </div>
        </nav>
      )}
      {actionError && <p className={styles.error} role="alert">{actionError}</p>}
      {message && <p className={styles.message} role="status" aria-live="polite">{message}</p>}
    </section>
  );
}

export function EventInvitationInbox({ onAccepted }: { onAccepted: (eventId: string) => void }) {
  const dialogRef = useRef<HTMLDialogElement | null>(null);
  const requestRef = useRef<AbortController | null>(null);
  const decisionPending = useRef(false);
  const [open, setOpen] = useState(false);
  const [items, setItems] = useState<EventInvitation[]>([]);
  const [page, setPage] = useState(1);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);

  const loadInvitations = useCallback(async () => {
    requestRef.current?.abort();
    const controller = new AbortController();
    requestRef.current = controller;
    setLoading(true);
    setLoadError(null);
    try {
      const payload = await request<{ total: number }>(`/event-invitations?page=${page}&pageSize=50`, "GET", undefined, controller.signal);
      if (controller.signal.aborted) return;
      setItems(parseEventInvitations(payload));
      setTotal(Number.isSafeInteger(payload.total) && payload.total >= 0 ? payload.total : 0);
    } catch (cause) {
      if (!controller.signal.aborted) setLoadError(errorText(cause));
    } finally {
      if (!controller.signal.aborted) setLoading(false);
    }
  }, [page]);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (open && !dialog.open) dialog.showModal();
    if (!open && dialog.open) dialog.close();
  }, [open]);

  useEffect(() => {
    if (!open) return;
    void loadInvitations();
    return () => requestRef.current?.abort();
  }, [loadInvitations, open]);

  const decide = async (invitation: EventInvitation, decision: "Accept" | "Decline") => {
    if (decisionPending.current) return;
    decisionPending.current = true;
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
      decisionPending.current = false;
      setBusyId(null);
    }
  };

  const pendingCount = items.filter((item) => item.status === "Pending").length;

  return (
    <>
      <button className={styles.openButton} type="button" onClick={() => setOpen(true)}>
        <Image src="/brand/mascots/cutouts/atlas-04/friends-greeting.png" alt="" width={323} height={250} />
        <span>Приглашения{pendingCount > 0 ? ` · ${pendingCount}` : ""}</span>
      </button>
      <dialog ref={dialogRef} className={styles.dialog} aria-labelledby="invitation-inbox-heading" onCancel={() => setOpen(false)} onClose={() => setOpen(false)}>
        <div className={styles.dialogHeader}>
          <div className={styles.headerCopy}>
            <span className={styles.headerLabel}>Входящие</span>
            <h2 id="invitation-inbox-heading">Приглашения</h2>
            <p>Отвечайте на приглашения в события.</p>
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
            <AnimatedIllustration src="/brand/mascots/cutouts/atlas-02/scene-01-02.png" alt="" width={280} height={240} />
            <div>
              <p className={styles.emptyTitle}>Приглашений пока нет</p>
              <p className={styles.empty}>Здесь появятся приглашения от организаторов.</p>
            </div>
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
        {!loading && !loadError && total > 50 && (
          <nav className={styles.pagination} aria-label="Страницы приглашений">
            <span>Страница {page} из {Math.ceil(total / 50)}</span>
            <div>
              <button type="button" disabled={page === 1} onClick={() => setPage(current => current - 1)}>Назад</button>
              <button type="button" disabled={page >= Math.ceil(total / 50)} onClick={() => setPage(current => current + 1)}>Дальше</button>
            </div>
          </nav>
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
