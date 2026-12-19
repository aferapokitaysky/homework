import { ProfileAvatar, profileAvatarUrl } from "@/features/profile/ProfileAvatar";
import { useCallback, useEffect, useRef, useState, type CSSProperties } from "react";
import Link from "next/link";
import Image from "next/image";
import { CalendarDays, ChevronLeft, ChevronRight, Music, Users, Shapes, Trophy, Code2, Utensils, Palette, PartyPopper, FerrisWheel, type LucideIcon } from "lucide-react";
import { Dialog } from "../Dialog";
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

const eventIcons: Record<string, LucideIcon> = {
  music: Music,
  sport: Trophy,
  it: Code2,
  food: Utensils,
  art: Palette,
  party: PartyPopper,
  festival: FerrisWheel,
  gathering: Users,
  social: Users,
};

function EventHistory({ profile }: { profile: PublicProfile }) {
  const [visibleCounts, setVisibleCounts] = useState({ Organizer: 5, Participant: 5 });
  const [photoSelection, setPhotoSelection] = useState<{ title: string; urls: string[]; index: number } | null>(null);
  useEffect(() => {
    if (!photoSelection) return;
    const navigate = (event: KeyboardEvent) => {
      if (event.key !== "ArrowLeft" && event.key !== "ArrowRight") return;
      event.preventDefault();
      const step = event.key === "ArrowLeft" ? -1 : 1;
      setPhotoSelection(current => current && ({ ...current, index: Math.max(0, Math.min(current.urls.length - 1, current.index + step)) }));
    };
    document.addEventListener("keydown", navigate);
    return () => document.removeEventListener("keydown", navigate);
  }, [photoSelection]);
  if (profile.eventHistory === null) return (
    <section className={styles.history} aria-labelledby="public-profile-history">
      <h4 id="public-profile-history">Мероприятия</h4>
      <p>Владелец скрыл историю мероприятий.</p>
    </section>
  );

  const history = profile.eventHistory;
  return (
    <section className={styles.history} aria-labelledby="public-profile-history">
      <h4 id="public-profile-history">Мероприятия</h4>
      {history.length === 0 ? <p>Пока нет прошедших публичных мероприятий.</p> : (
        <>
          {(["Organizer", "Participant"] as const).map(role => {
            const events = history.filter(event => event.role === role);
            if (!events.length) return null;
            return (
              <div className={styles.historyGroup} key={role}>
                <h5>{role === "Organizer" ? "Проводил" : "Участвовал"}</h5>
                <ul>{events.slice(0, visibleCounts[role]).map(event => {
                  const EventIcon = eventIcons[event.category] ?? Shapes;
                  return (
                    <li key={event.eventId}>
                      <Link className={styles.eventCard} href={`/events/${encodeURIComponent(event.slug)}`}>
                        {event.coverUrl || event.photoUrls?.[0] ? (
                          <Image className={styles.eventCover} src={event.coverUrl || event.photoUrls![0]} alt="" width={80} height={80} unoptimized />
                        ) : <span className={styles.eventArt} aria-hidden="true"><EventIcon size={24} /></span>}
                        <span className={styles.eventCopy}>
                          <strong>{event.title}</strong>
                          <span><CalendarDays size={14} aria-hidden="true" />{new Intl.DateTimeFormat("ru-RU", { dateStyle: "medium" }).format(new Date(event.startsAt))}</span>
                          <small>{role === "Organizer" ? "Организатор" : "Подтверждённая заявка"}</small>
                          {!!event.photoUrls?.length && <small>Фото · {event.photoUrls.length}</small>}
                        </span>
                      </Link>
                      {!!event.photoUrls?.length && <div className={styles.historyPhotos} aria-label={`Фотографии: ${event.title}`}>
                        {event.photoUrls.map((url, index) => <button key={url} type="button" onClick={() => setPhotoSelection({ title: event.title, urls: event.photoUrls ?? [], index })} aria-label={`Открыть фото ${index + 1} события ${event.title}`}>
                          <Image src={url} alt="" width={64} height={48} unoptimized />
                        </button>)}
                      </div>}
                    </li>
                  );
                })}</ul>
                {events.length > visibleCounts[role] && (
                  <button className={styles.secondary} type="button"
                    aria-label={role === "Organizer" ? "Показать ещё проведённые мероприятия" : "Показать ещё мероприятия с подтверждённой заявкой"}
                    onClick={() => setVisibleCounts(counts => ({
                    ...counts, [role]: counts[role] + 5,
                  }))}>Показать ещё</button>
                )}
              </div>
            );
          })}
        </>
      )}
      {photoSelection && <Dialog title={`${photoSelection.title} · Фото ${photoSelection.index + 1} из ${photoSelection.urls.length}`} close={() => setPhotoSelection(null)}>
        <div className={styles.photoViewer}>
          <Image src={photoSelection.urls[photoSelection.index]} alt={`Фото события ${photoSelection.title}`} width={1200} height={900} unoptimized />
          {photoSelection.urls.length > 1 && <nav aria-label="Переключение фотографий">
            <button className={styles.secondary} type="button" disabled={photoSelection.index === 0} onClick={() => setPhotoSelection(current => current && ({ ...current, index: Math.max(0, current.index - 1) }))}><ChevronLeft size={16} /> Назад</button>
            <button className={styles.secondary} type="button" disabled={photoSelection.index === photoSelection.urls.length - 1} onClick={() => setPhotoSelection(current => current && ({ ...current, index: Math.min(current.urls.length - 1, current.index + 1) }))}>Далее <ChevronRight size={16} /></button>
          </nav>}
        </div>
      </Dialog>}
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
  const [needsRefresh, setNeedsRefresh] = useState(false);
  const actionRequest = useRef<AbortController | null>(null);
  const profileRequest = useRef<AbortController | null>(null);

  const loadProfile = useCallback(async () => {
    profileRequest.current?.abort();
    const controller = new AbortController();
    profileRequest.current = controller;
    const { signal } = controller;
    setLoading(true);
    setError("");
    setAuthRequired(false);
    try {
      const result = parsePublicProfile(await request<unknown>(publicProfilePath(userId), "GET", undefined, signal));
      if (!signal.aborted) {
        setProfile(result);
        setNeedsRefresh(false);
      }
    } catch (cause) {
      if (!signal.aborted) {
        setAuthRequired(cause instanceof RequestError && cause.status === 401);
        setError(errorText(cause));
      }
    } finally {
      if (!signal.aborted) setLoading(false);
    }
  }, [userId]);

  useEffect(() => {
    setProfile(null);
    setNeedsRefresh(false);
    setBusy(false);
    void loadProfile();
    return () => {
      profileRequest.current?.abort();
      actionRequest.current?.abort();
      actionRequest.current = null;
    };
  }, [loadProfile]);

  async function performAction(action: ReturnType<typeof publicProfileActions>[number]) {
    if (actionRequest.current || needsRefresh) return;
    const controller = new AbortController();
    actionRequest.current = controller;
    setBusy(true);
    setError("");
    try {
      await request(action.path, action.method, action.body, AbortSignal.any([controller.signal, AbortSignal.timeout(15000)]));
      if (controller.signal.aborted) return;
      setNeedsRefresh(true);
      await loadProfile();
    } catch (cause) {
      if (!controller.signal.aborted) {
        if (cause instanceof RequestError && cause.status === 401) setAuthRequired(true);
        setError(errorText(cause));
      }
    } finally {
      if (!controller.signal.aborted) {
        actionRequest.current = null;
        setBusy(false);
      }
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
          <PublicProfileCard profile={profile} busy={busy || loading || needsRefresh} error={error} onAction={performAction} />
          {loading && <p className={styles.state} role="status">Обновляем профиль…</p>}
          {needsRefresh && <div className={styles.state} role="status">
            <p>Действие выполнено. Обновите профиль, чтобы продолжить.</p>
            <button className={styles.retry} type="button" disabled={busy || loading} onClick={() => void loadProfile()}>Обновить профиль</button>
          </div>}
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
        <div><span className={styles.eyebrow}>Профиль участника</span><h3>{profile.displayName}</h3></div>
      </header>
      {friendshipMessage && <p className={styles.relationshipStatus} role="status">{friendshipMessage}</p>}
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
      {profile.bio && (
        <section className={styles.about} aria-labelledby="public-profile-about">
          <h4 id="public-profile-about">О себе</h4>
          <p className={styles.bio}>{profile.bio}</p>
        </section>
      )}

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

      <EventHistory key={profile.id} profile={profile} />
      <OrganizerRating average={profile.organizerRatingAverage} count={profile.organizerRatingCount} />
      <ProfileContacts profile={profile} />

    </div>
  );
}
