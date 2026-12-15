"use client";

import dynamic from "next/dynamic";
import { useEffect, useState } from "react";
import type { LocalEvent } from "@/lib/events";
import styles from "./PublicEventMap.module.css";

const EventMap = dynamic(() => import("./EventMap").then((module) => module.EventMap), {
  ssr: false,
  loading: () => <div className={styles.loading}>Загружаем карту…</div>,
});

export function PublicEventMap({ event }: { event: LocalEvent }) {
  const [unavailable, setUnavailable] = useState(false);
  const [reducedMotion, setReducedMotion] = useState(false);
  const center: [number, number] = [event.longitude, event.latitude];

  useEffect(() => {
    const preference = window.matchMedia("(prefers-reduced-motion: reduce)");
    const updatePreference = () => setReducedMotion(preference.matches);
    updatePreference();
    preference.addEventListener("change", updatePreference);
    return () => preference.removeEventListener("change", updatePreference);
  }, []);

  if (unavailable) {
    return <div className={styles.fallback} role="status">Карта недоступна. Адрес: {event.venue}</div>;
  }

  return (
    <div className={styles.map}>
      <EventMap
        events={[event]}
        selectedId={event.id}
        reducedMotion={reducedMotion}
        mapLabel={`Карта места встречи: ${event.venue}`}
        mapDescription="На карте отмечено место события. Перемещать карту можно клавишами со стрелками."
        onSelect={() => undefined}
        onBoundsChange={() => undefined}
        onUnavailable={() => setUnavailable(true)}
        center={center}
      />
      <span className={styles.attribution}>© OpenStreetMap · OpenFreeMap</span>
    </div>
  );
}
