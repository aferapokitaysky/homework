import type { Metadata } from "next";
import Link from "next/link";
import { notFound, permanentRedirect } from "next/navigation";
import type { CSSProperties } from "react";
import { PublicEventMap } from "@/features/events/PublicEventMap";
import { PublicEventShare } from "@/features/events/PublicEventShare";
import { eventIdFromSlug, eventSlug, parsePublicEvent, parsePublicEventRating } from "@/features/events/publicEvent";
import { getDirectionsUrl, getEventStatus } from "@/features/events/eventPresentation";
import { formatEventDate } from "@/lib/events";
import { serverSiteUrl } from "@/lib/siteUrl";
import styles from "@/features/events/PublicEventPage.module.css";

type PageProps = { params: Promise<{ slug: string }> };

async function loadEvent(slug: string, includeRating = false) {
  const eventId = eventIdFromSlug(slug);
  if (!eventId) return null;

  const apiBase = (process.env.CORE_API_BASE_URL || "http://localhost:8080/api/v1").replace(/\/$/, "");
  const response = await fetch(`${apiBase}/events/${encodeURIComponent(eventId)}`, {
    headers: { Accept: "application/json" },
    cache: "no-store",
    signal: AbortSignal.timeout(8000),
  }).catch(() => null);
  if (!response || response.status === 404) return null;
  if (!response.ok) throw new Error(`Core API event request failed with ${response.status}`);

  const event = parsePublicEvent(await response.json().catch(() => null));
  if (!event || !includeRating) return event;

  const ratingResponse = await fetch(`${apiBase}/events/${encodeURIComponent(eventId)}/reviews?page=1&pageSize=1`, {
    headers: { Accept: "application/json" },
    cache: "no-store",
    signal: AbortSignal.timeout(5000),
  }).catch(() => null);
  const rating = ratingResponse?.ok
    ? parsePublicEventRating(await ratingResponse.json().catch(() => null))
    : null;

  return {
    ...event,
    eventRatingAverage: rating?.average ?? null,
    eventRatingCount: rating?.count ?? 0,
  };
}

function RatingRow({ label, average, count }: { label: string; average: number | null; count: number }) {
  const formattedAverage = average?.toLocaleString("ru-RU", { minimumFractionDigits: 1, maximumFractionDigits: 1 });

  return (
    <div className={styles.ratingRow}>
      <span>{label}</span>
      {formattedAverage ? (
        <span className={styles.ratingValue} aria-label={`${label}: ${formattedAverage} из 5, ${count} оценок`}>
          <span className={styles.stars} style={{ "--rating": `${(average ?? 0) * 20}%` } as CSSProperties} aria-hidden="true">★★★★★</span>
          <strong>{formattedAverage}</strong>
          <span className={styles.ratingCount}>{count} оценок</span>
        </span>
      ) : <span className={styles.noRating}>Пока нет оценок</span>}
    </div>
  );
}

export async function generateMetadata({ params }: PageProps): Promise<Metadata> {
  const { slug } = await params;
  const event = await loadEvent(slug, true);
  if (!event) return { robots: { index: false, follow: false } };

  const canonical = `/events/${eventSlug(event.title, event.id)}`;
  return {
    metadataBase: serverSiteUrl(),
    title: `${event.title} — Поруч`,
    description: event.description.slice(0, 160) || `${event.category} · ${event.venue}`,
    alternates: { canonical },
    openGraph: {
      type: "article",
      url: canonical,
      title: event.title,
      description: event.description.slice(0, 200) || `${event.category} · ${event.venue}`,
      siteName: "Поруч",
      locale: "uk_UA",
    },
    twitter: { card: "summary", title: event.title, description: event.description.slice(0, 200) || event.venue },
  };
}

export default async function PublicEventPage({ params }: PageProps) {
  const { slug } = await params;
  const event = await loadEvent(slug);
  if (!event) notFound();

  const canonicalSlug = eventSlug(event.title, event.id);
  if (slug !== canonicalSlug) permanentRedirect(`/events/${canonicalSlug}`);

  const date = formatEventDate(event.startsAt);
  const eventStatus = getEventStatus(event, Date.now());
  const statusClass = eventStatus
    ? {
      "registration-open": styles.statusOpen,
      full: styles.statusFull,
      "in-progress": styles.statusLive,
      completed: styles.statusDone,
    }[eventStatus.status]
    : styles.statusUnknown;
  const googleMapsUrl = getDirectionsUrl(event, "google");
  const appleMapsUrl = getDirectionsUrl(event, "apple");

  return (
    <main className={styles.page}>
      <header className={styles.topbar}>
        <Link className={styles.brand} href="/" aria-label="Поруч — на главную">Поруч</Link>
        <nav className={styles.topActions} aria-label="Действия со страницей">
          <PublicEventShare />
          <Link className={`${styles.button} ${styles.buttonPrimary}`} href="/">Открыть события</Link>
        </nav>
      </header>

      <div className={styles.main}>
        <article className={styles.content}>
          <header className={styles.eventHeader}>
            <p className={styles.eyebrow}>
              <span>{event.category}</span>
              <span className={styles.metaSeparator} aria-hidden="true">·</span>
              <time dateTime={event.startsAt}>{date.day}</time>
            </p>
            <h1 className={styles.title}>{event.title}</h1>
            <span className={`${styles.status} ${statusClass}`}>
              {eventStatus?.label ?? "Статус уточняется"}
            </span>
            {event.description && <p className={styles.description}>{event.description}</p>}
          </header>

          <dl className={styles.facts}>
            <div className={styles.fact}>
              <dt>Дата и время</dt>
              <dd>{date.full}</dd>
            </div>
            <div className={styles.fact}>
              <dt>Участники</dt>
              <dd>{event.attendees} из {event.capacity}</dd>
            </div>
          </dl>

          <section className={styles.address} aria-label="Место события">
            <div className={styles.addressHeading}>
              <h2>Место встречи</h2>
              <strong>{event.venue}</strong>
            </div>
            <p>Откройте маршрут в приложении карт.</p>
            <div className={styles.mapActions}>
              {googleMapsUrl && <a className={`${styles.button} ${styles.buttonPrimary}`} href={googleMapsUrl} target="_blank" rel="noopener noreferrer">Маршрут в Google Maps</a>}
              {appleMapsUrl && <a className={styles.button} href={appleMapsUrl} target="_blank" rel="noopener noreferrer">Apple Maps</a>}
            </div>
          </section>
        </article>

        <aside className={styles.side}>
          <PublicEventMap event={event} />
          <section className={styles.organizer}>
            <div className={styles.organizerHeading}>
              <h2>Организатор</h2>
              <strong className={styles.organizerName}>{event.organizerDisplayName || "Имя не указано"}</strong>
            </div>
            <div className={styles.ratings} aria-label="Оценки события и организатора">
              <RatingRow label="Событие" average={event.eventRatingAverage} count={event.eventRatingCount} />
              <RatingRow label="Организатор" average={event.organizerRatingAverage} count={event.organizerRatingCount} />
            </div>
            <p className={styles.capacity}>
              <span>Свободные места</span>
              <strong>{Math.max(0, event.capacity - event.attendees)}</strong>
            </p>
          </section>
        </aside>
      </div>

      <footer className={styles.footer}>Место встречи — не ваша текущая геолокация. Поруч не запрашивает её для построения маршрута.</footer>
    </main>
  );
}
