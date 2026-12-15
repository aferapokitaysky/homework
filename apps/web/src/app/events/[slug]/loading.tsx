import styles from "@/features/events/PublicEventPage.module.css";

export default function LoadingPublicEventPage() {
  return (
    <main className={styles.loadingPage} aria-busy="true">
      <section className={styles.loadingPanel} role="status" aria-live="polite">
        <h1>Загружаем событие</h1>
        <p>Подождите, открываем детали и место встречи.</p>
        <div className={styles.loadingTrack} aria-hidden="true"><span /></div>
      </section>
    </main>
  );
}
