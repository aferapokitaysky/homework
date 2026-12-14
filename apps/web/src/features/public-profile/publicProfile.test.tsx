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
  it("renders a neutral identical state for hidden and empty interests", () => {
    const render = (interests: string[] | null) => renderToStaticMarkup(
      <PublicProfileCard
        profile={{ ...profileBase, interests }}
        busy={false}
        error=""
        onAction={vi.fn()}
      />,
    );

    expect(render(null)).toBe(render([]));
    expect(render(null)).toContain("Интересы не указаны.");
    expect(render(null)).not.toContain("private@example.com");
    expect(render(null)).not.toContain("50.45");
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
});
