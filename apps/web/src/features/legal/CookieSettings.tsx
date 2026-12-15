"use client";

import { useRef, type MouseEvent } from "react";
import { X } from "lucide-react";
import styles from "./SiteFooter.module.css";

export function CookieSettings() {
  const dialog = useRef<HTMLDialogElement>(null);

  function closeOnBackdrop(event: MouseEvent<HTMLDialogElement>) {
    if (event.target === event.currentTarget) dialog.current?.close();
  }

  return (
    <>
      <button className={styles.cookieButton} type="button" onClick={() => dialog.current?.showModal()}>
        Настройки cookies
      </button>
      <dialog className={styles.cookieDialog} ref={dialog} onClick={closeOnBackdrop} aria-labelledby="cookie-settings-title" aria-describedby="cookie-settings-description">
        <div className={styles.dialogContent}>
          <header className={styles.dialogHeader}>
            <div>
              <h2 id="cookie-settings-title">Cookies на сайте</h2>
              <p id="cookie-settings-description">Используются только cookies, нужные для входа и защиты запросов.</p>
            </div>
            <form method="dialog"><button className={styles.closeButton} aria-label="Закрыть настройки cookies"><X aria-hidden="true" size={18} /></button></form>
          </header>
          <section className={styles.cookieRow}>
            <div><h3>Необходимые</h3><p>Сессия аккаунта и защита форм. Без них вход и безопасные действия сайта не работают.</p></div>
            <span className={styles.alwaysOn}>Всегда включены</span>
          </section>
          <section className={styles.cookieRow}>
            <div><h3>Аналитические</h3><p>В текущем MVP аналитика не подключена. Необязательные cookies не устанавливаются.</p></div>
            <span className={styles.unavailable}>Не используются</span>
          </section>
          <form method="dialog" className={styles.dialogActions}><button className="primary">Понятно</button></form>
        </div>
      </dialog>
    </>
  );
}
