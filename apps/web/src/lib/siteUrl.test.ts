import { afterEach, describe, expect, it, vi } from "vitest";
import { serverSiteUrl } from "./siteUrl";

afterEach(() => vi.unstubAllEnvs());

describe("serverSiteUrl", () => {
  it("uses the configured HTTP origin and ignores accidental path/query", () => {
    vi.stubEnv("SITE_URL", "https://events.example.test/app?preview=1");
    expect(serverSiteUrl().toString()).toBe("https://events.example.test/");
  });

  it("uses a local origin when configuration is missing or not HTTP", () => {
    vi.stubEnv("SITE_URL", "javascript:alert(1)");
    expect(serverSiteUrl().toString()).toBe("http://localhost:3000/");
  });
});
