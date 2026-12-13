import { describe, expect, it } from "vitest";
import {
  friendPath,
  mergeSocialPageResults,
  friendRequestDecisionPath,
  friendRequestPath,
  friendRequestsPath,
  followPath,
  parseSocialPage,
  socialListPath,
  type SocialPages,
} from "./social";

describe("social relationship API paths", () => {
  it("uses the existing paged endpoints for each profile list and request direction", () => {
    expect(socialListPath("user-1", "followers")).toBe("/users/user-1/followers?page=1&pageSize=50");
    expect(socialListPath("user-1", "following", 2)).toBe("/users/user-1/following?page=2&pageSize=50");
    expect(socialListPath("user-1", "friends")).toBe("/users/user-1/friends?page=1&pageSize=50");
    expect(friendRequestsPath("incoming")).toBe("/friend-requests?direction=incoming&page=1&pageSize=50");
    expect(friendRequestsPath("outgoing", 3)).toBe("/friend-requests?direction=outgoing&page=3&pageSize=50");
  });

  it("uses only the existing mutation routes and safely encodes user ids", () => {
    const userId = "user/a";
    expect(followPath(userId)).toBe("/users/user%2Fa/follow");
    expect(friendRequestPath(userId)).toBe("/users/user%2Fa/friend-requests");
    expect(friendRequestDecisionPath(userId)).toBe("/friend-requests/user%2Fa");
    expect(friendPath(userId)).toBe("/users/user%2Fa/friend");
  });
});

describe("social connection page parsing", () => {
  it("keeps successful sections available when another request fails", () => {
    const emptyPage = { items: [], page: 1, pageSize: 50, total: 0 };
    const page = { ...emptyPage, items: [{ id: "user-1", displayName: "Анна", connectedAt: "2026-12-14T10:00:00Z" }], total: 1 };
    const current: SocialPages = {
      followers: emptyPage,
      following: emptyPage,
      friends: emptyPage,
      incoming: emptyPage,
      outgoing: emptyPage,
    };

    const result = mergeSocialPageResults(current, [
      ["followers", { status: "fulfilled", value: page }],
      ["following", { status: "rejected", reason: new Error("offline") }],
    ]);

    expect(result.pages.followers).toEqual(page);
    expect(result.failed).toEqual(["following"]);
  });

  it("reads API DTO fields and drops malformed records", () => {
    expect(parseSocialPage({
      items: [
        { id: "user-1", displayName: "Анна", connectedAt: "2026-12-14T10:00:00Z" },
        { id: "broken", displayName: "Без даты" },
        null,
      ],
      page: 2,
      pageSize: 50,
      total: 51,
    })).toEqual({
      items: [{ id: "user-1", displayName: "Анна", connectedAt: "2026-12-14T10:00:00Z" }],
      page: 2,
      pageSize: 50,
      total: 51,
    });
  });

  it("falls back to an empty page for malformed top-level data", () => {
    expect(parseSocialPage(null)).toEqual({ items: [], page: 1, pageSize: 50, total: 0 });
    expect(parseSocialPage({ items: [], total: -1 })).toEqual({ items: [], page: 1, pageSize: 50, total: 0 });
  });
});
