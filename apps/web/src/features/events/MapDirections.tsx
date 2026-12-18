import Image from "next/image";
import { ArrowUpRight } from "lucide-react";
import { getDirectionsUrl } from "./eventPresentation";
import type { LocalEvent } from "@/lib/events";
import styles from "./MapDirections.module.css";

export function MapDirections({ event }: { event: Pick<LocalEvent, "latitude" | "longitude"> }) {
  const providers = [
    { id: "google", label: "Google Maps", icon: "/brand/map-providers/google-maps.png" },
    { id: "apple", label: "Apple Карты", icon: "/brand/map-providers/apple-maps.png" },
  ] as const;
  const links = providers.flatMap(provider => {
    const href = getDirectionsUrl(event, provider.id);
    return href ? [{ ...provider, href }] : [];
  });
  if (!links.length) return <p>Для этого события не указаны корректные координаты места.</p>;
  return <div className={styles.links}>{links.map(link => <a key={link.id} href={link.href} target="_blank" rel="noopener noreferrer"
    aria-label={`${link.label} — открыть маршрут в новой вкладке`}>
    <Image src={link.icon} alt="" width={24} height={24} /><span translate="no">{link.label}</span><ArrowUpRight className={styles.external} size={14} aria-hidden="true" />
  </a>)}</div>;
}
