"use client";

import dynamic from "next/dynamic";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { eventBoundsParams, fetchWithCsrf } from "@/lib/api";
import { EventChat } from "@/features/events/EventChat";
import { EventEditor } from "@/features/events/EventEditor";
import { Auth, Profile } from "@/features/account/Account";
import { AdminPanel } from "@/features/admin/AdminPanel";
import { request, type User } from "@/lib/http";
import {
  demoEvents,
  filterEvents,
  formatEventDate,
  parseEventResponse,
  type EventCategory,
  type LocalEvent,
} from "@/lib/events";

const EventMap = dynamic(() => import("./EventMap").then((module) => module.EventMap), {
  ssr: false,
  loading: () => <div className="map-loading">Загружаем карту…</div>,
});

const apiBase = process.env.NEXT_PUBLIC_API_BASE_URL?.replace(/\/$/, "");
const categories: Array<EventCategory | "Все события"> = ["Все события", "Музыка", "Спорт", "IT", "Еда", "Искусство"];

type ViewMode = "map" | "list";
type CatalogMode = "nearby" | "recommended";

export function EventExplorer() {
  const [events, setEvents] = useState<LocalEvent[]>(demoEvents);
  const [loading, setLoading] = useState(Boolean(apiBase));
  const [viewport, setViewport] = useState("");
  const [apiError, setApiError] = useState<string | null>(null);
  const [mapAvailable, setMapAvailable] = useState(true);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [category, setCategory] = useState<EventCategory | "Все события">("Все события");
  const [query, setQuery] = useState("");
  const [day, setDay] = useState("");
  const [view, setView] = useState<ViewMode>("map");
  const [mode, setMode] = useState<CatalogMode>("nearby");
  const [recommendedIds, setRecommendedIds] = useState<string[] | null>(null);
  const [recommendationState, setRecommendationState] = useState<"idle" | "loading" | "error">("idle");
  const [authOpen, setAuthOpen] = useState(false);
  const [authMode, setAuthMode] = useState<"login" | "register">("login");
  const [authMessage, setAuthMessage] = useState<string | null>(null);
  const [participationMessage, setParticipationMessage] = useState<string | null>(null);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [user, setUser] = useState<User | null>(null);
  const [profileOpen, setProfileOpen] = useState(false);
  const [editorOpen, setEditorOpen] = useState(false);
  const [adminOpen, setAdminOpen] = useState(false);
  const requestRef = useRef<AbortController | null>(null);
  const authOpenerRef = useRef<HTMLElement | null>(null);
  const detailOpenerRef = useRef<HTMLElement | null>(null);
  const authDialogRef = useNativeDialog(authOpen, authOpenerRef);
  const detailDialogRef = useNativeDialog(Boolean(selectedId), detailOpenerRef);

  useEffect(() => {
    void request<User>("/me").then(setUser).catch(() => setUser(null));
  }, []);

  const openAuth = () => {
    authOpenerRef.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    setAuthMessage(null);
    setAuthOpen(true);
  };

  const selectEvent = (eventId: string) => {
    detailOpenerRef.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    setParticipationMessage(null);
    setSelectedId(eventId);
  };

  const closeAuth = () => setAuthOpen(false);
  const closeDetails = () => setSelectedId(null);

  const loadEvents = useCallback(async () => {
    if (!apiBase) {
      setEvents([]);
      setLoading(false);
      return;
    }

    setLoading(true);
    setApiError(null);
    requestRef.current?.abort();
    const controller = new AbortController();
    requestRef.current = controller;
    try {
      const params = new URLSearchParams();
      if (category !== "Все события") params.set("category", category);
      if (query.trim()) params.set("q", query.trim());
      if (day) params.set("from", new Date(`${day}T00:00:00`).toISOString());
      if (viewport) {
        const bounds = eventBoundsParams(viewport);
        bounds?.forEach((value, key) => params.set(key, value));
      }
      const response = await fetch(`${apiBase}/events${params.size ? `?${params}` : ""}`, {
        credentials: "include",
        headers: { Accept: "application/json" },
        cache: "no-store",
        signal: controller.signal,
      });
      if (!response.ok) throw new Error(`Сервер ответил с кодом ${response.status}`);
      setEvents(parseEventResponse(await response.json()));
    } catch {
      if (controller.signal.aborted) return;
      setEvents([]);
      setApiError("Не удалось загрузить события.");
    } finally {
      if (!controller.signal.aborted) setLoading(false);
    }
  }, [category, day, query, viewport]);

  useEffect(() => {
    void loadEvents();
    return () => requestRef.current?.abort();
  }, [loadEvents]);

  const updateViewport = useCallback((bbox: string) => {
    setViewport((current) => current === bbox ? current : bbox);
  }, []);

  const loadRecommendations = async () => {
    if (!apiBase) {
      setRecommendationState("error");
      setMode("recommended");
      return;
    }
    setRecommendationState("loading");
    setMode("recommended");
    try {
      const response = await fetch(`${apiBase}/recommendations`, {
        credentials: "include",
        headers: { Accept: "application/json" },
        cache: "no-store",
      });
      if (!response.ok) throw new Error("Не удалось получить рекомендации");
      const payload: unknown = await response.json();
      const items = Array.isArray(payload)
        ? payload
        : payload && typeof payload === "object" && Array.isArray((payload as { items?: unknown }).items)
          ? (payload as { items: unknown[] }).items
          : [];
      setRecommendedIds(items.map((item) => {
        if (!item || typeof item !== "object") return "";
        const record = item as Record<string, unknown>;
        const event = record.event && typeof record.event === "object" ? record.event as Record<string, unknown> : record;
        return String(event.id ?? event.eventId ?? event.Id ?? event.EventId ?? "");
      }).filter(Boolean));
      setRecommendationState("idle");
    } catch {
      setRecommendedIds(null);
      setRecommendationState("error");
    }
  };

  const filteredEvents = useMemo(() => {
    const visible = filterEvents(events, { category: "Все события", query: "", day: "" });
    if (mode === "recommended" && recommendedIds) {
      const order = new Map(recommendedIds.map((id, index) => [id, index]));
      return visible.filter((event) => order.has(event.id)).sort((a, b) => order.get(a.id)! - order.get(b.id)!);
    }
    return visible.sort((a, b) => new Date(a.startsAt).getTime() - new Date(b.startsAt).getTime());
  }, [category, day, events, mode, query, recommendedIds]);

  const selectedEvent = filteredEvents.find((event) => event.id === selectedId) ?? null;

  useEffect(() => {
    if (selectedId && !selectedEvent) setSelectedId(null);
  }, [selectedEvent, selectedId]);

  const requestParticipation = async (event: LocalEvent) => {
    setParticipationMessage(null);
    if (!apiBase) {
      setParticipationMessage("Подключите Core API, чтобы отправить запрос на участие.");
      return;
    }
    try {
      const response = await fetchWithCsrf(apiBase, `${apiBase}/events/${encodeURIComponent(event.id)}/participation-requests`, {
        method: "POST",
        headers: { Accept: "application/json" },
      });
      if (response.status === 401) {
        setParticipationMessage("Войдите в аккаунт, чтобы отправить запрос.");
        openAuth();
        return;
      }
      if (!response.ok) throw new Error();
      setParticipationMessage("Запрос отправлен организатору.");
    } catch {
      setParticipationMessage("Не удалось отправить запрос. Попробуйте ещё раз.");
    }
  };

  const submitAuth = async (formData: FormData) => {
    if (!apiBase) {
      setAuthMessage("Вход станет доступен после подключения Core API.");
      return;
    }
    const path = authMode === "login" ? "login" : "register";
    const displayName = String(formData.get("displayName") ?? "").trim();
    const email = String(formData.get("email") ?? "").trim();
    const password = String(formData.get("password") ?? "");
    const body = authMode === "login" ? { email, password } : { displayName, email, password };
    const submittingMode = authMode;
    setAuthMessage(null);
    try {
      const response = await fetchWithCsrf(apiBase, `${apiBase}/auth/${path}`, {
        method: "POST",
        headers: { "Content-Type": "application/json", Accept: "application/json" },
        body: JSON.stringify(body),
      });
      if (!response.ok) {
        setAuthMessage(response.status === 409 ? "Аккаунт с таким email уже существует." : "Проверьте данные и попробуйте ещё раз.");
        return;
      }
      const expectedStatus = submittingMode === "login" ? 200 : 201;
      if (response.status !== expectedStatus) throw new Error("Неожиданный ответ Core API");
      const authResponse: unknown = await response.json();
      const token = authResponse && typeof authResponse === "object" && "accessToken" in authResponse && typeof authResponse.accessToken === "string"
        ? authResponse.accessToken
        : "";
      if (!token) throw new Error("Core API не вернул bearer token");
      setStatusMessage(submittingMode === "login" ? "Вход выполнен." : "Аккаунт создан, вход выполнен.");
      setAuthOpen(false);
    } catch {
      setAuthMessage("Не удалось связаться с сервером.");
    }
  };

  return (
    <main className="app-shell">
      <aside className="rail" aria-label="Главная навигация">
        <a className="brand-mark" href="#top" aria-label="Поруч — главная"><span>п</span></a>
        <button className="rail-button rail-button--active" aria-label="События" title="События"><Icon name="compass" /></button>
        <button className="rail-button" aria-label="Сохранённое" title="Сохранённое"><Icon name="bookmark" /></button>
        <div className="rail-spacer" />
        <button className="avatar-button" onClick={openAuth} aria-label="Войти в аккаунт">Д</button>
      </aside>

      <section className="workspace" id="top">
        <header className="topbar">
          <div className="brand-lockup"><span className="brand-word">поруч</span><span className="brand-dot">.</span><span className="brand-city">Киев</span></div>
          <div className="topbar-actions">
            <span className="location-pill"><Icon name="pin" /> Киев, Украина <span className="chevron">⌄</span></span>
            <button className="button button--quiet" onClick={() => user ? setProfileOpen(true) : openAuth()}>{user?.displayName ?? "Войти"}</button>
            <button className="button button--dark" onClick={() => user ? setEditorOpen(true) : openAuth()}><span>＋</span> Создать событие</button>
          </div>
        </header>

        <div className="page-heading">
          <div>
            <p className="eyebrow"><span className="eyebrow-dot" /> ГОРОД НЕ СПИТ</p>
            <h1>Найди своё <span>событие.</span></h1>
            <p className="heading-copy">Люди, места и планы — совсем рядом.</p>
          </div>
          <div className="heading-note"><span className="note-icon">✳</span><span>Хорошие планы<br />начинаются рядом</span></div>
        </div>

        <section className="explorer" aria-label="Поиск событий">
          <div className="toolbar">
            <div className="search-wrap"><Icon name="search" /><input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Событие, место или интерес" aria-label="Поиск событий" /><kbd>⌘ K</kbd></div>
            <label className="date-filter"><Icon name="calendar" /><span className="sr-only">Дата события</span><input type="date" value={day} onChange={(event) => setDay(event.target.value)} /></label>
            <div className="view-switch" aria-label="Вид каталога">
              <button className={view === "map" ? "is-active" : ""} onClick={() => setView("map")} aria-label="Показать карту"><Icon name="map" /></button>
              <button className={view === "list" ? "is-active" : ""} onClick={() => setView("list")} aria-label="Показать список"><Icon name="list" /></button>
            </div>
          </div>

          <div className="category-row">
            <div className="category-scroll">
              {categories.map((item) => <button key={item} className={`category-chip${category === item ? " is-active" : ""}`} onClick={() => setCategory(item)}>{categoryIcon(item)}{item}</button>)}
            </div>
            <button className={`recommend-button${mode === "recommended" ? " is-active" : ""}`} onClick={() => mode === "recommended" ? setMode("nearby") : void loadRecommendations()}><Icon name="spark" /> Для меня</button>
          </div>

          {apiError && <div className="inline-notice" role="status"><span>{apiError}</span><button onClick={() => void loadEvents()}>Повторить</button></div>}
          {mode === "recommended" && recommendationState === "error" && <div className="inline-notice" role="status"><span>{apiBase ? "Персональные рекомендации пока недоступны. Войдите и попробуйте позже." : "Рекомендации появятся после подключения Core API."}</span><button onClick={() => setMode("nearby")}>К событиям рядом</button></div>}
          {statusMessage && <p className="form-message" role="status">{statusMessage}</p>}
          {user?.roles.some(role=>role.toLowerCase()==="admin"||role.toLowerCase()==="moderator")&&<button className="quiet" onClick={()=>setAdminOpen(true)}>Очередь модерации</button>}

          <div className={`results-layout${view === "list" || !mapAvailable ? " results-layout--list" : ""}`}>
            {view === "map" && mapAvailable && (
              <div className="map-frame">
                <EventMap events={filteredEvents} selectedId={selectedEvent?.id ?? null} onSelect={selectEvent} onBoundsChange={updateViewport} onUnavailable={() => setMapAvailable(false)} />
                <div className="map-label"><span className="live-pulse" /> События на карте</div>
                <div className="map-scale">2D <span>↗</span> 3D при приближении</div>
                <div className="map-credit">© OpenStreetMap · OpenFreeMap</div>
              </div>
            )}

            <section className="event-results" aria-label="Список мероприятий">
              <div className="results-heading"><div><h2>{mode === "recommended" ? "Подобрали для вас" : "События рядом"}</h2><p>{filteredEvents.length} {plural(filteredEvents.length, "событие", "события", "событий")} на ближайшее время</p></div><span className="sort-label">Скоро</span></div>

              {loading || recommendationState === "loading" ? <div className="state-card"><span className="loader" /><p>{recommendationState === "loading" ? "Подбираем события…" : "Загружаем события…"}</p></div> : filteredEvents.length === 0 ? <div className="state-card state-card--empty"><span className="empty-spark">✳</span><h3>Пока ничего не нашлось</h3><p>Попробуйте другую категорию или дату.</p><button onClick={() => { setCategory("Все события"); setQuery(""); setDay(""); }}>Сбросить фильтры</button></div> : (
                <div className="event-list">
                  {filteredEvents.map((event, index) => <EventCard key={event.id} event={event} selected={selectedId === event.id} index={index} onSelect={() => selectEvent(event.id)} />)}
                </div>
              )}
              {!mapAvailable && <div className="map-fallback"><Icon name="map" /><span>Карта недоступна в этом браузере. События доступны списком.</span></div>}
            </section>
          </div>
        </section>

        <footer className="page-footer"><span>Места, где встречаются люди.</span><span>Сделано для жизни рядом <span className="footer-heart">♥</span></span></footer>
      </section>

      <dialog
        ref={detailDialogRef}
        className="detail-backdrop"
        aria-modal="true"
        aria-labelledby="detail-title"
        onCancel={(event) => { event.preventDefault(); closeDetails(); }}
        onClick={(event) => { if (event.target === event.currentTarget) closeDetails(); }}
      >
        {selectedEvent && <section className="detail-sheet"><button className="close-button" onClick={closeDetails} aria-label="Закрыть">×</button><span className={`event-category event-category--${slug(selectedEvent.category)}`}>{categoryIcon(selectedEvent.category)}{selectedEvent.category}</span><h2 id="detail-title">{selectedEvent.title}</h2><p className="detail-description">{selectedEvent.description || "Подробности встречи уточняются."}</p><div className="detail-meta"><span><Icon name="calendar" />{formatEventDate(selectedEvent.startsAt).full}</span><span><Icon name="pin" />{selectedEvent.venue}</span><span><Icon name="people" />{selectedEvent.attendees} участников</span></div><button className="button button--dark detail-action" onClick={() => void requestParticipation(selectedEvent)}>Запросить участие <span>↗</span></button>{participationMessage && <p className="form-message" role="status">{participationMessage}{participationMessage.includes("Войдите") && <button onClick={openAuth}>Войти</button>}</p>}<EventChat eventId={selectedEvent.id} userId="" /></section>}
      </dialog>

      <dialog
        ref={authDialogRef}
        className="modal-backdrop"
        aria-modal="true"
        aria-labelledby="auth-title"
        onCancel={(event) => { event.preventDefault(); closeAuth(); }}
        onClick={(event) => { if (event.target === event.currentTarget) closeAuth(); }}
      >
        <section className="auth-modal"><button className="close-button" onClick={closeAuth} aria-label="Закрыть">×</button><span className="modal-mark">п.</span><h2 id="auth-title">{authMode === "login" ? "С возвращением" : "Создать аккаунт"}</h2><p>{authMode === "login" ? "Войдите, чтобы сохранять планы и встречаться." : "Один аккаунт — и все события рядом."}</p><form action={submitAuth} className="auth-form">{authMode === "register" && <label>Имя<input name="displayName" required minLength={2} maxLength={80} autoComplete="name" /></label>}<label>Email<input name="email" type="email" required autoComplete="email" /></label><label>Пароль<input name="password" type="password" required minLength={12} maxLength={128} autoComplete={authMode === "login" ? "current-password" : "new-password"} /></label><button className="button button--dark" type="submit">{authMode === "login" ? "Войти" : "Зарегистрироваться"}</button></form>{authMessage && <p className="form-message" role="status">{authMessage}</p>}<p className="auth-switch">{authMode === "login" ? "Впервые здесь?" : "Уже есть аккаунт?"} <button onClick={() => { setAuthMessage(null); setAuthMode(authMode === "login" ? "register" : "login"); }}>{authMode === "login" ? "Создать аккаунт" : "Войти"}</button></p></section>
      </dialog>
      {authOpen&&<Auth close={closeAuth} onUser={setUser}/>}
      {user&&profileOpen&&<Profile user={user} close={()=>setProfileOpen(false)} onUser={setUser}/>}
      {user&&editorOpen&&<EventEditor close={()=>setEditorOpen(false)} save={event=>{setEvents(current=>[event,...current]);setEditorOpen(false);setStatusMessage("Событие опубликовано.")}}/>}
      {adminOpen&&<AdminPanel close={()=>setAdminOpen(false)}/>}
    </main>
  );
}

