import { describe, expect, it } from "vitest";
import { createEventPreviewSummary, privateEventPreview } from "./eventPreview";
import { parsePublicEvent } from "./publicEvent";

const event = {
  id: "46b72b3a-42d7-49fa-86e9-72ee742f09ba",
  organizerId: "bcd0dc4c-cdd6-4a81-934a-63d8ef62c033",
  title: "Нічна музика",
  description: "Відкритий концерт у центрі міста.",
  category: "Музыка",
  startsAt: "2026-12-20T18:00:00Z",
  endsAt: "2026-12-20T21:00:00Z",
  visibility: "Public",
  status: "Published",
  capacity: 30,
  latitude: 49.444,
  longitude: 32.059,
  attendeesCount: 12,
  venue: "Площа Соборна, 1",
};

describe("event map preview", () => {
  it("показывает организатора доступного приватного события без публичных оценок", () => {
    const privateEvent = { ...event, visibility: "Private" };
    expect(privateEventPreview(privateEvent, event.id)).toMatchObject({
      organizerId: event.organizerId, organizerName: "Организатор", eventRatingCount: 0,
    });
    expect(privateEventPreview(privateEvent, "другое событие")).toBeNull();
    expect(privateEventPreview({ ...privateEvent, organizerId: "" }, event.id)).toBeNull();
    expect(privateEventPreview({ ...privateEvent, visibility: "Public" }, event.id)).toBeNull();
  });

  it("shows separate public event and organizer ratings", () => {
    const publicEvent = parsePublicEvent({
      ...event,
      organizerDisplayName: "Организатор",
      organizerRatingAverage: 4.6,
      organizerRatingCount: 8,
    });

    expect(publicEvent).not.toBeNull();
    expect(createEventPreviewSummary(publicEvent!, { eventRatingAverage: 4.2, eventRatingCount: 5 })).toEqual({
      organizerId: event.organizerId,
      organizerName: "Организатор",
      organizerRatingAverage: 4.6,
      organizerRatingCount: 8,
      eventRatingAverage: 4.2,
      eventRatingCount: 5,
    });
  });

  it("does not expose organizer details for a private event", () => {
    expect(parsePublicEvent({ ...event, visibility: "Private" })).toBeNull();
  });

  it("keeps organizer information when event ratings are unavailable", () => {
    const publicEvent = parsePublicEvent({
      ...event,
      organizerDisplayName: "Организатор",
      organizerRatingAverage: 4.6,
      organizerRatingCount: 8,
    });

    expect(publicEvent).not.toBeNull();
    expect(createEventPreviewSummary(publicEvent!, null)).toMatchObject({
      organizerName: "Организатор",
      organizerRatingAverage: 4.6,
      eventRatingAverage: null,
      eventRatingCount: 0,
    });
  });
});
