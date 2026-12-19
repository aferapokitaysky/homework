"use client";

import dynamic from "next/dynamic";
import Image from "next/image";
import { memo, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { Bot, SlidersHorizontal, Plus, CircleUserRound, ChevronDown, X, Code2, FerrisWheel, Music, Palette, PartyPopper, Shapes, Trophy, Utensils, Users, type LucideIcon } from "lucide-react";
import { fetchWithCsrf } from "@/lib/api";
import { EventAssistant } from "@/features/assistant/EventAssistant";
import { EventChat } from "@/features/events/EventChat";
import { CancelEventConfirmation } from "./CancelEventConfirmation";
import { EventEditor } from "@/features/events/EventEditor";
import { ReportDialog } from "@/features/admin/ReportDialog";
import { Auth, Profile } from "@/features/account/Account";
import { PublicProfileDialog } from "@/features/public-profile/PublicProfileDialog";
import { AdminPanel } from "@/features/admin/AdminPanel";
import { request, type User } from "@/lib/http";
import { ParticipationManagement } from "@/features/events/ParticipationManagement";
import { EventInvitationInbox, EventInvitations } from "@/features/events/EventInvitations";
import { NotificationInbox } from "@/features/notifications/NotificationInbox";
import { ParticipationDecisionToast } from "@/features/notifications/ParticipationDecisionToast";
import { EventDemandExplorer } from "@/features/event-demand";
import { applyParticipationDecision, type ParticipationDecision } from "@/features/notifications/participationDecision";
import styles from "./EventExplorer.module.css";
import bar from "./DiscoveryBar.module.css";
import { getDirectionsUrl, getEventStatus, nextEventStatusTransition } from "./eventPresentation";
import { createEventPreviewSummary, privateEventPreview, type EventPreviewSummary } from "./eventPreview";
import { DiscoveryState } from "./DiscoveryState";
import { DiscoverySearch } from "./DiscoverySearch";
import { DiscoveryLoading } from "./DiscoveryLoading";
import { AnimatedIllustration } from "../AnimatedIllustration";
import { EventGallery } from "./EventGallery";
import { MapDirections } from "./MapDirections";
import { parsePublicEvent } from "./publicEvent";
import {
  filterEvents,
  formatEventDate,
  formatEventSchedule,
  parseEventResponse,
  type EventCategory,
  type LocalEvent,
} from "@/lib/events";
import { buildEventQuery, eventCatalogScope, parseEventPage } from "./api/eventQuery";
import { canManageEvent, hasActiveParticipation, parseParticipationStatus, participationStatusLabel } from "./participation";
import { getParticipationAction, parseParticipationState } from "./publicParticipation";
import { appendEventPage, findOpenEvent } from "./eventSelection";
import { countActiveFilters, localDateOffset } from "./filterState";
import { parseRecommendations, type RecommendationItem } from "./recommendations";
import { RecommendationFeedbackControl } from "./RecommendationFeedback";
import { recommendationLocationQuery } from "./recommendationLocation";

const EventMap = dynamic(() => import("./EventMap").then((module) => module.EventMap), {
  ssr: false,
  loading: () => <div className="map-loading">Загружаем карту…</div>,
});

const apiBase = process.env.NEXT_PUBLIC_API_BASE_URL?.replace(/\/$/, "");
const categories: Array<EventCategory | "Все события"> = ["Все события", "Музыка", "Спорт", "IT", "Еда", "Искусство", "Вечеринки", "Фестивали", "Встречи", "Общение"];
type ViewMode = "map" | "list";
type CatalogMode = "nearby" | "recommended";

export function EventExplorer() {
  const [events, setEvents] = useState<LocalEvent[]>([]);
  const [mapPages, setMapPages] = useState<LocalEvent[]>([]);
  const [mapCatalog, setMapCatalog] = useState<{ total: number; pageSize: number; query: string } | null>(null);
  const updateCatalogEvents = useCallback((update: (current: LocalEvent[]) => LocalEvent[]) => {
    setEvents(update);
    setMapPages(update);
  }, []);
  const [currentTime, setCurrentTime] = useState(0);
  const [sort, setSort] = useState<"earliest" | "latest">("earliest");
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [page, setPage] = useState(1);
  const [totalEvents, setTotalEvents] = useState(0);
  const [reloadToken, setReloadToken] = useState(0);
  const [apiError, setApiError] = useState<string | null>(null);
  const [refreshError, setRefreshError] = useState(false);
  const [failedPage, setFailedPage] = useState<number | null>(null);
  const [mapAvailable, setMapAvailable] = useState(true);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [selectedSnapshot, setSelectedSnapshot] = useState<LocalEvent | null>(null);
  const [detailId, setDetailId] = useState<string | null>(null);
  const [detailSnapshot, setDetailSnapshot] = useState<LocalEvent | null>(null);
  const catalogMapEvents = useMemo(() => appendEventPage(events, mapPages), [events, mapPages]);
  const [selectedSummary, setSelectedSummary] = useState<(EventPreviewSummary & { eventId: string }) | null>(null);
  const [summaryLoading, setSummaryLoading] = useState(false);
  const [summaryAttempt, setSummaryAttempt] = useState(0);
  const [ratingsFailed, setRatingsFailed] = useState(false);
  const [category, setCategory] = useState<EventCategory | "Все события">("Все события");
  const [query, setQuery] = useState("");
  const [settledQuery, setSettledQuery] = useState("");
  const [day, setDay] = useState("");
  const [view, setView] = useState<ViewMode>("map");
  const [mode, setMode] = useState<CatalogMode>("nearby");
  const locationRef = useRef<[number, number] | null>(null);
  const handleLocation = useCallback((coordinates: [number, number]) => { locationRef.current = coordinates; }, []);
  const [savedOnly, setSavedOnly] = useState(false);
  const [assistantOpen, setAssistantOpen] = useState(false);
  const [showDemands, setShowDemands] = useState(false);
  const [savingEventId, setSavingEventId] = useState<string | null>(null);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [recommendations, setRecommendations] = useState<RecommendationItem[] | null>(null);
  const mapEvents = useMemo(() => mode === "recommended" && recommendations
    ? recommendations.map(item => item.event)
    : catalogMapEvents, [mode, recommendations, catalogMapEvents]);
  const [recommendationState, setRecommendationState] = useState<"idle" | "loading" | "error">("idle");
  const [recommendationLoginRequired, setRecommendationLoginRequired] = useState(false);
  const eventsRef = useRef(mapEvents);
  useEffect(() => {
    eventsRef.current = mapEvents;
    if (selectedId) {
      const updated = mapEvents.find(event => event.id === selectedId);
      if (updated) setSelectedSnapshot(updated);
    }
    if (detailId) {
      const updated = mapEvents.find(event => event.id === detailId);
      if (updated) setDetailSnapshot(updated);
    }
  }, [mapEvents, selectedId, detailId]);
  const recommendationRequest = useRef<AbortController | null>(null);
  const showNearby = useCallback(() => {
    recommendationRequest.current?.abort();
    recommendationRequest.current = null;
    setRecommendations(null);
    setRecommendationState("idle");
    setRecommendationLoginRequired(false);
    setMode("nearby");
  }, []);
  const [authOpen, setAuthOpen] = useState(false);
  const [authError, setAuthError] = useState("");
  const [participationMessage, setParticipationMessage] = useState<string | null>(null);
  const [participationBusy, setParticipationBusy] = useState(false);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [user, setUser] = useState<User | null>(null);
  const sessionRevision = useRef(0);
  const sessionUserId = useRef<string | null>(null);
  const updateUser = useCallback((nextUser: User | null) => {
    sessionRevision.current += 1;
    const nextId = nextUser?.id ?? null;
    if (sessionUserId.current !== nextId) {
      showNearby();
      sessionUserId.current = nextId;
      requestRef.current?.abort();
      setMapCatalog(null);
      setMapPages([]);
      setEvents([]);
      setTotalEvents(0);
      setSelectedId(null);
      setSelectedSnapshot(null);
      setDetailId(null);
      setDetailSnapshot(null);
      hasLoadedEvents.current = false;
    }
    setUser(nextUser);
  }, [showNearby]);
  const [profileOpen, setProfileOpen] = useState(false);
  const [reviewRefreshKey, setReviewRefreshKey] = useState(0);
  const [publicProfileId, setPublicProfileId] = useState<string | null>(null);
  const [editorOpen, setEditorOpen] = useState(false);
  const [editingEvent, setEditingEvent] = useState<LocalEvent | undefined>();
  const [coverRevision, setCoverRevision] = useState<Record<string, number>>({});
  const [cancelConfirmId, setCancelConfirmId] = useState<string | null>(null);
  const [cancelError, setCancelError] = useState<{ eventId: string; message: string } | null>(null);
  const [cancellingEvent, setCancellingEvent] = useState(false);
  const [adminOpen, setAdminOpen] = useState(false);
  const [reportEventId, setReportEventId] = useState<string | null>(null);
  const [dismissedEmptyStateKey, setDismissedEmptyStateKey] = useState<string | null>(null);
  const searchInputRef = useRef<HTMLInputElement | null>(null);
  const focusSearchAfterNavigation = useRef(false);
  const requestRef = useRef<AbortController | null>(null);
  const hasLoadedEvents = useRef(false);
  const catalogScope = useRef("nearby");
  const participationRequestIds = useRef(new Map<string, string>());
  const detailOpenerRef = useRef<HTMLElement | null>(null);
  const explorerRef = useRef<HTMLElement>(null);
  const previewFocusId = useRef<string | null>(null);
  const detailDialogRef = useNativeDialog(Boolean(detailId), detailOpenerRef, searchInputRef);

  useEffect(() => {
    let timer: number | null = null;
    let lastCheck = Date.now();
    const scheduleNextTransition = () => {
      if (timer !== null) window.clearTimeout(timer);
      const now = Date.now();
      const nextTransition = nextEventStatusTransition(events, now);
      if (nextTransition !== null) {
        const delay = nextTransition - now + 50;
        // Длинные ожидания разбиваем без обновления интерфейса до смены статуса.
        timer = window.setTimeout(
          delay > 2_147_000_000 ? scheduleNextTransition : updateCurrentTime,
          Math.min(delay, 2_147_000_000),
        );
      }
    };
    const updateCurrentTime = () => {
      lastCheck = Date.now();
      setCurrentTime(lastCheck);
      scheduleNextTransition();
    };
    const updateCurrentTimeWhenVisible = () => {
      if (document.visibilityState !== "visible") return;
      const now = Date.now();
      const crossedBoundary = events.some(event => [event.startsAt, event.endsAt].some(value => {
        const boundary = value ? Date.parse(value) : Number.NaN;
        return boundary > lastCheck && boundary <= now;
      }));
      if (crossedBoundary || now < lastCheck) updateCurrentTime();
    };

    updateCurrentTime();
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
    const controller = new AbortController();
    const revision = sessionRevision.current;
    void request<User>("/me", "GET", undefined, controller.signal).then(nextUser => {
      if (!controller.signal.aborted && sessionRevision.current === revision) updateUser(nextUser);
    }).catch(() => {
      if (!controller.signal.aborted && sessionRevision.current === revision) setUser(null);
    });
    const params = new URLSearchParams(window.location.search);
    if (params.get("auth") === "error") {
      setAuthError("Не удалось войти через Google. Попробуйте ещё раз или войдите по email.");
      setAuthOpen(true);
      window.history.replaceState(null, "", `${window.location.pathname}${window.location.hash}`);
    }
    return () => controller.abort();
  }, [updateUser]);

  useEffect(() => {
    const focusSearch = (event: KeyboardEvent) => {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "k") {
        if (document.querySelector("dialog[open]")) return;
        event.preventDefault();
        const filters = document.getElementById("event-filters");
        if (filters && typeof filters.hidePopover === "function" && filters.matches(":popover-open")) filters.hidePopover();
        if (searchInputRef.current) {
          searchInputRef.current.focus();
        } else {
          focusSearchAfterNavigation.current = true;
          setShowDemands(false);
          setSavedOnly(false);
        }
      }
    };
    window.addEventListener("keydown", focusSearch);
    return () => window.removeEventListener("keydown", focusSearch);
  }, []);

  useEffect(() => {
    if (!showDemands && focusSearchAfterNavigation.current && searchInputRef.current) {
      focusSearchAfterNavigation.current = false;
      searchInputRef.current.focus();
    }
  }, [showDemands]);

  const openAuth = () => {
    setAuthOpen(true);
  };

  const selectEvent = useCallback((eventId: string) => {
    setSelectedSnapshot(eventsRef.current.find(event => event.id === eventId) ?? null);
    setParticipationMessage(null);
    setSaveError(null);
    if (!savedOnly) setView("map");
    else {
      detailOpenerRef.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
      setCancelConfirmId(null);
      setCancelError(null);
      setParticipationMessage(null);
      setSaveError(null);
      setDetailSnapshot(eventsRef.current.find(event => event.id === eventId) ?? null);
      setDetailId(eventId);
    }
    setSelectedId(eventId);
  }, [savedOnly]);

  const openEventDetails = useCallback((eventId: string) => {
    setCancelConfirmId(null);
    setCancelError(null);
    detailOpenerRef.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    setSelectedId(eventId);
    setSelectedSnapshot(eventsRef.current.find(event => event.id === eventId) ?? null);
    setParticipationMessage(null);
    setSaveError(null);
    setDetailSnapshot(eventsRef.current.find(event => event.id === eventId) ?? null);
    setDetailId(eventId);
  }, []);

  const openPublicProfile = useCallback((userId: string) => setPublicProfileId(userId), []);
  const closeSelectedPreview = useCallback(() => {
    previewFocusId.current = selectedId;
    setSelectedId(null);
  }, [selectedId]);

  useLayoutEffect(() => {
    if (selectedId !== null || !previewFocusId.current) return;
    const eventId = previewFocusId.current;
    previewFocusId.current = null;
    const explorer = explorerRef.current;
    const card = Array.from(explorer?.querySelectorAll<HTMLButtonElement>(".event-card") ?? [])
      .find(element => element.dataset.eventId === eventId);
    if (card && card.getClientRects().length > 0) card.focus({ preventScroll: true });
    else explorer?.querySelector<HTMLButtonElement>('[aria-label="Карта"]')?.focus({ preventScroll: true });
  }, [selectedId]);

  const closeAuth = () => {
    setAuthOpen(false);
    setAuthError("");
  };
  const closeDetails = () => {
    setDetailId(null);
    setCancelConfirmId(null);
    setCancelError(null);
  };

  useEffect(() => {
    if (!statusMessage) return;
    const timer = window.setTimeout(() => setStatusMessage(null), 5000);
    return () => window.clearTimeout(timer);
  }, [statusMessage]);

  const catalogUserId = user?.id;
  const loadEvents = useCallback(async (requestedPage = 1, append = false) => {
    const scope = eventCatalogScope(savedOnly, catalogUserId);
    if (catalogScope.current !== scope) {
      catalogScope.current = scope;
      hasLoadedEvents.current = false;
      setEvents([]);
      setTotalEvents(0);
      setPage(1);
    }
    if (savedOnly && !catalogUserId) {
      requestRef.current?.abort();
      setEvents([]);
      setTotalEvents(0);
      setLoading(false);
      setLoadingMore(false);
      setRefreshError(false);
      setApiError("Войдите, чтобы открыть сохранённые события.");
      return;
    }
    if (!apiBase) {
      setEvents([]);
      setApiError("Сервис событий пока недоступен.");
      setLoading(false);
      return;
    }

    if (append) setLoadingMore(true);
    else {
      if (!hasLoadedEvents.current) setLoading(true);
      setLoadingMore(false);
    }
    setApiError(null);
    setRefreshError(false);
    setFailedPage(null);
    requestRef.current?.abort();
    const controller = new AbortController();
    requestRef.current = controller;
    try {
      const params = buildEventQuery({ category, day, query: settledQuery, viewport: "", savedOnly, semantic: true, sort, page: requestedPage });
      const response = await fetch(`${apiBase}/events${params.size ? `?${params}` : ""}`, {
        credentials: "include",
        headers: { Accept: "application/json" },
        cache: "no-store",
        signal: controller.signal,
      });
      if (controller.signal.aborted) return;
      if (response.status === 401 && savedOnly) {
        setEvents([]);
        setTotalEvents(0);
        setApiError("Войдите, чтобы открыть сохранённые события.");
        updateUser(null);
        setAuthOpen(true);
        return;
      }
      if (!response.ok) throw new Error(`Сервер ответил с кодом ${response.status}`);
      const result = parseEventPage(await response.json(), parseEventResponse);
      if (controller.signal.aborted) return;
      hasLoadedEvents.current = true;
      if (!append) setDismissedEmptyStateKey(null);
      setEvents((current) => append ? appendEventPage(current, result.items) : result.items);
      if (!append && !savedOnly) {
        setMapPages([]);
        setMapCatalog({ total: result.total, pageSize: result.pageSize, query: params.toString() });
      }
      setPage(result.page);
      setTotalEvents(result.total);
    } catch {
      if (controller.signal.aborted) return;
      if (hasLoadedEvents.current) {
        setRefreshError(true);
        setFailedPage(append ? requestedPage : null);
      } else {
        if (!append) setEvents([]);
        setApiError("Не удалось загрузить события.");
      }
    } finally {
      if (!controller.signal.aborted) {
        setLoading(false);
        setLoadingMore(false);
      }
    }
  }, [category, day, savedOnly, settledQuery, sort, catalogUserId, updateUser]);

  useEffect(() => {
    if (!mapCatalog || !mapAvailable || savedOnly || showDemands) return;
    const controller = new AbortController();
    const { signal } = controller;
    async function loadMapPages() {
      if (!mapCatalog) return;
      const pages = Math.ceil(mapCatalog.total / mapCatalog.pageSize);
      const params = new URLSearchParams(mapCatalog.query);
      for (let page = 2; page <= pages && !signal.aborted; page += 1) {
        params.set("page", String(page));
        try {
          const response = await fetch(`${apiBase}/events?${params}`, {
            credentials: "include", headers: { Accept: "application/json" }, cache: "no-store", signal,
          });
          if (!response.ok || signal.aborted) return;
          const result = parseEventPage(await response.json(), parseEventResponse);
          if (signal.aborted) return;
          setMapPages(current => appendEventPage(current, result.items));
        } catch {
          return;
        }
      }
    }
    void loadMapPages();
    return () => controller.abort();
  }, [mapCatalog, mapAvailable, savedOnly, showDemands]);

  useEffect(() => {
    if (showDemands) {
      requestRef.current?.abort();
      setLoading(false);
      return;
    }
    void loadEvents(1, false);
    return () => requestRef.current?.abort();
  }, [loadEvents, reloadToken, showDemands]);

  useEffect(() => {
    if (!query.trim()) {
      setSettledQuery("");
      return;
    }
    const timer = window.setTimeout(() => setSettledQuery(query), 300);
    return () => window.clearTimeout(timer);
  }, [query]);


  const handleMapUnavailable = useCallback(() => {
    setMapAvailable(false);
    // Открываем выбранное событие в деталях, когда карта больше недоступна.
    if (selectedId) {
      openEventDetails(selectedId);
      setDetailSnapshot(findOpenEvent(eventsRef.current, selectedId, selectedSnapshot));
    }
  }, [openEventDetails, selectedId, selectedSnapshot]);

  const loadMore = () => void loadEvents(page + 1, true);

  const showCityIdeas = () => {
    setShowDemands(true);
    setSavedOnly(false);
    window.scrollTo(0, 0);
  };

  const showEvents = () => {
    setShowDemands(false);
    setSavedOnly(false);
    showNearby();
    setView("map");
    setSelectedId(null);
    window.scrollTo(0, 0);
  };

  const showSavedEvents = () => {
    setShowDemands(false);
    setSelectedId(null);
    setSelectedSnapshot(null);
    setSavedOnly(true);
    showNearby();
    setCategory("Все события");
    setDay("");
    setQuery("");
    setSettledQuery("");
    setSort("earliest");
    setView("list");
    setApiError(user ? null : "Войдите, чтобы открыть сохранённые события.");
    window.scrollTo(0, 0);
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

      const updateSaved = (item: LocalEvent | null) => item?.id === event.id ? { ...item, isSaved: !event.isSaved } : item;
      setDetailSnapshot(updateSaved);
      setSelectedSnapshot(updateSaved);
      updateCatalogEvents((current) => current
        .map((item) => item.id === event.id ? { ...item, isSaved: !event.isSaved } : item)
        .filter((item) => !savedOnly || item.id !== event.id || !event.isSaved));
      // После удаления смещаются границы страниц сохранённой выдачи.
      if (savedOnly && event.isSaved) await loadEvents(1);
    } catch {
      setSaveError("Не удалось изменить сохранение. Попробуйте ещё раз.");
    } finally {
      setSavingEventId(null);
    }
  };

  const loadRecommendations = async () => {
    recommendationRequest.current?.abort();
    const controller = new AbortController();
    recommendationRequest.current = controller;
    setRecommendationLoginRequired(false);
    if (!apiBase) {
      setRecommendationState("error");
      setMode("recommended");
      return;
    }
    setRecommendationState("loading");
    setMode("recommended");
    try {
      const query = recommendationLocationQuery(locationRef.current);
      const response = await fetch(`${apiBase}/recommendations${query}`, {
        credentials: "include",
        headers: { Accept: "application/json" },
        cache: "no-store",
        signal: controller.signal,
      });
      if (response.status === 401) {
        if (!controller.signal.aborted) {
          setRecommendationLoginRequired(true);
          setRecommendationState("error");
        }
        return;
      }
      if (!response.ok) throw new Error("Не удалось получить рекомендации");
      const payload: unknown = await response.json();
      if (controller.signal.aborted) return;
      const items = Array.isArray(payload)
        ? payload
        : payload && typeof payload === "object" && Array.isArray((payload as { items?: unknown }).items)
          ? (payload as { items: unknown[] }).items
          : [];
      setRecommendations(parseRecommendations(items));
      setRecommendationState("idle");
    } catch {
      if (controller.signal.aborted) return;
      setRecommendations(null);
      setRecommendationState("error");
    }
  };

  const filteredEvents = useMemo(() => {
    const visible = filterEvents(events, { category: "Все события", query: "", day: "" }, new Date(0));
    if (mode === "recommended" && recommendations) {
      return filterEvents(recommendations.map(item => item.event), {
        category, day, query: settledQuery,
      }, new Date(0));
    }
    return visible.sort((a, b) => {
      const aCompleted = getEventStatus(a, currentTime)?.status === "completed";
      const bCompleted = getEventStatus(b, currentTime)?.status === "completed";
      if (aCompleted !== bCompleted) return aCompleted ? 1 : -1;
      return (sort === "latest" ? -1 : 1) * (new Date(a.startsAt).getTime() - new Date(b.startsAt).getTime());
    });
  }, [category, currentTime, day, events, mode, recommendations, settledQuery, sort]);

  const handleEventCardSelect = useCallback((eventId: string) => {
    if (savedOnly || view === "list" || !mapAvailable) openEventDetails(eventId);
    else selectEvent(eventId);
  }, [mapAvailable, openEventDetails, savedOnly, selectEvent, view]);

  const selectedEvent = findOpenEvent(mapEvents, selectedId, selectedSnapshot);
  const selectedEventId = selectedEvent?.id;
  const detailEvent = findOpenEvent(mapEvents, detailId, detailSnapshot);
  const summaryTargetId = detailEvent?.id ?? selectedEventId;
  const detailEventStatus = detailEvent ? getEventStatus(detailEvent, currentTime) : null;
  const detailParticipationAction = detailEvent ? getParticipationAction(
    detailEventStatus?.status ?? null,
    parseParticipationState(detailEvent.participationStatus),
    isEventManager(detailEvent, user),
    Boolean(user),
  ) : null;
  const selectedMapsUrl = selectedEvent ? getDirectionsUrl(selectedEvent, "google") : null;
  const detailSchedule = detailEvent ? formatEventSchedule(detailEvent.startsAt, detailEvent.endsAt) : null;
  const activeFilters = countActiveFilters({ day, category, recommended: mode === "recommended", sort });
  const emptyStateKey = `${day}|${category}|${mode}|${settledQuery}`;
  useEffect(() => {
    setDismissedEmptyStateKey(null);
  }, [emptyStateKey]);
  const resetFilters = () => {
    requestRef.current?.abort();
    setDay("");
    setSort("earliest");
    setCategory("Все события");
    showNearby();
    setQuery("");
    setSettledQuery("");
    setApiError(null);
    setSelectedId(null);
    setReloadToken((current) => current + 1);
  };
  const compactMapState = mapAvailable && view === "map" && !savedOnly && (loading || recommendationState === "loading"
    || Boolean(apiError) || filteredEvents.length === 0);

  useEffect(() => {
    if (!summaryTargetId || !apiBase) {
      setSelectedSummary(null);
      setSummaryLoading(false);
      return;
    }

    const controller = new AbortController();
    setSelectedSummary(null);
    setSummaryLoading(true);
    setRatingsFailed(false);
    void (async () => {
      try {
        const eventResponse = await fetch(`${apiBase}/events/${encodeURIComponent(summaryTargetId)}`, {
          credentials: "include",
          headers: { Accept: "application/json" },
          cache: "no-store",
          signal: controller.signal,
        });
        if (!eventResponse.ok) return;
        const response: unknown = await eventResponse.json();
        const publicEvent = parsePublicEvent(response);
        if (!publicEvent || publicEvent.id !== summaryTargetId) {
          const privateSummary = privateEventPreview(response, summaryTargetId);
          if (privateSummary && !controller.signal.aborted) setSelectedSummary({ ...privateSummary, eventId: summaryTargetId });
          return;
        }
        if (controller.signal.aborted) return;
        setSelectedSummary({ ...createEventPreviewSummary(publicEvent, null), eventId: publicEvent.id });

        let ratingValue: unknown = null;
        try {
          const response = await fetch(`${apiBase}/events/${encodeURIComponent(summaryTargetId)}/reviews?page=1&pageSize=1`, {
            headers: { Accept: "application/json" }, cache: "no-store", signal: controller.signal,
          });
          if (!response.ok) throw new Error("Не удалось загрузить оценки.");
          ratingValue = await response.json();
        } catch {
          if (!controller.signal.aborted) setRatingsFailed(true);
          return;
        }
        const summary = createEventPreviewSummary(publicEvent, ratingValue);
        if (controller.signal.aborted) return;

        setSelectedSummary({ ...summary, eventId: publicEvent.id });
      } catch {
        if (!controller.signal.aborted) setSelectedSummary(null);
      } finally {
        if (!controller.signal.aborted) setSummaryLoading(false);
      }
    })();

    return () => controller.abort();
  }, [summaryTargetId, summaryAttempt]);

  const requestParticipation = async (event: LocalEvent) => {
    if (hasActiveParticipation(event.participationStatus) || isEventManager(event, user)) return;
    const status = getEventStatus(event, Date.now())?.status;
    if (status === "full" || status === "completed") return;
    if (!user) {
      openAuth();
      return;
    }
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
      updateCatalogEvents((current) => current.map((item) => item.id === event.id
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
    updateCatalogEvents((current) => applyParticipationDecision(current, eventId, decision.decision));
  };

  const cancelEvent = async (event: LocalEvent) => {
    if (!apiBase || cancellingEvent) return;
    setCancelError(null);
    setCancellingEvent(true);
    try {
      const response = await fetchWithCsrf(apiBase, `${apiBase}/events/${encodeURIComponent(event.id)}`, {
        method: "DELETE",
        headers: { Accept: "application/json" },
      });
      if (!response.ok) throw new Error();
      updateCatalogEvents((current) => current.filter((item) => item.id !== event.id));
      setSelectedId(current => current === event.id ? null : current);
      setDetailId(current => current === event.id ? null : current);
      setDetailSnapshot(current => current?.id === event.id ? null : current);
      setSelectedSnapshot(current => current?.id === event.id ? null : current);
      setCancelConfirmId(current => current === event.id ? null : current);
      requestRef.current?.abort();
      setReloadToken(current => current + 1);
      setStatusMessage("Событие отменено.");
    } catch {
      setCancelError({ eventId: event.id, message: "Не удалось отменить событие. Попробуйте ещё раз." });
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
    <main data-document-page={showDemands ? "true" : undefined} className={`app-shell ${styles.mapApp} ${showDemands ? styles.documentPage : ""}`}>
      <aside className="rail" aria-label="Главная навигация">
        <a className="brand-lockup" href="#top" aria-label="Поруч — главная">
          <span className="brand-mark" aria-hidden="true"><Image src="/brand/mascots.png" alt="" width={1536} height={1024} priority /></span>
          <Image className="brand-lockup-image" src="/brand/poruch-lockup.png" alt="Поруч — события рядом" width={2172} height={724} priority />
        </a>
        <nav className="rail-nav" aria-label="Разделы">
          <button className={`rail-button${!savedOnly && !showDemands ? " rail-button--active" : ""}`} aria-current={!savedOnly && !showDemands ? "page" : undefined} aria-label="Исследовать" onClick={showEvents}><Icon name="compass" /><span data-mobile-label="Поиск">Исследовать</span></button>
          <button className={`rail-button${showDemands ? " rail-button--active" : ""}`} aria-current={showDemands ? "page" : undefined} aria-label="Идеи для города" onClick={showCityIdeas}><Users aria-hidden="true" /><span data-mobile-label="Идеи">Идеи для города</span></button>
          <button className={`rail-button${savedOnly ? " rail-button--active" : ""}`} aria-current={savedOnly ? "page" : undefined} aria-label="Сохранённое" onClick={showSavedEvents}><Icon name="bookmark" /><span data-mobile-label="Сохранено">Сохранённое</span></button>
          <button className="rail-button" onClick={() => setAssistantOpen(true)} aria-label="Помощник по событиям">
            <Bot aria-hidden="true" /><span data-mobile-label="Помощник">Помощник</span>
          </button>
          {user?.roles.some((role) => role.toLowerCase() === "admin" || role.toLowerCase() === "moderator") && (
            <button className="rail-button" onClick={() => setAdminOpen(true)}><Icon name="shield" /><span>Модерация</span></button>
          )}
        </nav>
        <div className="rail-spacer" />
        <div className="rail-city"><Icon name="pin" /><span><strong>Киев</strong><small>Украина</small></span></div>
        <button className="account-shortcut" onClick={() => user ? setProfileOpen(true) : openAuth()} aria-label={user ? `Открыть профиль ${user.displayName}` : "Войти в аккаунт"}>
          <span className="avatar-button">{user?.displayName.trim().charAt(0).toLocaleUpperCase("ru") || <CircleUserRound size={22} aria-hidden="true" />}</span>
          <span className="account-shortcut-mobile-label" aria-hidden="true">{user ? "Профиль" : "Войти"}</span>
          <span className="account-shortcut-copy"><strong>{user?.displayName ?? "Войти"}</strong><small>{user ? "Профиль и связи" : "Войти или создать аккаунт"}</small></span>
          <Icon name="chevron" />
        </button>
      </aside>

      <section className="workspace" id="top">
        <h1 className="sr-only">{showDemands ? "Идеи для города" : savedOnly ? "Сохранённое" : "События рядом"}</h1>
        {showDemands ? <EventDemandExplorer user={user} onRequestAuth={openAuth} /> : <section ref={explorerRef} className="explorer" aria-label="Поиск событий">
          <header className={bar.dock}>
            <DiscoverySearch value={query} onChange={setQuery} inputRef={searchInputRef} savedOnly={savedOnly} />
            {user && <div className={bar.notifications}><NotificationInbox key={user.id} /></div>}
            <button className={bar.filters} aria-label="Фильтры" popoverTarget="event-filters">
              <SlidersHorizontal size={18} /><span>Фильтры</span>
              {activeFilters > 0 && <strong>{activeFilters}</strong>}
            </button>
            {!savedOnly && mapAvailable && (
              <div className={bar.viewSwitch} role="group" aria-label="Вид событий">
                <button type="button" aria-label="Карта" aria-pressed={view === "map"} onClick={() => { setSelectedId(null); setView("map"); }}>
                  <Icon name="map" /><span>Карта</span>
                </button>
                <button type="button" aria-label="Список" aria-pressed={view === "list"} onClick={() => { setSelectedId(null); setView("list"); }}>
                  <Icon name="list" /><span>Список</span>
                </button>
              </div>
            )}
            <button className={bar.create} aria-label="Создать событие" onClick={() => openEventEditor()}>
              <Plus size={20} /><span>Создать событие</span>
            </button>
          </header>
          <div id="event-filters" className={bar.panel} popover="auto" role="group" aria-label="Фильтры событий">
            <div className={bar.title}>
              <div><strong>Фильтры</strong><small>Уточните выдачу событий</small></div>
              <button type="button" popoverTarget="event-filters" popoverTargetAction="hide" aria-label="Закрыть фильтры"><X size={20} /></button>
            </div>
            <div className={bar.filterFields}>
              <fieldset className={bar.dateFieldset}>
                <legend>Дата</legend>
                <div className={bar.dateChoices}>
                  {[{ label: "Любая", value: "" }, { label: "Сегодня", value: localDateOffset(0) }, { label: "Завтра", value: localDateOffset(1) }].map(choice =>
                    <button key={choice.label} type="button" aria-pressed={day === choice.value} onClick={() => setDay(choice.value)}>{choice.label}</button>)}
                </div>
                <label className={bar.filterGroup}><span>Выбрать дату</span>
                  <input type="date" value={day} onChange={event => setDay(event.target.value)} />
                </label>
              </fieldset>
              {!savedOnly && <>
                <fieldset className={bar.categoryFieldset}>
                  <legend>Категория</legend>
                  <div className={bar.categoryGrid}>
                    {categories.map(item => (
                      <button key={item} type="button" aria-pressed={category === item} onClick={() => setCategory(item)}>{item}</button>
                    ))}
                  </div>
                </fieldset>
                {mode !== "recommended" && <label className={bar.filterGroup}><span>Порядок событий</span>
                  <span className={bar.selectControl}>
                    <select value={sort} onChange={event => setSort(event.target.value === "latest" ? "latest" : "earliest")}>
                      <option value="earliest">Сначала ранние</option>
                      <option value="latest">Сначала поздние</option>
                    </select>
                    <ChevronDown size={18} aria-hidden="true" />
                  </span>
                </label>}
              </>}
            </div>
            <div className={bar.actions}>
              <button type="button" onClick={resetFilters} disabled={activeFilters === 0 && !query}>Сбросить фильтры</button>
              <button type="button" className={bar.create} popoverTarget="event-filters" popoverTargetAction="hide">Готово</button>
            </div>
          </div>
          <div className={bar.inbox}>
            {!savedOnly && <button type="button" className={bar.recommendationButton}
              aria-pressed={mode === "recommended"}
              onClick={() => mode === "recommended" ? showNearby() : void loadRecommendations()}>
              {mode === "recommended" ? "Все события" : "Подборка для меня"}
            </button>}
            {user && <EventInvitationInbox onAccepted={(eventId) => {
              updateCatalogEvents((current) => current.map((item) => item.id === eventId
                ? { ...item, attendees: item.attendees + 1, participationStatus: "Approved" }
                : item));
              void loadEvents(1, false);
            }} />}
          </div>
          {mode === "recommended" && recommendationState === "error" && <div className="inline-notice" role="status">
            <span>{recommendationLoginRequired ? "Войдите снова, чтобы открыть подборку." : "Не удалось загрузить подборку."}</span>
            <button onClick={() => recommendationLoginRequired ? openAuth() : void loadRecommendations()}>{recommendationLoginRequired ? "Войти" : "Повторить"}</button>
            <button onClick={showNearby}>К событиям рядом</button>
          </div>}
          {statusMessage && <p className="form-message" role="status">{statusMessage}</p>}
          <div className={`results-layout${savedOnly ? " results-layout--saved" : ""}${!mapAvailable ? " results-layout--list" : ""}${view === "list" ? " results-layout--list-mode" : ""}${compactMapState ? " results-layout--map-state" : ""}`}>
            {mapAvailable && !savedOnly && (
              <div className="map-frame">
                <EventMap events={mode === "recommended" ? filteredEvents : mapEvents} selectedId={selectedEvent?.id ?? null} onSelect={selectEvent} onUnavailable={handleMapUnavailable} onLocation={handleLocation} />
                {selectedEvent && view === "map" && (
                  <SelectedEventPreview
                    key={selectedEvent.id}
                    event={selectedEvent}
                    summary={selectedSummary?.eventId === selectedEvent.id ? selectedSummary : null}
                    mapsUrl={selectedMapsUrl}
                    onProfileOpen={openPublicProfile}
                    onDetails={openEventDetails}
                    onDismiss={closeSelectedPreview}
                  />
                )}
              </div>
            )}

            <section className="event-results" aria-label="Список мероприятий">
              <div className="results-heading"><div><h2>{savedOnly ? "Сохранённые события" : mode === "recommended" ? "Подобрали для вас" : "События рядом"}</h2><p>{mode === "recommended" ? `В подборке: ${filteredEvents.length}` : `Показано ${filteredEvents.length} из ${totalEvents}${savedOnly ? " сохранённых" : " событий"}`}</p></div>{mode === "recommended" ? <span className="sort-label">По рекомендациям</span> : (
                <span className="sort-control"><select className="sort-select" aria-label="Сортировка событий" value={sort} onChange={event => setSort(event.target.value === "latest" ? "latest" : "earliest")}>
                  <option value="earliest">Сначала ранние</option>
                  <option value="latest">Сначала поздние</option>
                </select><ChevronDown size={16} aria-hidden="true" /></span>
              )}</div>
              {refreshError && <div className="inline-notice" role="status">
                <span>{failedPage ? "Не удалось загрузить следующую страницу." : "Не удалось обновить события. Показаны предыдущие результаты."}</span>
                <button type="button" onClick={() => void loadEvents(failedPage ?? 1, failedPage !== null)}>Повторить</button>
              </div>}

              {loading || recommendationState === "loading" ? <DiscoveryLoading layout={view === "list" || savedOnly ? "list" : "map"} recommending={recommendationState === "loading"} /> : apiError ? (
                <DiscoveryState
                  title={apiError.startsWith("Войдите") ? "Войдите в аккаунт" : "Не удалось загрузить события"}
                  message={apiError === "Не удалось загрузить события." ? "Проверьте подключение и повторите попытку." : apiError}
                  actionLabel={apiError.startsWith("Войдите") ? "Войти" : "Повторить"}
                  onAction={() => apiError.startsWith("Войдите") ? openAuth() : void loadEvents()}
                  role="alert"
                  illustration={apiError.startsWith("Войдите")
                    ? undefined
                    : { src: "/brand/mascots/cutouts/atlas-03/orange-magnifier.png", width: 218, height: 189 }}
                />
              ) : mode === "recommended" && recommendationState === "error" ? null : mode === "recommended" && filteredEvents.length === 0 ? (
                <DiscoveryState
                  title="Пока нет подходящих рекомендаций"
                  message="Посмотрите события рядом или обновите интересы в профиле."
                  actionLabel="К событиям рядом"
                  onAction={showNearby}
                />
              ) : filteredEvents.length === 0 ? (
                dismissedEmptyStateKey !== emptyStateKey ? <DiscoveryState
                  title={savedOnly && !settledQuery && !day && category === "Все события" ? "Сохранённых событий пока нет" : settledQuery ? "По запросу ничего не найдено" : "Не нашли событий по этим условиям"}
                  message={savedOnly && !settledQuery && !day && category === "Все события" ? "Сохраняйте события, которые хотите посмотреть позже." : "Измените запрос или сбросьте фильтры."}
                  actionLabel={savedOnly && !settledQuery && !day && category === "Все события" ? "Открыть события" : "Сбросить фильтры"}
                  onAction={savedOnly && !settledQuery && !day && category === "Все события" ? showEvents : resetFilters}
                  onDismiss={!savedOnly ? () => {
                    setDismissedEmptyStateKey(emptyStateKey);
                    searchInputRef.current?.focus({ preventScroll: true });
                  } : undefined}
                  illustration={savedOnly
                    ? { src: "/brand/mascots/cutouts/atlas-04/friends-greeting.png", width: 323, height: 250 }
                    : { src: "/brand/mascots/cutouts/atlas-03/friends-chat.png", width: 290, height: 214, motionKey: `${day}|${category}|${mode}|${settledQuery}` }}
                /> : null
              ) : (
                <div className="event-list">
                  {filteredEvents.map((event) => {
                    const recommendation = mode === "recommended" ? recommendations?.find(item => item.event.id === event.id) : undefined;
                    const card = <EventCard event={event} now={currentTime} selected={selectedId === event.id} onSelectEvent={handleEventCardSelect} />;
                    if (!recommendation) return <EventCard key={event.id} event={event} now={currentTime} selected={selectedId === event.id} onSelectEvent={handleEventCardSelect} />;
                    return <div key={event.id} className={styles.recommendationCard}>
                      {card}
                      <RecommendationFeedbackControl item={recommendation} apiBase={apiBase}
                        onUnauthorized={openAuth}
                        onChange={feedback => setRecommendations(current => current?.map(item => item.event.id === event.id ? { ...item, feedback } : item) ?? null)} />
                    </div>;
                  })}
                </div>
              )}
              {!loading && !apiError && mode !== "recommended" && filteredEvents.length < totalEvents && <button className="load-more" type="button" onClick={loadMore} disabled={loadingMore}>{loadingMore ? "Загружаем…" : "Показать ещё"}</button>}
              {!mapAvailable && !savedOnly && <div className="map-fallback" role="status"><Icon name="map" /><span>Не удалось открыть карту. События доступны списком.</span>
                <button type="button" onClick={() => { setView("map"); setMapAvailable(true); }}>Повторить</button>
              </div>}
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
            <div className={styles.detailToolbar}>
              <button className="close-button" onClick={closeDetails} aria-label="Закрыть">×</button>
            </div>
            <header className={styles.detailHero}>
              {detailEvent.coverUrl && <div className={styles.detailCover}>
                <Image src={coverRevision[detailEvent.id] ? `${detailEvent.coverUrl}?v=${coverRevision[detailEvent.id]}` : detailEvent.coverUrl} alt="Обложка события" width={800} height={450} unoptimized />
              </div>}
              <div className={styles.detailHeroCopy}>
                <h2 id="detail-title">{detailEvent.title}</h2>
                <div className={styles.detailBadges}>
                  <span className={`event-category event-category--${slug(detailEvent.category)}`}>
                    {categoryIcon(detailEvent.category)}{detailEvent.category}
                  </span>
                  {detailEventStatus && <span className={styles.statusBadge} data-status={detailEventStatus.status}>{detailEventStatus.label}</span>}
                </div>
              </div>
              {!detailEvent.coverUrl && (
                <div className={styles.detailMascot} aria-hidden="true">
                  <AnimatedIllustration src={detailMascot(detailEvent.category)} alt="" width={150} height={120} />
                </div>
              )}
            </header>
            <p className="detail-description">{detailEvent.description || "Организатор пока не добавил описание."}</p>
            <div className="detail-meta">
              <span><Icon name="calendar" /><span className={styles.schedule}>
                <time dateTime={detailEvent.startsAt}>{detailSchedule?.start}</time>
                {detailSchedule?.end && detailEvent.endsAt && <>
                  <span aria-hidden="true">—</span>
                  <time dateTime={detailEvent.endsAt}>{detailSchedule.end}</time>
                </>}
              </span></span>
              <span><Icon name="pin" />{detailEvent.venue}</span>
              <span><Icon name="people" />{detailEvent.attendees} участников</span>
            </div>
            {selectedSummary?.eventId === detailEvent.id && selectedSummary.organizerId && (
              <button
                type="button"
                className={styles.detailOrganizer}
                onClick={() => {
                  const organizerId = selectedSummary.organizerId;
                  closeDetails();
                  openPublicProfile(organizerId);
                }}
                aria-label={`Открыть профиль организатора ${selectedSummary.organizerName}`}
              >
                <span className={styles.organizerInitial} aria-hidden="true">{selectedSummary.organizerName.trim().charAt(0).toLocaleUpperCase("ru-RU")}</span>
                <span><small>Организатор</small><strong>{selectedSummary.organizerName}</strong></span>
                <span className={styles.organizerArrow} aria-hidden="true">→</span>
              </button>
            )}
            <section className="detail-ratings" aria-label="Оценки события и организатора" aria-busy={summaryLoading}>
              {ratingsFailed ? <div>
                <p role="status">Не удалось загрузить оценки.</p>
                <button type="button" className="quiet" onClick={() => setSummaryAttempt(attempt => attempt + 1)}>Повторить</button>
              </div> : selectedSummary?.eventId === detailEvent.id ? <>
                <div><span>Событие</span>{summaryLoading ? <small role="status">Загружаем…</small> : <RatingValue average={selectedSummary.eventRatingAverage} count={selectedSummary.eventRatingCount} label="Событие" />}</div>
                <div><span>Организатор</span><RatingValue average={selectedSummary.organizerRatingAverage} count={selectedSummary.organizerRatingCount} label="Организатор" /></div>
              </> : <div>
                <p role="status">{summaryLoading ? "Загружаем оценки…" : "Не удалось загрузить оценки."}</p>
                {!summaryLoading && apiBase && <button type="button" className="quiet" onClick={() => setSummaryAttempt(attempt => attempt + 1)}>Повторить</button>}
              </div>}
            </section>
            <section className={styles.mapSection} aria-label="Маршрут к месту события">
              <h3 className={styles.mapHeading}>Маршрут к месту</h3>
              <MapDirections event={detailEvent} />
            </section>
            <section className={styles.detailActions} aria-label="Действия с событием">
              <div className={styles.primaryActions}>
              {!isEventManager(detailEvent, user) && (detailParticipationAction === "request" || detailParticipationAction === "retry" || detailParticipationAction === "login") && <button
                    className="button button--dark detail-action"
                    disabled={participationBusy}
                    onClick={() => void requestParticipation(detailEvent)}
                  >
                    {participationBusy ? "Отправляем…" : detailParticipationAction === "retry" ? "Подать заявку повторно" : "Запросить участие"}
                    {!participationBusy && <span aria-hidden="true"> ↗</span>}
                  </button>}
              <button className="button button--quiet detail-action" aria-pressed={detailEvent.isSaved} disabled={savingEventId === detailEvent.id} onClick={() => void toggleSavedEvent(detailEvent)}>
                <Icon name="bookmark" />{savingEventId === detailEvent.id ? "Сохраняем…" : detailEvent.isSaved ? "Убрать из сохранённого" : "Сохранить событие"}
              </button>
              </div>
              {saveError && <p className="form-message" role="status">{saveError}</p>}
              {!isEventManager(detailEvent, user) && (
                <>
                  {participationStatusLabel(detailEvent.participationStatus) && (
                    <p className="form-message" role="status">{participationStatusLabel(detailEvent.participationStatus)}</p>
                  )}
                  {detailParticipationAction === "full" && <p className="form-message" role="status">Свободных мест нет.</p>}
                  {detailParticipationAction === "closed" && <p className="form-message" role="status">Событие завершено.</p>}
                </>
              )}
              <button className={styles.reportAction} onClick={() => { if (!user) { setStatusMessage("Войдите, чтобы пожаловаться на событие."); openAuth(); return; } setReportEventId(detailEvent.id); }}>Пожаловаться</button>
              {participationMessage && <p className="form-message" role="status">{participationMessage}{participationMessage.includes("Войдите") && <button onClick={openAuth}>Войти</button>}</p>}
            </section>
            {isEventManager(detailEvent, user) && (
              <section className={styles.managementActions} aria-label="Управление событием">
                <h3>Управление событием</h3>
                <div className={styles.managementButtons}>
                {detailEventStatus?.status !== "completed" && <button className="button button--quiet detail-action" onClick={() => openEventEditor(detailEvent)}>Изменить событие</button>}
                {cancelConfirmId !== detailEvent.id && (
                  <button className={styles.cancelAction} type="button" onClick={() => setCancelConfirmId(detailEvent.id)}>Отменить событие</button>
                )}
                </div>
                {cancelConfirmId === detailEvent.id ? (
                  <CancelEventConfirmation
                    busy={cancellingEvent}
                    error={cancelError?.eventId === detailEvent.id ? cancelError.message : null}
                    onConfirm={() => void cancelEvent(detailEvent)}
                    onDismiss={() => { setCancelConfirmId(null); setCancelError(null); }}
                  />
                ) : null}
              </section>
            )}
            {isEventManager(detailEvent, user) && (
              <EventInvitations eventId={detailEvent.id} canInvite />
            )}
            {isEventManager(detailEvent, user) && (
              <ParticipationManagement
                eventId={detailEvent.id}
                attendees={detailEvent.attendees}
                onApproved={() => updateCatalogEvents((current) => current.map((item) => item.id === detailEvent.id
                  ? { ...item, attendees: item.attendees + 1 }
                  : item))}
              />
            )}
            <EventGallery eventId={detailEvent.id} />
            <EventChat eventId={detailEvent.id} userId={user?.id ?? ""} onSignIn={openAuth} />
          </section>
        )}
      </dialog>

      {authOpen && <Auth initialError={authError} close={closeAuth} onUser={(nextUser) => { updateUser(nextUser); setSaveError(null); closeAuth(); setStatusMessage("Вы вошли в аккаунт."); }} />}
      {reportEventId && <ReportDialog eventId={reportEventId} close={() => setReportEventId(null)} onSubmitted={() => { setReportEventId(null); setStatusMessage("Жалоба отправлена модераторам."); }} />}
      {assistantOpen && <EventAssistant close={() => setAssistantOpen(false)} apiBase={apiBase}
        signedIn={Boolean(user)} signIn={() => { setAssistantOpen(false); openAuth(); }} />}
      {user&&profileOpen&&<Profile user={user} close={()=>setProfileOpen(false)} onUser={updateUser} onOpenPublicProfile={(userId)=>{setProfileOpen(false);setPublicProfileId(userId)}} reviewRefreshKey={reviewRefreshKey}/>}
      {publicProfileId&&<PublicProfileDialog userId={publicProfileId} close={()=>setPublicProfileId(null)}/>}
      {user && editorOpen && <EventEditor
        event={editingEvent}
        onCoverChange={(eventId, coverUrl) => {
          setCoverRevision(current => ({ ...current, [eventId]: (current[eventId] ?? 0) + 1 }));
          updateCatalogEvents(current => current.map(item => item.id === eventId ? { ...item, coverUrl } : item));
        }}
        close={() => { setEditorOpen(false); setEditingEvent(undefined); }}
        save={event => {
          requestRef.current?.abort();
          if (editingEvent) {
            updateCatalogEvents(current => current.map(item => item.id === event.id ? event : item));
          }
          // Каталог заново применит фильтры и серверный порядок после публикации.
          setReloadToken(current => current + 1);
          setEditorOpen(false);
          setEditingEvent(undefined);
          setStatusMessage(editingEvent ? "Событие обновлено." : "Событие опубликовано.");
        }}
      />}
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

export const EventCard = memo(function EventCard({ event, now, selected, onSelectEvent }: { event: LocalEvent; now: number; selected: boolean; onSelectEvent: (eventId: string) => void }) {
  const date = formatEventDate(event.startsAt);
  const status = getEventStatus(event, now);
  return (
    <button className={`event-card${selected ? " event-card--selected" : ""}`} data-event-id={event.id} onClick={() => onSelectEvent(event.id)} aria-pressed={selected}>
      <span className="event-card-content">
        <span className="event-card-heading">
          <span className={`event-category event-category--${slug(event.category)}`}>{categoryIcon(event.category)}{event.category}</span>
          {status && <span className={styles.statusBadge} data-status={status.status} title={status.label} aria-label={status.label}>{status.status === "registration-open" ? "Есть места" : status.status === "full" ? "Мест нет" : status.status === "in-progress" ? "Идёт" : status.status === "completed" ? "Завершено" : status.label}</span>}
        </span>
        <strong className="event-title">{event.title}</strong>
        <span className="event-subtitle"><Icon name="pin" /><span>{event.venue}</span></span>
        <span className="event-card-bottom"><span><Icon name="calendar" />{date.day}, {date.time}</span><span aria-label={`Участников: ${event.attendees}`}><Icon name="people" />{event.attendees}</span></span>
      </span>
    </button>
  );
});

function RatingValue({ average, count, label }: { average: number | null; count: number; label: string }) {
  if (average === null || count === 0) return <span className="rating-empty">Пока нет оценок</span>;

  const formatted = average.toLocaleString("ru-RU", { minimumFractionDigits: 1, maximumFractionDigits: 1 });
  return <span className="rating-value" aria-label={`${label}: ${formatted} из 5, ${count} оценок`}><span aria-hidden="true">★</span> {formatted} <small>({count})</small></span>;
}

function useNativeDialog(isOpen: boolean, openerRef: React.RefObject<HTMLElement | null>, fallbackRef: React.RefObject<HTMLElement | null>) {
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
      const returnTarget = opener?.isConnected && opener.getClientRects().length > 0 ? opener : fallbackRef.current;
      returnTarget?.focus({ preventScroll: true });
      openerRef.current = null;
    }
  }, [isOpen, openerRef, fallbackRef]);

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

function detailMascot(category: EventCategory): string {
  const mascots: Record<EventCategory, string> = {
    "Встречи": "/brand/mascots/cutouts/atlas-04/friends-hug.png",
    "Общение": "/brand/mascots/cutouts/atlas-04/friends-greeting.png",
    "Музыка": "/brand/mascots/cutouts/atlas-04/friends-music.png",
    "Спорт": "/brand/mascots/cutouts/atlas-04/friends-running.png",
    "IT": "/brand/mascots/cutouts/atlas-04/friends-laptop.png",
    "Еда": "/brand/mascots/cutouts/atlas-04/friends-drinks.png",
    "Искусство": "/brand/mascots/cutouts/atlas-03/lime-palette.png",
    "Вечеринки": "/brand/mascots/cutouts/atlas-04/friends-party.png",
    "Фестивали": "/brand/mascots/cutouts/atlas-03/friends-cheer.png",
    "Другое": "/brand/mascots/cutouts/atlas-04/friends-greeting.png",
  };
  return mascots[category];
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
    Общение: Users,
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
