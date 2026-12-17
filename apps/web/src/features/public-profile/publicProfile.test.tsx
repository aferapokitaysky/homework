import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { PublicProfileCard } from "./PublicProfileDialog";
import { parsePublicProfile, profileUpdatePayload, publicProfileActions, publicProfilePath } from "./publicProfile";

const profileBase = {
  id: "user/14",
  bio: null,
  avatarUrl: null,
  displayName: "Данило",
  interests: ["music", "sport"],
  isFollowing: false,
  friendshipStatus: "None" as const,
  organizerRatingAverage: null,
  organizerRatingCount: 0,
  contactEmail: null,
  phone: null,
  telegram: null,
  eventHistory: null,
};

describe("public profile API mapping", () => {
  it("maps only the documented profile fields and drops private properties", () => {
    const profile = parsePublicProfile({
      ...profileBase,
      email: "private@example.com",
      latitude: 50.45,
      longitude: 30.52,
    });

    expect(profile).toEqual(profileBase);
    expect(profile).not.toHaveProperty("email");
    expect(profile).not.toHaveProperty("latitude");
    expect(publicProfilePath("user/14")).toBe("/users/user%2F14/profile");
  });

  it("treats absent or hidden contacts as unavailable and exposes only values returned by the API", () => {
    const missing = parsePublicProfile({
      id: profileBase.id,
      displayName: profileBase.displayName,
      interests: null,
      isFollowing: false,
      friendshipStatus: "None",
      organizerRatingAverage: null,
      organizerRatingCount: 0,
      eventHistory: null,
    });
    expect(missing).toMatchObject({ contactEmail: null, phone: null, telegram: null });

    const visible = parsePublicProfile({
      ...profileBase,
      contactEmail: "events@example.test",
      phone: "+380501234567",
      telegram: "@danilo_events",
      email: "login@example.test",
    });
    const html = renderToStaticMarkup(<PublicProfileCard profile={visible} busy={false} error="" onAction={vi.fn()} />);
    expect(html).toContain("events@example.test");
    expect(html).toContain("+380501234567");
    expect(html).toContain("@danilo_events");
    expect(html).not.toContain("login@example.test");

    const hiddenHtml = renderToStaticMarkup(<PublicProfileCard profile={profileBase} busy={false} error="" onAction={vi.fn()} />);
    expect(hiddenHtml).not.toContain('id="public-profile-contacts"');
    expect(hiddenHtml).toContain("Владелец скрыл историю мероприятий.");
  });

  it("rejects malformed responses instead of guessing a friendship state", () => {
    expect(() => parsePublicProfile({ ...profileBase, friendshipStatus: "Blocked" })).toThrow("Некорректный профиль.");
    expect(() => parsePublicProfile({ ...profileBase, isFollowing: "false" })).toThrow("Некорректный профиль.");
  });

  it("rejects invalid organizer rating aggregates", () => {
    expect(() => parsePublicProfile({ ...profileBase, organizerRatingAverage: 5.1 })).toThrow("Некорректный профиль.");
    expect(() => parsePublicProfile({ ...profileBase, organizerRatingAverage: Number.NaN })).toThrow("Некорректный профиль.");
    expect(() => parsePublicProfile({ ...profileBase, organizerRatingCount: -1 })).toThrow("Некорректный профиль.");
    expect(() => parsePublicProfile({ ...profileBase, organizerRatingCount: 1.5 })).toThrow("Некорректный профиль.");
  });

  it("keeps a visible empty history distinct from a hidden history and describes approved requests accurately", () => {
    const emptyHtml = renderToStaticMarkup(
      <PublicProfileCard profile={{ ...profileBase, eventHistory: [] }} busy={false} error="" onAction={vi.fn()} />,
    );
    expect(emptyHtml).toContain("Пока нет прошедших публичных мероприятий.");

    const event = {
      eventId: "event-1",
      slug: "board-games-event-1",
      title: "Вечер настольных игр",
      category: "games",
      startsAt: "2026-12-10T18:00:00Z",
      role: "Participant" as const,
    };
    const participantHtml = renderToStaticMarkup(
      <PublicProfileCard profile={{ ...profileBase, eventHistory: [event] }} busy={false} error="" onAction={vi.fn()} />,
    );
    expect(participantHtml).toContain('href="/events/board-games-event-1"');
    expect(participantHtml).toContain("Подтверждённая заявка");
    expect(participantHtml).not.toContain("Посетил");
  });

  it("rejects missing or malformed event history instead of treating it as hidden", () => {
    const { eventHistory, ...legacyResponse } = profileBase;
    expect(eventHistory).toBeNull();
    expect(() => parsePublicProfile(legacyResponse)).toThrow("Некорректный профиль.");
    expect(() => parsePublicProfile({ ...profileBase, eventHistory: [{ title: "Без роли" }] })).toThrow("Некорректный профиль.");
  });

  it("сохраняет базовые поля профиля без сброса контактов", () => {
    expect(profileUpdatePayload("Данило", ["music"], true)).toEqual({
      displayName: "Данило",
      interests: ["music"],
      showInterestsOnProfile: true,
    });
  });

  it("maps every friendship state to the existing API actions", () => {
    const actions = (friendshipStatus: typeof profileBase.friendshipStatus | "PendingIncoming" | "PendingOutgoing" | "Accepted") =>
      publicProfileActions({ ...profileBase, friendshipStatus });

    expect(actions("None").map(({ id, method }) => [id, method])).toEqual([["follow", "PUT"], ["request", "POST"]]);
    expect(actions("PendingIncoming").map(({ id, method }) => [id, method])).toEqual([["follow", "PUT"], ["accept", "PATCH"], ["reject", "PATCH"]]);
    expect(actions("PendingOutgoing").map(({ id, method }) => [id, method])).toEqual([["follow", "PUT"], ["cancel", "DELETE"]]);
    expect(actions("Accepted").map(({ id, method }) => [id, method])).toEqual([["follow", "PUT"], ["remove-friend", "DELETE"]]);
    expect(publicProfileActions({ ...profileBase, isFollowing: true })[0]).toMatchObject({ id: "unfollow", method: "DELETE" });
  });
});

