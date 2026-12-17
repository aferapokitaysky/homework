import { useCallback, useEffect, useRef, useState } from "react";
import { errorText, request } from "@/lib/http";
import { AnimatedIllustration } from "../AnimatedIllustration";
import {
  appendSocialPage,
  friendRequestsPath,
  mergeSocialPageResults,
  parseSocialPage,
  relationshipActions,
  relationshipListsComplete,
  relationshipState,
  relationshipStatus,
  socialEmptyState,
  socialListPath,
  type SocialPages,
  type SocialPage,
  type SocialSection,
  type SocialUser,
} from "./social";
import styles from "./SocialRelationships.module.css";

type Section = SocialSection;
type Pages = SocialPages;
const emptyPage: SocialPage = { items: [], page: 1, pageSize: 50, total: 0 };
const emptyPages: Pages = {
  followers: emptyPage,
  following: emptyPage,
  friends: emptyPage,
  incoming: emptyPage,
  outgoing: emptyPage,
};
const sections: { id: Section; label: string }[] = [
  { id: "followers", label: "Подписчики" },
  { id: "following", label: "Подписки" },
  { id: "friends", label: "Друзья" },
  { id: "incoming", label: "Входящие заявки" },
  { id: "outgoing", label: "Исходящие заявки" },
];
const emptyIllustrations: Record<Section, string> = {
  followers: "friends-greeting",
  following: "friends-map",
  friends: "friends-hug",
  incoming: "friends-chat",
  outgoing: "friends-travel",
};

async function loadSection(userId: string, section: Section, page: number, signal?: AbortSignal) {
  const path = section === "incoming" || section === "outgoing"
    ? friendRequestsPath(section, page)
    : socialListPath(userId, section, page);
  return parseSocialPage(await request<unknown>(path, "GET", undefined, signal));
}

function formattedDate(value: string, section: Section) {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return null;
  const day = new Intl.DateTimeFormat("ru-RU", { day: "numeric", month: "short" }).format(date);
  if (section === "incoming") return `Получена ${day}`;
  if (section === "outgoing") return `Отправлена ${day}`;
  if (section === "friends") return `Друзья с ${day}`;
  return `Подписка с ${day}`;
}

