import { useCallback, useEffect, useState } from "react";
import { errorText, request } from "@/lib/http";
import {
  friendPath,
  friendRequestDecisionPath,
  friendRequestPath,
  friendRequestsPath,
  followPath,
  mergeSocialPageResults,
  parseSocialPage,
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

async function loadSection(userId: string, section: Section, page: number, signal?: AbortSignal) {
  const path = section === "incoming" || section === "outgoing"
    ? friendRequestsPath(section, page)
    : socialListPath(userId, section, page);
  return parseSocialPage(await request<unknown>(path, "GET", undefined, signal));
}

export function SocialRelationships({ userId }: { userId: string }) {
  const [pages, setPages] = useState<Pages>(emptyPages);
  const [active, setActive] = useState<Section>("followers");
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [failedSections, setFailedSections] = useState<Section[]>([]);

  const refresh = useCallback(async (signal?: AbortSignal) => {
    const results = await Promise.allSettled(sections.map(({ id }) => loadSection(userId, id, 1, signal)));
    if (signal?.aborted) return;

    const sectionResults = results.map((result, index) => [sections[index].id, result] as const);
    const settled = mergeSocialPageResults(emptyPages, sectionResults);
    setPages(current => mergeSocialPageResults(current, sectionResults).pages);
    setFailedSections(settled.failed);
    setError(settled.failed.length ? "Не удалось загрузить некоторые списки связей." : "");
  }, [userId]);

  useEffect(() => {
    const controller = new AbortController();
    setLoading(true);
    setError("");
    void refresh(controller.signal)
      .catch((cause: unknown) => { if (!controller.signal.aborted) setError(errorText(cause)); })
      .finally(() => { if (!controller.signal.aborted) setLoading(false); });
    return () => controller.abort();
  }, [refresh]);

  async function perform(action: () => Promise<unknown>) {
    if (busy) return;
    setBusy(true);
    setError("");
    try {
      await action();
      await refresh();
    } catch (cause) {
      setError(errorText(cause));
    } finally {
      setBusy(false);
    }
  }

  async function loadMore() {
    const section = active;
    const sectionPage = pages[section];
    if (busy || loading || sectionPage.items.length >= sectionPage.total) return;
    setBusy(true);
    setError("");
    try {
      const next = await loadSection(userId, section, sectionPage.page + 1);
      setPages(current => ({
        ...current,
        [section]: { ...next, items: [...current[section].items, ...next.items] },
      }));
    } catch (cause) {
      setError(errorText(cause));
    } finally {
      setBusy(false);
    }
  }

  const followingIds = new Set(pages.following.items.map(person => person.id));
  const friendIds = new Set(pages.friends.items.map(person => person.id));
  const outgoingIds = new Set(pages.outgoing.items.map(person => person.id));
  const incomingIds = new Set(pages.incoming.items.map(person => person.id));
  const people = pages[active].items;

  function actions(person: SocialUser) {
    if (active === "incoming") return <>
      <button type="button" disabled={busy} onClick={() => void perform(() => request(friendRequestDecisionPath(person.id), "PATCH", { decision: "Accept" }))}>Принять</button>
      <button type="button" className={styles.secondary} disabled={busy} onClick={() => void perform(() => request(friendRequestDecisionPath(person.id), "PATCH", { decision: "Reject" }))}>Отклонить</button>
    </>;
    if (active === "outgoing") return <button type="button" className={styles.secondary} disabled={busy} onClick={() => void perform(() => request(friendRequestDecisionPath(person.id), "DELETE"))}>Отменить заявку</button>;
    if (active === "friends") return <button type="button" className={styles.secondary} disabled={busy} onClick={() => void perform(() => request(friendPath(person.id), "DELETE"))}>Удалить из друзей</button>;
    return <>
      {active === "followers" && !followingIds.has(person.id) && <button type="button" disabled={busy} onClick={() => void perform(() => request(followPath(person.id), "PUT"))}>Подписаться</button>}
      {active === "following" && <button type="button" className={styles.secondary} disabled={busy} onClick={() => void perform(() => request(followPath(person.id), "DELETE"))}>Отписаться</button>}
      {!friendIds.has(person.id) && !outgoingIds.has(person.id) && !incomingIds.has(person.id) && <button type="button" className={styles.secondary} disabled={busy} onClick={() => void perform(() => request(friendRequestPath(person.id), "POST"))}>Добавить в друзья</button>}
      {outgoingIds.has(person.id) && <span className={styles.pending}>Заявка отправлена</span>}
      {incomingIds.has(person.id) && <span className={styles.pending}>Есть входящая заявка</span>}
      {friendIds.has(person.id) && <span className={styles.pending}>Вы друзья</span>}
    </>;
  }

  return <section className={styles.section} aria-label="Подписки и дружба">
    <h3>Связи</h3>
    <nav className={styles.tabs} aria-label="Списки связей">
      {sections.map(section => <button
        key={section.id}
        type="button"
        className={active === section.id ? styles.activeTab : ""}
        aria-pressed={active === section.id}
        onClick={() => setActive(section.id)}
      >{section.label}<span>{pages[section.id].total}</span></button>)}
    </nav>
    {error && <div className={styles.error} role="alert"><p>{error}</p><button type="button" disabled={busy} onClick={() => void perform(() => refresh())}>Повторить</button></div>}
    {loading ? <p className={styles.message}>Загружаем связи…</p> : failedSections.includes(active)
      ? <p className={styles.message}>Список не загружен. Повторите попытку.</p>
      : people.length === 0
      ? <p className={styles.message}>{active === "incoming" || active === "outgoing" ? "Заявок пока нет." : "В этом списке пока никого нет."}</p>
      : <ul className={styles.people}>{people.map(person => <li key={person.id}>
        <span className={styles.name}>{person.displayName}</span>
        <div className={styles.actions}>{actions(person)}</div>
      </li>)}</ul>}
    {!loading && pages[active].items.length < pages[active].total && <button className={styles.more} type="button" disabled={busy} onClick={() => void loadMore()}>{busy ? "Загружаем…" : "Показать ещё"}</button>}
  </section>;
}
