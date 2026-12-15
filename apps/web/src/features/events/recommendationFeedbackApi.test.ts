import { describe, expect, it, vi } from "vitest";
import { saveRecommendationFeedback } from "./recommendationFeedbackApi";

describe("saveRecommendationFeedback", () => {
  it("sends a CSRF-protected private reaction to the event endpoint", async () => {
    const fetcher = vi.fn< typeof fetch >()
      .mockResolvedValueOnce(new Response(JSON.stringify({ token: "csrf-token" }), { status: 200 }))
      .mockResolvedValueOnce(new Response(null, { status: 204 }));

    const response = await saveRecommendationFeedback(
      "https://api.example.test/api/v1/",
      "event/with space",
      "Interested",
      fetcher,
    );

    expect(response.status).toBe(204);
    expect(fetcher.mock.calls[0][0]).toBe("https://api.example.test/api/v1/auth/csrf");
    expect(fetcher.mock.calls[1][0]).toBe("https://api.example.test/api/v1/recommendations/event%2Fwith%20space/feedback");
    const init = fetcher.mock.calls[1][1];
    expect(init?.method).toBe("PUT");
    expect(new Headers(init?.headers).get("X-CSRF-TOKEN")).toBe("csrf-token");
    expect(init?.body).toBe(JSON.stringify({ feedback: "Interested" }));
  });

  it("uses DELETE to clear only the current user's response", async () => {
    const fetcher = vi.fn< typeof fetch >()
      .mockResolvedValueOnce(new Response(JSON.stringify({ token: "csrf-token" }), { status: 200 }))
      .mockResolvedValueOnce(new Response(null, { status: 204 }));

    await saveRecommendationFeedback("https://api.example.test/api/v1", "event-1", null, fetcher);

    expect(fetcher.mock.calls[1][1]?.method).toBe("DELETE");
    expect(fetcher.mock.calls[1][1]?.body).toBeUndefined();
  });
});
