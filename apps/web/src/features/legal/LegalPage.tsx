import Link from "next/link";
import Image from "next/image";
import type { ReactNode } from "react";
import type { LegalDocument } from "./legalDocuments";
import styles from "./LegalPage.module.css";

const legalLinks = [
  ["О сервисе", "/about"],
  ["Поддержка", "/support"],
  ["Конфиденциальность", "/privacy"],
  ["Условия", "/terms"],
  ["Cookies", "/cookies"],
  ["Правила сообщества", "/community-guidelines"],
] as const;

export function LegalPage({ document, path, children, introduction }: { document: LegalDocument; path: string; children?: ReactNode; introduction?: ReactNode }) {
  return (
    <main className={styles.page}>
      <header className={styles.header}>
        <Link className={styles.brand} href="/" aria-label="Поруч — к событиям"><Image src="/brand/poruch-lockup.png" alt="Поруч" width={2172} height={724} /></Link>
        <Link className={styles.back} href="/">К событиям</Link>
      </header>
      <article className={styles.content}>
        <h1 className={styles.title}>{document.title}</h1>
        <p className={styles.summary}>{document.summary}</p>
        <p className={styles.updated}>Обновлено 14 декабря 2026 года. Страница описывает тестовую сборку; перед публичным запуском владелец должен подтвердить контакты и сроки хранения данных.</p>
        {introduction}
        <div className={styles.sections}>
          {document.sections.map((section) => (
            <section className={styles.section} key={section.title}>
              <h2>{section.title}</h2>
              {section.paragraphs?.map((paragraph) => <p key={paragraph}>{paragraph}</p>)}
              {section.bullets && <ul>{section.bullets.map((bullet) => <li key={bullet}>{bullet}</li>)}</ul>}
            </section>
          ))}
        </div>
        {children}
        <nav className={styles.nav} aria-label="Правовая информация">
          {legalLinks.map(([label, href]) => (
            <Link key={href} href={href} aria-current={path === href ? "page" : undefined}>{label}</Link>
          ))}
        </nav>
      </article>
    </main>
  );
}

export function SupportContact() {
  const email = process.env.NEXT_PUBLIC_SUPPORT_EMAIL?.trim();

  return (
    <div className={styles.contact}>
      {email ? (
        <>
        <p>Связаться с поддержкой</p>
        <a className={styles.contactAction} href={`mailto:${email}`}>{email}</a>
        </>
      ) : (
        <p className={styles.contactMissing}>Контакт поддержки пока не настроен. Владелец сервиса должен добавить его до публичного запуска.</p>
      )}
    </div>
  );
}
