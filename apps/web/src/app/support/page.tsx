import type { Metadata } from "next";
import { LegalPage, SupportContact } from "@/features/legal/LegalPage";
import type { LegalDocument } from "@/features/legal/legalDocuments";

export const metadata: Metadata = {
  title: "Поддержка — Поруч",
  description: "Как связаться с владельцем сервиса и запросить работу с персональными данными.",
};

const document: LegalDocument = {
  title: "Поддержка",
  summary: "Помощь по аккаунту, событиям, жалобам и запросам о персональных данных.",
  sections: [
    { title: "Запросы о данных", paragraphs: ["Чтобы запросить копию данных, исправить неточность или попросить удалить аккаунт, обратитесь к владельцу сервиса. Самообслуживание для экспорта и удаления пока не реализовано."] },
    { title: "Если возникла проблема", paragraphs: ["Опишите, что произошло, и укажите ссылку на событие или приблизительное время. Не отправляйте пароль, коды входа и полные данные банковских карт."] },
  ],
};

export default function SupportPage() {
  return <LegalPage path="/support" document={document} introduction={<SupportContact />} />;
}
