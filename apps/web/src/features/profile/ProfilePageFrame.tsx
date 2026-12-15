import Link from "next/link";
import type { ReactNode } from "react";
import styles from "./ProfilePageFrame.module.css";

export function ProfilePageFrame({ title, description, children }: { title: string; description: string; children: ReactNode }) {
  return (
    <main className={styles.page}>
      <header className={styles.header}>
        <Link className={styles.brand} href="/" aria-label="Поруч — на карту">поруч<span>.</span></Link>
        <Link className={styles.back} href="/">На карту</Link>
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
