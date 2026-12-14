import { describe, expect, it } from "vitest";
import { reportCountWord, reportStatusLabel, reportTargetLabel } from "./moderationPresentation";

describe("moderation presentation", () => {
  it("uses the API status values to show readable queue labels", () => {
    expect(reportStatusLabel("Open")).toBe("Открыта");
    expect(reportStatusLabel("Resolved")).toBe("Решена");
    expect(reportStatusLabel("Dismissed")).toBe("Отклонена");
  });

  it("labels report targets without inventing extra target types", () => {
    expect(reportTargetLabel("Event")).toBe("Событие");
    expect(reportTargetLabel("Profile")).toBe("Профиль");
  });

  it("declines report counts correctly in Russian", () => {
    expect([0, 1, 2, 5, 11, 21, 24, 112].map(reportCountWord)).toEqual([
      "жалоб", "жалоба", "жалобы", "жалоб", "жалоб", "жалоба", "жалобы", "жалоб",
    ]);
  });
});
