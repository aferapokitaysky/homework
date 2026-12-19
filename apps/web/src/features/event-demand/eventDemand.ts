export const demandCategories = {
  music: "Музыка",
  sport: "Спорт",
  it: "IT",
  food: "Еда",
  art: "Искусство",
  party: "Вечеринки",
  festival: "Фестивали",
  gathering: "Встречи",
} as const;

export type DemandCategory = keyof typeof demandCategories;

export type EventDemand = {
  id: string;
  title: string;
  category: DemandCategory;
  city: string;
  voteCount: number;
  hasVoted: boolean;
  createdAt: string;
};

export type DemandPage = {
  items: EventDemand[];
  page: number;
  pageSize: number;
  total: number;
};

export function parseEventDemand(value: unknown): EventDemand | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;

  const record = value as Record<string, unknown>;
  const category = typeof record.category === "string" ? record.category : "";
  const createdAt = typeof record.createdAt === "string" ? record.createdAt : "";
  if (
    typeof record.id !== "string" || !record.id ||
    typeof record.title !== "string" || !record.title.trim() ||
    !Object.hasOwn(demandCategories, category) ||
    typeof record.city !== "string" || !record.city.trim() ||
    typeof record.voteCount !== "number" || !Number.isSafeInteger(record.voteCount) || record.voteCount < 0 ||
    typeof record.hasVoted !== "boolean" ||
    !Number.isFinite(Date.parse(createdAt))
  ) return null;

  return {
    id: record.id,
    title: record.title.trim(),
    category: category as DemandCategory,
    city: record.city.trim(),
    voteCount: record.voteCount,
    hasVoted: record.hasVoted,
    createdAt,
  };
}

export function parseDemandPage(value: unknown): DemandPage {
  if (!value || typeof value !== "object" || Array.isArray(value) || !("items" in value) || !Array.isArray(value.items)) {
    throw new Error("Не удалось прочитать список идей.");
  }
  const record = value as Record<string, unknown>;
  const items = mergeDemandPages([], value.items.map(parseEventDemand).filter((item): item is EventDemand => item !== null));

  return {
    items,
    page: typeof record.page === "number" && Number.isSafeInteger(record.page) && record.page > 0 ? record.page : 1,
    pageSize: typeof record.pageSize === "number" && Number.isSafeInteger(record.pageSize) && record.pageSize > 0 ? record.pageSize : 20,
    total: typeof record.total === "number" && Number.isSafeInteger(record.total) && record.total >= 0 ? record.total : items.length,
  };
}

export function mergeDemandPages(current: EventDemand[], incoming: EventDemand[]): EventDemand[] {
  const seen = new Set(current.map(item => item.id));
  const result = [...current];
  for (const item of incoming) {
    if (seen.has(item.id)) continue;
    seen.add(item.id);
    result.push(item);
  }
  return result;
}

export function buildDemandQuery(city: string, category: DemandCategory | "all", page: number): URLSearchParams {
  const params = new URLSearchParams({ page: String(Math.max(1, Math.floor(page))), pageSize: "20" });
  const normalizedCity = city.trim();
  if (normalizedCity) params.set("city", normalizedCity);
  if (category !== "all") params.set("category", category);
  return params;
}

export function validateDemandDraft(input: { title: string; city: string }): Partial<Record<"title" | "city", string>> {
  const title = input.title.trim();
  const city = input.city.trim();
  const errors: Partial<Record<"title" | "city", string>> = {};
  if (title.length < 3 || title.length > 120) errors.title = "Название должно содержать от 3 до 120 символов.";
  if (city.length < 2 || city.length > 80) errors.city = "Укажите город (от 2 до 80 символов).";
  return errors;
}

export function toggleDemandVote(demand: EventDemand): EventDemand {
  const hasVoted = !demand.hasVoted;
  return { ...demand, hasVoted, voteCount: Math.max(0, demand.voteCount + (hasVoted ? 1 : -1)) };
}
