import type { LocalEvent } from "@/lib/events";

export function findOpenEvent(events: LocalEvent[], id: string | null, snapshot: LocalEvent | null): LocalEvent | null {
  if (!id) return null;
  return events.find(event => event.id === id) ?? (snapshot?.id === id ? snapshot : null);
}

export function appendEventPage(current: LocalEvent[], incoming: LocalEvent[]): LocalEvent[] {
  const ids = new Set(current.map(event => event.id));
  const result = [...current];
  for (const event of incoming) {
    if (ids.has(event.id)) continue;
    ids.add(event.id);
    result.push(event);
  }
  return result;
}
