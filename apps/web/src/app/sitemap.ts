import type { MetadataRoute } from "next";
import { eventSlug, parsePublicEvent } from "../features/events/publicEvent";
import { serverSiteUrl } from "../lib/siteUrl";

export const dynamic = "force-dynamic";
const revalidate = 3600;

const pageSize = 50;
const maxPages = 1000;

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const apiBase = (process.env.CORE_API_BASE_URL || "http://localhost:8080/api/v1").replace(/\/$/, "");
  const siteUrl = serverSiteUrl();
  const result: MetadataRoute.Sitemap = [
    { url: siteUrl.toString(), changeFrequency: "weekly", priority: 1 },
    ...["about", "support", "privacy", "terms", "cookies", "community-guidelines"].map((path) => ({
      url: new URL(`/${path}`, siteUrl).toString(),
      changeFrequency: "yearly" as const,
      priority: 0.3,
    })),
  ];

  for (let page = 1; page <= maxPages; page += 1) {
    const response = await fetch(`${apiBase}/events?page=${page}&pageSize=${pageSize}`, {
      headers: { Accept: "application/json" },
      next: { revalidate },
      signal: AbortSignal.timeout(10000),
    });
    if (!response.ok) throw new Error(`Core API sitemap request failed with ${response.status}`);

    const payload: unknown = await response.json();
    if (!payload || typeof payload !== "object" || Array.isArray(payload)) break;
    const record = payload as Record<string, unknown>;
    const items = Array.isArray(record.items) ? record.items : [];
    for (const value of items) {
      const event = parsePublicEvent(value);
      if (!event) continue;
      result.push({
        url: new URL(`/events/${eventSlug(event.title, event.id)}`, siteUrl).toString(),
        changeFrequency: "weekly",
        priority: 0.7,
      });
    }

    const total = typeof record.total === "number" && Number.isFinite(record.total) ? record.total : items.length;
    if (items.length < pageSize || page * pageSize >= total) break;
  }

  return result;
}
