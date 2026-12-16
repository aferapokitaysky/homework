"use client";

import dynamic from "next/dynamic";
import { memo, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { SlidersHorizontal, Plus, CircleUserRound, X, Code2, FerrisWheel, Music, Palette, PartyPopper, Shapes, Trophy, Utensils, Users, type LucideIcon } from "lucide-react";
import { fetchWithCsrf } from "@/lib/api";
import { EventChat } from "@/features/events/EventChat";
import { EventEditor } from "@/features/events/EventEditor";
import { ReportDialog } from "@/features/admin/ReportDialog";
import { Auth, Profile } from "@/features/account/Account";
import { PublicProfileDialog } from "@/features/public-profile/PublicProfileDialog";
import { AdminPanel } from "@/features/admin/AdminPanel";
import { request, type User } from "@/lib/http";
import { ParticipationManagement } from "@/features/events/ParticipationManagement";
import { EventInvitationInbox, EventInvitations } from "@/features/events/EventInvitations";
import { ParticipationDecisionToast } from "@/features/notifications/ParticipationDecisionToast";
import { EventDemandExplorer } from "@/features/event-demand";
import { applyParticipationDecision, type ParticipationDecision } from "@/features/notifications/participationDecision";
import styles from "./EventExplorer.module.css";
import bar from "./DiscoveryBar.module.css";
import { getDirectionsUrl, getEventStatus } from "./eventPresentation";
import { createEventPreviewSummary, type EventPreviewSummary } from "./eventPreview";
import { DiscoveryState } from "./DiscoveryState";
import { parsePublicEvent } from "./publicEvent";
import {
  filterEvents,
  formatEventDate,
  parseEventResponse,
  type EventCategory,
  type LocalEvent,
} from "@/lib/events";
import { buildEventQuery, parseEventPage } from "./api/eventQuery";
import { canManageEvent, hasActiveParticipation, parseParticipationStatus, participationStatusLabel } from "./participation";

const EventMap = dynamic(() => import("./EventMap").then((module) => module.EventMap), {
  ssr: false,
  loading: () => <div className="map-loading">Загружаем карту…</div>,
});

const apiBase = process.env.NEXT_PUBLIC_API_BASE_URL?.replace(/\/$/, "");
const categories: Array<EventCategory | "Все события"> = ["Все события", "Музыка", "Спорт", "IT", "Еда", "Искусство", "Вечеринки", "Фестивали", "Встречи"];

type ViewMode = "map" | "list";
type CatalogMode = "nearby" | "recommended";

export function EventExplorer() {
  const [events, setEvents] = useState<LocalEvent[]>([]);
  const [currentTime, setCurrentTime] = useState(0);
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [page, setPage] = useState(1);
  const [totalEvents, setTotalEvents] = useState(0);
  const [viewport, setViewport] = useState("");
  const [settledViewport, setSettledViewport] = useState("");
  const [apiError, setApiError] = useState<string | null>(null);
  const [mapAvailable, setMapAvailable] = useState(true);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [detailId, setDetailId] = useState<string | null>(null);
  const [selectedSummary, setSelectedSummary] = useState<EventPreviewSummary | null>(null);
  const [category, setCategory] = useState<EventCategory | "Все события">("Все события");
  const [query, setQuery] = useState("");
  const [settledQuery, setSettledQuery] = useState("");
  const [day, setDay] = useState("");
  const [view, setView] = useState<ViewMode>("map");
  const [mode, setMode] = useState<CatalogMode>("nearby");
  const [savedOnly, setSavedOnly] = useState(false);
  const [showDemands, setShowDemands] = useState(false);
  const [savingEventId, setSavingEventId] = useState<string | null>(null);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [recommendedIds, setRecommendedIds] = useState<string[] | null>(null);
  const [recommendationState, setRecommendationState] = useState<"idle" | "loading" | "error">("idle");
  const [authOpen, setAuthOpen] = useState(false);
  const [authError, setAuthError] = useState("");
  const [participationMessage, setParticipationMessage] = useState<string | null>(null);
  const [participationBusy, setParticipationBusy] = useState(false);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [user, setUser] = useState<User | null>(null);
  const [profileOpen, setProfileOpen] = useState(false);
  const [reviewRefreshKey, setReviewRefreshKey] = useState(0);
  const [publicProfileId, setPublicProfileId] = useState<string | null>(null);
  const [editorOpen, setEditorOpen] = useState(false);
  const [editingEvent, setEditingEvent] = useState<LocalEvent | undefined>();
  const [cancelConfirmId, setCancelConfirmId] = useState<string | null>(null);
  const [cancellingEvent, setCancellingEvent] = useState(false);
  const [adminOpen, setAdminOpen] = useState(false);
  const [reportEventId, setReportEventId] = useState<string | null>(null);
  const searchInputRef = useRef<HTMLInputElement | null>(null);
  const requestRef = useRef<AbortController | null>(null);
  const participationRequestIds = useRef(new Map<string, string>());
  const detailOpenerRef = useRef<HTMLElement | null>(null);
  const detailDialogRef = useNativeDialog(Boolean(detailId), detailOpenerRef);

  useEffect(() => {
    const updateCurrentTime = () => setCurrentTime(Date.now());
    const updateCurrentTimeWhenVisible = () => {
      if (document.visibilityState === "visible") updateCurrentTime();
    };

    updateCurrentTime();
    const now = Date.now();
    const nextTransition = events
      .flatMap((event) => [Date.parse(event.startsAt), event.endsAt ? Date.parse(event.endsAt) : Number.NaN])
      .filter((timestamp) => Number.isFinite(timestamp) && timestamp > now)
      .sort((a, b) => a - b)[0];
    const timer = nextTransition === undefined
      ? null
      : window.setTimeout(updateCurrentTime, Math.min(nextTransition - now + 50, 2_147_000_000));
    document.addEventListener("visibilitychange", updateCurrentTimeWhenVisible);
    return () => {
      if (timer !== null) window.clearTimeout(timer);
      document.removeEventListener("visibilitychange", updateCurrentTimeWhenVisible);
    };
  }, [events]);

  useEffect(() => {
    participationRequestIds.current.clear();
  }, [user?.id]);

  useEffect(() => {
    void request<User>("/me").then(setUser).catch(() => setUser(null));
    const params = new URLSearchParams(window.location.search);
    if (params.get("auth") === "error") {
      setAuthError("Не удалось войти через Google. Попробуйте ещё раз или войдите по email.");
      setAuthOpen(true);
      window.history.replaceState(null, "", `${window.location.pathname}${window.location.hash}`);
    }
  }, []);

  useEffect(() => {
    const focusSearch = (event: KeyboardEvent) => {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "k") {
        event.preventDefault();
        searchInputRef.current?.focus();
      }
    };
    window.addEventListener("keydown", focusSearch);
    return () => window.removeEventListener("keydown", focusSearch);
  }, []);

  const openAuth = () => {
    setAuthOpen(true);
  };

  const selectEvent = (eventId: string) => {
    setParticipationMessage(null);
    setSaveError(null);
    if (!savedOnly) setView("map");
    else setDetailId(eventId);
    setSelectedId(eventId);
  };

  const openEventDetails = useCallback((eventId: string) => {
    detailOpenerRef.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    setSelectedId(eventId);
    setParticipationMessage(null);
    setSaveError(null);
    setDetailId(eventId);
  }, []);

  const openPublicProfile = useCallback((userId: string) => setPublicProfileId(userId), []);
  const closeSelectedPreview = useCallback(() => setSelectedId(null), []);

  const closeAuth = () => {
    setAuthOpen(false);
    setAuthError("");
  };
  const closeDetails = () => setDetailId(null);

  useEffect(() => {
    if (!statusMessage) return;
    const timer = window.setTimeout(() => setStatusMessage(null), 5000);
    return () => window.clearTimeout(timer);
  }, [statusMessage]);

  const loadEvents = useCallback(async (requestedPage = 1, append = false) => {
    if (!apiBase) {
      setEvents([]);
      setApiError("Сервис событий пока недоступен.");
      setLoading(false);
      return;
    }

    if (append) setLoadingMore(true);
    else {
      setLoading(true);
      setLoadingMore(false);
    }
    setApiError(null);
    requestRef.current?.abort();
    const controller = new AbortController();
    requestRef.current = controller;
    try {
      const params = buildEventQuery({ category, day, query: settledQuery, viewport: settledViewport, savedOnly, semantic: true, page: requestedPage });
      const response = await fetch(`${apiBase}/events${params.size ? `?${params}` : ""}`, {
        credentials: "include",
        headers: { Accept: "application/json" },
        cache: "no-store",
        signal: controller.signal,
      });
      if (response.status === 401 && savedOnly) {
        setEvents([]);
        setTotalEvents(0);
        setApiError("Войдите, чтобы открыть сохранённые события.");
        setAuthOpen(true);
        return;
      }
      if (!response.ok) throw new Error(`Сервер ответил с кодом ${response.status}`);
      const result = parseEventPage(await response.json(), parseEventResponse);
      setEvents((current) => append ? [...current, ...result.items] : result.items);
      setPage(result.page);
      setTotalEvents(result.total);
    } catch {
      if (controller.signal.aborted) return;
      if (!append) setEvents([]);
      setApiError("Не удалось загрузить события.");
    } finally {
      if (!controller.signal.aborted) {
        setLoading(false);
        setLoadingMore(false);
      }
    }
  }, [category, day, savedOnly, settledQuery, settledViewport, user?.id]);

  useEffect(() => {
    if (showDemands) {
      requestRef.current?.abort();
      setLoading(false);
      return;
    }
    void loadEvents(1, false);
    return () => requestRef.current?.abort();
  }, [loadEvents, showDemands]);

  useEffect(() => {
    const timer = window.setTimeout(() => setSettledQuery(query), 300);
    return () => window.clearTimeout(timer);
  }, [query]);

  useEffect(() => {
    const timer = window.setTimeout(() => setSettledViewport(viewport), 250);
    return () => window.clearTimeout(timer);
  }, [viewport]);

  const updateViewport = useCallback((bbox: string) => {
    setViewport((current) => current === bbox ? current : bbox);
  }, []);

  const loadMore = () => void loadEvents(page + 1, true);

  const showEvents = () => {
    setShowDemands(false);
    setSavedOnly(false);
    setMode("nearby");
    setView("map");
    setSelectedId(null);
  };

  const showSavedEvents = () => {
    setShowDemands(false);
    setSavedOnly(true);
    setMode("nearby");
    setCategory("Все события");
    setView("list");
    setViewport("");
    setApiError(user ? null : "Войдите, чтобы открыть сохранённые события.");
    if (!user) openAuth();
  };

  const toggleSavedEvent = async (event: LocalEvent) => {
    setSaveError(null);
    if (!user) {
      setSaveError("Войдите, чтобы сохранять события.");
      openAuth();
      return;
    }
    if (!apiBase) {
      setSaveError("Сервис сохранения событий пока недоступен.");
      return;
    }

    setSavingEventId(event.id);
    try {
      const action = event.isSaved ? "DELETE" : "PUT";
      const response = await fetchWithCsrf(
        apiBase,
        `${apiBase}/events/${encodeURIComponent(event.id)}/saved`,
        { method: action, headers: { Accept: "application/json" } },
      );
      if (response.status === 401) {
        setSaveError("Сессия завершилась. Войдите снова.");
        openAuth();
        return;
      }
      if (!response.ok) throw new Error(`Сервер ответил с кодом ${response.status}`);

      setEvents((current) => current
        .map((item) => item.id === event.id ? { ...item, isSaved: !event.isSaved } : item)
        .filter((item) => !savedOnly || item.id !== event.id || !event.isSaved));
    } catch {
      setSaveError("Не удалось изменить сохранение. Попробуйте ещё раз.");
    } finally {
      setSavingEventId(null);
    }
  };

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
    const visible = filterEvents(events, { category: "Все события", query: "", day: "" }, new Date(0));
    if (mode === "recommended" && recommendedIds) {
      const order = new Map(recommendedIds.map((id, index) => [id, index]));
      return visible.filter((event) => order.has(event.id)).sort((a, b) => order.get(a.id)! - order.get(b.id)!);
    }
    return visible.sort((a, b) => {
      const aCompleted = getEventStatus(a, currentTime)?.status === "completed";
      const bCompleted = getEventStatus(b, currentTime)?.status === "completed";
      if (aCompleted !== bCompleted) return aCompleted ? 1 : -1;
      return new Date(a.startsAt).getTime() - new Date(b.startsAt).getTime();
    });
  }, [category, currentTime, day, events, mode, query, recommendedIds]);

  const selectedEvent = filteredEvents.find((event) => event.id === selectedId) ?? null;
  const selectedEventId = selectedEvent?.id;
  const detailEvent = events.find((event) => event.id === detailId) ?? null;
  const detailEventStatus = detailEvent ? getEventStatus(detailEvent, currentTime) : null;
  const googleMapsUrl = detailEvent ? getDirectionsUrl(detailEvent, "google") : null;
  const appleMapsUrl = detailEvent ? getDirectionsUrl(detailEvent, "apple") : null;
  const selectedMapsUrl = selectedEvent ? getDirectionsUrl(selectedEvent, "google") : null;
  const activeFilters = Number(Boolean(day)) + Number(category !== "Все события") + Number(mode === "recommended");
  const resetFilters = () => {
    setDay("");
    setCategory("Все события");
    setMode("nearby");
  };
  const compactMapState = mapAvailable && (loading || recommendationState === "loading"
    || Boolean(apiError) || filteredEvents.length === 0);

  useEffect(() => {
    if (selectedId && !selectedEvent) setSelectedId(null);
  }, [selectedEvent, selectedId]);

  useEffect(() => {
    if (!selectedEventId || !apiBase) {
      setSelectedSummary(null);
      return;
    }

    const controller = new AbortController();
    setSelectedSummary(null);
    void (async () => {
      try {
        const eventResponse = await fetch(`${apiBase}/events/${encodeURIComponent(selectedEventId)}`, {
          credentials: "include",
          headers: { Accept: "application/json" },
          cache: "no-store",
          signal: controller.signal,
        });
        if (!eventResponse.ok) return;
        const publicEvent = parsePublicEvent(await eventResponse.json());
        if (!publicEvent) return;

        const ratingResponse = await fetch(`${apiBase}/events/${encodeURIComponent(selectedEventId)}/reviews?page=1&pageSize=1`, {
          headers: { Accept: "application/json" },
          cache: "no-store",
          signal: controller.signal,
        });
        const summary = createEventPreviewSummary(publicEvent, ratingResponse.ok ? await ratingResponse.json() : null);
        if (controller.signal.aborted) return;

        setSelectedSummary(summary);
      } catch {
        if (!controller.signal.aborted) setSelectedSummary(null);
      }
    })();

    return () => controller.abort();
  }, [selectedEventId]);

  useEffect(() => {
    if (detailId && !detailEvent) setDetailId(null);
  }, [detailEvent, detailId]);

  const requestParticipation = async (event: LocalEvent) => {
    if (hasActiveParticipation(event.participationStatus) || isEventManager(event, user)) return;
    setParticipationMessage(null);
    if (!apiBase) {
      setParticipationMessage("Подключите Core API, чтобы отправить запрос на участие.");
      return;
    }
    setParticipationBusy(true);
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
      const payload: unknown = await response.json();
      const status = payload && typeof payload === "object"
        ? parseParticipationStatus((payload as Record<string, unknown>).status ?? (payload as Record<string, unknown>).Status)
        : null;
      const requestId = payload && typeof payload === "object"
        ? (payload as Record<string, unknown>).id ?? (payload as Record<string, unknown>).Id
        : null;
      if (typeof requestId === "string") participationRequestIds.current.set(event.id, requestId);
      setEvents((current) => current.map((item) => item.id === event.id
        ? { ...item, participationStatus: status ?? "Pending" }
        : item));
      setParticipationMessage("Запрос отправлен организатору.");
    } catch {
      setParticipationMessage("Не удалось отправить запрос. Попробуйте ещё раз.");
    } finally {
      setParticipationBusy(false);
    }
  };

  const handleParticipationDecision = (decision: ParticipationDecision) => {
    const eventId = Array.from(participationRequestIds.current)
      .find(([, requestId]) => requestId.toLowerCase() === decision.requestId.toLowerCase())?.[0];
    if (!eventId) {
      void loadEvents(1, false);
      return;
    }

    participationRequestIds.current.delete(eventId);
    setEvents((current) => applyParticipationDecision(current, eventId, decision.decision));
  };

  const cancelEvent = async (event: LocalEvent) => {
    if (!apiBase || cancellingEvent) return;
    setCancellingEvent(true);
    try {
      const response = await fetchWithCsrf(apiBase, `${apiBase}/events/${encodeURIComponent(event.id)}`, {
        method: "DELETE",
        headers: { Accept: "application/json" },
      });
      if (!response.ok) throw new Error();
      setEvents((current) => current.filter((item) => item.id !== event.id));
      setSelectedId(null);
      setCancelConfirmId(null);
      setStatusMessage("Событие отменено.");
    } catch {
      setStatusMessage("Не удалось отменить событие. Попробуйте ещё раз.");
    } finally {
      setCancellingEvent(false);
    }
  };

  const openEventEditor = (event?: LocalEvent) => {
    if (!user) {
      openAuth();
      return;
    }
    setEditingEvent(event);
    setEditorOpen(true);
    if (event) closeDetails();
  };

  return (
    <main className={`app-shell ${styles.mapApp}`}>
      <aside className="rail" aria-label="Главная навигация">
        <a className="brand-lockup" href="#top" aria-label="Поруч — главная">
          <span className="brand-mark" aria-hidden="true"><img src="/brand/mascots.png" alt="" /></span>
          <img className="brand-lockup-image" src="/brand/poruch-logo.png" alt="Поруч — события рядом" />
          <span className="brand-name">Поруч<small>События рядом</small></span>
        </a>
        <nav className="rail-nav" aria-label="Разделы">
          <button className={`rail-button${!savedOnly && !showDemands ? " rail-button--active" : ""}`} aria-current={!savedOnly && !showDemands ? "page" : undefined} onClick={showEvents}><Icon name="compass" /><span>Исследовать</span></button>
          <button className={`rail-button${showDemands ? " rail-button--active" : ""}`} aria-current={showDemands ? "page" : undefined} onClick={() => { setShowDemands(true); setSavedOnly(false); }}><Users aria-hidden="true" /><span>Идеи для города</span></button>
          <button className={`rail-button${savedOnly ? " rail-button--active" : ""}`} aria-current={savedOnly ? "page" : undefined} onClick={showSavedEvents}><Icon name="bookmark" /><span>Сохранённое</span></button>
          {user?.roles.some((role) => role.toLowerCase() === "admin" || role.toLowerCase() === "moderator") && (
            <button className="rail-button" onClick={() => setAdminOpen(true)}><Icon name="shield" /><span>Модерация</span></button>
          )}
        </nav>
        <div className="rail-spacer" />
        <div className="rail-city"><Icon name="pin" /><span><strong>Киев</strong><small>Украина</small></span></div>
        <button className="account-shortcut" onClick={() => user ? setProfileOpen(true) : openAuth()} aria-label={user ? `Открыть профиль ${user.displayName}` : "Войти в аккаунт"}>
          <span className="avatar-button">{user?.displayName.trim().charAt(0).toLocaleUpperCase("ru") || <CircleUserRound size={22} aria-hidden="true" />}</span>
          <span className="account-shortcut-copy"><strong>{user?.displayName ?? "Войти"}</strong><small>{user ? "Профиль и связи" : "Войти или создать аккаунт"}</small></span>
          <Icon name="chevron" />
        </button>
      </aside>

      <section className="workspace" id="top">
        <h1 className="sr-only">{showDemands ? "Идеи для города" : savedOnly ? "Сохранённое" : "События рядом"}</h1>
        {showDemands ? <EventDemandExplorer user={user} onRequestAuth={openAuth} /> : <section className="explorer" aria-label="Поиск событий">
          <header className={bar.dock}>
            <div className={bar.search}>
              <Icon name="search" />
              <input ref={searchInputRef} value={query} onChange={event => setQuery(event.target.value)}
                placeholder={savedOnly ? "В сохранённых" : "Поиск событий"} aria-label="Поиск событий" />
              {query && <button aria-label="Очистить поиск" onClick={() => { setQuery(""); searchInputRef.current?.focus(); }}><X size={18} /></button>}
            </div>
            <button className={bar.filters} aria-label="Фильтры" popoverTarget="event-filters">
              <SlidersHorizontal size={18} /><span>Фильтры</span>
              {activeFilters > 0 && <strong>{activeFilters}</strong>}
            </button>
            {!savedOnly && mapAvailable && (
              <button className={bar.view} aria-label={view === "map" ? "Показать список" : "Показать карту"}
                onClick={() => { setSelectedId(null); setView(view === "map" ? "list" : "map"); }}>
                <Icon name={view === "map" ? "list" : "map"} />
                <span>{view === "map" ? "Список" : "Карта"}</span>
              </button>
            )}
            <button className={bar.create} aria-label="Создать событие" onClick={() => openEventEditor()}>
              <Plus size={20} /><span>Создать событие</span>
            </button>
          </header>
          <div id="event-filters" className={bar.panel} popover="auto" role="group" aria-label="Фильтры событий">
            <div className={bar.title}>
              <strong>Фильтры</strong>
              <button popoverTarget="event-filters" popoverTargetAction="hide" aria-label="Закрыть фильтры"><X size={20} /></button>
            </div>
            <label>Дата<input type="date" value={day} onChange={event => setDay(event.target.value)} /></label>
            {!savedOnly && <>
              <fieldset>
                <legend>Категория</legend>
                {categories.map(item => <button key={item} aria-pressed={category === item} onClick={() => setCategory(item)}>
                  {categoryIcon(item)}{item}
                </button>)}
              </fieldset>
              <button className={bar.personal} aria-pressed={mode === "recommended"}
                onClick={() => mode === "recommended" ? setMode("nearby") : void loadRecommendations()}>
                Только рекомендации
              </button>
            </>}
            <div className={bar.actions}>
              <button onClick={resetFilters}>Сбросить</button>
              <button className={bar.create} popoverTarget="event-filters" popoverTargetAction="hide">Показать события</button>
            </div>
          </div>
          <div className={bar.inbox}>
            {user && <EventInvitationInbox onAccepted={(eventId) => {
              setEvents((current) => current.map((item) => item.id === eventId
                ? { ...item, attendees: item.attendees + 1, participationStatus: "Approved" }
                : item));
              void loadEvents(1, false);
            }} />}
          </div>
          {mode === "recommended" && recommendationState === "error" && <div className="inline-notice" role="status"><span>{apiBase ? "Персональные рекомендации пока недоступны. Войдите и попробуйте позже." : "Рекомендации временно недоступны."}</span><button onClick={() => setMode("nearby")}>К событиям рядом</button></div>}
          {statusMessage && <p className="form-message" role="status">{statusMessage}</p>}
          <div className={`results-layout${!mapAvailable ? " results-layout--list" : ""}${view === "list" ? " results-layout--list-mode" : ""}${compactMapState ? " results-layout--map-state" : ""}`}>
            {mapAvailable && (
              <div className="map-frame">
                <EventMap events={filteredEvents} selectedId={selectedEvent?.id ?? null} onSelect={selectEvent} onBoundsChange={updateViewport} onUnavailable={() => setMapAvailable(false)} />
                <div className="map-label">События на карте</div>
                <div className="map-scale">3D-здания при приближении</div>
                <div className="map-credit">© OpenStreetMap · OpenFreeMap</div>
                {selectedEvent && view === "map" && (
                  <SelectedEventPreview
                    key={selectedEvent.id}
                    event={selectedEvent}
                    summary={selectedSummary}
                    mapsUrl={selectedMapsUrl}
                    onProfileOpen={openPublicProfile}
                    onDetails={openEventDetails}
                    onDismiss={closeSelectedPreview}
                  />
                )}
              </div>
            )}

            <section className="event-results" aria-label="Список мероприятий">
              <div className="results-heading"><div><h2>{savedOnly ? "Сохранённые события" : mode === "recommended" ? "Подобрали для вас" : "События рядом"}</h2><p>Показано {filteredEvents.length} из {totalEvents}{savedOnly ? " сохранённых" : " событий"}</p></div><span className="sort-label">Ближайшие</span></div>

              {loading || recommendationState === "loading" ? <div className="state-card"><span className="loader" /><p>{recommendationState === "loading" ? "Ищем подходящие события…" : "Загружаем события…"}</p></div> : apiError ? (
                <DiscoveryState
                  title={apiError.startsWith("Войдите") ? "Войдите в аккаунт" : "Не удалось загрузить события"}
                  message={apiError === "Не удалось загрузить события." ? "Проверьте подключение и повторите попытку." : apiError}
                  actionLabel={apiError.startsWith("Войдите") ? "Войти" : "Повторить"}
                  onAction={() => apiError.startsWith("Войдите") ? openAuth() : void loadEvents()}
                  role="alert"
                />
              ) : filteredEvents.length === 0 ? (
                <DiscoveryState
                  title={savedOnly ? "Сохранённых событий пока нет" : "Не нашли событий по этим условиям"}
                  message={savedOnly ? "Сохраняйте события, которые хотите посмотреть позже." : "Измените дату, категорию или запрос."}
                  actionLabel={savedOnly ? "Открыть события" : "Сбросить фильтры"}
                  onAction={savedOnly ? showEvents : () => { resetFilters(); setQuery(""); }}
                />
              ) : (
                <div className="event-list">
                  {filteredEvents.map((event) => <EventCard key={event.id} event={event} now={currentTime} selected={selectedId === event.id} onSelect={() => {
                    if (savedOnly || view === "list" || !mapAvailable) openEventDetails(event.id);
                    else selectEvent(event.id);
                  }} />)}
                </div>
              )}
              {!loading && !apiError && filteredEvents.length < totalEvents && <button className="load-more" type="button" onClick={loadMore} disabled={loadingMore}>{loadingMore ? "Загружаем…" : "Показать ещё"}</button>}
              {!mapAvailable && <div className="map-fallback"><Icon name="map" /><span>Карта недоступна в этом браузере. События доступны списком.</span></div>}
            </section>
          </div>
        </section>}

      </section>

      {user && <ParticipationDecisionToast userId={user.id} onDecision={handleParticipationDecision} onReviewRequested={() => {
        setProfileOpen(true);
        setReviewRefreshKey((key) => key + 1);
      }} />}

      <dialog
        ref={detailDialogRef}
        className="detail-backdrop"
        aria-modal="true"
        aria-labelledby="detail-title"
        onCancel={(event) => { event.preventDefault(); closeDetails(); }}
        onClick={(event) => { if (event.target === event.currentTarget) closeDetails(); }}
      >
        {detailEvent && (
          <section className={`detail-sheet ${styles.detailSheet}`}>
            <button className="close-button" onClick={closeDetails} aria-label="Закрыть">×</button>
            <span className={`event-category event-category--${slug(detailEvent.category)}`}>
              {categoryIcon(detailEvent.category)}{detailEvent.category}
            </span>
            <h2 id="detail-title">{detailEvent.title}</h2>
            {detailEventStatus && (
              <span className={styles.statusBadge} data-status={detailEventStatus.status}>
                {detailEventStatus.label}
              </span>
            )}
            <p className="detail-description">{detailEvent.description || "Организатор пока не добавил описание."}</p>
            <div className="detail-meta">
              <span><Icon name="calendar" />{formatEventDate(detailEvent.startsAt).full}</span>
              <span><Icon name="pin" />{detailEvent.venue}</span>
              <span><Icon name="people" />{detailEvent.attendees} участников</span>
            </div>
            {selectedSummary && selectedSummary.organizerId === detailEvent.organizerId && (
              <section className="detail-ratings" aria-label="Оценки события и организатора">
                <div><span>Событие</span><RatingValue average={selectedSummary.eventRatingAverage} count={selectedSummary.eventRatingCount} label="Событие" /></div>
                <div><span>Организатор</span><RatingValue average={selectedSummary.organizerRatingAverage} count={selectedSummary.organizerRatingCount} label="Организатор" /></div>
              </section>
            )}
            <section className={styles.mapSection} aria-label="Маршрут к месту события">
              <h3 className={styles.mapHeading}>Маршрут к месту</h3>
              {googleMapsUrl && appleMapsUrl ? (
                <div className={styles.mapActions}>
                  <a className={styles.mapLink} href={googleMapsUrl} target="_blank" rel="noopener noreferrer">От моего места · Google Maps</a>
                  <a className={styles.mapLink} href={appleMapsUrl} target="_blank" rel="noopener noreferrer">От моего места · Apple Карты</a>
                </div>
              ) : (
                <p className={styles.mapUnavailable}>Для этого события не указаны корректные координаты места.</p>
              )}
            </section>
            <button className="button button--quiet detail-action" aria-pressed={detailEvent.isSaved} disabled={savingEventId === detailEvent.id} onClick={() => void toggleSavedEvent(detailEvent)}>
              <Icon name="bookmark" />{savingEventId === detailEvent.id ? "Сохраняем…" : detailEvent.isSaved ? "Убрать из сохранённого" : "Сохранить событие"}
            </button>
            {saveError && <p className="form-message" role="status">{saveError}</p>}
            {!isEventManager(detailEvent, user) && (
              <>
                {participationStatusLabel(detailEvent.participationStatus) && (
                  <p className="form-message" role="status">{participationStatusLabel(detailEvent.participationStatus)}</p>
                )}
                <button
                  className="button button--dark detail-action"
                  disabled={participationBusy || hasActiveParticipation(detailEvent.participationStatus)}
                  onClick={() => void requestParticipation(detailEvent)}
                >
                  {participationBusy ? "Отправляем…" : parseParticipationStatus(detailEvent.participationStatus) === "Rejected" ? "Подать заявку повторно" : "Запросить участие"}
                  {!participationBusy && !hasActiveParticipation(detailEvent.participationStatus) && <span> ↗</span>}
                </button>
              </>
            )}
            <button className="quiet" onClick={() => { if (!user) { setStatusMessage("Войдите, чтобы пожаловаться на событие."); openAuth(); return; } setReportEventId(detailEvent.id); }}>Пожаловаться</button>
            {participationMessage && <p className="form-message" role="status">{participationMessage}{participationMessage.includes("Войдите") && <button onClick={openAuth}>Войти</button>}</p>}
            {isEventManager(detailEvent, user) && (
              <>
                <button className="button button--quiet detail-action" onClick={() => openEventEditor(detailEvent)}>Изменить событие</button>
                {cancelConfirmId === detailEvent.id ? (
                  <div className="stack">
                    <p role="alert">Отменить событие? Оно исчезнет из каталога.</p>
                    <button className="button button--dark detail-action" disabled={cancellingEvent} onClick={() => void cancelEvent(detailEvent)}>{cancellingEvent ? "Отменяем…" : "Подтвердить отмену"}</button>
                    <button className="button button--quiet detail-action" disabled={cancellingEvent} onClick={() => setCancelConfirmId(null)}>Оставить событие</button>
                  </div>
                ) : (
                  <button className="quiet" onClick={() => setCancelConfirmId(detailEvent.id)}>Отменить событие</button>
                )}
              </>
            )}
            {isEventManager(detailEvent, user) && (
              <EventInvitations eventId={detailEvent.id} canInvite />
            )}
            {isEventManager(detailEvent, user) && (
              <ParticipationManagement
                eventId={detailEvent.id}
                attendees={detailEvent.attendees}
                onApproved={() => setEvents((current) => current.map((item) => item.id === detailEvent.id
                  ? { ...item, attendees: item.attendees + 1 }
                  : item))}
              />
            )}
            <EventChat eventId={detailEvent.id} userId={user?.id ?? ""} />
          </section>
        )}
      </dialog>

      {authOpen && <Auth initialError={authError} close={closeAuth} onUser={(nextUser) => { setUser(nextUser); setSaveError(null); closeAuth(); setStatusMessage("Вы вошли в аккаунт."); }} />}
      {reportEventId && <ReportDialog eventId={reportEventId} close={() => setReportEventId(null)} onSubmitted={() => { setReportEventId(null); setStatusMessage("Жалоба отправлена модераторам."); }} />}
      {user&&profileOpen&&<Profile user={user} close={()=>setProfileOpen(false)} onUser={setUser} onOpenPublicProfile={(userId)=>{setProfileOpen(false);setPublicProfileId(userId)}} reviewRefreshKey={reviewRefreshKey}/>}
      {publicProfileId&&<PublicProfileDialog userId={publicProfileId} close={()=>setPublicProfileId(null)}/>}
      {user&&editorOpen&&<EventEditor event={editingEvent} close={()=>{setEditorOpen(false);setEditingEvent(undefined)}} save={event=>{setEvents(current=>editingEvent?current.map(item=>item.id===event.id?event:item):[event,...current]);setEditorOpen(false);setEditingEvent(undefined);setStatusMessage(editingEvent?"Событие обновлено.":"Событие опубликовано.")}}/>}
      {adminOpen&&<AdminPanel close={()=>setAdminOpen(false)}/>}
    </main>
  );
}

