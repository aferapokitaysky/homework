import { ProfileAvatar, profileAvatarUrl } from "@/features/profile/ProfileAvatar";
import { useCallback, useEffect, useRef, useState, type CSSProperties } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { errorText, RequestError, request } from "../../lib/http";
import { categories } from "../../lib/events";
import { parsePublicProfile, publicProfileActions, publicProfilePath, type PublicProfile } from "./publicProfile";
import styles from "./PublicProfileDialog.module.css";

function interestLabel(interest: string) {
  return Object.entries(categories).find(([code]) => code === interest)?.[1] ?? interest;
}

function formatOrganizerRating(average: number) {
  const lowerHundredth = Math.floor(average * 100) / 100;
  return new Intl.NumberFormat("ru-RU", { maximumFractionDigits: 2 }).format(lowerHundredth);
}

function ratingCountLabel(count: number) {
  const lastTwoDigits = count % 100;
  if (lastTwoDigits >= 11 && lastTwoDigits <= 14) return "оценок";

  switch (count % 10) {
    case 1: return "оценка";
    case 2:
    case 3:
    case 4: return "оценки";
    default: return "оценок";
  }
}

function OrganizerRating({ average, count }: { average: number | null; count: number }) {
  if (average === null || count === 0) {
    return (
      <section className={styles.rating} aria-labelledby="public-profile-rating">
        <h4 id="public-profile-rating">Оценка организатора</h4>
        <p className={styles.noRating}>Пока нет публичных оценок</p>
      </section>
    );
  }

  const formattedAverage = formatOrganizerRating(average);

  return (
    <section className={styles.rating} aria-labelledby="public-profile-rating">
      <h4 id="public-profile-rating">Оценка организатора</h4>
      <div className={styles.ratingValue}>
        <p>{formattedAverage} из 5 · {count} {ratingCountLabel(count)}</p>
        <span
          className={styles.stars}
          role="img"
          aria-label={`Оценка организатора: ${formattedAverage} из 5`}
        >
          {Array.from({ length: 5 }, (_, index) => {
            const fill = Math.max(0, Math.min(100, Math.floor((average - index) * 10000) / 100));
            return <span key={index} className={styles.star} style={{ "--fill": `${fill}%` } as CSSProperties} aria-hidden="true" />;
          })}
        </span>
      </div>
    </section>
  );
}

function ProfileContacts({ profile }: { profile: PublicProfile }) {
  const contacts = [
    profile.contactEmail && { label: "Эл. почта", href: `mailto:${profile.contactEmail}`, value: profile.contactEmail },
    profile.phone && { label: "Телефон", href: `tel:${profile.phone}`, value: profile.phone },
    profile.telegram && { label: "Telegram", href: `https://t.me/${encodeURIComponent(profile.telegram.replace(/^@/, ""))}`, value: profile.telegram },
  ].filter((contact): contact is { label: string; href: string; value: string } => Boolean(contact));

  if (contacts.length === 0) return null;

  return (
    <section className={styles.contacts} aria-labelledby="public-profile-contacts">
      <h4 id="public-profile-contacts">Контакты</h4>
      <ul>{contacts.map(({ label, href, value }) => (
        <li key={label}><span>{label}</span><a href={href} target={label === "Telegram" ? "_blank" : undefined} rel={label === "Telegram" ? "noopener noreferrer" : undefined}>{value}</a></li>
      ))}</ul>
    </section>
  );
}

function EventHistory({ profile }: { profile: PublicProfile }) {
  if (profile.eventHistory === null) return (
    <section className={styles.history} aria-labelledby="public-profile-history">
      <h4 id="public-profile-history">История мероприятий</h4>
      <p>Владелец скрыл историю мероприятий.</p>
    </section>
  );

  return (
    <section className={styles.history} aria-labelledby="public-profile-history">
      <h4 id="public-profile-history">История мероприятий</h4>
      {profile.eventHistory.length === 0 ? (
        <p>Пока нет прошедших публичных мероприятий.</p>
      ) : (
        <ul>{profile.eventHistory.slice(0, 20).map((event) => (
          <li key={event.eventId}>
            <Link href={`/events/${encodeURIComponent(event.slug)}`}>{event.title}</Link>
            <span>{new Intl.DateTimeFormat("ru-RU", { dateStyle: "medium" }).format(new Date(event.startsAt))}</span>
            <small>{event.role === "Organizer" ? "Организатор" : "Подтверждённая заявка"}</small>
          </li>
        ))}</ul>
      )}
    </section>
  );
}

export function PublicProfileDialog({ userId, close }: { userId: string; close: () => void }) {
  const router = useRouter();
  const navigationStarted = useRef(false);
  useEffect(() => {
    if (navigationStarted.current) return;
    navigationStarted.current = true;
    close();
    router.push(`/users/${encodeURIComponent(userId)}`);
  }, [close, router, userId]);
  return null;
}