function EventCard({ event, selected, index, onSelect }: { event: LocalEvent; selected: boolean; index: number; onSelect: () => void }) {
  const date = formatEventDate(event.startsAt);
  const colors = ["card-art--orange", "card-art--blue", "card-art--lavender", "card-art--green", "card-art--pink"];
  return <button className={`event-card${selected ? " event-card--selected" : ""}`} onClick={onSelect} style={{ animationDelay: `${index * 55}ms` }}><span className={`card-art ${colors[index % colors.length]}`}><span className="art-orbit" /><span className="art-shape">{categoryIcon(event.category)}</span><span className="date-badge"><strong>{date.day.split(" ")[0]}</strong><small>{date.day.split(" ")[1]}</small></span></span><span className="event-card-content"><span className={`event-category event-category--${slug(event.category)}`}>{event.category}</span><strong className="event-title">{event.title}</strong><span className="event-subtitle"><Icon name="pin" />{event.venue}</span><span className="event-card-bottom"><span><Icon name="clock" />{date.time}</span><span><Icon name="people" />{event.attendees}</span><span className="card-arrow">↗</span></span></span></button>;
}

function useNativeDialog(isOpen: boolean, openerRef: React.RefObject<HTMLElement | null>) {
  const dialogRef = useRef<HTMLDialogElement | null>(null);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;

    if (isOpen && !dialog.open) {
      dialog.showModal();
      dialog.querySelector<HTMLElement>("button, input")?.focus();
    } else if (!isOpen && dialog.open) {
      dialog.close();
      const opener = openerRef.current;
      if (opener?.isConnected) opener.focus();
      openerRef.current = null;
    }
  }, [isOpen, openerRef]);

  return dialogRef;
}

