import type { Metadata } from "next";
import { LegalPage, SupportContact } from "@/features/legal/LegalPage";
import { termsDocument } from "@/features/legal/legalDocuments";

export const metadata: Metadata = {
  title: "Условия использования — Поруч",
  description: "Условия аккаунта, событий и общения на платформе Поруч.",
};

export default function TermsPage() {
  return <LegalPage path="/terms" document={termsDocument}><SupportContact /></LegalPage>;
}
