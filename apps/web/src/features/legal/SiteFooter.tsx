import Link from "next/link";
import Image from "next/image";
import { CookieSettings } from "./CookieSettings";
import styles from "./SiteFooter.module.css";

const links = [
  ["О сервисе", "/about"],
  ["Поддержка", "/support"],
  ["Конфиденциальность", "/privacy"],
  ["Условия", "/terms"],
  ["Cookies", "/cookies"],
  ["Правила сообщества", "/community-guidelines"],
] as const;

export function SiteFooter() {
  return (
    <footer className={styles.footer}>
      <Link className={styles.brand} href="/" aria-label="Поруч — к событиям"><Image src="/brand/poruch-lockup.png" alt="Поруч" width={2172} height={724} /></Link>
      <nav aria-label="Информация о сервисе">
        {links.map(([label, href]) => <Link key={href} href={href}>{label}</Link>)}
        <CookieSettings />
      </nav>
      <small>© {new Date().getFullYear()} Поруч</small>
    </footer>
  );
}
