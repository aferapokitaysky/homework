import type { Metadata } from "next";
import Link from "next/link";
import { notFound, permanentRedirect } from "next/navigation";
import type { CSSProperties } from "react";
import { PublicEventMap } from "@/features/events/PublicEventMap";
import { PublicEventParticipation } from "@/features/events/PublicEventParticipation";
import { PublicEventShare } from "@/features/events/PublicEventShare";
import { Poster } from "@/features/events/Poster";
import { eventIdFromSlug, eventPath, isCanonicalEventSlug, parsePublicEvent, parsePublicEventReviews, type PublicEventReview, type PublicEventReviewsPage } from "@/features/events/publicEvent";
import { getDirectionsUrl, getEventStatus } from "@/features/events/eventPresentation";
import { formatEventDate } from "@/lib/events";
import { serverSiteUrl } from "@/lib/siteUrl";
import styles from "@/features/events/PublicEventPage.module.css";

type PageProps = { params: Promise<{ slug: string }> };

function reviewCountLabel(count: number) {
  const lastTwo = count % 100;
  const last = count % 10;
  const noun = lastTwo >= 11 && lastTwo <= 14 ? "отзывов" : last === 1 ? "отзыв" : last >= 2 && last <= 4 ? "отзыва" : "отзывов";
  return `${count} ${noun}`;
}

async function loadEvent(slug: string) {
  const eventId = eventIdFromSlug(slug);
  if (!eventId) return null;

  const apiBase = (process.env.CORE_API_BASE_URL || "http://localhost:8080/api/v1").replace(/\/$/, "");
  const response = await fetch(`${apiBase}/events/${encodeURIComponent(eventId)}`, {
    headers: { Accept: "application/json" },
    cache: "no-store",
    signal: AbortSignal.timeout(8000),
  });
  if (response.status === 404) return null;
  if (!response.ok) throw new Error(`Core API event request failed with ${response.status}`);

  return parsePublicEvent(await response.json().catch(() => null));
}

async function loadPublicReviews(eventId: string): Promise<PublicEventReviewsPage | null> {
  const apiBase = (process.env.CORE_API_BASE_URL || "http://localhost:8080/api/v1").replace(/\/$/, "");
  const response = await fetch(`${apiBase}/events/${encodeURIComponent(eventId)}/reviews?page=1&pageSize=3`, {
    headers: { Accept: "application/json" },
    cache: "no-store",
    signal: AbortSignal.timeout(5000),
  }).catch(() => null);
  if (!response?.ok) return null;
  return parsePublicEventReviews(await response.json().catch(() => null));
}

function RatingRow({ label, average, count, unavailable = false }: { label: string; average: number | null; count: number; unavailable?: boolean }) {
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
      ) : <span className={styles.noRating}>{unavailable ? "Оценки сейчас недоступны" : "Пока нет оценок"}</span>}
    </div>
  );
}

function ReviewCard({ review }: { review: PublicEventReview }) {
  const date = new Intl.DateTimeFormat("ru-RU", { day: "numeric", month: "long", year: "numeric" }).format(new Date(review.createdAt));

  return (
    <li className={styles.reviewCard}>
      <div className={styles.reviewByline}>
        <strong>{review.displayName}</strong>
        <time className={styles.reviewDate} dateTime={review.createdAt}>{date}</time>
      </div>
      <div className={styles.reviewScores} aria-label={`Оценка события ${review.eventRating} из 5, организатора ${review.organizerRating} из 5`}>
        <span>Событие <strong>{review.eventRating}/5</strong></span>
        <span>Организатор <strong>{review.organizerRating}/5</strong></span>
      </div>
      {review.comment && <p className={styles.reviewComment}>{review.comment}</p>}
    </li>
  );
}

function ReviewPreview({ reviews }: { reviews: PublicEventReviewsPage | null }) {
  return (
    <section className={styles.reviewPreview} aria-labelledby="public-reviews-heading">
      <div className={styles.reviewHeading}>
        <h2 id="public-reviews-heading">Отзывы участников</h2>
        {reviews && reviews.total > 0 && <span>{reviewCountLabel(reviews.total)}</span>}
      </div>
      {reviews === null ? (
        <p className={styles.reviewEmpty} role="status">Отзывы не загрузились. Обновите страницу, чтобы попробовать ещё раз.</p>
      ) : reviews.total === 0 ? (
        <p className={styles.reviewEmpty}>Пока никто не оставил отзыв.</p>
      ) : reviews.items.length === 0 ? (
        <p className={styles.reviewEmpty}>Не удалось показать отзывы.</p>
      ) : (
        <>
          <p className={styles.reviewCount}>Последние {reviews.items.length} из {reviews.total} опубликованных отзывов</p>
          <ul className={styles.reviewList}>{reviews.items.map(review => <ReviewCard key={review.id} review={review} />)}</ul>
        </>
      )}
    </section>
  );
}

export async function generateMetadata({ params }: PageProps): Promise<Metadata> {
  const { slug } = await params;
  const event = await loadEvent(slug);
  if (!event) return { robots: { index: false, follow: false } };

  const canonical = eventPath(event.title, event.id);
  return {
    metadataBase: serverSiteUrl(),
    title: `${event.title} — Поруч`,
    description: event.description.trim().slice(0, 160) || `${event.category} · ${event.venue}`,
    alternates: { canonical },
    openGraph: {
      type: "article",
      url: canonical,
      title: event.title,
      description: event.description.trim().slice(0, 200) || `${event.category} · ${event.venue}`,
      siteName: "Поруч",
      locale: "ru_RU",
    },
    twitter: { card: "summary", title: event.title, description: event.description.trim().slice(0, 200) || event.venue },
  };
}

