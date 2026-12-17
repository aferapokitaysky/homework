"use client";

import Image from "next/image";
import { useEffect, useRef, useState } from "react";
import { errorText, request } from "@/lib/http";
import { validateProfileImage } from "@/features/profile/ProfileBasicsSection";
import styles from "./EventEditor.module.css";

export function EventCoverEditor({ eventId, coverUrl, onBusyChange, onChange, disabled = false }: {
  eventId: string; coverUrl?: string; onBusyChange: (busy: boolean) => void; onChange?: (url: string | undefined) => void; disabled?: boolean;
}) {
  const [url, setUrl] = useState(coverUrl);
  const [file, setFile] = useState<File | null>(null);
  const [preview, setPreview] = useState<string>();
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  const operation = useRef(false);

  useEffect(() => {
    if (!file) {
      setPreview(undefined);
      return;
    }
    const objectUrl = URL.createObjectURL(file);
    setPreview(objectUrl);
    return () => URL.revokeObjectURL(objectUrl);
  }, [file]);

  async function changeCover(remove: boolean) {
    if (disabled || operation.current || (!remove && !file)) return;
    operation.current = true;
    setBusy(true);
    onBusyChange(true);
    setMessage("");
    try {
      const form = new FormData();
      if (file) form.append("file", file);
      const result = await request<{ coverUrl: string | null }>(
        `/events/${encodeURIComponent(eventId)}/cover`, remove ? "DELETE" : "POST", remove ? undefined : form,
      );
      setUrl(result.coverUrl ? `${result.coverUrl}?v=${Date.now()}` : undefined);
      onChange?.(result.coverUrl ?? undefined);
      setFile(null);
      setMessage(remove ? "Обложка удалена." : "Обложка сохранена.");
    } catch (cause) {
      setMessage(errorText(cause));
    } finally {
      operation.current = false;
      setBusy(false);
      onBusyChange(false);
    }
  }

  return <section className={styles.group} aria-label="Обложка события" aria-busy={busy}>
    <h3>Обложка события</h3>
    {(preview || url) && <Image className={styles.coverPreview} src={preview || url!} alt="Обложка события" width={320} height={180} unoptimized />}
    <label>Выбрать фото
      <input type="file" accept="image/jpeg,image/png,image/webp" disabled={busy || disabled} onChange={event => {
        const selected = event.currentTarget.files?.[0];
        event.currentTarget.value = "";
        if (!selected) return;
        const error = validateProfileImage(selected);
        setFile(error ? null : selected);
        setMessage(error ?? "");
      }} />
    </label>
    {file && <><button type="button" disabled={busy || disabled} onClick={() => void changeCover(false)}>Сохранить обложку</button>
      <button type="button" disabled={busy || disabled} onClick={() => { setFile(null); setMessage(""); }}>Отменить выбор</button></>}
    {url && !file && <button type="button" disabled={busy || disabled} onClick={() => void changeCover(true)}>Удалить обложку</button>}
    {message && <p role="status">{message}</p>}
  </section>;
}
