import { afterEach, describe, expect, it, vi } from "vitest";
import { getParticipationAction, loadParticipation, parseParticipationState } from "./publicParticipation";

describe("public event participation", () => {
  it("requires login before a guest can request participation", () => {
    expect(getParticipationAction("registration-open", null, false, false)).toBe("login");
  });

  it("shows an explicit request for an available event", () => {
    expect(getParticipationAction("registration-open", "none", false, true)).toBe("request");
  });

  it("preserves pending, approved, and rejected application states", () => {
    expect(getParticipationAction("registration-open", "pending", false, true)).toBe("pending");
    expect(getParticipationAction("registration-open", "approved", false, true)).toBe("joined");
    expect(getParticipationAction("registration-open", "rejected", false, true)).toBe("retry");
  });

  it("does not offer participation to the organizer or after closing", () => {
    expect(getParticipationAction("registration-open", "none", true, true)).toBe("organizer");
    expect(getParticipationAction("full", "none", false, true)).toBe("full");
    expect(getParticipationAction("completed", "none", false, true)).toBe("closed");
  });

  it("keeps personal status visible when the last seat is taken", () => {
    expect(getParticipationAction("full", "approved", false, true)).toBe("joined");
    expect(getParticipationAction("full", "pending", false, true)).toBe("pending");
    expect(getParticipationAction("full", "rejected", false, true)).toBe("full");
    expect(getParticipationAction("full", null, false, false)).toBe("full");
    expect(getParticipationAction("full", "none", true, true)).toBe("organizer");
  });

  it("uses current availability even when the public badge is stale or shows an ongoing event", () => {
    expect(getParticipationAction("in-progress", "none", false, true, true)).toBe("full");
    expect(getParticipationAction("registration-open", "none", false, true, true)).toBe("full");
    expect(getParticipationAction("full", "none", false, true, false)).toBe("request");
    expect(getParticipationAction("completed", "none", false, true, true)).toBe("closed");
  });

  it("parses only known API statuses", () => {
    expect(parseParticipationState(undefined)).toBe("none");
    expect(parseParticipationState("Pending")).toBe("pending");
    expect(parseParticipationState("Approved")).toBe("approved");
    expect(parseParticipationState("Rejected")).toBe("rejected");
    expect(parseParticipationState("Unknown")).toBeNull();
  });
});

describe("public participation lookup", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it.each([
    ["Approved", "approved"],
    ["Pending", "pending"],
    ["Rejected", "rejected"],
    [null, "none"],
  ])("reads %s from the event after login without submitting a request", async (participationStatus, participation) => {
    const fetchEvent = vi.fn().mockResolvedValue(Response.json({ participationStatus, attendeesCount: 5, capacity: 5 }));
    vi.stubGlobal("fetch", fetchEvent);
    const signal = new AbortController().signal;

    await expect(loadParticipation("event", signal, "user")).resolves.toEqual({
      userId: "user", participation, attendees: 5, capacity: 5,
    });
    expect(fetchEvent).toHaveBeenCalledTimes(1);
    expect(fetchEvent).toHaveBeenCalledWith(expect.stringMatching(/\/events\/event$/), expect.objectContaining({
      method: "GET", credentials: "include", signal,
    }));
  });

  it("checks the session before loading participation on first visit", async () => {
    const fetchSession = vi.fn()
      .mockResolvedValueOnce(Response.json({ id: "viewer" }))
      .mockResolvedValueOnce(Response.json({ participationStatus: "Pending", attendeesCount: 1, capacity: 2 }));
    vi.stubGlobal("fetch", fetchSession);
    await expect(loadParticipation("event", new AbortController().signal)).resolves.toMatchObject({
      userId: "viewer", participation: "pending",
    });
    expect(fetchSession.mock.calls[0][0]).toMatch(/\/me$/);
  });

  it("does not treat an unknown application status as permission to apply", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(Response.json({
      participationStatus: "Unknown", attendeesCount: 0, capacity: 5,
    })));
    await expect(loadParticipation("event", new AbortController().signal, "user")).rejects.toThrow("статус участия");
  });
});
