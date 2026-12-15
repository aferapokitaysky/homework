import { useCallback, useEffect, useState, type CSSProperties } from "react";
import { Dialog } from "../Dialog";
import { errorText, request } from "../../lib/http";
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

export function PublicProfileDialog({ userId, close }: { userId: string; close: () => void }) {
  const [profile, setProfile] = useState<PublicProfile | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const loadProfile = useCallback(async (signal?: AbortSignal) => {
    if (!signal?.aborted) setLoading(true);
    setError("");
    try {
      const result = parsePublicProfile(await request<unknown>(publicProfilePath(userId), "GET", undefined, signal));
      if (!signal?.aborted) setProfile(result);
    } catch (cause) {
      if (!signal?.aborted) setError(errorText(cause));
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
      setError(errorText(cause));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Dialog close={close} title="Профиль пользователя">
      {loading && !profile ? (
        <p className={styles.state} role="status">Загружаем профиль…</p>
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
    </Dialog>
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
        <span className={styles.avatar} aria-hidden="true">{profile.displayName.trim().charAt(0).toLocaleUpperCase("ru-RU")}</span>
        <div><h3>{profile.displayName}</h3><p>Профиль участника «Поруч»</p></div>
      </header>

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