function Icon({ name }: { name: string }) {
  const paths: Record<string, React.ReactNode> = {
    compass: <><circle cx="12" cy="12" r="9" /><path d="m15.6 8.4-2.2 5-5 2.2 2.2-5 5-2.2Z" /></>,
    bookmark: <path d="M6 4.8A1.8 1.8 0 0 1 7.8 3h8.4A1.8 1.8 0 0 1 18 4.8V21l-6-3.8L6 21V4.8Z" />,
    pin: <><path d="M20 10c0 5-8 11-8 11S4 15 4 10a8 8 0 1 1 16 0Z" /><circle cx="12" cy="10" r="2.5" /></>,
    search: <><circle cx="10.8" cy="10.8" r="6.4" /><path d="m16 16 4.3 4.3" /></>,
    calendar: <><rect x="3.5" y="5" width="17" height="16" rx="2" /><path d="M7.5 3v4M16.5 3v4M3.5 10h17" /></>,
    map: <><path d="m3 6 6-3 6 3 6-3v15l-6 3-6-3-6 3V6Z" /><path d="M9 3v15m6-12v15" /></>,
    list: <><path d="M8 6h13M8 12h13M8 18h13" /><path d="M3 6h.01M3 12h.01M3 18h.01" /></>,
    spark: <><path d="m12 3 1.5 5.5L19 10l-5.5 1.5L12 17l-1.5-5.5L5 10l5.5-1.5L12 3Z" /><path d="m19 16 .7 2.3L22 19l-2.3.7L19 22l-.7-2.3L16 19l2.3-.7L19 16Z" /></>,
    people: <><path d="M16 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2" /><circle cx="10" cy="7" r="4" /><path d="M20 21v-2a4 4 0 0 0-3-3.9M16 3.1a4 4 0 0 1 0 7.8" /></>,
    clock: <><circle cx="12" cy="12" r="9" /><path d="M12 7v5l3 2" /></>,
  };
  return <svg className="icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{paths[name]}</svg>;
}

function categoryIcon(category: string) {
  const icons: Record<string, string> = { "Все события": "✳", Музыка: "♫", Спорт: "↗", IT: "⌘", Еда: "◒", Искусство: "✳" };
  return <span className="category-symbol" aria-hidden="true">{icons[category] ?? "✳"}</span>;
}

function slug(value: string) {
  return value.toLocaleLowerCase("ru").replaceAll(" ", "-");
}

function plural(value: number, one: string, few: string, many: string) {
  const mod10 = value % 10;
  const mod100 = value % 100;
  if (mod10 === 1 && mod100 !== 11) return one;
  if (mod10 >= 2 && mod10 <= 4 && (mod100 < 12 || mod100 > 14)) return few;
  return many;
}
