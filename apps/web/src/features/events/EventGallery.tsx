"use client";

import { useEffect, useRef, useState } from "react";
import Image from "next/image";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { Dialog } from "../Dialog";
import { errorText, request } from "@/lib/http";
import { validateProfileImage } from "@/features/profile/ProfileBasicsSection";
import styles from "./EventGallery.module.css";

type EventGalleryProps = {
  eventId: string; editable?: boolean; disabled?: boolean; onBusyChange?: (busy: boolean) => void;
};

export function EventGallery(props: EventGalleryProps) {
  return <EventGalleryContent key={props.eventId} {...props} />;
}

function EventGalleryContent({ eventId, editable = false, disabled = false, onBusyChange }: EventGalleryProps) {
  const [photos, setPhotos] = useState<string[]>([]);
  const [status, setStatus] = useState<"loading" | "ready" | "error">("loading");
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  const [revision, setRevision] = useState(0);
  const [selectedPhoto, setSelectedPhoto] = useState<number | null>(null);
  const operation = useRef<AbortController | null>(null);
  const busyChange = useRef(onBusyChange);

  useEffect(() => { busyChange.current = onBusyChange; }, [onBusyChange]);

  useEffect(() => {
    if (selectedPhoto === null) return;
    const navigate = (event: KeyboardEvent) => {
      if (event.key === "ArrowLeft" && selectedPhoto > 0) { event.preventDefault(); setSelectedPhoto(selectedPhoto - 1); }
      if (event.key === "ArrowRight" && selectedPhoto < photos.length - 1) { event.preventDefault(); setSelectedPhoto(selectedPhoto + 1); }
    };
    document.addEventListener("keydown", navigate);
    return () => document.removeEventListener("keydown", navigate);
  }, [selectedPhoto, photos.length]);

  useEffect(() => {
    const controller = new AbortController();
    setStatus("loading");
    setPhotos([]);
    setMessage("");
    void request<string[]>(`/events/${encodeURIComponent(eventId)}/photos`, "GET", undefined, controller.signal)
      .then(result => { if (!controller.signal.aborted) { setPhotos(result); setStatus("ready"); } })
      .catch(() => { if (!controller.signal.aborted) setStatus("error"); });
    return () => {
      controller.abort();
      if (operation.current) {
        operation.current.abort();
        operation.current = null;
        busyChange.current?.(false);
      }
    };
  }, [eventId, revision]);

  async function changePhoto(file?: File, photoUrl?: string) {
    if (disabled || operation.current) return;
    if (file) {
      const error = validateProfileImage(file);
      if (error) { setMessage(error); return; }
    }
    const controller = new AbortController();
    operation.current = controller;
    setBusy(true);
    onBusyChange?.(true);
    setMessage("");
    try {
      const form = new FormData();
      if (file) form.append("file", file);
      const result = await request<string[]>(photoUrl ? photoUrl.replace(/^\/api\/v1/, "") : `/events/${encodeURIComponent(eventId)}/photos`,
        photoUrl ? "DELETE" : "POST", photoUrl ? undefined : form, controller.signal);
      if (!controller.signal.aborted) { setPhotos(result); setMessage(photoUrl ? "Фото удалено." : "Фото добавлено."); }
    } catch (cause) {
      if (!controller.signal.aborted) setMessage(errorText(cause));
    } finally {
      if (!controller.signal.aborted) { operation.current = null; setBusy(false); onBusyChange?.(false); }
    }
  }

  if (!editable && status === "ready" && !photos.length) return null;
  return <section className={styles.gallery} aria-label="Фотографии события" aria-busy={busy}>
    <h3>Фотографии события</h3>
    {status === "loading" && <p role="status">Загружаем фотографии…</p>}
    {status === "error" && <p role="alert">Не удалось загрузить фотографии. <button type="button" onClick={() => setRevision(value => value + 1)}>Повторить</button></p>}
    {status === "ready" && !photos.length && editable && <p>Фотографий пока нет.</p>}
    {!!photos.length && <ul>{photos.map((url, index) => <li key={url}>
      <button className={styles.thumbnail} type="button" aria-label={`Открыть фото ${index + 1}`} onClick={() => setSelectedPhoto(index)}>
        <Image src={url} alt={`Фото события ${index + 1}`} width={320} height={240} unoptimized />
      </button>
      {editable && <button type="button" disabled={busy || disabled} onClick={() => void changePhoto(undefined, url)}>Удалить фото</button>}
    </li>)}</ul>}
    {editable && status === "ready" && photos.length < 12 && <label className={styles.upload}>Добавить фото
      <input type="file" accept="image/jpeg,image/png,image/webp" disabled={busy || disabled} onChange={event => {
        const file = event.currentTarget.files?.[0];
        event.currentTarget.value = "";
        if (file) void changePhoto(file);
      }} />
    </label>}
    {message && <p role="status">{message}</p>}
    {selectedPhoto !== null && photos[selectedPhoto] && <Dialog title={`Фото ${selectedPhoto + 1} из ${photos.length}`} close={() => setSelectedPhoto(null)}>
      <div className={styles.viewer}>
        <Image src={photos[selectedPhoto]} alt={`Фото события ${selectedPhoto + 1}`} width={1200} height={900} unoptimized />
        {photos.length > 1 && <nav aria-label="Переключение фотографий">
          <button type="button" disabled={selectedPhoto === 0} onClick={() => setSelectedPhoto(selectedPhoto - 1)} aria-label="Предыдущее фото"><ChevronLeft size={18} /> Назад</button>
          <button type="button" disabled={selectedPhoto === photos.length - 1} onClick={() => setSelectedPhoto(selectedPhoto + 1)} aria-label="Следующее фото">Далее <ChevronRight size={18} /></button>
        </nav>}
      </div>
    </Dialog>}
  </section>;
}
