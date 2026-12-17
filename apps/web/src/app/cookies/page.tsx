import type { Metadata } from "next";
import { LegalPage } from "@/features/legal/LegalPage";
import { cookiesDocument } from "@/features/legal/legalDocuments";

export const metadata: Metadata = {
  title: "Cookies — Поруч",
  description: "Какие cookies нужны для входа и защиты действий на сайте.",
};

export default function CookiesPage() {
  return <LegalPage path="/cookies" document={cookiesDocument} />;
}
