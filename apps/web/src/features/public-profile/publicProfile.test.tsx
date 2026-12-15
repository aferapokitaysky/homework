import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { PublicProfileCard } from "./PublicProfileDialog";
import { parsePublicProfile, profileUpdatePayload, publicProfileActions, publicProfilePath } from "./publicProfile";

const profileBase = {
  id: "user/14",
  displayName: "Данило",
  interests: ["music", "sport"],
  isFollowing: false,
  friendshipStatus: "None" as const,
  organizerRatingAverage: null,
  organizerRatingCount: 0,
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

  it("includes the owner visibility choice in the profile PATCH payload", () => {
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
