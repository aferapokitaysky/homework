import type { Metadata } from "next";
import { ProfileRoute } from "@/features/profile/ProfileRoute";

export const metadata: Metadata = {
  title: "Ваш профиль — Поруч",
  robots: { index: false, follow: false },
};

export default function ProfilePage() {
  return <ProfileRoute />;
}
