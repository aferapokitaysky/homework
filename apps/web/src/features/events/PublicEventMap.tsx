"use client";

import dynamic from "next/dynamic";
import { useState } from "react";
import type { LocalEvent } from "@/lib/events";
import styles from "./PublicEventMap.module.css";

const EventMap = dynamic(() => import("./EventMap").then((module) => module.EventMap), {
  ssr: false,
  loading: () => <div className={styles.loading}>Загружаем карту…</div>,
});

export function PublicEventMap({ event }: { event: LocalEvent }) {
  const [unavailable, setUnavailable] = useState(false);
  const center: [number, number] = [event.longitude, event.latitude];

  if (unavailable) {
    return <div className={styles.fallback}>Карта недоступна. Адрес: {event.venue}</div>;
  }

  return (
    <div className={styles.map} aria-label={`Карта места события: ${event.venue}`}>
      <EventMap
        events={[event]}
        selectedId={event.id}
        onSelect={() => undefined}
        onBoundsChange={() => undefined}
        onUnavailable={() => setUnavailable(true)}
        center={center}
      />
      <span className={styles.attribution}>© OpenStreetMap · OpenFreeMap</span>
    </div>
  );
}
