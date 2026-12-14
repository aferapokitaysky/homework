const fallbackUrl = new URL("http://localhost:3000");

export function serverSiteUrl(): URL {
  const configured = process.env.SITE_URL;
  if (!configured) return fallbackUrl;

  try {
    const url = new URL(configured);
    if (url.protocol !== "http:" && url.protocol !== "https:") return fallbackUrl;
    return new URL(url.origin);
  } catch {
    return fallbackUrl;
  }
}
