"use client";

import { X } from "lucide-react";
import type { RefObject } from "react";
import styles from "./DiscoveryBar.module.css";

export function DiscoverySearch({ value, onChange, inputRef, savedOnly }: {
  value: string;
  onChange: (value: string) => void;
  inputRef: RefObject<HTMLInputElement | null>;
  savedOnly: boolean;
}) {
  function clear() {
    onChange("");
    inputRef.current?.focus({ preventScroll: true });
  }

  return (
    <div className={styles.search} role="search" aria-label={savedOnly ? "Поиск в сохранённых" : "Поиск событий"}>
      <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true">
        <circle cx="10.8" cy="10.8" r="6.4" /><path d="m16 16 4.3 4.3" />
      </svg>
      <input ref={inputRef} type="search" value={value} onChange={event => onChange(event.target.value)}
        onKeyDown={event => {
          if (event.key === "Escape" && value) {
            event.preventDefault();
            clear();
          }
        }}
        placeholder={savedOnly ? "В сохранённых" : "Поиск событий"} aria-label="Поиск событий" />
      {value && <button type="button" aria-label="Очистить поиск" onClick={clear}><X size={18} aria-hidden="true" /></button>}
    </div>
  );
}
