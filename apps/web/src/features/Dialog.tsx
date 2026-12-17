"use client";

import { useEffect, useRef, type ReactNode } from "react";
import { X } from "lucide-react";

export function Dialog({ title, close, children, closeDisabled = false }: { title: string; close: () => void; children: ReactNode; closeDisabled?: boolean }) {
  const dialogRef = useRef<HTMLDialogElement>(null);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    const opener = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    dialog.showModal();
    return () => {
      if (dialog.open) dialog.close();
      if (opener?.isConnected) opener.focus({ preventScroll: true });
    };
  }, []);

  return (
    <dialog ref={dialogRef} onCancel={event => { event.preventDefault(); if (!closeDisabled) close(); }} aria-label={title}
      onClick={event => { if (!closeDisabled && event.target === event.currentTarget) close(); }}>
      <section className="sheet">
        <header className="flex items-center justify-between gap-4">
          <h2>{title}</h2>
          <button className="iconbtn" type="button" onClick={close} disabled={closeDisabled} aria-label="Закрыть"><X aria-hidden="true" /></button>
        </header>
        {children}
      </section>
    </dialog>
  );
}
