import "@fontsource-variable/manrope";
import type { Metadata } from "next";
import "maplibre-gl/dist/maplibre-gl.css";
import "./globals.css";
import { SiteFooter } from "@/features/legal/SiteFooter";
import { PushReadSync } from "@/features/notifications/PushReadSync";

export const metadata: Metadata = {
  title: "Поруч — события рядом",
  description: "Находите встречи, музыку и новые знакомства рядом с вами.",
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="ru">
      <body>
        <PushReadSync />
        {children}
        <SiteFooter />
      </body>
    </html>
  );
}
