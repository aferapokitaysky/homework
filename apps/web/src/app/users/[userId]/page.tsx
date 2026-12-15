import type { Metadata } from "next";
import { PublicProfileRoute } from "@/features/profile/PublicProfileRoute";

export const metadata: Metadata = {
  title: "Профиль участника — Поруч",
  robots: { index: false, follow: false },
};

export default async function PublicProfilePage({ params }: { params: Promise<{ userId: string }> }) {
  const { userId } = await params;
  return <PublicProfileRoute userId={userId} />;
}