type SelectedEventPreviewProps = {
  event: LocalEvent;
  summary: EventPreviewSummary | null;
  mapsUrl: string | null;
  onProfileOpen: (userId: string) => void;
  onDetails: (eventId: string) => void;
  onDismiss: () => void;
};

const SelectedEventPreview = memo(function SelectedEventPreview({
  event,
  summary,
  mapsUrl,
  onProfileOpen,
  onDetails,
  onDismiss,
}: SelectedEventPreviewProps) {
  const date = formatEventDate(event.startsAt);

  return (
    <section className="map-selected" aria-label={`Предпросмотр события «${event.title}»`}>
      <div className="mini-card">
        <span className={`mini-icon event-category--${slug(event.category)}`}>{categoryIcon(event.category)}</span>
        <div className="mini-copy">
          <span className="mini-meta">{event.category} · {date.day}, {date.time}</span>
          <strong>{event.title}</strong>
          <small><Icon name="pin" />{event.venue}</small>
          {summary && (
            <div className="mini-community">
              <button
                className="mini-organizer"
                type="button"
                onClick={() => onProfileOpen(summary.organizerId)}
                aria-label={`Открыть профиль организатора ${summary.organizerName}`}
              >
                <span className="mini-avatar" aria-hidden="true">{summary.organizerName.trim().charAt(0).toLocaleUpperCase("ru-RU")}</span>
                <span className="mini-organizer-copy"><strong>{summary.organizerName}</strong><RatingValue average={summary.organizerRatingAverage} count={summary.organizerRatingCount} label="Организатор" /></span>
              </button>
              <span className="mini-event-rating">Событие <RatingValue average={summary.eventRatingAverage} count={summary.eventRatingCount} label="Событие" /></span>
            </div>
          )}
        </div>
        <button className="mini-open" type="button" onClick={() => onDetails(event.id)}>Подробнее</button>
        {mapsUrl && <a className="mini-route" href={mapsUrl} target="_blank" rel="noopener noreferrer">Маршрут</a>}
        <button className={styles.dismiss} type="button" aria-label="Закрыть предпросмотр" onClick={onDismiss}><X size={18} /></button>
      </div>
    </section>
  );
});

