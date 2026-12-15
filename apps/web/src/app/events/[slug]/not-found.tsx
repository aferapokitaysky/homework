import Link from "next/link";
import styles from "@/features/events/PublicEventPage.module.css";

export default function PublicEventNotFound() {
  return (
    <main className={styles.errorPage}>
      <section className={styles.errorPanel}>
        <h1>Событие недоступно</h1>
        <p>Ссылка устарела или событие больше нельзя посмотреть.</p>
        <Link className={`${styles.button} ${styles.buttonPrimary}`} href="/">
          События рядом
        </Link>
      </section>
    </main>
  );
}
