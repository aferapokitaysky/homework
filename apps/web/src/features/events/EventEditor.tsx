import dynamic from "next/dynamic";
import { useState, type FormEvent } from "react";
import { categories, categoryCode, normalizeEvent, type LocalEvent } from "@/lib/events";
import { errorText, request } from "@/lib/http";
import { Dialog } from "../Dialog";
import { prepareEventPayload } from "./eventForm";
import { VenueSearch } from "./VenueSearch";
import { toEventLocation } from "./photonSearch";
import styles from "./EventEditor.module.css";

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
};

export function EventEditor({ event, save, close }: EventEditorProps) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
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
    if (busy) return;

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
    }, point, coordinates, manual);
    if (!prepared.payload) {
      setError(prepared.error);
      return;
    }

    setBusy(true);
    setError("");
    try {
      const response = await request<unknown>(event ? `/events/${encodeURIComponent(event.id)}` : "/events", event ? "PATCH" : "POST", prepared.payload);
      const updatedEvent = normalizeEvent(response);
      if (!updatedEvent) throw new Error("Ответ сервера не содержит корректное событие.");
      save(updatedEvent);
    } catch (cause) {
      setError(errorText(cause));
    } finally {
      setBusy(false);
    }
  }

  function updateCoordinate(field: "latitude" | "longitude", value: string) {
    setCoordinates((current) => ({ ...current, [field]: value }));
  }

  return (
    <Dialog title={event ? "Изменить событие" : "Создать событие"} close={close}>
      <form className={styles.form} onSubmit={submit} onChange={() => {
        if (error) setError("");
      }}>
        <div className={styles.fields}>
          <label className={styles.field} htmlFor="event-title">Название события
            <input id="event-title" name="title" required minLength={3} maxLength={120} defaultValue={event?.title} />
          </label>

          <div className={styles.pair}>
            <label className={styles.field} htmlFor="event-category">Категория
              <select id="event-category" name="category" defaultValue={event ? categoryCode(event.category) : "gathering"}>
                {Object.entries(categories).map(([code, label]) => <option value={code} key={code}>{label}</option>)}
              </select>
            </label>
            <label className={styles.field} htmlFor="event-visibility">Кто увидит событие
              <select id="event-visibility" name="visibility" defaultValue={event?.visibility === "private" ? "Private" : "Public"}>
                <option value="Public">Для всех</option>
                <option value="Private">Закрытое</option>
              </select>
            </label>
          </div>

          <div className={styles.pair}>
            <label className={styles.field} htmlFor="event-start">Начало
              <input id="event-start" type="datetime-local" name="startsAt" defaultValue={localTime(event?.startsAt)} required />
            </label>
            <label className={styles.field} htmlFor="event-end">Окончание
              <input id="event-end" type="datetime-local" name="endsAt" defaultValue={localTime(event?.endsAt)} required />
            </label>
          </div>

          <label className={styles.field} htmlFor="event-capacity">Количество мест
            <input id="event-capacity" type="number" min={Math.max(1, event?.attendees ?? 0)} max={10_000} name="capacity" required defaultValue={event?.capacity ?? 20} />
            {event && <small>В событии уже участвуют: {event.attendees}.</small>}
          </label>

          <VenueSearch
            value={venue}
            onChange={setVenue}
            onSelect={(suggestion) => {
              const location = toEventLocation(suggestion);
              setVenue(location.venue);
              setPoint(location.point);
              setCoordinates({ latitude: String(location.point[1]), longitude: String(location.point[0]) });
              setMapCenterVersion((version) => version + 1);
              setManual(false);
            }}
          />
          <p className={styles.locationNote}>Поставьте точку у входа или в месте встречи.</p>

          <section className={styles.location} aria-label="Точка события на карте">
            {manual ? (
              <>
                <div className={styles.locationHeading}>
                  <h3>Координаты</h3>
                  <p>Введите точку вручную, если адрес не находится.</p>
                </div>
                <div className={styles.pair}>
                  <label className={styles.field} htmlFor="event-latitude">Широта
                    <input id="event-latitude" type="number" step="any" min="-90" max="90" value={coordinates.latitude} onChange={(eventChange) => updateCoordinate("latitude", eventChange.target.value)} required />
                  </label>
                  <label className={styles.field} htmlFor="event-longitude">Долгота
                    <input id="event-longitude" type="number" step="any" min="-180" max="180" value={coordinates.longitude} onChange={(eventChange) => updateCoordinate("longitude", eventChange.target.value)} required />
                  </label>
                </div>
                <button className={styles.textButton} type="button" onClick={() => {
                  const latitude = Number(coordinates.latitude);
                  const longitude = Number(coordinates.longitude);
                  if (!Number.isFinite(latitude) || !Number.isFinite(longitude) || latitude < -90 || latitude > 90 || longitude < -180 || longitude > 180) {
                    setError("Проверьте широту и долготу перед переходом к карте.");
                    return;
                  }
                  setPoint([longitude, latitude]);
                  setManual(false);
                }}>Показать точку на карте</button>
              </>
            ) : (
              <>
                <div className={styles.locationHeading}>
                  <h3>Точка на карте</h3>
                  <p>{point ? "Точка выбрана. Нажмите на карту, чтобы переместить её." : "Нажмите на карту в месте встречи."}</p>
                </div>
                <div className={styles.mapPicker}>
                  <Picker
                    key={mapCenterVersion}
                    events={[]}
                    selectedId={null}
                    onSelect={() => undefined}
                    onBoundsChange={() => undefined}
                    onUnavailable={() => setManual(true)}
                    onPick={(nextPoint) => {
                      setPoint(nextPoint);
                      setCoordinates({ latitude: String(nextPoint[1]), longitude: String(nextPoint[0]) });
                    }}
                    point={point}
                  />
                </div>
                <button className={styles.textButton} type="button" onClick={() => setManual(true)}>Ввести координаты вручную</button>
              </>
            )}
          </section>

          <label className={styles.field} htmlFor="event-description">Описание
            <textarea id="event-description" name="description" rows={4} maxLength={5000} defaultValue={event?.description} />
            <small>Расскажите, что планируется и что участникам стоит знать заранее.</small>
          </label>
        </div>
        <div className={styles.footer}>
          {error && <p className={styles.error} role="alert">{error}</p>}
          <button className={styles.submit} type="submit" disabled={busy}>
            {busy ? "Сохраняем…" : event ? "Сохранить изменения" : "Создать событие"}
          </button>
        </div>
      </form>
    </Dialog>
  );
}
