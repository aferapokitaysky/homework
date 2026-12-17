import { expect, it } from "vitest";
import { appendEventPage, findOpenEvent } from "./eventSelection";
import type { LocalEvent } from "@/lib/events";

const event: LocalEvent = {
  id: "event-1", title: "Встреча", description: "", category: "Встречи",
  startsAt: "2026-12-20T18:00:00Z", venue: "Киев", latitude: 50.45, longitude: 30.52,
  attendees: 0, visibility: "public", isSaved: false,
};

it("сохраняет открытые детали при обновлении области карты", () => {
  expect(findOpenEvent([], event.id, event)).toBe(event);
  expect(findOpenEvent([], "event-2", event)).toBeNull();
  expect(findOpenEvent([], null, event)).toBeNull();
});

it("использует свежие данные, если событие осталось в выдаче", () => {
  const updated = { ...event, attendees: 3 };
  expect(findOpenEvent([updated], event.id, event)).toBe(updated);
});

it("не дублирует события при пересечении страниц", () => {
  const second = { ...event, id: "event-2" };
  expect(appendEventPage([event], [event, second, second])).toEqual([event, second]);
});
