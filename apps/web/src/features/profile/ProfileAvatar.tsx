import { useState } from "react";
import { base } from "@/lib/http";

export function profileAvatarUrl(userId: string, path: unknown) {
  const suffix = `/users/${encodeURIComponent(userId)}/avatar`;
  return path === `/api/v1${suffix}` ? base + suffix : null;
}

export function ProfileAvatar({ name, url, className }: { name: string; url: string | null; className: string }) {
  const [failedUrl, setFailedUrl] = useState<string | null>(null);
  return (
    <span className={className} aria-hidden="true" data-profile-avatar>
      {url && url !== failedUrl ? (
        // Аватар выдаётся напрямую через API без кеширования.
        // eslint-disable-next-line @next/next/no-img-element
        <img src={url} alt="" onError={() => setFailedUrl(url)}
          style={{ minWidth: 0, minHeight: 0, width: "100%", height: "100%", objectFit: "cover", borderRadius: "inherit" }} />
      ) : name.trim().charAt(0).toLocaleUpperCase("ru-RU")}
    </span>
  );
}
