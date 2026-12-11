import type { Metadata } from "next";
import "@fontsource/manrope/400.css";
import "@fontsource/manrope/500.css";
import "@fontsource/manrope/600.css";
import "@fontsource/manrope/700.css";
import "@fontsource/cormorant-garamond/400.css";
import "@fontsource/cormorant-garamond/500.css";
import "@fontsource/cormorant-garamond/600.css";
import "@fontsource/cormorant-garamond/700.css";
import "@fontsource/cormorant-garamond/400-italic.css";
import "./globals.css";

const siteUrl = process.env.NEXT_PUBLIC_SITE_URL || "http://localhost:3000";

export const metadata: Metadata = {
  metadataBase: new URL(siteUrl),
  title: {
    default: "SÄN STUDIO · Премиум депиляция, шугаринг және лазерлік эпиляция | Алматы",
    template: "%s | SÄN STUDIO",
  },
  description:
    "Алматыдағы премиум депиляция студиясы: органикалық шугаринг, италиялық полимерлі балауыз, сапфирлі диодты лазер 808 нм және тері күтімі. Онлайн жазылу 24/7.",
  keywords: [
    "депиляция Алматы",
    "шугаринг Алматы",
    "лазерная эпиляция Алматы",
    "восковая депиляция",
    "эпиляция студиясы",
    "SÄN Studio",
  ],
  openGraph: {
    type: "website",
    locale: "kk_KZ",
    alternateLocale: ["ru_RU"],
    siteName: "SÄN STUDIO",
    title: "SÄN STUDIO · Жібектей мінсіз тері эстетикасы",
    description: "Шугаринг, балауыз депиляциясы және сапфирлі диодты лазер 808 нм. Онлайн жазылу және интерактивті дене картасы.",
    images: ["/images/studio-reception.webp"],
  },
  robots: {
    index: true,
    follow: true,
  },
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="kk">
      <body className="min-h-screen bg-[#FAF7F2] text-[#292522] selection:bg-[#C69C88]/30">
        {children}
      </body>
    </html>
  );
}
