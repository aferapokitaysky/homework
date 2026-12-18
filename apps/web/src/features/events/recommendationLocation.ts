export function recommendationLocationQuery(location: [number, number] | null) {
  if (!location || !Number.isFinite(location[0]) || !Number.isFinite(location[1])
    || Math.abs(location[0]) > 180 || Math.abs(location[1]) > 90) return "";

  // Для подбора достаточно приблизительного положения.
  return `?latitude=${location[1].toFixed(2)}&longitude=${location[0].toFixed(2)}`;
}
