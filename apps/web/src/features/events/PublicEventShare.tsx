"use client";

import { useEffect, useRef, useState } from "react";
import { sharePublicPage, type PublicPageShareResult } from "./sharePublicEventPage";
import styles from "./PublicEventPage.module.css";

export function PublicEventShare() {
  const [result, setResult] = useState<PublicPageShareResult | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => () => {
    if (timer.current) clearTimeout(timer.current);
  }, []);

  async function share() {
    const shareMethod = typeof navigator.share === "function"
      ? (details: { title: string; url: string }) => navigator.share(details)
      : undefined;
    const copyMethod = typeof navigator.clipboard?.writeText === "function"
      ? (url: string) => navigator.clipboard.writeText(url)
      : undefined;
    const nextResult = await sharePublicPage(document.title, window.location.href, { share: shareMethod, copy: copyMethod });

    if (timer.current) clearTimeout(timer.current);
    setResult(nextResult);
    if (nextResult !== "cancelled") {
      timer.current = setTimeout(() => setResult(null), 3500);
    }
  }

  const feedback = result === "copied"
    ? "Ссылка скопирована."
    : result === "shared"
      ? "Ссылка отправлена."
      : result === "failed"
        ? "Не удалось поделиться ссылкой. Скопируйте адрес страницы вручную."
        : "";

  return (
    <>
      <button className={styles.button} type="button" onClick={() => void share()} aria-label="Поделиться ссылкой на событие">
        Поделиться
      </button>
      <span className={styles.shareFeedback} role="status" aria-live="polite">{feedback}</span>
    </>
  );
}