describe("public profile card", () => {
  it("distinguishes hidden interests from an empty public list without exposing private fields", () => {
    const render = (interests: string[] | null) => renderToStaticMarkup(
      <PublicProfileCard
        profile={{ ...profileBase, interests }}
        busy={false}
        error=""
        onAction={vi.fn()}
      />,
    );

    expect(render(null)).toContain("Владелец скрыл интересы в публичном профиле.");
    expect(render([])).toContain("Владелец пока не добавил интересы.");
    expect(render(null)).not.toContain("private@example.com");
    expect(render(null)).not.toContain("50.45");
  });

  it("shows a neutral state without public ratings and no decorative stars", () => {
    const html = renderToStaticMarkup(
      <PublicProfileCard profile={profileBase} busy={false} error="" onAction={vi.fn()} />,
    );

    expect(html).toContain("Пока нет публичных оценок");
    expect(html).not.toContain('role="img"');
    expect(html).not.toContain("★");
  });

  it("does not show an average when there are no public ratings", () => {
    const html = renderToStaticMarkup(
      <PublicProfileCard
        profile={{ ...profileBase, organizerRatingAverage: 4.8, organizerRatingCount: 0 }}
        busy={false}
        error=""
        onAction={vi.fn()}
      />,
    );

    expect(html).toContain("Пока нет публичных оценок");
    expect(html).not.toContain("4,8 из 5");
    expect(html).not.toContain('role="img"');
  });

  it("formats fractional averages in ru-RU without rounding upward and labels stars accessibly", () => {
    const html = renderToStaticMarkup(
      <PublicProfileCard
        profile={{ ...profileBase, organizerRatingAverage: 4.567, organizerRatingCount: 12 }}
        busy={false}
        error=""
        onAction={vi.fn()}
      />,
    );

    expect(html).toContain("4,56 из 5 · 12 оценок");
    expect(html).toContain('aria-label="Оценка организатора: 4,56 из 5"');
    expect((html.match(/--fill:/g) ?? [])).toHaveLength(5);
    expect(html).toContain("--fill:56.7%");
    expect(html).not.toContain("4,57 из 5");
  });

  it("keeps null average neutral even if a malformed API response reports a count", () => {
    const html = renderToStaticMarkup(
      <PublicProfileCard
        profile={{ ...profileBase, organizerRatingAverage: null, organizerRatingCount: 4 }}
        busy={false}
        error=""
        onAction={vi.fn()}
      />,
    );

    expect(html).toContain("Пока нет публичных оценок");
    expect(html).not.toContain('role="img"');
  });

  it("uses labelled actions and disables them while an update is pending", () => {
    const html = renderToStaticMarkup(
      <PublicProfileCard
        profile={profileBase}
        busy
        error=""
        onAction={vi.fn()}
      />,
    );

    expect(html).toContain("aria-busy=\"true\"");
    expect(html).toContain("disabled=\"\"");
    expect(html).toContain("Сохраняем…");
  });

  it("показывает действия профиля перед историей и описанием", () => {
    const html = renderToStaticMarkup(
      <PublicProfileCard profile={{ ...profileBase, bio: "Организатор встреч" }}
        busy={false} error="" onAction={vi.fn()} />,
    );
    const actions = html.indexOf('aria-label="Действия с профилем"');
    const about = html.indexOf('id="public-profile-about"');
    expect(actions).toBeGreaterThan(0);
    expect(about).toBeGreaterThan(actions);
  });

  it("states the accepted friendship clearly", () => {
    const html = renderToStaticMarkup(
      <PublicProfileCard
        profile={{ ...profileBase, friendshipStatus: "Accepted" }}
        busy={false}
        error=""
        onAction={vi.fn()}
      />,
    );

    expect(html).toContain("Вы в друзьях.");
    expect(html).toContain('aria-label="Действия с профилем"');
  });
});

it("показывает био как текст и принимает только путь к фото владельца профиля", () => {
  const render = (avatarUrl: string) => renderToStaticMarkup(
    <PublicProfileCard
      profile={parsePublicProfile({ ...profileBase, id: "user-1", bio: "<b>Привет</b>", avatarUrl })}
      busy={false} error="" onAction={vi.fn()}
    />,
  );
  const html = render("/api/v1/users/user-1/avatar");
  expect(html).toContain('aria-labelledby="public-profile-about"');
  expect(html).toContain("&lt;b&gt;Привет&lt;/b&gt;");
  expect(html).toContain('src="/api/v1/users/user-1/avatar"');
  expect(render("https://example.org/photo")).not.toContain("<img");
  expect(render("/api/v1/users/user-2/avatar")).not.toContain("<img");
});
