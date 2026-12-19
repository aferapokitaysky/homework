// @vitest-environment jsdom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { expect, it, vi } from "vitest";
import { PublicProfileCard } from "./PublicProfileDialog";

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

it("показывает историю порциями без потери событий", () => {
  const history = Array.from({ length: 12 }, (_, index) => ({
    eventId: String(index), slug: String(index), title: `Событие ${index}`,
    category: "music", startsAt: "2026-01-01T12:00:00Z", role: "Organizer" as const,
  }));
  const container = document.createElement("div");
  document.body.append(container);
  const root = createRoot(container);
  try {
    act(() => root.render(<PublicProfileCard profile={{
      id: "user", displayName: "Анна", bio: null, avatarUrl: null, interests: [],
      isFollowing: false, friendshipStatus: "None", organizerRatingAverage: null,
      organizerRatingCount: 0, contactEmail: null, phone: null, telegram: null, eventHistory: history,
    }} busy={false} error="" onAction={vi.fn()} />));
    const section = container.querySelector('[aria-labelledby="public-profile-history"]')!;
    const more = () => section.querySelector("button")!;
    expect(section.querySelectorAll("li")).toHaveLength(5);
    act(() => more().click());
    expect(section.querySelectorAll("li")).toHaveLength(10);
    act(() => more().click());
    expect(section.querySelectorAll("li")).toHaveLength(12);
    expect(section.querySelector("button")).toBeNull();
  } finally {
    act(() => root.unmount());
    container.remove();
  }
});

it("разделяет проведённые события и подтверждённые заявки", () => {
  const container = document.createElement("div");
  const root = createRoot(container);
  const event = { eventId: "one", slug: "one", title: "Концерт", category: "music", startsAt: "2026-01-01T12:00:00Z", role: "Organizer" as const };
  try {
    act(() => root.render(<PublicProfileCard profile={{
      id: "user", displayName: "Анна", bio: null, avatarUrl: null, interests: [],
      isFollowing: false, friendshipStatus: "None", organizerRatingAverage: null,
      organizerRatingCount: 0, contactEmail: null, phone: null, telegram: null,
      eventHistory: [event, { ...event, eventId: "two", slug: "two", title: "Встреча", role: "Participant" }],
    }} busy={false} error="" onAction={vi.fn()} />));
    expect(container.textContent).toContain("Проводил");
    expect(container.textContent).toContain("Участвовал");
    expect(container.querySelector('a[href="/events/one"]')?.textContent).toContain("Концерт");
    expect(container.querySelector('a[href="/events/two"]')?.textContent).toContain("Подтверждённая заявка");
  } finally {
    act(() => root.unmount());
  }
});

it("показывает обе группы независимо от числа проведённых событий", () => {
  const container = document.createElement("div");
  const root = createRoot(container);
  const organized = Array.from({ length: 7 }, (_, index) => ({
    eventId: String(index), slug: String(index), title: `Событие ${index}`,
    category: "music", startsAt: "2026-01-01T12:00:00Z", role: "Organizer" as const,
  }));
  try {
    act(() => root.render(<PublicProfileCard profile={{
      id: "user", displayName: "Анна", bio: null, avatarUrl: null, interests: [],
      isFollowing: false, friendshipStatus: "None", organizerRatingAverage: null,
      organizerRatingCount: 0, contactEmail: null, phone: null, telegram: null,
      eventHistory: [...organized, { ...organized[0], eventId: "joined", slug: "joined", role: "Participant" }],
    }} busy={false} error="" onAction={vi.fn()} />));
    expect(container.querySelector('a[href="/events/joined"]')).not.toBeNull();
    const more = [...container.querySelectorAll("button")].find(button => button.textContent === "Показать ещё")!;
    act(() => more.click());
    expect(container.querySelectorAll('[aria-labelledby="public-profile-history"] li')).toHaveLength(8);
  } finally {
    act(() => root.unmount());
  }
});

it("открывает фотографии истории внутри профиля и переключает их", () => {
  const prototype = HTMLDialogElement.prototype;
  const showModal = prototype.showModal;
  const close = prototype.close;
  prototype.showModal = function () { this.open = true; };
  prototype.close = function () { this.open = false; };
  const container = document.createElement("div");
  document.body.append(container);
  const root = createRoot(container);
  try {
    act(() => root.render(<PublicProfileCard profile={{
      id: "user", displayName: "Анна", bio: null, avatarUrl: null, interests: [],
      isFollowing: false, friendshipStatus: "None", organizerRatingAverage: null,
      organizerRatingCount: 0, contactEmail: null, phone: null, telegram: null,
      eventHistory: [{ eventId: "one", slug: "one", title: "Концерт", category: "music",
        startsAt: "2026-01-01T12:00:00Z", role: "Organizer",
        photoUrls: ["/first.png", "/second.png"] }],
    }} busy={false} error="" onAction={vi.fn()} />));
    act(() => container.querySelector<HTMLButtonElement>('[aria-label="Открыть фото 1 события Концерт"]')!.click());
    const dialog = container.querySelector("dialog")!;
    expect(dialog.open).toBe(true);
    const viewer = dialog.querySelector<HTMLElement>("button")!;
    act(() => viewer.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowRight", bubbles: true })));
    expect(dialog.getAttribute("aria-label")).toContain("Фото 2 из 2");
    act(() => dialog.querySelector<HTMLButtonElement>('[aria-label="Закрыть"]')!.click());
    expect(container.querySelector("dialog")).toBeNull();
  } finally {
    act(() => root.unmount());
    container.remove();
    prototype.showModal = showModal;
    prototype.close = close;
  }
});
