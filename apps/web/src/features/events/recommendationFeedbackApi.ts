import { fetchWithCsrf, type FetchLike } from "../../lib/api";
import type { RecommendationFeedback } from "./recommendations";

export function saveRecommendationFeedback(
  apiBase: string,
  eventId: string,
  feedback: RecommendationFeedback | null,
  fetcher: FetchLike = fetch,
): Promise<Response> {
  const url = `${apiBase.replace(/\/$/, "")}/recommendations/${encodeURIComponent(eventId)}/feedback`;
  const init: RequestInit = feedback
    ? {
        method: "PUT",
        headers: { "Content-Type": "application/json", Accept: "application/json" },
        body: JSON.stringify({ feedback }),
      }
    : { method: "DELETE", headers: { Accept: "application/json" } };

  return fetchWithCsrf(apiBase.replace(/\/$/, ""), url, init, fetcher);
}
