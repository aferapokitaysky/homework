import dynamic from "next/dynamic";
import { CalendarDays, MapPin, NotebookPen, Save } from "lucide-react";
import { useLayoutEffect, useId, useRef, useState, type FormEvent } from "react";
import { categories, categoryCode, normalizeEvent, type LocalEvent } from "@/lib/events";
import { errorText, request } from "@/lib/http";
import { Dialog } from "../Dialog";
import { prepareEventPayload, type EventField } from "./eventForm";
import { VenueSearch } from "./VenueSearch";
import { toEventLocation } from "./photonSearch";
import styles from "./EventEditor.module.css";
import { EventCoverEditor } from "./EventCoverEditor";
import { EventGallery } from "./EventGallery";

const Picker = dynamic(() => import("./EventMap").then((module) => module.EventMap), { ssr: false });

export function localTime(value?: string) {
  if (!value) return "";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "";
  return new Date(date.getTime() - date.getTimezoneOffset() * 60_000).toISOString().slice(0, 16);
}

type EventEditorProps = {
  event?: LocalEvent;
  save: (event: LocalEvent) => void;
  close: () => void;
  onCoverChange?: (eventId: string, url: string | undefined) => void;
};

export function EventEditor({ event, save, close, onCoverChange }: EventEditorProps) {
  const formId = useId();
  const [busy, setBusy] = useState(false);
  const [coverBusy, setCoverBusy] = useState(false);
  const [galleryBusy, setGalleryBusy] = useState(false);
  const submitting = useRef(false);
  const [error, setError] = useState("");
  const [invalidField, setInvalidField] = useState<EventField | null>(null);
  const editorRef = useRef<HTMLDivElement>(null);
  const alreadyStarted = Boolean(event?.startsAt && Date.parse(event.startsAt) <= Date.now());
  const errorRef = useRef<HTMLParagraphElement>(null);
  useLayoutEffect(() => {
    if (!error) return;
    const field = invalidField ? editorRef.current?.querySelector<HTMLElement>(`[name="${invalidField}"], #event-${invalidField}`) : null;
    (field ?? errorRef.current)?.focus();
  }, [error, invalidField]);
  const [point, setPoint] = useState<[number, number] | null>(event ? [event.longitude, event.latitude] : null);
  const [mapCenterVersion, setMapCenterVersion] = useState(0);
  const [venue, setVenue] = useState(event?.venue === "Место уточняется" ? "" : event?.venue ?? "");
  const [manual, setManual] = useState(false);
  const [coordinates, setCoordinates] = useState({
    latitude: event?.latitude.toString() ?? "",
    longitude: event?.longitude.toString() ?? "",
  });

  async function submit(formEvent: FormEvent<HTMLFormElement>) {
    formEvent.preventDefault();
    if (submitting.current) return;

    const values = new FormData(formEvent.currentTarget);
    const value = (name: string) => String(values.get(name) ?? "");
    const prepared = prepareEventPayload({
      title: value("title"),
      description: value("description"),
      category: value("category"),
      visibility: value("visibility"),
      startsAt: value("startsAt"),
      endsAt: value("endsAt"),
      capacity: value("capacity"),
      venue,
    }, point, coordinates, manual, Date.now(),
    event?.startsAt && value("startsAt") === localTime(event.startsAt) ? event.startsAt : undefined);
    if (!prepared.payload) {
      setInvalidField(prepared.field);
      setError(prepared.error);
      return;
    }

    if (prepared.payload.capacity < (event?.attendees ?? 0)) {
      setInvalidField("capacity");
      setError("Количество мест не может быть меньше числа участников.");
      return;
    }

    submitting.current = true;
    setBusy(true);
    setInvalidField(null);
    setError("");
    try {
      const response = await request<unknown>(event ? `/events/${encodeURIComponent(event.id)}` : "/events", event ? "PATCH" : "POST", prepared.payload);
      const updatedEvent = normalizeEvent(response);
      if (!updatedEvent) throw new Error("Ответ сервера не содержит корректное событие.");
      save(updatedEvent);
    } catch (cause) {
      setError(errorText(cause));
    } finally {
      submitting.current = false;
      setBusy(false);
    }
  }

  function updateCoordinate(field: "latitude" | "longitude", value: string) {
    setError("");
    setInvalidField(null);
    setCoordinates((current) => ({ ...current, [field]: value }));
  }

  function updateVenue(value: string) {
    setInvalidField(null);
    setVenue(value);
    setPoint(null);
    setCoordinates({ latitude: "", longitude: "" });
    setManual(false);
    setError("");
  }

  return (
    <Dialog title={event ? "Изменить событие" : "Создать событие"} close={close} closeDisabled={busy || coverBusy || galleryBusy}>
      <div ref={editorRef} className={styles.editor}>
        <form id={formId} className={styles.fields} inert={busy || coverBusy || galleryBusy} aria-busy={busy} noValidate onSubmit={submit} onChange={() => {
          if (error) { setError(""); setInvalidField(null); }
        }}>
          <section className={styles.group}>
            <h3><NotebookPen size={18} aria-hidden="true" />О событии</h3>
            <label htmlFor="event-title">Название
              <input id="event-title" aria-invalid={invalidField === "title"} aria-describedby={invalidField === "title" ? "event-editor-error" : undefined} name="title" required minLength={3} maxLength={120} defaultValue={event?.title} />
            </label>

            <div className={styles.pair}>
              <label htmlFor="event-category">Категория
                <select id="event-category" aria-invalid={invalidField === "category"} aria-describedby={invalidField === "category" ? "event-editor-error" : undefined} name="category" defaultValue={event ? categoryCode(event.category) : "gathering"}>
                  {Object.entries(categories).map(([code, label]) => <option value={code} key={code}>{label}</option>)}
                </select>
              </label>
              <label htmlFor="event-visibility">Видимость
                <select id="event-visibility" aria-invalid={invalidField === "visibility"} aria-describedby={invalidField === "visibility" ? "event-editor-error" : undefined} name="visibility" defaultValue={event?.visibility === "private" ? "Private" : "Public"}>
                  <option value="Public">Для всех</option>
                  <option value="Private">Закрытое</option>
                </select>
              </label>
            </div>

            <label htmlFor="event-description">Описание
              <textarea id="event-description" aria-invalid={invalidField === "description"} aria-describedby={invalidField === "description" ? "event-editor-error" : undefined} name="description" rows={3} maxLength={5000} defaultValue={event?.description} />
            </label>
          </section>

          <section className={styles.group}>
            <h3><CalendarDays size={18} aria-hidden="true" />Время и число участников</h3>
            <div className={styles.pair}>
              <label htmlFor="event-start">Начало
                <input id="event-start" aria-invalid={invalidField === "startsAt"} aria-describedby={invalidField === "startsAt" ? "event-editor-error" : undefined} type="datetime-local" name="startsAt" defaultValue={localTime(event?.startsAt)} readOnly={alreadyStarted} required />
                {alreadyStarted && <small>Событие уже началось. Время начала изменить нельзя.</small>}
              </label>
              <label htmlFor="event-end">Окончание
                <input id="event-end" aria-invalid={invalidField === "endsAt"} aria-describedby={invalidField === "endsAt" ? "event-editor-error" : undefined} type="datetime-local" name="endsAt" defaultValue={localTime(event?.endsAt)} required />
              </label>
            </div>

            <label htmlFor="event-capacity">Количество мест
              <input id="event-capacity" aria-invalid={invalidField === "capacity"} aria-describedby={invalidField === "capacity" ? "event-editor-error" : undefined} type="number" min={Math.max(1, event?.attendees ?? 0)} max={10_000} name="capacity" required defaultValue={event?.capacity ?? 20} />
            </label>
          </section>
        </form>

        <section className={styles.group} aria-label="Место на карте" inert={busy}>
          <h3><MapPin size={18} aria-hidden="true" />Где встречаемся</h3>
          <VenueSearch
            value={venue}
            onChange={updateVenue}
            onSelect={(suggestion) => {
              const location = toEventLocation(suggestion);
              setVenue(location.venue);
              setPoint(location.point);
              setCoordinates({ latitude: String(location.point[1]), longitude: String(location.point[0]) });
              setMapCenterVersion((version) => version + 1);
              setManual(false);
            }}
          />

          <div className={styles.location}>
            {manual ? (
              <>
                <div className={styles.pair} key="coordinates">
                  <label htmlFor="event-latitude">Широта
                    <input id="event-latitude" aria-invalid={invalidField === "latitude"} aria-describedby={invalidField === "latitude" ? "event-editor-error" : undefined} form={formId} type="number" step="any" min="-90" max="90" value={coordinates.latitude} onChange={(eventChange) => updateCoordinate("latitude", eventChange.target.value)} required />
                  </label>
                  <label htmlFor="event-longitude">Долгота
                    <input id="event-longitude" aria-invalid={invalidField === "longitude"} aria-describedby={invalidField === "longitude" ? "event-editor-error" : undefined} form={formId} type="number" step="any" min="-180" max="180" value={coordinates.longitude} onChange={(eventChange) => updateCoordinate("longitude", eventChange.target.value)} required />
                  </label>
                </div>
                <button className={styles.toggle} type="button" onClick={() => {
                  const latitude = Number(coordinates.latitude);
                  const longitude = Number(coordinates.longitude);
                  if (!Number.isFinite(latitude) || !Number.isFinite(longitude) || latitude < -90 || latitude > 90 || longitude < -180 || longitude > 180) {
                    setError("Проверьте широту и долготу перед переходом к карте.");
                    return;
                  }
                  setPoint([longitude, latitude]);
                  setManual(false);
                }}>Выбрать точку на карте</button>
              </>
            ) : (
              <>
                <p className="hint">{point ? "Точка отмечена. Нажмите на карту, чтобы изменить место." : "Нажмите на карту, чтобы отметить место события."}</p>
                <div className="picker" key="map">
                  <Picker
                    key={mapCenterVersion}
                    events={[]}
                    selectedId={null}
                    onSelect={() => undefined}
                    onUnavailable={() => setManual(true)}
                    onPick={(nextPoint) => {
                      setError("");
                      setPoint(nextPoint);
                      setCoordinates({ latitude: String(nextPoint[1]), longitude: String(nextPoint[0]) });
                    }}
                    point={point}
                  />
                </div>
                <button className={styles.toggle} type="button" onClick={() => setManual(true)}>Ввести координаты вручную</button>
              </>
            )}
          </div>
          <small>Точность позиции на карте зависит от настроек приватности события.</small>
        </section>

        {event && <EventCoverEditor eventId={event.id} coverUrl={event.coverUrl} onBusyChange={setCoverBusy}
          onChange={url => onCoverChange?.(event.id, url)} disabled={busy || galleryBusy} />}
        {event && <EventGallery eventId={event.id} editable disabled={busy || coverBusy} onBusyChange={setGalleryBusy} />}
        {error && <p ref={errorRef} id="event-editor-error" className="error" role="alert" tabIndex={-1}>{error}</p>}
        <button className="primary" form={formId} type="submit" disabled={busy || coverBusy || galleryBusy}>
          <Save size={17} aria-hidden="true" />
          {busy ? "Сохраняем…" : event ? "Сохранить изменения" : "Опубликовать событие"}
        </button>
      </div>
    </Dialog>
  );
}
