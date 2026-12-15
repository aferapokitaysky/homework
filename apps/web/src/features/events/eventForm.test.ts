import { describe, expect, it } from "vitest";
import { prepareEventPayload, type EventFormValues } from "./eventForm";

const values: EventFormValues = {
  title: "  Вечерняя прогулка  ",
  description: "  Встречаемся у фонтана.  ",
  category: "gathering",
  visibility: "Private",
  startsAt: "2026-06-01T18:00",
  endsAt: "2026-06-01T20:00",
  capacity: "12",
  venue: "  Площадь  ",
};
const now = Date.parse("2026-05-01T00:00:00Z");

describe("event form payload", () => {
  it("normalizes form values and converts the event time to UTC", () => {
    const result = prepareEventPayload(values, [30.52, 50.45], { latitude: "", longitude: "" }, false, now);

    expect(result.error).toBeNull();
    expect(result.payload).toMatchObject({
      title: "Вечерняя прогулка",
      description: "Встречаемся у фонтана.",
      visibility: "Private",
      capacity: 12,
      venue: "Площадь",
      latitude: 50.45,
      longitude: 30.52,
    });
    expect(Date.parse(result.payload!.startsAt)).toBe(new Date("2026-06-01T18:00").getTime());
  });

  it("rejects invalid date ranges and malformed coordinates", () => {
    expect(prepareEventPayload({ ...values, endsAt: values.startsAt }, [30, 50], { latitude: "", longitude: "" }, false, now).error)
      .toContain("окончание позже");
    expect(prepareEventPayload(values, null, { latitude: "", longitude: "30" }, true, now).error)
      .toBe("Укажите широту и долготу.");
    expect(prepareEventPayload(values, [300, 50], { latitude: "", longitude: "" }, false, now).error)
      .toContain("координаты");
  });

  it("requires selecting a new point after changing the venue text", () => {
    const result = prepareEventPayload(
      { ...values, venue: "Новая улица, Кременчук" },
      null,
      { latitude: "", longitude: "" },
      false,
      now,
    );

    expect(result.payload).toBeNull();
    expect(result.error).toBe("Отметьте место на карте или укажите корректные координаты.");
  });

  it("accepts the coordinates restored from a newly selected address", () => {
    const result = prepareEventPayload(
      { ...values, venue: "Новая улица, Кременчук" },
      [33.4149, 49.0628],
      { latitude: "", longitude: "" },
      false,
      now,
    );

    expect(result.payload).toMatchObject({ venue: "Новая улица, Кременчук", latitude: 49.0628, longitude: 33.4149 });
    expect(result.error).toBeNull();
  });

  it("accepts valid manually entered coordinates after changing the address", () => {
    const result = prepareEventPayload(
      { ...values, venue: "Новое место" },
      null,
      { latitude: "49.0628", longitude: "33.4149" },
      true,
      now,
    );

    expect(result.payload).toMatchObject({ venue: "Новое место", latitude: 49.0628, longitude: 33.4149 });
    expect(result.error).toBeNull();
  });

  it("rejects whitespace-only names and invalid capacity", () => {
    expect(prepareEventPayload({ ...values, title: "   " }, [30, 50], { latitude: "", longitude: "" }, false, now).error)
      .toContain("от 3 до 120");
    expect(prepareEventPayload({ ...values, capacity: "0" }, [30, 50], { latitude: "", longitude: "" }, false, now).error)
      .toContain("Количество мест");
  });
});
