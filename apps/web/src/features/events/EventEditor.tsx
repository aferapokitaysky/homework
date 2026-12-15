import dynamic from "next/dynamic";
import { CalendarDays, MapPin, NotebookPen, Save } from "lucide-react";
import { useId, useState, type FormEvent } from "react";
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
  const formId = useId();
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
      <div className={styles.editor}>
        <form id={formId} className={styles.fields} onSubmit={submit} onChange={() => {
          if (error) setError("");
        }}>
          <section className={styles.group}>
            <h3><NotebookPen size={18} aria-hidden="true" />О событии</h3>
            <label htmlFor="event-title">Название события
              <input id="event-title" name="title" required minLength={3} maxLength={120} defaultValue={event?.title} />
            </label>

            <div className={styles.pair}>
              <label htmlFor="event-category">Категория
                <select id="event-category" name="category" defaultValue={event ? categoryCode(event.category) : "gathering"}>
                  {Object.entries(categories).map(([code, label]) => <option value={code} key={code}>{label}</option>)}
                </select>
              </label>
              <label htmlFor="event-visibility">Кто увидит событие
                <select id="event-visibility" name="visibility" defaultValue={event?.visibility === "private" ? "Private" : "Public"}>
                  <option value="Public">Для всех</option>
                  <option value="Private">Закрытое</option>
                </select>
              </label>
            </div>

            <label className={styles.field} htmlFor="event-description">Описание
              <textarea id="event-description" name="description" rows={4} maxLength={5000} defaultValue={event?.description} />
              <small>Расскажите, что планируется и что участникам стоит знать заранее.</small>
            </label>
          </section>

          <section className={styles.group}>
            <h3><CalendarDays size={18} aria-hidden="true" />Время и число участников</h3>
            <div className={styles.pair}>
              <label htmlFor="event-start">Начало
                <input id="event-start" type="datetime-local" name="startsAt" defaultValue={localTime(event?.startsAt)} required />
              </label>
              <label htmlFor="event-end">Окончание
                <input id="event-end" type="datetime-local" name="endsAt" defaultValue={localTime(event?.endsAt)} required />
              </label>
            </div>

            <label htmlFor="event-capacity">Количество мест
              <input id="event-capacity" type="number" min={Math.max(1, event?.attendees ?? 0)} max={10_000} name="capacity" required defaultValue={event?.capacity ?? 20} />
              {event && <small>В событии уже участвуют: {event.attendees}.</small>}
            </label>
          </section>
        </form>

        <section className={styles.group} aria-label="Точка на карте">
          <h3><MapPin size={18} aria-hidden="true" />Точка на карте</h3>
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

          <div className={styles.location}>
            {manual ? (
              <>
                <div className={styles.pair} key="coordinates">
                  <label htmlFor="event-latitude">Широта
                    <input id="event-latitude" form={formId} type="number" step="any" min="-90" max="90" value={coordinates.latitude} onChange={(eventChange) => updateCoordinate("latitude", eventChange.target.value)} required />
                  </label>
                  <label htmlFor="event-longitude">Долгота
                    <input id="event-longitude" form={formId} type="number" step="any" min="-180" max="180" value={coordinates.longitude} onChange={(eventChange) => updateCoordinate("longitude", eventChange.target.value)} required />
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
                }}>Показать точку на карте</button>
              </>
            ) : (
              <>
                <p className={styles.locationNote}>Поставьте точку у входа или в месте встречи.</p>
                <p className={styles.locationHeading}><strong>Точка на карте</strong><span>{point ? "Точка выбрана. Нажмите на карту, чтобы переместить её." : "Нажмите на карту в месте встречи."}</span></p>
                <div className="picker" key="map">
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
                <button className={styles.toggle} type="button" onClick={() => setManual(true)}>Ввести координаты вручную</button>
              </>
            )}
          </div>
          <small>Точность позиции на карте зависит от настроек приватности события.</small>
        </section>

        {error && <p className="error" role="alert">{error}</p>}
        <button className="primary" form={formId} type="submit" disabled={busy}>
          <Save size={17} aria-hidden="true" />
          {busy ? "Сохраняем…" : event ? "Сохранить изменения" : "Создать событие"}
        </button>
      </div>
    </Dialog>
  );
}
