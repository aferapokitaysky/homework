import { afterEach, describe, expect, it, vi } from "vitest";
import { moderateReport, ReportError, reportEvent } from "./reports";

afterEach(() => vi.unstubAllGlobals());

describe("event reports", () => {
  it("sends a validated report with the CSRF token", async () => {
    const fetcher = vi.fn<typeof fetch>()
      .mockResolvedValueOnce(new Response(JSON.stringify({ token: "csrf-token" }), { status: 200 }))
      .mockResolvedValueOnce(new Response(JSON.stringify({
        id: "report-id",
        reporterId: "user-id",
        targetType: "Event",
        targetId: "event-id",
        reason: "Duplicate event",
        status: "Open",
        moderatorId: null,
        resolution: null,
        createdAt: "2026-12-14T00:00:00Z",
        resolvedAt: null,
      }), { status: 201 }));
    vi.stubGlobal("fetch", fetcher);

    const report = await reportEvent("event-id", "  Duplicate event  ");

    expect(report.status).toBe("Open");
    expect(fetcher).toHaveBeenNthCalledWith(1, "/api/v1/auth/csrf", expect.any(Object));
    const [url, options] = fetcher.mock.calls[1];
    expect(url).toBe("/api/v1/reports");
    expect(new Headers(options?.headers).get("X-CSRF-TOKEN")).toBe("csrf-token");
    expect(JSON.parse(String(options?.body))).toEqual({
      targetType: "Event",
      targetId: "event-id",
      reason: "Duplicate event",
    });
  });

  it("rejects a reason that is too short before making a request", async () => {
    const fetcher = vi.fn<typeof fetch>();
    vi.stubGlobal("fetch", fetcher);

    await expect(reportEvent("event-id", "bad")).rejects.toEqual(
      expect.objectContaining<Partial<ReportError>>({
        message: "Опишите причину в 5–1000 символах.",
      }),
    );
    expect(fetcher).not.toHaveBeenCalled();
  });

  it("keeps the moderation endpoint and decision payload unchanged", async () => {
    const fetcher = vi.fn<typeof fetch>()
      .mockResolvedValueOnce(new Response(JSON.stringify({ token: "csrf-token" }), { status: 200 }))
      .mockResolvedValueOnce(new Response(JSON.stringify({
        id: "report-id",
        reporterId: "user-id",
        targetType: "Profile",
        targetId: "profile-id",
        reason: "Impersonation",
        status: "Dismissed",
        moderatorId: "moderator-id",
        resolution: "The report does not match the profile.",
        createdAt: "2026-12-14T00:00:00Z",
        resolvedAt: "2026-12-14T01:00:00Z",
      }), { status: 200 }));
    vi.stubGlobal("fetch", fetcher);

    const updated = await moderateReport("report-id", "Dismissed", "  The report does not match the profile.  ");

    expect(updated.status).toBe("Dismissed");
    const [url, options] = fetcher.mock.calls[1];
    expect(url).toBe("/api/v1/admin/reports/report-id");
    expect(options?.method).toBe("PATCH");
    expect(JSON.parse(String(options?.body))).toEqual({
      status: "Dismissed",
      resolution: "The report does not match the profile.",
    });
  });
});
