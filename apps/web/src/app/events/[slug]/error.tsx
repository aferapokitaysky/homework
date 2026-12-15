"use client";

import styles from "@/features/events/PublicEventPage.module.css";

export default function PublicEventError({ retry }: { error: Error & { digest?: string }; retry: () => void }) {
  return (
    <main className={styles.errorPage}>
      <section className={styles.errorPanel} role="alert">
        <h1>Событие пока недоступно</h1>
        <p>Не удалось загрузить детали. Проверьте подключение и попробуйте ещё раз.</p>
        <button className={`${styles.button} ${styles.buttonPrimary}`} type="button" onClick={() => retry()}>
          Повторить
        </button>
      </section>
    </main>
  );
}
