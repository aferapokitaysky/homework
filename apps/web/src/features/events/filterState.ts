export function countActiveFilters({ day, category, recommended, sort }: {
  day: string;
  category: string;
  recommended: boolean;
  sort: "earliest" | "latest";
}) {
  return Number(Boolean(day)) + Number(category !== "Все события")
    + Number(recommended) + Number(!recommended && sort !== "earliest");
}
