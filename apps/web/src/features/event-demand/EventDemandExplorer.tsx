"use client";

import { useCallback, useEffect, useRef, useState, type FormEvent } from "react";
import Image from "next/image";
import { AnimatedIllustration } from "../AnimatedIllustration";
import { errorText, RequestError, request, type User } from "@/lib/http";
import styles from "./EventDemandExplorer.module.css";
import {
  buildDemandQuery,
  demandCategories,
  mergeDemandPages,
  parseDemandPage,
  toggleDemandVote,
  validateDemandDraft,
  type DemandCategory,
  type EventDemand,
} from "./eventDemand";

const endpoint = "/event-demands";

type EventDemandExplorerProps = {
  user: User | null;
  onRequestAuth: () => void;
};

export function EventDemandExplorer({ user, onRequestAuth }: EventDemandExplorerProps) {
  const [demands, setDemands] = useState<EventDemand[]>([]);
  const [cityFilter, setCityFilter] = useState("");
  const [settledCity, setSettledCity] = useState("");
  const [categoryFilter, setCategoryFilter] = useState<DemandCategory | "all">("all");
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(20);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [error, setError] = useState("");
  const [loadMoreError, setLoadMoreError] = useState("");
  const [actionMessage, setActionMessage] = useState("");
  const [cityDraft, setCityDraft] = useState("");
  const [titleDraft, setTitleDraft] = useState("");
  const [categoryDraft, setCategoryDraft] = useState<DemandCategory>("gathering");
  const [formError, setFormError] = useState("");
  const [fieldErrors, setFieldErrors] = useState<Partial<Record<"title" | "city", string>>>({});
  const titleRef = useRef<HTMLInputElement>(null);
  const cityRef = useRef<HTMLInputElement>(null);
  const [submitting, setSubmitting] = useState(false);
  const submittingRef = useRef(false);
  const [votingId, setVotingId] = useState<string | null>(null);
  const votingRef = useRef(false);
  const voteRequest = useRef<AbortController | null>(null);
  const [voteError, setVoteError] = useState("");
  const [refreshKey, setRefreshKey] = useState(0);
  const pageControllers = useRef(new Set<AbortController>());

  const loadPage = useCallback(async (requestedPage: number, append: boolean, controller: AbortController) => {
    const { signal } = controller;
    if (append) {
      setLoadingMore(true);
      setLoadMoreError("");
    }
    else {
      setLoading(true);
      setLoadingMore(false);
      setLoadMoreError("");
      setError("");
    }
    try {
      const query = buildDemandQuery(settledCity, categoryFilter, requestedPage);
      const result = parseDemandPage(await request<unknown>(`${endpoint}?${query}`, "GET", undefined, signal));
      if (signal.aborted) return;
      setDemands((current) => append ? mergeDemandPages(current, result.items) : result.items);
      setPage(result.page);
      setPageSize(result.pageSize);
      setTotal(result.total);
    } catch (cause) {
      if (signal.aborted) return;
      if (append) setLoadMoreError(errorText(cause));
      else {
        setDemands([]);
        setError(errorText(cause));
      }
    } finally {
      if (!signal.aborted) {
        setLoading(false);
        setLoadingMore(false);
      }
      pageControllers.current.delete(controller);
    }
  }, [categoryFilter, settledCity]);

  useEffect(() => {
    const controller = new AbortController();
    voteRequest.current?.abort();
    voteRequest.current = null;
    votingRef.current = false;
    setVotingId(null);
    setVoteError("");
    for (const activeController of pageControllers.current) activeController.abort();
    pageControllers.current.clear();
    pageControllers.current.add(controller);
    void loadPage(1, false, controller);
    return () => {
      voteRequest.current?.abort();
      voteRequest.current = null;
      for (const activeController of pageControllers.current) activeController.abort();
      pageControllers.current.clear();
    };
  }, [loadPage, refreshKey, user?.id]);

  useEffect(() => {
    const timer = window.setTimeout(() => setSettledCity(cityFilter.trim()), 300);
    return () => window.clearTimeout(timer);
  }, [cityFilter]);

  async function createDemand(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (submittingRef.current) return;
    if (!user) {
      setFormError("Войдите, чтобы предложить идею.");
      onRequestAuth();
      return;
    }
    const validation = validateDemandDraft({ title: titleDraft, city: cityDraft });
    setFieldErrors(validation);
    if (validation.title || validation.city) {
      (validation.title ? titleRef : cityRef).current?.focus();
      return;
    }

    submittingRef.current = true;
    setSubmitting(true);
    setFormError("");
    setActionMessage("");
    try {
      await request(endpoint, "POST", {
        title: titleDraft.trim(),
        category: categoryDraft,
        city: cityDraft.trim(),
      });
      setCityFilter(cityDraft.trim());
      setSettledCity(cityDraft.trim());
      setCategoryFilter(categoryDraft);
      setTitleDraft("");
      setPage(1);
      setActionMessage("Идея добавлена.");
      setRefreshKey((value) => value + 1);
    } catch (cause) {
      if (cause instanceof RequestError && cause.status === 401) {
        onRequestAuth();
      }
      setFormError(errorText(cause));
    } finally {
      submittingRef.current = false;
      setSubmitting(false);
    }
  }

  async function toggleVote(demand: EventDemand) {
    if (!user) {
      setVoteError("Войдите, чтобы поддержать идею.");
      onRequestAuth();
      return;
    }
    if (votingRef.current) return;
    votingRef.current = true;
    const controller = new AbortController();
    voteRequest.current = controller;

    const previous = demand;
    const next = toggleDemandVote(previous);
    setVotingId(demand.id);
    setVoteError("");
    setDemands((current) => current.map((item) => item.id === demand.id ? next : item));
    try {
      await request<void>(`${endpoint}/${encodeURIComponent(demand.id)}/vote`, next.hasVoted ? "PUT" : "DELETE", undefined, controller.signal);
    } catch (cause) {
      if (controller.signal.aborted) return;
      setDemands((current) => current.map((item) => item.id === previous.id ? previous : item));
      if (cause instanceof RequestError && cause.status === 401) {
        onRequestAuth();
      }
      setVoteError(errorText(cause));
    } finally {
      if (voteRequest.current === controller) {
        voteRequest.current = null;
        votingRef.current = false;
        setVotingId(null);
      }
    }
  }

  function loadMore() {
    if (loadingMore || loading || pageControllers.current.size > 0) return;
    const controller = new AbortController();
    pageControllers.current.add(controller);
    void loadPage(page + 1, true, controller);
  }

  return (
    <section className={styles.explorer} aria-labelledby="event-demand-title">
      <header className={styles.hero}>
        <div className={styles.heroCopy}>
          <p className={styles.eyebrow}><span aria-hidden="true" /> Идеи для города</p>
          <h1 id="event-demand-title">Чего не хватает рядом?</h1>
          <p className={styles.intro}>Предложите встречу или поддержите ту, на которую сами бы пришли.</p>
          <a className={styles.createLink} href="#demand-create-title">Предложить идею</a>
          {!user && <p className={styles.authNotice}>Чтобы предложить идею или проголосовать, <button type="button" onClick={onRequestAuth}>войдите в аккаунт</button>.</p>}
        </div>
        <div className={styles.heroArt} aria-hidden="true">
          <Image src="/brand/mascots/cutouts/atlas-04/friends-hug.png" alt="" width={247} height={196} priority />
        </div>
      </header>

      <div className={styles.layout} aria-busy={loading}>
        <div className={styles.results}>
          <div className={styles.filters}>
            <label className={styles.cityFilter} htmlFor="demand-city-filter">
              <span>Город</span>
              <input id="demand-city-filter" value={cityFilter} maxLength={80} placeholder="Например, Кременчуг" onChange={(event) => setCityFilter(event.target.value)} />
            </label>
            <label className={styles.categoryFilter} htmlFor="demand-category-filter">
              <span>Категория</span>
              <select id="demand-category-filter" value={categoryFilter} onChange={(event) => setCategoryFilter(event.target.value as DemandCategory | "all")}>
                <option value="all">Все категории</option>
                {Object.entries(demandCategories).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
              </select>
            </label>
          </div>

          <div className={styles.listHeading}>
            <h2>{cityFilter.trim() || "Все города"}</h2>
            {!loading && !error && <span>{total} {pluralize(total, "идея", "идеи", "идей")}</span>}
          </div>

          {voteError && <p className={styles.error} role="alert">{voteError}</p>}

          {loading ? (
            <div className={`${styles.state} ${styles.loadingState}`} role="status">Загружаем идеи…</div>
          ) : error ? (
            <div className={`${styles.state} ${styles.errorState}`}>
              <p role="alert">{error}</p>
              <button type="button" className={styles.secondaryButton} onClick={() => setRefreshKey((value) => value + 1)}>Повторить</button>
            </div>
          ) : demands.length === 0 ? (
            <div className={`${styles.state} ${styles.emptyState}`} role="status">
              <AnimatedIllustration src="/brand/mascots/cutouts/atlas-04/friends-city.png" alt="" width={150} height={120} gesture />
              <div>
                <h3>Пока таких идей нет</h3>
                <p>Предложите идею или измените фильтры.</p>
              </div>
            </div>
          ) : (
            <>
              <ul className={styles.demandList}>
                {demands.map((demand) => (
                  <li className={styles.demandCard} key={demand.id}>
                    <div className={styles.demandCopy}>
                      <span className={styles.category}>{demandCategories[demand.category]}</span>
                      <h3>{demand.title}</h3>
                      <p>{demand.city}</p>
                    </div>
                    <div className={styles.voteArea}>
                      <span className={styles.voteCount}>{demand.voteCount} {pluralize(demand.voteCount, "человек", "человека", "человек")}</span>
                      <button
                        type="button"
                        className={demand.hasVoted ? styles.votedButton : styles.voteButton}
                        aria-pressed={demand.hasVoted}
                        disabled={votingId !== null}
                        onClick={() => void toggleVote(demand)}
                      >
                        {votingId === demand.id ? "Сохраняем…" : !user ? "Войти, чтобы голосовать" : demand.hasVoted ? "Убрать голос" : "Я бы пришёл"}
                      </button>
                    </div>
                  </li>
                ))}
              </ul>
              {loadMoreError && <div className={styles.loadMoreError} role="alert">
                <span>{loadMoreError}</span>
                <button type="button" onClick={loadMore}>Повторить</button>
              </div>}
              {page * pageSize < total && (
                <button type="button" className={styles.moreButton} disabled={loadingMore} onClick={loadMore}>
                  {loadingMore ? "Загружаем…" : "Показать ещё"}
                </button>
              )}
            </>
          )}
        </div>

        <aside className={styles.createPanel} aria-labelledby="demand-create-title">
          <h2 id="demand-create-title" tabIndex={-1}>Предложить идею</h2>
          <p>Коротко напишите, что хотелось бы устроить и в каком городе.</p>
          <form className={styles.form} onSubmit={createDemand} noValidate aria-busy={submitting}>
            <div className={styles.field}>
              <label htmlFor="demand-title">Что устроить?
                <input ref={titleRef} id="demand-title" value={titleDraft} disabled={submitting} onChange={(event) => {
                  setTitleDraft(event.target.value);
                  setFieldErrors(current => ({ ...current, title: undefined }));
                }} maxLength={120} minLength={3} placeholder="Например, вечер настольных игр" required
                  aria-invalid={Boolean(fieldErrors.title)} aria-describedby={fieldErrors.title ? "demand-title-error" : undefined} />
              </label>
              {fieldErrors.title && <p id="demand-title-error" className={styles.error}>{fieldErrors.title}</p>}
            </div>
            <label htmlFor="demand-category">Категория
              <select id="demand-category" value={categoryDraft} disabled={submitting} onChange={(event) => setCategoryDraft(event.target.value as DemandCategory)}>
                {Object.entries(demandCategories).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
              </select>
            </label>
            <div className={styles.field}>
              <label htmlFor="demand-city">Город
                <input ref={cityRef} id="demand-city" value={cityDraft} disabled={submitting} onChange={(event) => {
                  setCityDraft(event.target.value);
                  setFieldErrors(current => ({ ...current, city: undefined }));
                }} maxLength={80} minLength={2} placeholder="Например, Кременчуг" required
                  aria-invalid={Boolean(fieldErrors.city)} aria-describedby={fieldErrors.city ? "demand-city-error" : undefined} />
              </label>
              {fieldErrors.city && <p id="demand-city-error" className={styles.error}>{fieldErrors.city}</p>}
            </div>
            {formError && <p className={styles.error} role="alert">{formError}</p>}
            {actionMessage && <p className={styles.success} role="status">{actionMessage}</p>}
            <button className={styles.primaryButton} type="submit" disabled={submitting}>
              {submitting ? "Добавляем…" : "Добавить идею"}
            </button>
          </form>
        </aside>
      </div>

    </section>
  );
}

function pluralize(value: number, one: string, few: string, many: string): string {
  const remainder = value % 100;
  if (remainder >= 11 && remainder <= 14) return many;
  switch (value % 10) {
    case 1: return one;
    case 2:
    case 3:
    case 4: return few;
    default: return many;
  }
}
