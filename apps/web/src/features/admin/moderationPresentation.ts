import type { Report } from "./reports";

export function reportStatusLabel(status: Report["status"]) {
  if (status === "Open") return "Открыта";
  return status === "Resolved" ? "Решена" : "Отклонена";
}

export function reportTargetLabel(targetType: Report["targetType"]) {
  return targetType === "Event" ? "Событие" : "Профиль";
}

export function reportCountWord(count: number) {
  const lastTwo = count % 100;
  const last = count % 10;
  if (lastTwo >= 11 && lastTwo <= 14) return "жалоб";
  if (last === 1) return "жалоба";
  if (last >= 2 && last <= 4) return "жалобы";
  return "жалоб";
}
