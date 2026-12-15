import { describe, expect, it } from "vitest";
import {
  friendPath,
  mergeSocialPageResults,
  relationshipActions,
  relationshipState,
  relationshipStatus,
  friendRequestDecisionPath,
  friendRequestPath,
  friendRequestsPath,
  followPath,
  parseSocialPage,
  socialListPath,
  socialEmptyState,
  type SocialPages,
  type SocialSection,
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

describe("social relationship actions", () => {
  const clearState = { following: false, friend: false, incomingRequest: false, outgoingRequest: false };

  it("offers accept and reject for an incoming request using the recipient route", () => {
    const actions = relationshipActions("incoming", "user/one", "Анна", clearState);

    expect(actions.map(action => action.id)).toEqual(["accept-request", "reject-request"]);
    expect(actions.map(action => [action.method, action.path, action.body])).toEqual([
      ["PATCH", "/friend-requests/user%2Fone", { decision: "Accept" }],
      ["PATCH", "/friend-requests/user%2Fone", { decision: "Reject" }],
    ]);
    expect(actions.map(action => action.accessibleLabel)).toEqual([
      "Принять заявку от Анна",
      "Отклонить заявку от Анна",
    ]);
  });

  it("only offers cancellation for an outgoing request", () => {
    const actions = relationshipActions("outgoing", "user-2", "Илья", clearState);

    expect(actions).toEqual([expect.objectContaining({
      id: "cancel-request",
      method: "DELETE",
      path: "/friend-requests/user-2",
      accessibleLabel: "Отменить заявку для Илья",
    })]);
  });

  it("keeps follow and friendship requests distinct and prevents duplicate requests", () => {
    const followerActions = relationshipActions("followers", "user-3", "Оля", clearState);
    expect(followerActions.map(action => action.id)).toEqual(["follow", "request-friendship"]);

    const pendingActions = relationshipActions("followers", "user-3", "Оля", {
      ...clearState,
      following: true,
      outgoingRequest: true,
    });
    expect(pendingActions).toEqual([]);
    expect(relationshipStatus({ ...clearState, outgoingRequest: true })).toBe("Заявка отправлена");
  });

  it("derives relationship state from the corresponding paged lists", () => {
    const emptyPage = { items: [], page: 1, pageSize: 50, total: 0 };
    const pages: SocialPages = {
      followers: emptyPage,
      following: { ...emptyPage, items: [{ id: "user-4", displayName: "Вера", connectedAt: "2026-12-12T10:00:00Z" }] },
      friends: emptyPage,
      incoming: emptyPage,
      outgoing: emptyPage,
    };

    expect(relationshipState("user-4", pages)).toEqual({
      following: true,
      friend: false,
      incomingRequest: false,
      outgoingRequest: false,
    });
    expect(relationshipActions("following", "user-4", "Вера", relationshipState("user-4", pages)).map(action => action.id))
      .toEqual(["unfollow", "request-friendship"]);
  });
});

describe("social list empty states", () => {
  it("explains what belongs in each empty list", () => {
    const sections: SocialSection[] = ["followers", "following", "friends", "incoming", "outgoing"];

    expect(sections.map(socialEmptyState)).toEqual([
      "Когда кто-то подпишется на вас, его профиль появится здесь.",
      "Здесь будут люди, на которых вы подписались.",
      "Друзья появятся здесь после того, как вы примете заявку.",
      "Входящих заявок пока нет.",
      "Вы пока не отправляли заявки в друзья.",
    ]);
  });
});
