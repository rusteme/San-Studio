"use client";

import { useEffect, useState } from "react";
import Script from "next/script";
import { ShieldCheck } from "lucide-react";
import type { Locale } from "@/lib/i18n";

interface Props {
  locale: Locale;
  ga4Id: string | null;
  metaPixelId: string | null;
}

export function AnalyticsConsentBanner({ locale, ga4Id, metaPixelId }: Props) {
  const [consent, setConsent] = useState<"unknown" | "granted" | "denied">("unknown");

  useEffect(() => {
    const saved = window.localStorage.getItem("san_cookie_consent");
    if (saved === "granted" || saved === "denied") {
      setConsent(saved);
    }
  }, []);

  async function decide(granted: boolean) {
    const state = granted ? "granted" : "denied";
    setConsent(state);
    window.localStorage.setItem("san_cookie_consent", state);
    try {
      await fetch("/api/consent", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ consentType: "analytics_cookies", granted }),
      });
    } catch {
      // non-blocking
    }
  }

  return (
    <>
      {consent === "granted" && ga4Id && (
        <>
          <Script src={`https://www.googletagmanager.com/gtag/js?id=${ga4Id}`} strategy="afterInteractive" />
          <Script id="san-ga4-init" strategy="afterInteractive">
            {`window.dataLayer = window.dataLayer || [];
              function gtag(){dataLayer.push(arguments);}
              gtag('js', new Date());
              gtag('config', '${ga4Id}', { anonymize_ip: true });`}
          </Script>
        </>
      )}
      {consent === "granted" && metaPixelId && (
        <Script id="san-meta-pixel" strategy="afterInteractive">
          {`!function(f,b,e,v,n,t,s){if(f.fbq)return;n=f.fbq=function(){n.callMethod?
            n.callMethod.apply(n,arguments):n.queue.push(arguments)};if(!f._fbq)f._fbq=n;
            n.push=n;n.loaded=!0;n.version='2.0';n.queue=[];t=b.createElement(e);t.async=!0;
            t.src=v;s=b.getElementsByTagName(e)[0];s.parentNode.insertBefore(t,s)}
            (window,document,'script','https://connect.facebook.net/en_US/fbevents.js');
            fbq('init', '${metaPixelId}');
            fbq('track', 'PageView');`}
        </Script>
      )}

      {consent === "unknown" && (
        <div
          role="dialog"
          aria-label="Cookie consent"
          className="fixed bottom-20 left-4 right-4 z-40 mx-auto max-w-xl rounded-2xl border border-[#A99B89]/40 bg-[#292522] p-4 text-[#FAF7F2] shadow-2xl md:bottom-6 md:left-6 md:right-auto"
        >
          <div className="flex items-start gap-3">
            <ShieldCheck className="mt-0.5 h-5 w-5 shrink-0 text-[#C69C88]" />
            <div className="space-y-2 text-xs leading-relaxed">
              <p className="font-medium text-[#E8D9CA]">
                {locale === "kk"
                  ? "Дербес деректер және cookie келісімі (ҚР Заңына сәйкес)"
                  : "Согласие на cookie и обработку данных (согласно закону РК)"}
              </p>
              <p className="text-[#FAF7F2]/80">
                {locale === "kk"
                  ? "Біз сессия қауіпсіздігі үшін міндетті cookie қолданамыз. Аналитика (GA4 / Meta Pixel) тек сіздің келісіміңізбен қосылады, интимді процедура деректері жарнама жүйелеріне жіберілмейді."
                  : "Мы используем обязательные cookie для безопасности записи. Аналитика включается только с вашего согласия; данные о деликатных процедурах никогда не передаются в рекламные сети."}
              </p>
              <div className="flex flex-wrap gap-2 pt-1">
                <button
                  onClick={() => decide(true)}
                  className="rounded-full bg-[#C69C88] px-4 py-1.5 text-xs font-semibold text-[#292522] transition hover:bg-[#E8D9CA]"
                >
                  {locale === "kk" ? "Келісемін" : "Принять"}
                </button>
                <button
                  onClick={() => decide(false)}
                  className="rounded-full border border-[#A99B89]/50 px-4 py-1.5 text-xs font-medium text-[#FAF7F2] transition hover:bg-white/10"
                >
                  {locale === "kk" ? "Тек міндетті" : "Только обязательные"}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