export function PublicProfileView({ userId, onLogin }: { userId: string; onLogin: () => void }) {
  const [profile, setProfile] = useState<PublicProfile | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [authRequired, setAuthRequired] = useState(false);

  const loadProfile = useCallback(async (signal?: AbortSignal) => {
    if (!signal?.aborted) setLoading(true);
    setError("");
    setAuthRequired(false);
    try {
      const result = parsePublicProfile(await request<unknown>(publicProfilePath(userId), "GET", undefined, signal));
      if (!signal?.aborted) setProfile(result);
    } catch (cause) {
      if (!signal?.aborted) {
        setAuthRequired(cause instanceof RequestError && cause.status === 401);
        setError(errorText(cause));
      }
    } finally {
      if (!signal?.aborted) setLoading(false);
    }
  }, [userId]);

  useEffect(() => {
    const controller = new AbortController();
    void loadProfile(controller.signal);
    return () => controller.abort();
  }, [loadProfile]);

  async function performAction(action: ReturnType<typeof publicProfileActions>[number]) {
    if (busy) return;
    setBusy(true);
    setError("");
    try {
      await request(action.path, action.method, action.body);
      await loadProfile();
    } catch (cause) {
      if (cause instanceof RequestError && cause.status === 401) setAuthRequired(true);
      setError(errorText(cause));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className={styles.page}>
      <div className={styles.pageContent}>
      {loading && !profile ? (
        <p className={styles.state} role="status">Загружаем профиль…</p>
      ) : authRequired ? (
        <section className={styles.signIn} aria-labelledby="profile-sign-in-title">
          <h2 id="profile-sign-in-title">Войдите, чтобы посмотреть профиль</h2>
          <p>Публичные профили доступны участникам с активной сессией.</p>
          <button type="button" onClick={onLogin}>Войти</button>
        </section>
      ) : error && !profile ? (
        <div className={styles.state}>
          <p role="alert">{error}</p>
          <button className={styles.secondary} type="button" onClick={() => void loadProfile()}>Повторить</button>
        </div>
      ) : profile ? (
        <>
          <PublicProfileCard profile={profile} busy={busy || loading} error={error} onAction={performAction} />
          {loading && <p className={styles.state} role="status">Обновляем профиль…</p>}
          {error && <button className={styles.retry} type="button" disabled={busy} onClick={() => void loadProfile()}>Обновить профиль</button>}
        </>
      ) : (
        <p className={styles.state}>Профиль недоступен.</p>
      )}
      </div>
    </div>
  );
}

export function PublicProfileCard({
  profile,
  busy,
  error,
  onAction,
}: {
  profile: PublicProfile;
  busy: boolean;
  error: string;
  onAction: (action: ReturnType<typeof publicProfileActions>[number]) => void;
}) {
  const visibleInterests = profile.interests?.filter((interest) => interest.trim().length > 0) ?? [];
  const friendshipMessage = profile.friendshipStatus === "PendingIncoming"
    ? "Этот участник отправил вам заявку в друзья."
    : profile.friendshipStatus === "PendingOutgoing"
      ? "Заявка в друзья отправлена."
      : profile.friendshipStatus === "Accepted" ? "Вы в друзьях." : null;

  return (
    <div className={styles.profile} aria-busy={busy}>
      <header className={styles.identity}>
        <ProfileAvatar className={styles.avatar} name={profile.displayName} url={profileAvatarUrl(profile.id, profile.avatarUrl)} />
        <div><h3>{profile.displayName}</h3><p>Профиль участника «Поруч»</p></div>
      </header>
      {profile.bio && <p className={styles.bio}>{profile.bio}</p>}

      {friendshipMessage && <p className={styles.relationshipStatus} role="status">{friendshipMessage}</p>}

      <section className={styles.interests} aria-labelledby="public-profile-interests">
        <h4 id="public-profile-interests">Интересы</h4>
        {profile.interests === null ? (
          <p>Владелец скрыл интересы в публичном профиле.</p>
        ) : visibleInterests.length > 0 ? (
          <ul>{visibleInterests.map((interest) => <li key={interest}>{interestLabel(interest)}</li>)}</ul>
        ) : (
          <p>Владелец пока не добавил интересы.</p>
        )}
      </section>

      <OrganizerRating average={profile.organizerRatingAverage} count={profile.organizerRatingCount} />
      <ProfileContacts profile={profile} />
      <EventHistory profile={profile} />

      {error && <p className={styles.error} role="alert">{error}</p>}
      <div className={styles.actions} role="group" aria-label="Действия с профилем">
        {publicProfileActions(profile).map((action) => (
          <button
            key={action.id}
            className={action.id === "follow" || action.id === "request" || action.id === "accept" ? styles.primary : styles.secondary}
            type="button"
            disabled={busy}
            onClick={() => onAction(action)}
            aria-label={`${action.label}: ${profile.displayName}`}
          >{busy ? "Сохраняем…" : action.label}</button>
        ))}
      </div>
    </div>
  );
}
