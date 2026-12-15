"use client";

import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { Auth } from "@/features/account/Account";
import { errorText, RequestError, request } from "@/lib/http";
import type { EventStatus } from "./eventPresentation";
import type { PublicEvent } from "./publicEvent";
import { getParticipationAction, loadParticipation, parseParticipationState } from "./publicParticipation";
import styles from "./PublicEventPage.module.css";

type ViewerState =
  | { status: "loading"; signedInUserId?: string }
  | { status: "guest" }
  | { status: "ready"; details: Awaited<ReturnType<typeof loadParticipation>> }
  | { status: "error"; message: string };

const descriptions = {
  loading: "Проверяем статус заявки…",
  error: "Не удалось проверить статус заявки.",
  pending: "Организатор ещё не ответил на вашу заявку.",
  joined: "Организатор подтвердил ваше участие.",
  full: "Все места заняты.",
  closed: "Подать заявку уже нельзя.",
  organizer: "Управляйте событием в своём аккаунте.",
  login: "Войдите в аккаунт, чтобы отправить заявку.",
  request: "Организатор рассмотрит вашу заявку.",
  retry: "Организатор отклонил заявку. Вы можете подать её снова.",
};

const actionCopy = {
  login: "Войти, чтобы присоединиться",
  request: "Присоединиться",
  retry: "Подать заявку повторно",
  pending: "Заявка отправлена",
  joined: "Вы участвуете",
  full: "Мест нет",
  closed: "Событие завершено",
  organizer: "Вы организатор",
} as const;

export function PublicEventParticipation({ event, eventStatus }: { event: PublicEvent; eventStatus: EventStatus | null }) {
  const router = useRouter();
  const [viewer, setViewer] = useState<ViewerState>({ status: "loading" });
  const [busy, setBusy] = useState(false);
  const [authOpen, setAuthOpen] = useState(false);
  const [message, setMessage] = useState("");

  useEffect(() => {
    if (viewer.status !== "loading") return;
    const controller = new AbortController();
    const signal = AbortSignal.any([controller.signal, AbortSignal.timeout(15000)]);
    void loadParticipation(event.id, signal, viewer.signedInUserId).then(details => {
      if (controller.signal.aborted) return;
      setViewer({ status: "ready", details });
      if (details.attendees !== event.attendees || details.capacity !== event.capacity) router.refresh();
    }).catch(error => {
      if (controller.signal.aborted) return;
      setViewer(error instanceof RequestError && error.status === 401
        ? { status: "guest" }
        : { status: "error", message: errorText(error) });
    });
    return () => controller.abort();
  }, [event.id, event.attendees, event.capacity, router, viewer]);

  const details = viewer.status === "ready" ? viewer.details : null;
  const { attendees, capacity } = details ?? event;
  const action = getParticipationAction(
    eventStatus,
    details?.participation ?? null,
    details?.userId === event.organizerId,
    details !== null,
    attendees >= capacity,
  );
  const isActionable = action === "login" || action === "request" || action === "retry";
  const description = viewer.status === "loading" || viewer.status === "error" ? viewer.status : action;
  const alert = viewer.status === "error" ? viewer.message : message;

  async function join() {
    if (!details || !isActionable || busy) return;
    setBusy(true);
    setMessage("");
    try {
      const result = await request<{ status?: unknown }>(
        `/events/${encodeURIComponent(event.id)}/participation-requests`,
        "POST",
      );
      const nextParticipation = parseParticipationState(result.status);
      if (nextParticipation !== "pending" && nextParticipation !== "approved") {
        setViewer({ status: "loading" });
        return;
      }
      setViewer({ status: "ready", details: { ...details, participation: nextParticipation } });
    } catch (error) {
      if (error instanceof RequestError && (error.status === 401 || error.status === 409)) {
        setViewer({ status: "loading" });
      } else {
        setMessage(errorText(error));
      }
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className={styles.participation} aria-labelledby="participation-heading">
      <div className={styles.participationCopy}>
        <h2 id="participation-heading">Участие</h2>
        <p role="status"><span key={description}>{descriptions[description]}</span></p>
      </div>
      {viewer.status === "loading" ? (
        <span className={styles.participationLoading} role="status">Проверяем…</span>
      ) : viewer.status === "error" ? (
        <button className={styles.button} type="button" onClick={() => setViewer({ status: "loading" })}>Повторить</button>
      ) : (
        <button
          className={`${styles.button} ${isActionable ? styles.buttonPrimary : ""}`}
          type="button"
          onClick={() => action === "login" ? setAuthOpen(true) : void join()}
          disabled={!isActionable || busy}
        >
          {busy ? "Отправляем заявку…" : actionCopy[action]}
        </button>
      )}
      {alert && <p className={styles.participationMessage} role="alert">{alert}</p>}
      {authOpen && <Auth close={() => setAuthOpen(false)} onUser={(currentUser) => {
        if (currentUser) setViewer({ status: "loading", signedInUserId: currentUser.id });
        setAuthOpen(false);
      }} />}
    </section>
  );
}
