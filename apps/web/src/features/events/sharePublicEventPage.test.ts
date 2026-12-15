import { describe, expect, it, vi } from "vitest";
import { sharePublicPage } from "./sharePublicEventPage";

describe("sharing a public event page", () => {
  it("uses the native share action when it succeeds", async () => {
    const share = vi.fn().mockResolvedValue(undefined);
    const copy = vi.fn();

    await expect(sharePublicPage("Вечер музыки", "https://example.test/events/music", { share, copy })).resolves.toBe("shared");
    expect(share).toHaveBeenCalledWith({ title: "Вечер музыки", url: "https://example.test/events/music" });
    expect(copy).not.toHaveBeenCalled();
  });

  it("copies the link when native sharing is unavailable or fails", async () => {
    const copy = vi.fn().mockResolvedValue(undefined);
    const share = vi.fn().mockRejectedValue(new Error("unsupported"));

    await expect(sharePublicPage("Вечер музыки", "https://example.test/events/music", { share, copy })).resolves.toBe("copied");
    expect(copy).toHaveBeenCalledWith("https://example.test/events/music");
    await expect(sharePublicPage("Вечер музыки", "https://example.test/events/music", { copy })).resolves.toBe("copied");
  });

  it("does not copy after the user closes the native share sheet", async () => {
    const error = new Error("cancelled");
    error.name = "AbortError";
    const copy = vi.fn();

    await expect(sharePublicPage("Вечер музыки", "https://example.test/events/music", {
      share: vi.fn().mockRejectedValue(error),
      copy,
    })).resolves.toBe("cancelled");
    expect(copy).not.toHaveBeenCalled();
  });

  it("reports when sharing and copying are both unavailable", async () => {
    await expect(sharePublicPage("Вечер музыки", "https://example.test/events/music", {})).resolves.toBe("failed");
    await expect(sharePublicPage("Вечер музыки", "https://example.test/events/music", {
      copy: vi.fn().mockRejectedValue(new Error("permission denied")),
    })).resolves.toBe("failed");
  });
});
