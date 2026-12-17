import Link from "next/link";
import Image from "next/image";
import type { ReactNode } from "react";
import styles from "./ProfilePageFrame.module.css";

export function ProfilePageFrame({ title, description, children }: { title: string; description: string; children: ReactNode }) {
  return (
    <main className={styles.page}>
      <header className={styles.header}>
        <Link className={styles.brand} href="/" aria-label="Поруч — на карту">
          <Image src="/brand/poruch-lockup.png" alt="Поруч" width={2172} height={724} priority />
        </Link>
        <Link className={styles.back} href="/">
          <Image src="/brand/mascots/cutouts/atlas-04/friends-map.png" alt="" width={260} height={227} />
          <span>На карту</span>
        </Link>
      </header>
      <section className={styles.content} aria-labelledby="profile-page-title">
        <div className={styles.intro}>
          <p>АККАУНТ</p>
          <h1 id="profile-page-title">{title}</h1>
          <span>{description}</span>
        </div>
        {children}
      </section>
    </main>
  );
}

export function ProfileRouteState({ title, message, action, busy = false, messageRole }: { title: string; message: string; action?: ReactNode; busy?: boolean; messageRole?: "alert" | "status" }) {
  return (
    <section className={styles.state} aria-busy={busy}>
      {busy && <span className={styles.loader} aria-hidden="true" />}
      <h2>{title}</h2>
      <p role={messageRole ?? (busy ? "status" : undefined)}>{message}</p>
      {action}
    </section>
  );
}