function EventCard({ event, now, selected, onSelect }: { event: LocalEvent; now: number; selected: boolean; onSelect: () => void }) {
  const date = formatEventDate(event.startsAt);
  const status = getEventStatus(event, now);
  return (
    <button className={`event-card${selected ? " event-card--selected" : ""}`} onClick={onSelect} aria-pressed={selected}>
      <span className={`card-art card-art--${slug(event.category)}`}>
        <span className="art-shape">{categoryIcon(event.category)}</span>
        <span className="date-badge"><strong>{date.day.split(" ")[0]}</strong><small>{date.day.split(" ")[1]}</small></span>
      </span>
      <span className="event-card-content">
        <span className="event-card-heading">
          <span className={`event-category event-category--${slug(event.category)}`}>{event.category}</span>
          {status && <span className={styles.statusBadge} data-status={status.status}>{status.label}</span>}
        </span>
        <strong className="event-title">{event.title}</strong>
        <span className="event-subtitle"><Icon name="pin" />{event.venue}</span>
        <span className="event-card-bottom"><span><Icon name="clock" />{date.day}, {date.time}</span><span><Icon name="people" />{event.attendees}</span></span>
      </span>
    </button>
  );
}

function RatingValue({ average, count, label }: { average: number | null; count: number; label: string }) {
  if (average === null || count === 0) return <span className="rating-empty">Пока нет оценок</span>;

  const formatted = average.toLocaleString("ru-RU", { minimumFractionDigits: 1, maximumFractionDigits: 1 });
  return <span className="rating-value" aria-label={`${label}: ${formatted} из 5, ${count} оценок`}><span aria-hidden="true">★</span> {formatted} <small>({count})</small></span>;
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
    chevron: <path d="m9 6 6 6-6 6" />,
    shield: <path d="M12 3 4 6v5q0 6 8 10 8-4 8-10V6Z" />,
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
  const icons: Record<string, LucideIcon> = {
    Музыка: Music,
    Спорт: Trophy,
    IT: Code2,
    Еда: Utensils,
    Искусство: Palette,
    Вечеринки: PartyPopper,
    Фестивали: FerrisWheel,
    Встречи: Users,
    Другое: Shapes,
  };
  const CategoryIcon = icons[category];
  return CategoryIcon ? <CategoryIcon className="category-symbol" aria-hidden="true" /> : null;
}

function slug(value: string) {
  return value.toLocaleLowerCase("ru").replaceAll(" ", "-");
}

function isEventManager(event: LocalEvent, user: User | null): boolean {
  return canManageEvent(event.organizerId, user?.id, user?.roles);
}
