export type PublicPageShareMethods = {
  share?: (details: { title: string; url: string }) => Promise<void>;
  copy?: (url: string) => Promise<void>;
};

export type PublicPageShareResult = "shared" | "copied" | "cancelled" | "failed";

export async function sharePublicPage(
  title: string,
  url: string,
  methods: PublicPageShareMethods,
): Promise<PublicPageShareResult> {
  if (methods.share) {
    try {
      await methods.share({ title, url });
      return "shared";
    } catch (error) {
      if (isShareCancellation(error)) return "cancelled";
    }
  }

  if (!methods.copy) return "failed";

  try {
    await methods.copy(url);
    return "copied";
  } catch {
    return "failed";
  }
}

function isShareCancellation(error: unknown): boolean {
  return error instanceof Error && error.name === "AbortError";
}
