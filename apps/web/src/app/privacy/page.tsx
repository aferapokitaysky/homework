import type { Metadata } from "next";
import { LegalPage, SupportContact } from "@/features/legal/LegalPage";
import { privacyDocument } from "@/features/legal/legalDocuments";

export const metadata: Metadata = {
  title: "Конфиденциальность — Поруч",
  description: "Какие данные использует Поруч и как запросить доступ, исправление или удаление.",
};

export default function PrivacyPage() {
  return <LegalPage path="/privacy" document={privacyDocument}><SupportContact /></LegalPage>;
}
