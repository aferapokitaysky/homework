import Image from "next/image";
import { getDirectionsUrl } from "./eventPresentation";
import type { LocalEvent } from "@/lib/events";
import styles from "./MapDirections.module.css";

export function MapDirections({ event }: { event: Pick<LocalEvent, "latitude" | "longitude"> }) {
  const providers = [
    { id: "google", label: "Google Maps", icon: "/brand/map-providers/google-maps.png" },
    { id: "apple", label: "Apple Карты", icon: "/brand/map-providers/apple-maps.png" },
  ] as const;
  const links = providers.map(provider => ({ ...provider, href: getDirectionsUrl(event, provider.id) }));
  if (links.some(link => !link.href)) return <p>Для этого события не указаны корректные координаты места.</p>;
  return <div className={styles.links}>{links.map(link => <a key={link.id} href={link.href!} target="_blank" rel="noopener noreferrer">
    <Image src={link.icon} alt="" width={24} height={24} /><span>{link.label}</span>
  </a>)}</div>;
}
