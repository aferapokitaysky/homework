import { describe, expect, it } from "vitest";
import { parseRecommendations, recommendationReasonLabels } from "./recommendations";

const event = {
  id: "event-1",
  title: "Вечер настольных игр",
  description: "",
  category: "gathering",
  startsAt: "2026-12-17T18:00:00Z",
  latitude: 50.45,
  longitude: 30.52,
  visibility: "Public",
};

describe("recommendation response", () => {
  it("shows only server fact codes and never model-generated text or score", () => {
    const [recommendation] = parseRecommendations([{
      event,
      score: 0.99,
      reason: "Сгенерированный текст",
      reasons: [
        { code: "category_match" },
        { code: "starts_within_week" },
        { code: "distance_km", value: 2.5 },
        { code: "unknown", value: 1 },
        { code: "distance_km", value: 501 },
      ],
      feedback: "Interested",
    }]);

    expect(recommendation.feedback).toBe("Interested");
    expect(recommendation.reasons).toHaveLength(3);
    expect(recommendationReasonLabels(recommendation)).toEqual([
      "Совпадает с вашим интересом: Встречи",
      "Начинается в ближайшие 7 дней",
      "По прямой 2,5 км",
    ]);
    expect(JSON.stringify(recommendation)).not.toContain("Сгенерированный текст");
  });

  it("keeps location explanation absent if the API has no distance fact", () => {
    const [recommendation] = parseRecommendations([{ event, feedback: null, reasons: [] }]);

    expect(recommendationReasonLabels(recommendation)).toEqual([]);
  });

  it("rejects malformed events and unknown feedback values", () => {
    const results = parseRecommendations([
      { event: {}, feedback: "Interested", reasons: [] },
      { event, feedback: "Maybe", reasons: "distance" },
    ]);

    expect(results).toHaveLength(1);
    expect(results[0].feedback).toBeNull();
    expect(results[0].reasons).toEqual([]);
  });
});
