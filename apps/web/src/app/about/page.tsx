import type { Metadata } from "next";
import { LegalPage, SupportContact } from "@/features/legal/LegalPage";
import type { LegalDocument } from "@/features/legal/legalDocuments";

export const metadata: Metadata = {
  title: "О сервисе — Поруч",
  description: "Поруч помогает находить локальные события и встречаться офлайн.",
};

const document: LegalDocument = {
  title: "О сервисе",
  summary: "Поруч помогает превратить идею встречи в конкретный план.",
  sections: [
    { title: "Что можно делать", paragraphs: ["Находить события рядом, создавать открытые или закрытые встречи, отправлять заявки, приглашать знакомых и обсуждать детали с участниками."] },
    { title: "Карта и место встречи", paragraphs: ["События можно искать по карте и адресу. Место встречи относится к событию: сервис не показывает другим пользователям текущую геолокацию посетителя."] },
    { title: "Состояние проекта", paragraphs: ["Сервис находится в разработке. Часть возможностей может быть недоступна, а юридические документы и контакты владельца должны быть подтверждены до публичного запуска."] },
  ],
};

export default function AboutPage() {
  return <LegalPage path="/about" document={document}><SupportContact /></LegalPage>;
}
