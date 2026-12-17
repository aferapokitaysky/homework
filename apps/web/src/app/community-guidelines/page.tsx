import type { Metadata } from "next";
import { LegalPage, SupportContact } from "@/features/legal/LegalPage";
import { communityDocument } from "@/features/legal/legalDocuments";

export const metadata: Metadata = {
  title: "Правила сообщества — Поруч",
  description: "Правила создания событий, общения, жалоб и модерации в Поруч.",
};

export default function CommunityGuidelinesPage() {
  return <LegalPage path="/community-guidelines" document={communityDocument}><SupportContact /></LegalPage>;
}
