import { normalizeEvent, type LocalEvent } from "../../lib/events";

export type RecommendationFeedback = "Interested" | "NotInterested";
export type RecommendationFact =
  | { code: "category_match" }
  | { code: "starts_within_week" }
  | { code: "distance_km"; value: number };

export type RecommendationItem = {
  event: LocalEvent;
  feedback: RecommendationFeedback | null;
  reasons: RecommendationFact[];
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function parseFact(value: unknown): RecommendationFact | null {
  if (!isRecord(value) || typeof value.code !== "string") return null;
  if (value.code === "category_match" || value.code === "starts_within_week") {
    return { code: value.code };
  }
  if (value.code === "distance_km" && typeof value.value === "number" &&
      Number.isFinite(value.value) && value.value >= 0 && value.value <= 500) {
    return { code: value.code, value: value.value };
  }
  return null;
}

export function parseRecommendations(payload: unknown): RecommendationItem[] {
  if (!Array.isArray(payload)) return [];

  return payload.flatMap((value) => {
    if (!isRecord(value)) return [];
    const event = normalizeEvent(value.event);
    if (!event) return [];
    const feedback = value.feedback === "Interested" || value.feedback === "NotInterested"
      ? value.feedback
      : null;
    const reasons = Array.isArray(value.reasons)
      ? value.reasons.map(parseFact).filter((fact): fact is RecommendationFact => fact !== null)
      : [];

    return [{ event, feedback, reasons }];
  });
}

export function recommendationReasonLabels(item: RecommendationItem): string[] {
  return item.reasons.map((reason) => {
    switch (reason.code) {
      case "category_match":
        return `Совпадает с вашим интересом: ${item.event.category}`;
      case "starts_within_week":
        return "Начинается в ближайшие 7 дней";
      case "distance_km":
        return `По прямой ${reason.value.toLocaleString("ru-RU", { maximumFractionDigits: 1 })} км`;
    }
  });
}