export function SocialRelationships({ userId, onOpenProfile }: { userId: string; onOpenProfile: (userId: string) => void }) {
  const [pages, setPages] = useState<Pages>(emptyPages);
  const [active, setActive] = useState<Section>("followers");
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [failedSections, setFailedSections] = useState<Section[]>([]);
  const requestVersion = useRef(0);
  const operation = useRef<AbortController | null>(null);

  const refresh = useCallback(async (signal?: AbortSignal) => {
    const version = ++requestVersion.current;
    const results = await Promise.allSettled(sections.map(({ id }) => loadSection(userId, id, 1, signal)));
    if (signal?.aborted || version !== requestVersion.current) return;

    const sectionResults = results.map((result, index) => [sections[index].id, result] as const);
    const settled = mergeSocialPageResults(emptyPages, sectionResults);
    setPages(settled.pages);
    setFailedSections(settled.failed);
    setError(settled.failed.length ? "Не удалось загрузить некоторые списки связей." : "");
  }, [userId]);

  useEffect(() => {
    const controller = new AbortController();
    requestVersion.current++;
    setPages(emptyPages);
    setBusy(false);
    setFailedSections([]);
    setLoading(true);
    setError("");
    void refresh(controller.signal)
      .catch((cause: unknown) => { if (!controller.signal.aborted) setError(errorText(cause)); })
      .finally(() => { if (!controller.signal.aborted) setLoading(false); });
    return () => {
      controller.abort();
      operation.current?.abort();
      operation.current = null;
      requestVersion.current++;
    };
  }, [refresh]);

  async function perform(action?: (signal: AbortSignal) => Promise<unknown>) {
    if (operation.current) return;
    const controller = new AbortController();
    operation.current = controller;
    setBusy(true);
    setError("");
    try {
      await action?.(controller.signal);
      if (!controller.signal.aborted) await refresh(controller.signal);
    } catch (cause) {
      if (!controller.signal.aborted) setError(errorText(cause));
    } finally {
      if (!controller.signal.aborted) {
        operation.current = null;
        setBusy(false);
      }
    }
  }

  async function loadMore() {
    const section = active;
    const sectionPage = pages[section];
    if (operation.current || loading || sectionPage.items.length >= sectionPage.total) return;
    const controller = new AbortController();
    operation.current = controller;
    setBusy(true);
    setError("");
    const version = requestVersion.current;
    try {
      const next = await loadSection(userId, section, sectionPage.page + 1, controller.signal);
      if (controller.signal.aborted || version !== requestVersion.current) return;
      const combined = appendSocialPage(sectionPage, next);
      if (!combined) {
        setError("Не удалось загрузить следующую страницу. Обновите список.");
        return;
      }
      setPages(current => ({ ...current, [section]: combined }));
    } catch (cause) {
      if (!controller.signal.aborted) setError(errorText(cause));
    } finally {
      if (!controller.signal.aborted) {
        operation.current = null;
        setBusy(false);
      }
    }
  }

  const people = pages[active].items;

  function actions(person: SocialUser) {
    const state = relationshipState(person.id, pages);
    const complete = relationshipListsComplete(pages, failedSections);
    // За пределами загруженных страниц состояние связи неизвестно.
    const availableActions = relationshipActions(active, person.id, person.displayName, state)
      .filter(action => complete || ["unfollow", "remove-friend", "accept-request", "reject-request", "cancel-request"].includes(action.id));
    const status = relationshipStatus(state);
    return <>
      {status && <span className={styles.pending}>{status}</span>}
      {!complete && (active === "followers" || active === "following") && (
        <span className={styles.date}>Откройте профиль для других действий.</span>
      )}
      {availableActions.map(action => <button
        key={action.id}
        type="button"
        className={action.style === "secondary" ? styles.secondary : styles.primary}
        aria-label={action.accessibleLabel}
        disabled={busy}
        onClick={() => void perform(signal => request(action.path, action.method, action.body, signal))}
      >{action.label}</button>)}
    </>;
  }

  return <section className={styles.section} aria-label="Подписки и дружба">
    <header className={styles.heading}>
      <div><h3>Связи</h3><p>Подписчики, друзья и заявки в друзья</p></div>
    </header>
    <nav className={styles.tabs} aria-label="Списки связей">
      {sections.map(section => <button
        key={section.id}
        type="button"
        className={active === section.id ? styles.activeTab : ""}
        aria-pressed={active === section.id}
        aria-label={`${section.label}: ${pages[section.id].total}`}
        onClick={() => setActive(section.id)}
      >{section.label}<span>{pages[section.id].total}</span></button>)}
    </nav>
    {error && <div className={styles.error} role="alert"><p>{error}</p><button type="button" disabled={busy} onClick={() => void perform()}>Повторить</button></div>}
    <div className={styles.content} aria-busy={loading || busy} aria-live="polite">
      {loading ? <p className={styles.message}>Загружаем связи…</p> : failedSections.includes(active)
        ? <p className={styles.message}>Список не загружен. Повторите попытку.</p>
        : people.length === 0
        ? <div className={styles.emptyState}>
            <AnimatedIllustration key={active} src={`/brand/mascots/cutouts/atlas-04/${emptyIllustrations[active]}.png`} alt="" width={120} height={90} gesture />
            <p>{socialEmptyState(active)}</p>
          </div>
        : <ul className={styles.people}>{people.map(person => {
          const date = formattedDate(person.connectedAt, active);
          return <li key={person.id}>
            <div className={styles.person}>
              <span className={styles.avatar} aria-hidden="true">{person.displayName.trim().charAt(0).toLocaleUpperCase("ru-RU")}</span>
              <div className={styles.identity}>
                <button className={styles.profileLink} type="button" onClick={() => onOpenProfile(person.id)} aria-label={`Открыть профиль: ${person.displayName}`}>
                  {person.displayName}
                </button>
                {date && <time className={styles.date} dateTime={person.connectedAt}>{date}</time>}
              </div>
            </div>
            <div className={styles.actions}>{actions(person)}</div>
          </li>;
        })}</ul>}
    </div>
    {!loading && pages[active].items.length < pages[active].total && <button className={styles.more} type="button" disabled={busy} onClick={() => void loadMore()}>{busy ? "Загружаем…" : "Показать ещё"}</button>}
  </section>;
}
