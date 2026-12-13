import { describe, expect, it } from "vitest";
import {
  canManageEvent,
  hasActiveParticipation,
  parseParticipationRequestPage,
  parseParticipationStatus,
  participationStatusLabel,
} from "./participation";

describe("participation status", () => {
  it("parses API enum values without depending on casing", () => {
    expect(parseParticipationStatus("Pending")).toBe("Pending");
    expect(parseParticipationStatus("approved")).toBe("Approved");
    expect(parseParticipationStatus("REJECTED")).toBe("Rejected");
    expect(parseParticipationStatus("unknown")).toBeNull();
  });

  it("prevents a duplicate request while pending or approved", () => {
    expect(hasActiveParticipation("Pending")).toBe(true);
    expect(hasActiveParticipation("Approved")).toBe(true);
    expect(hasActiveParticipation("Rejected")).toBe(false);
    expect(hasActiveParticipation(undefined)).toBe(false);
  });

  it("provides a user-facing status label", () => {
    expect(participationStatusLabel("Pending")).toBe("Заявка на рассмотрении");
    expect(participationStatusLabel("Approved")).toBe("Вы участвуете");
    expect(participationStatusLabel("Rejected")).toBe("Заявка отклонена");
    expect(participationStatusLabel("Unknown")).toBeNull();
  });

  it("limits moderation UI to the organizer and administrators", () => {
    expect(canManageEvent("organizer-1", "organizer-1")).toBe(true);
    expect(canManageEvent("organizer-1", "admin-1", ["admin"])).toBe(true);
    expect(canManageEvent("organizer-1", "moderator-1", ["moderator"])).toBe(false);
    expect(canManageEvent("organizer-1", "guest-1")).toBe(false);
    expect(canManageEvent("organizer-1", undefined, ["admin"])).toBe(false);
  });
});

describe("participation request parsing", () => {
  it("parses the paged API response and skips malformed records", () => {
    expect(parseParticipationRequestPage({
      total: 2,
      items: [
        { id: "request-1", userId: "user-1", displayName: "Ирина", status: "Pending", createdAt: "2026-12-14T10:00:00Z" },
        { id: "request-2", userId: "user-2", displayName: "Олег", status: "Approved", createdAt: "2026-12-14T10:05:00Z" },
        { id: "broken", status: "Pending" },
        null,
      ],
    })).toEqual({
      total: 2,
      items: [
        { id: "request-1", userId: "user-1", displayName: "Ирина", status: "Pending", createdAt: "2026-12-14T10:00:00Z" },
        { id: "request-2", userId: "user-2", displayName: "Олег", status: "Approved", createdAt: "2026-12-14T10:05:00Z" },
      ],
    });
  });

  it("supports PascalCase payloads and safe empty fallbacks", () => {
    expect(parseParticipationRequestPage({
      Total: 1,
      Items: [{ Id: "request-3", UserId: "user-3", DisplayName: "Марта", Status: "Pending", CreatedAt: "2026-12-14T10:00:00Z" }],
    }).items).toHaveLength(1);
    expect(parseParticipationRequestPage(null)).toEqual({ items: [], total: 0 });
  });
});
