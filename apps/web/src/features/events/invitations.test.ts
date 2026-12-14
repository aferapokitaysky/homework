import { describe, expect, it } from "vitest";
import { canRespondToInvitation, parseEventInvitations, parseInvitableFriends } from "./invitations";

describe("event invitation response parsing", () => {
  it("accepts API payloads in camelCase and PascalCase", () => {
    expect(parseInvitableFriends({ items: [{ id: "friend-1", displayName: "Аня" }] }))
      .toEqual([{ id: "friend-1", displayName: "Аня" }]);

    expect(parseEventInvitations({ Items: [{
      Id: "invite-1",
      EventId: "event-1",
      EventTitle: "Концерт",
      StartsAt: "2026-12-20T18:00:00Z",
      Visibility: "Private",
      InviterDisplayName: "Организатор",
      Status: "Pending",
      CreatedAt: "2026-12-10T18:00:00Z",
    }] })).toEqual([{
      id: "invite-1",
      eventId: "event-1",
      eventTitle: "Концерт",
      startsAt: "2026-12-20T18:00:00Z",
      visibility: "Private",
      inviterDisplayName: "Организатор",
      status: "Pending",
      createdAt: "2026-12-10T18:00:00Z",
    }]);
  });

  it("ignores incomplete rows and unknown invitation states", () => {
    expect(parseEventInvitations({ items: [null, {}, {
      id: "invite-1",
      eventId: "event-1",
      eventTitle: "Концерт",
      startsAt: "2026-12-20T18:00:00Z",
      visibility: "Public",
      inviterDisplayName: "Аня",
      status: "Expired",
      createdAt: "2026-12-10T18:00:00Z",
    }] })).toEqual([]);
    expect(parseInvitableFriends({ items: [{ id: "friend-1" }] })).toEqual([]);
  });

  it("only allows a response to a pending invitation", () => {
    const [pending, accepted] = parseEventInvitations({ items: [
      { id: "1", eventId: "e1", eventTitle: "A", startsAt: "2026-12-20T18:00:00Z", visibility: "Public", inviterDisplayName: "A", status: "Pending", createdAt: "2026-12-10T18:00:00Z" },
      { id: "2", eventId: "e2", eventTitle: "B", startsAt: "2026-12-20T18:00:00Z", visibility: "Public", inviterDisplayName: "B", status: "Accepted", createdAt: "2026-12-10T18:00:00Z" },
    ] });
    expect(canRespondToInvitation(pending!)).toBe(true);
    expect(canRespondToInvitation(accepted!)).toBe(false);
  });
});
