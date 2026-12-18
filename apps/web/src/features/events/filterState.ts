export function countActiveFilters({ day, category, recommended, sort }: {
  day: string;
  category: string;
  recommended: boolean;
  sort: "earliest" | "latest";
}) {
  return Number(Boolean(day)) + Number(category !== "Все события")
    + Number(recommended) + Number(!recommended && sort !== "earliest");
}
export function localDateOffset(offset: number, now = new Date()) {
  const date = new Date(now.getFullYear(), now.getMonth(), now.getDate() + offset);
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
}