export default async function PublicEventPage({ params }: PageProps) {
  const { slug } = await params;
  const event = await loadEvent(slug);
  if (!event) notFound();

  if (!isCanonicalEventSlug(slug, event.title, event.id)) permanentRedirect(eventPath(event.title, event.id));

  const reviews = await loadPublicReviews(event.id);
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
  const structuredData = JSON.stringify({
    "@context": "https://schema.org",
    "@type": "Event",
    name: event.title,
    description: event.description || `${event.category} · ${event.venue}`,
    startDate: event.startsAt,
    endDate: event.endsAt,
    eventStatus: "https://schema.org/EventScheduled",
    eventAttendanceMode: "https://schema.org/OfflineEventAttendanceMode",
    location: {
      "@type": "Place",
      name: event.venue,
      geo: {
        "@type": "GeoCoordinates",
        latitude: event.latitude,
        longitude: event.longitude,
      },
    },
    organizer: { "@type": "Person", name: event.organizerDisplayName || "Организатор события" },
    url: new URL(eventPath(event.title, event.id), serverSiteUrl()).toString(),
  }).replace(/</g, "\\u003c");

  return (
    <main className={styles.page}>
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: structuredData }} />
      <header className={styles.topbar}>
        <Link className={styles.brand} href="/" aria-label="Поруч — на главную">Поруч</Link>
        <nav className={styles.topActions} aria-label="Действия со страницей">
          <PublicEventShare />
          <Link className={styles.browseLink} href="/">События рядом</Link>
        </nav>
      </header>

      <div className={styles.main}>
        <div className={styles.eventLayout}>
          <article className={styles.eventCard}>
            <div className={styles.cover} aria-label={`Иллюстрация категории «${event.category}»`}>
              <Poster category={event.category} />
              <span className={styles.coverWordmark}>Поруч</span>
            </div>
            <div className={styles.eventContent}>
              <div className={styles.eventHeader}>
                <div className={styles.eventLabels}>
                  <span className={styles.category}>{event.category}</span>
                  <span className={`${styles.status} ${statusClass}`}>
                    {eventStatus?.label ?? "Статус уточняется"}
                  </span>
                </div>
                <h1 className={styles.title}>{event.title}</h1>
                {event.description && <p className={styles.description}>{event.description}</p>}
              </div>

              <dl className={styles.facts}>
                <div className={styles.fact}>
                  <dt>Когда</dt>
                  <dd><time dateTime={event.startsAt}>{date.full}</time></dd>
                </div>
                <div className={styles.fact}>
                  <dt>Где</dt>
                  <dd>{event.venue}</dd>
                </div>
              </dl>

              <section className={styles.organizer} aria-labelledby="organizer-heading">
                <div className={styles.organizerIdentity}>
                  <span className={styles.organizerAvatar} aria-hidden="true">
                    {(event.organizerDisplayName || "П").trim().slice(0, 1).toLocaleUpperCase("ru")}
                  </span>
                  <div className={styles.organizerHeading}>
                    <h2 id="organizer-heading">Организатор</h2>
                    <strong className={styles.organizerName}>{event.organizerDisplayName || "Имя не указано"}</strong>
                  </div>
                </div>
                <div className={styles.ratings} aria-label="Оценки участников">
                  <RatingRow label="Событие" average={reviews?.eventRating.average ?? null} count={reviews?.eventRating.count ?? 0} unavailable={reviews === null} />
                  <RatingRow label="Организатор" average={event.organizerRatingAverage} count={event.organizerRatingCount} />
                  <p className={styles.ratingHint}>Оценки за событие и работу организатора считаются отдельно.</p>
                </div>
              </section>

              <div className={styles.capacity}>
                <span><strong>{Math.max(0, event.capacity - event.attendees)}</strong> свободных мест</span>
                <span>{event.attendees} из {event.capacity} занято</span>
                <div className={styles.capacityTrack} role="progressbar" aria-label="Заполненность события" aria-valuemin={0} aria-valuemax={event.capacity} aria-valuenow={Math.min(event.attendees, event.capacity)}>
                  <span style={{ width: `${Math.min(100, event.attendees / event.capacity * 100)}%` }} />
                </div>
              </div>

              <PublicEventParticipation key={event.id} event={event} eventStatus={eventStatus?.status ?? null} />
            </div>
          </article>

          <aside className={styles.mapCard} aria-labelledby="venue-heading">
            <div className={styles.mapHeading}>
              <div>
                <h2 id="venue-heading">Место встречи</h2>
                <p>{event.venue}</p>
              </div>
              <span className={styles.mapPin} aria-hidden="true">⌖</span>
            </div>
            <div className={styles.mapSurface}>
              <PublicEventMap event={event} />
            </div>
            <div className={styles.mapActions}>
              {googleMapsUrl && <a className={`${styles.button} ${styles.buttonPrimary}`} href={googleMapsUrl} target="_blank" rel="noopener noreferrer" aria-label="Построить маршрут к событию в Google Maps">Маршрут в Google Maps</a>}
              {appleMapsUrl && <a className={styles.button} href={appleMapsUrl} target="_blank" rel="noopener noreferrer" aria-label="Открыть координаты события в Apple Maps">Apple Maps</a>}
            </div>
            <p className={styles.locationPrivacy}>Для маршрута передаются координаты события. Поруч не запрашивает и не показывает вашу текущую геолокацию.</p>
          </aside>
        </div>

        <ReviewPreview reviews={reviews} />
      </div>

      <footer className={styles.footer}>Публичная страница события · Поруч</footer>
    </main>
  );
}
