"use client";

import { useState } from "react";
import Link from "next/link";
import { motion } from "framer-motion";
import {
  AlertCircle,
  ArrowRight,
  Award,
  BookOpen,
  Calendar,
  Check,
  ChevronDown,
  Clock,
  Copy,
  Gift,
  Heart,
  Home,
  Instagram,
  Layers,
  MapPin,
  MessageCircle,
  Phone,
  ShieldCheck,
  Sparkles,
  Star,
  Tag,
  User,
  X,
} from "lucide-react";
import { Locale, UI_COPY } from "@/lib/i18n";
import { formatKzt } from "@/lib/timezone";
import { BodyZoneItem, getZonePrice, InteractiveBodyMap, MethodType } from "./InteractiveBodyMap";
import { BookingWizard, CategoryItem, ServiceItem, StaffItem } from "./BookingWizard";
import { AiConsultantWidget } from "./AiConsultantWidget";
import { AnalyticsConsentBanner } from "./AnalyticsConsentBanner";

export interface CatalogPayload {
  branches: Array<{
    id: string;
    name_kk: string;
    name_ru: string;
    address_kk: string;
    address_ru: string;
    phone: string;
    whatsapp_number: string;
    instagram_handle: string;
    open_time: string;
    close_time: string;
  }>;
  categories: CategoryItem[];
  services: Array<
    ServiceItem & {
      prep_rules_kk: string;
      prep_rules_ru: string;
      contraindications_kk: string;
      contraindications_ru: string;
      aftercare_kk: string;
      aftercare_ru: string;
    }
  >;
  bodyZones: BodyZoneItem[];
  staff: StaffItem[];
  packages: Array<{
    id: string;
    slug: string;
    name_kk: string;
    name_ru: string;
    description_kk: string;
    description_ru: string;
    zone_codes_json: string;
    method: MethodType;
    regular_price_kzt: number;
    package_price_kzt: number;
    duration_minutes: number;
  }>;
  memberships: Array<{
    id: string;
    slug: string;
    name_kk: string;
    name_ru: string;
    description_kk: string;
    description_ru: string;
    total_sessions: number;
    validity_days: number;
    price_kzt: number;
    discount_percent: number;
  }>;
  promotions: Array<{
    id: string;
    code: string;
    title_kk: string;
    title_ru: string;
    description_kk: string;
    description_ru: string;
    discount_type: "percent" | "fixed";
    discount_value: number;
    min_order_kzt: number;
  }>;
  reviews: Array<{
    id: string;
    author_name: string;
    rating: number;
    comment: string;
    admin_reply: string | null;
    created_at: string;
  }>;
  siteContent: Record<string, { kk: string; ru: string }>;
  analytics: {
    ga4MeasurementId: string | null;
    metaPixelId: string | null;
  };
  aiConfigured: boolean;
}

export function HomeClient({ data }: { data: CatalogPayload }) {
  const [locale, setLocale] = useState<Locale>("kk");
  const t = UI_COPY[locale];

  const [activeCategorySlug, setActiveCategorySlug] = useState<string>("all");
  const [selectedZoneIds, setSelectedZoneIds] = useState<string[]>([]);
  const [calcMethod, setCalcMethod] = useState<MethodType>("sugaring");
  const [preselectedServiceId, setPreselectedServiceId] = useState<string>(data.services[0]?.id || "");
  const [preselectedStaffId, setPreselectedStaffId] = useState<string>(data.staff[0]?.id || "");
  const [preselectedPromoCode, setPreselectedPromoCode] = useState<string>("");

  const [detailService, setDetailService] = useState<CatalogPayload["services"][number] | null>(null);
  const [openFaq, setOpenFaq] = useState<number | null>(0);
  const [activeArticle, setActiveArticle] = useState<{
    id: string;
    tag: string;
    title: string;
    excerpt: string;
    body: string;
  } | null>(null);
  const [copiedCode, setCopiedCode] = useState<string | null>(null);
  const [privacyModalOpen, setPrivacyModalOpen] = useState(false);

  // Gift Certificate state
  const [giftAmount, setGiftAmount] = useState<number>(20000);
  const [giftBuyer, setGiftBuyer] = useState("");
  const [giftPhone, setGiftPhone] = useState("+7 ");
  const [giftRecipient, setGiftRecipient] = useState("");
  const [giftMsg, setGiftMsg] = useState("");
  const [giftResult, setGiftResult] = useState<{ code: string; amountKzt: number } | null>(null);
  const [giftLoading, setGiftLoading] = useState(false);

  // WhatsApp quick message
  const [waCustomMsg, setWaCustomMsg] = useState("");

  const branch = data.branches[0];
  const sc = (key: string, fallback: string) => data.siteContent[key]?.[locale] || fallback;

  function toggleZone(zoneId: string) {
    setSelectedZoneIds((prev) => (prev.includes(zoneId) ? prev.filter((id) => id !== zoneId) : [...prev, zoneId]));
  }

  function jumpToBooking(opts?: { serviceId?: string; staffId?: string; promoCode?: string; zoneCodes?: string[]; method?: MethodType }) {
    if (opts?.serviceId) setPreselectedServiceId(opts.serviceId);
    if (opts?.staffId) setPreselectedStaffId(opts.staffId);
    if (opts?.promoCode) setPreselectedPromoCode(opts.promoCode);
    if (opts?.method) {
      setCalcMethod(opts.method);
      const cat = data.categories.find((c) => c.slug === opts.method);
      const matchingSrv = data.services.find((s) => s.category_id === cat?.id);
      if (matchingSrv) setPreselectedServiceId(matchingSrv.id);
    }
    if (opts?.zoneCodes) {
      const matchedIds = data.bodyZones.filter((z) => opts.zoneCodes?.includes(z.code)).map((z) => z.id);
      setSelectedZoneIds(matchedIds);
    }
    document.getElementById("booking")?.scrollIntoView({ behavior: "smooth" });
  }

  const filteredServices =
    activeCategorySlug === "all"
      ? data.services
      : data.services.filter((s) => {
          const cat = data.categories.find((c) => c.id === s.category_id);
          return cat?.slug === activeCategorySlug;
        });

  // Calculator totals
  const calcSelectedZones = data.bodyZones.filter((z) => selectedZoneIds.includes(z.id));
  const calcSubtotal = calcSelectedZones.reduce((sum, z) => sum + getZonePrice(z, calcMethod), 0);
  const calcDiscount = calcSelectedZones.length >= 3 ? Math.round(calcSubtotal * 0.1) : 0;
  const calcTotal = calcSubtotal - calcDiscount;
  const calcDuration = calcSelectedZones.reduce((sum, z) => sum + z.duration_minutes, 0);

  async function issueGiftCertificate(e: React.FormEvent) {
    e.preventDefault();
    setGiftLoading(true);
    try {
      const res = await fetch("/api/gift-certificates", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          amountKzt: giftAmount,
          purchaserName: giftBuyer,
          purchaserPhone: giftPhone,
          recipientName: giftRecipient,
          recipientMessage: giftMsg,
        }),
      });
      const json = await res.json();
      if (res.ok) {
        setGiftResult({ code: json.code, amountKzt: json.amountKzt });
      }
    } finally {
      setGiftLoading(false);
    }
  }

  const whatsappDigits = branch?.whatsapp_number || sc("contact_whatsapp", "77000000000").replace(/\D/g, "");
  const defaultWaText =
    locale === "kk"
      ? "Сәлеметсіз бе! SÄN Studio процедурасына жазылғым келеді."
      : "Здравствуйте! Хочу записаться на процедуру в SÄN Studio.";

  return (
    <div id="top" className="min-h-screen bg-[#FAF7F2] pb-20 text-[#292522] md:pb-0">
      {/* 1. HEADER */}
      <header className="sticky top-0 z-40 border-b border-[#E8D9CA]/80 bg-[#FAF7F2]/90 backdrop-blur-md">
        <div className="mx-auto flex max-w-7xl items-center justify-between px-4 py-3.5 sm:px-6 lg:px-8">
          <a href="#top" className="flex items-center gap-2.5">
            <img src="/images/feather-accent.png" alt="SÄN Studio" className="h-8 w-8 rounded-full object-contain" />
            <div>
              <span className="font-serif-display text-xl font-semibold tracking-wider text-[#292522]">
                {sc("studio_name", "SÄN STUDIO")}
              </span>
              <p className="hidden text-[10px] uppercase tracking-[0.2em] text-[#A99B89] sm:block">
                Organic Depilation &amp; Laser
              </p>
            </div>
          </a>

          <nav className="hidden items-center gap-6 text-xs font-medium tracking-wide lg:flex">
            <a href="#services" className="hover:text-[#C69C88]">{t.nav.services}</a>
            <a href="#body-map" className="hover:text-[#C69C88]">{t.nav.bodyMap}</a>
            <a href="#packages" className="hover:text-[#C69C88]">{t.nav.packages}</a>
            <a href="#specialists" className="hover:text-[#C69C88]">{t.nav.specialists}</a>
            <a href="#promotions" className="hover:text-[#C69C88]">{t.nav.promos}</a>
            <a href="#contacts" className="hover:text-[#C69C88]">{locale === "kk" ? "Байланыс" : "Контакты"}</a>
          </nav>

          <div className="flex items-center gap-2 sm:gap-3">
            {/* Bilingual KK / RU Toggle */}
            <div className="inline-flex rounded-full border border-[#A99B89]/40 bg-white/70 p-0.5 text-[11px] font-semibold">
              <button
                type="button"
                onClick={() => setLocale("kk")}
                className={`rounded-full px-2.5 py-1 transition ${
                  locale === "kk" ? "bg-[#292522] text-[#FAF7F2]" : "text-[#A99B89]"
                }`}
              >
                ҚАЗ
              </button>
              <button
                type="button"
                onClick={() => setLocale("ru")}
                className={`rounded-full px-2.5 py-1 transition ${
                  locale === "ru" ? "bg-[#292522] text-[#FAF7F2]" : "text-[#A99B89]"
                }`}
              >
                РУС
              </button>
            </div>

            <Link
              href="/portal"
              className="hidden rounded-full border border-[#A99B89]/50 px-3.5 py-1.5 text-xs font-medium text-[#292522] hover:bg-[#E8D9CA]/50 sm:inline-flex"
            >
              {t.nav.portal}
            </Link>

            <a
              href="#booking"
              className="rounded-full bg-[#292522] px-4 py-2 text-xs font-semibold text-[#FAF7F2] transition hover:bg-[#C69C88] hover:text-[#292522]"
            >
              {t.nav.booking}
            </a>
          </div>
        </div>
      </header>

      {/* 2. PREMIUM HERO SECTION */}
      <section className="relative overflow-hidden border-b border-[#E8D9CA]">
        <div className="mx-auto grid max-w-7xl items-center gap-10 px-4 py-12 sm:px-6 lg:grid-cols-12 lg:px-8 lg:py-20">
          <motion.div
            initial={{ opacity: 0, y: 18 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.6 }}
            className="space-y-6 lg:col-span-6"
          >
            <p className="inline-flex items-center gap-2 rounded-full border border-[#C69C88]/50 bg-[#E8D9CA]/50 px-4 py-1.5 text-[11px] font-semibold uppercase tracking-[0.2em] text-[#292522]">
              <Sparkles className="h-3.5 w-3.5 text-[#C69C88]" />
              {sc("hero_eyebrow", "АЛМАТЫ · ПРЕМИУМ ЭПИЛЯЦИЯ СТУДИЯСЫ")}
            </p>

            <h1 className="font-serif-display text-4xl font-medium leading-[1.08] tracking-tight text-[#292522] sm:text-5xl lg:text-6xl">
              {sc("hero_title", "Жібектей мінсіз тері — нәзік күтім өнері")}
            </h1>

            <p className="max-w-xl text-base leading-relaxed text-[#292522]/75 sm:text-lg">
              {sc(
                "hero_subtitle",
                "Табиғи қант пастасы, италиялық полимерлі балауыз және ауыртпайтын диодты лазер 808 нм."
              )}
            </p>

            <div className="flex flex-wrap gap-3 pt-2">
              <a
                href="#booking"
                className="inline-flex items-center gap-2 rounded-full bg-[#292522] px-7 py-4 text-sm font-semibold text-[#FAF7F2] shadow-md transition hover:bg-[#C69C88] hover:text-[#292522]"
              >
                {t.hero.ctaPrimary}
                <ArrowRight className="h-4 w-4" />
              </a>
              <a
                href="#body-map"
                className="inline-flex items-center gap-2 rounded-full border border-[#A99B89] bg-white/70 px-7 py-4 text-sm font-semibold text-[#292522] transition hover:bg-[#E8D9CA]/50"
              >
                {t.hero.ctaSecondary}
              </a>
            </div>

            <div className="grid grid-cols-1 gap-2.5 pt-4 text-xs text-[#292522]/80 sm:grid-cols-3">
              <div className="flex items-center gap-2 rounded-2xl border border-[#E8D9CA] bg-white/60 px-3 py-2.5">
                <ShieldCheck className="h-4 w-4 shrink-0 text-[#C69C88]" />
                <span>{t.hero.badgeHygiene}</span>
              </div>
              <div className="flex items-center gap-2 rounded-2xl border border-[#E8D9CA] bg-white/60 px-3 py-2.5">
                <Sparkles className="h-4 w-4 shrink-0 text-[#C69C88]" />
                <span>{t.hero.badgeLaser}</span>
              </div>
              <div className="flex items-center gap-2 rounded-2xl border border-[#E8D9CA] bg-white/60 px-3 py-2.5">
                <Clock className="h-4 w-4 shrink-0 text-[#C69C88]" />
                <span>{t.hero.badgeAlmaty}</span>
              </div>
            </div>
          </motion.div>

          <motion.div
            initial={{ opacity: 0, scale: 0.97 }}
            animate={{ opacity: 1, scale: 1 }}
            transition={{ duration: 0.7 }}
            className="relative grid grid-cols-12 gap-4 lg:col-span-6"
          >
            <div className="col-span-7 overflow-hidden rounded-[2rem] border border-[#E8D9CA] shadow-xl">
              <img
                src="/images/studio-reception.jpg"
                alt="SÄN Studio Luxury Reception"
                className="h-[340px] w-full object-cover sm:h-[460px]"
              />
            </div>
            <div className="col-span-5 flex flex-col gap-4">
              <div className="overflow-hidden rounded-[2rem] border border-[#E8D9CA] shadow-lg">
                <img
                  src="/images/hero-smooth-skin.jpg"
                  alt="Smooth skin aesthetic"
                  className="h-[180px] w-full object-cover sm:h-[240px]"
                />
              </div>
              <div className="flex flex-1 flex-col justify-between rounded-[2rem] border border-[#C69C88]/40 bg-[#E8D9CA]/60 p-5">
                <p className="font-serif-display text-xl italic text-[#292522]">
                  {locale === "kk" ? "Стерильдік · Нәзіктік · Тыныштық" : "Стерильность · Деликатность · Тишина"}
                </p>
                <p className="text-xs text-[#292522]/75">
                  {branch ? (locale === "kk" ? branch.address_kk : branch.address_ru) : sc("contact_address", "")}
                </p>
              </div>
            </div>
          </motion.div>
        </div>
      </section>

      {/* 3. PROMOTIONS (АКЦИЯЛАР) */}
      <section id="promotions" className="mx-auto max-w-7xl px-4 py-16 sm:px-6 lg:px-8">
        <div className="mb-8 flex flex-wrap items-end justify-between gap-4">
          <div>
            <p className="text-xs font-semibold uppercase tracking-[0.2em] text-[#C69C88]">{t.sections.promosEyebrow}</p>
            <h2 className="font-serif-display mt-1 text-3xl font-semibold sm:text-4xl">{t.sections.promosTitle}</h2>
          </div>
        </div>
        <div className="grid gap-5 md:grid-cols-3">
          {data.promotions.map((promo) => (
            <div
              key={promo.id}
              className="flex flex-col justify-between rounded-3xl border border-[#C69C88]/40 bg-gradient-to-br from-white to-[#E8D9CA]/40 p-6 shadow-sm"
            >
              <div>
                <div className="flex items-center justify-between">
                  <span className="inline-flex items-center gap-1.5 rounded-full bg-[#292522] px-3 py-1 text-xs font-bold text-[#FAF7F2]">
                    <Tag className="h-3 w-3 text-[#C69C88]" />
                    {promo.discount_type === "percent" ? `−${promo.discount_value}%` : `−${formatKzt(promo.discount_value)}`}
                  </span>
                  <button
                    type="button"
                    onClick={() => {
                      navigator.clipboard?.writeText(promo.code);
                      setCopiedCode(promo.code);
                      setTimeout(() => setCopiedCode(null), 2000);
                    }}
                    className="inline-flex items-center gap-1 rounded-full border border-[#A99B89]/50 bg-white px-3 py-1 font-mono text-xs font-bold text-[#292522] hover:bg-[#E8D9CA]/40"
                  >
                    {promo.code}
                    {copiedCode === promo.code ? <Check className="h-3 w-3 text-emerald-700" /> : <Copy className="h-3 w-3" />}
                  </button>
                </div>
                <h3 className="font-serif-display mt-4 text-2xl font-semibold">
                  {locale === "kk" ? promo.title_kk : promo.title_ru}
                </h3>
                <p className="mt-2 text-xs leading-relaxed text-[#292522]/75">
                  {locale === "kk" ? promo.description_kk : promo.description_ru}
                </p>
              </div>
              <button
                type="button"
                onClick={() => jumpToBooking({ promoCode: promo.code })}
                className="mt-5 w-full rounded-full border border-[#292522] py-2.5 text-xs font-semibold text-[#292522] transition hover:bg-[#292522] hover:text-[#FAF7F2]"
              >
                {locale === "kk" ? "Промокодпен жазылу" : "Записаться с промокодом"}
              </button>
            </div>
          ))}
        </div>
      </section>

      {/* 4. SERVICES CATALOG */}
      <section id="services" className="border-y border-[#E8D9CA] bg-white/50 py-16">
        <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
          <div className="mb-8 flex flex-wrap items-end justify-between gap-4">
            <div>
              <p className="text-xs font-semibold uppercase tracking-[0.2em] text-[#C69C88]">{t.sections.catalogEyebrow}</p>
              <h2 className="font-serif-display mt-1 text-3xl font-semibold sm:text-4xl">{t.sections.catalogTitle}</h2>
            </div>

            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={() => setActiveCategorySlug("all")}
                className={`rounded-full px-4 py-2 text-xs font-semibold transition ${
                  activeCategorySlug === "all" ? "bg-[#292522] text-[#FAF7F2]" : "border border-[#A99B89]/40 bg-white text-[#292522]"
                }`}
              >
                {locale === "kk" ? "Барлығы" : "Все"}
              </button>
              {data.categories.map((cat) => (
                <button
                  key={cat.id}
                  type="button"
                  onClick={() => setActiveCategorySlug(cat.slug)}
                  className={`rounded-full px-4 py-2 text-xs font-semibold transition ${
                    activeCategorySlug === cat.slug
                      ? "bg-[#292522] text-[#FAF7F2]"
                      : "border border-[#A99B89]/40 bg-white text-[#292522]"
                  }`}
                >
                  {locale === "kk" ? cat.name_kk : cat.name_ru}
                </button>
              ))}
            </div>
          </div>

          <div className="grid gap-6 sm:grid-cols-2 lg:grid-cols-3">
            {filteredServices.map((srv) => {
              const cat = data.categories.find((c) => c.id === srv.category_id);
              return (
                <div
                  key={srv.id}
                  className="group flex flex-col justify-between overflow-hidden rounded-3xl border border-[#E8D9CA] bg-[#FAF7F2] shadow-sm transition hover:shadow-md"
                >
                  <div>
                    <div className="relative h-48 overflow-hidden">
                      <img
                        src={srv.image_url || "/images/sugaring-treatment.jpg"}
                        alt={locale === "kk" ? srv.name_kk : srv.name_ru}
                        className="h-full w-full object-cover transition duration-500 group-hover:scale-105"
                      />
                      <span className="absolute left-3 top-3 rounded-full bg-[#292522]/85 px-3 py-1 text-[10px] font-semibold uppercase tracking-wider text-[#FAF7F2]">
                        {locale === "kk" ? cat?.name_kk : cat?.name_ru}
                      </span>
                    </div>
                    <div className="p-5">
                      <div className="flex items-start justify-between gap-2">
                        <h3 className="font-serif-display text-2xl font-semibold text-[#292522]">
                          {locale === "kk" ? srv.name_kk : srv.name_ru}
                        </h3>
                      </div>
                      <p className="mt-2 line-clamp-2 text-xs leading-relaxed text-[#292522]/75">
                        {locale === "kk" ? srv.description_kk : srv.description_ru}
                      </p>
                    </div>
                  </div>

                  <div className="border-t border-[#E8D9CA] px-5 py-4">
                    <div className="flex items-center justify-between">
                      <div>
                        <span className="tabular-nums text-lg font-bold text-[#292522]">
                          {formatKzt(srv.promo_price_kzt ?? srv.price_kzt)}
                        </span>
                        {srv.promo_price_kzt !== null && (
                          <span className="ml-2 tabular-nums text-xs text-[#A99B89] line-through">
                            {formatKzt(srv.price_kzt)}
                          </span>
                        )}
                        <p className="text-[11px] text-[#A99B89]">{srv.duration_minutes} мин</p>
                      </div>
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => setDetailService(srv)}
                          className="rounded-full border border-[#A99B89]/60 px-3 py-2 text-xs font-medium text-[#292522] hover:bg-[#E8D9CA]/40"
                        >
                          {locale === "kk" ? "Толығырақ" : "Подробнее"}
                        </button>
                        <button
                          type="button"
                          onClick={() => jumpToBooking({ serviceId: srv.id })}
                          className="rounded-full bg-[#292522] px-4 py-2 text-xs font-semibold text-[#FAF7F2] hover:bg-[#C69C88] hover:text-[#292522]"
                        >
                          {locale === "kk" ? "Жазылу" : "Запись"}
                        </button>
                      </div>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      </section>

      {/* 5 & 6. INTERACTIVE BODY MAP + PRICE CALCULATOR */}
      <section id="body-map" className="mx-auto max-w-7xl px-4 py-16 sm:px-6 lg:px-8">
        <div className="mb-8 max-w-2xl">
          <p className="text-xs font-semibold uppercase tracking-[0.2em] text-[#C69C88]">{t.sections.bodyMapEyebrow}</p>
          <h2 className="font-serif-display mt-1 text-3xl font-semibold sm:text-4xl">{t.sections.bodyMapTitle}</h2>
          <p className="mt-2 text-sm text-[#292522]/75">{t.sections.bodyMapSub}</p>
        </div>

        <InteractiveBodyMap
          locale={locale}
          zones={data.bodyZones}
          selectedZoneIds={selectedZoneIds}
          onToggleZone={toggleZone}
          onClearZones={() => setSelectedZoneIds([])}
          method={calcMethod}
          onChangeMethod={setCalcMethod}
          onProceedToBook={() => jumpToBooking({ method: calcMethod })}
        />

        {/* Dedicated Calculator Quick Breakdown */}
        <div id="calculator" className="mt-8 rounded-3xl border border-[#E8D9CA] bg-white/80 p-6">
          <div className="flex flex-wrap items-center justify-between gap-4">
            <div>
              <p className="text-xs font-semibold uppercase tracking-[0.18em] text-[#C69C88]">{t.sections.calcEyebrow}</p>
              <h3 className="font-serif-display text-2xl font-semibold">{t.sections.calcTitle}</h3>
            </div>
            <div className="flex flex-wrap items-center gap-6 text-sm">
              <div>
                <p className="text-[11px] text-[#A99B89]">{locale === "kk" ? "Әдіс" : "Методика"}</p>
                <p className="font-semibold uppercase">{calcMethod}</p>
              </div>
              <div>
                <p className="text-[11px] text-[#A99B89]">{locale === "kk" ? "Ұзақтығы" : "Длительность"}</p>
                <p className="tabular-nums font-semibold">{calcDuration} мин</p>
              </div>
              <div>
                <p className="text-[11px] text-[#A99B89]">{locale === "kk" ? "Жеңілдік" : "Скидка"}</p>
                <p className="tabular-nums font-semibold text-[#C69C88]">{formatKzt(calcDiscount)}</p>
              </div>
              <div>
                <p className="text-[11px] text-[#A99B89]">{locale === "kk" ? "Жиыны" : "Итого"}</p>
                <p className="font-serif-display tabular-nums text-2xl font-bold text-[#292522]">{formatKzt(calcTotal)}</p>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* 7 & 8. PACKAGES & MEMBERSHIPS */}
      <section id="packages" className="border-y border-[#E8D9CA] bg-[#E8D9CA]/25 py-16">
        <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
          <div className="mb-8">
            <p className="text-xs font-semibold uppercase tracking-[0.2em] text-[#C69C88]">{t.sections.packagesEyebrow}</p>
            <h2 className="font-serif-display mt-1 text-3xl font-semibold sm:text-4xl">{t.sections.packagesTitle}</h2>
          </div>

          <div className="grid gap-5 md:grid-cols-2 lg:grid-cols-4">
            {data.packages.map((pkg) => {
              const savings = Math.round(((pkg.regular_price_kzt - pkg.package_price_kzt) / pkg.regular_price_kzt) * 100);
              const zoneCodes = JSON.parse(pkg.zone_codes_json || "[]") as string[];
              return (
                <div key={pkg.id} className="flex flex-col justify-between rounded-3xl border border-[#A99B89]/30 bg-white p-6 shadow-sm">
                  <div>
                    <span className="inline-block rounded-full bg-[#E8D9CA] px-3 py-1 text-[11px] font-bold text-[#292522]">
                      −{savings}% · {pkg.duration_minutes} мин
                    </span>
                    <h3 className="font-serif-display mt-3 text-2xl font-semibold">
                      {locale === "kk" ? pkg.name_kk : pkg.name_ru}
                    </h3>
                    <p className="mt-2 text-xs leading-relaxed text-[#292522]/75">
                      {locale === "kk" ? pkg.description_kk : pkg.description_ru}
                    </p>
                  </div>
                  <div className="mt-5 border-t border-[#E8D9CA] pt-4">
                    <div className="flex items-baseline gap-2">
                      <span className="tabular-nums text-xl font-bold">{formatKzt(pkg.package_price_kzt)}</span>
                      <span className="tabular-nums text-xs text-[#A99B89] line-through">{formatKzt(pkg.regular_price_kzt)}</span>
                    </div>
                    <button
                      type="button"
                      onClick={() => jumpToBooking({ zoneCodes, method: pkg.method })}
                      className="mt-3 w-full rounded-full bg-[#292522] py-2.5 text-xs font-semibold text-[#FAF7F2] hover:bg-[#C69C88] hover:text-[#292522]"
                    >
                      {locale === "kk" ? "Кешенді таңдау" : "Выбрать комплекс"}
                    </button>
                  </div>
                </div>
              );
            })}
          </div>

          {/* 8. MEMBERSHIPS */}
          <div id="memberships" className="mt-16">
            <p className="text-xs font-semibold uppercase tracking-[0.2em] text-[#C69C88]">{t.sections.membershipsEyebrow}</p>
            <h2 className="font-serif-display mt-1 text-3xl font-semibold sm:text-4xl">{t.sections.membershipsTitle}</h2>

            <div className="mt-8 grid gap-6 md:grid-cols-3">
              {data.memberships.map((mem) => (
                <div key={mem.id} className="flex flex-col justify-between rounded-3xl bg-[#292522] p-7 text-[#FAF7F2] shadow-lg">
                  <div>
                    <div className="flex items-center justify-between">
                      <span className="rounded-full bg-[#C69C88]/20 px-3 py-1 text-xs font-semibold text-[#C69C88]">
                        {mem.total_sessions} {locale === "kk" ? "сеанс" : "визитов"} · {mem.validity_days} {locale === "kk" ? "күн" : "дней"}
                      </span>
                      <span className="text-xs font-bold text-[#E8D9CA]">−{mem.discount_percent}%</span>
                    </div>
                    <h3 className="font-serif-display mt-4 text-2xl font-semibold">
                      {locale === "kk" ? mem.name_kk : mem.name_ru}
                    </h3>
                    <p className="mt-2 text-xs leading-relaxed text-[#E8D9CA]/80">
                      {locale === "kk" ? mem.description_kk : mem.description_ru}
                    </p>
                  </div>
                  <div className="mt-6 border-t border-white/10 pt-4">
                    <p className="font-serif-display tabular-nums text-3xl font-semibold">{formatKzt(mem.price_kzt)}</p>
                    <a
                      href={`https://wa.me/${whatsappDigits}?text=${encodeURIComponent(
                        `${locale === "kk" ? "Абонемент рәсімдегім келеді:" : "Хочу оформить абонемент:"} ${locale === "kk" ? mem.name_kk : mem.name_ru}`
                      )}`}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="mt-4 block w-full rounded-full bg-[#C69C88] py-3 text-center text-xs font-bold text-[#292522] transition hover:bg-[#E8D9CA]"
                    >
                      {locale === "kk" ? "Абонемент рәсімдеу" : "Оформить абонемент"}
                    </a>
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      </section>

      {/* 9. SPECIALISTS */}
      <section id="specialists" className="mx-auto max-w-7xl px-4 py-16 sm:px-6 lg:px-8">
        <div className="mb-8">
          <p className="text-xs font-semibold uppercase tracking-[0.2em] text-[#C69C88]">{t.sections.specialistsEyebrow}</p>
          <h2 className="font-serif-display mt-1 text-3xl font-semibold sm:text-4xl">{t.sections.specialistsTitle}</h2>
        </div>

        <div className="grid gap-6 md:grid-cols-3">
          {data.staff.map((sp) => (
            <div key={sp.id} className="overflow-hidden rounded-3xl border border-[#E8D9CA] bg-white shadow-sm">
              <img
                src={sp.avatar_url || "/images/hero-smooth-skin.jpg"}
                alt={sp.full_name}
                className="h-64 w-full object-cover"
              />
              <div className="p-6">
                <div className="flex items-center justify-between">
                  <h3 className="font-serif-display text-2xl font-semibold">{sp.full_name}</h3>
                  <span className="inline-flex items-center gap-1 rounded-full bg-[#E8D9CA]/60 px-2.5 py-1 text-[11px] font-semibold">
                    <Award className="h-3 w-3 text-[#C69C88]" />
                    {sp.experience_years} {locale === "kk" ? "жыл" : "лет"}
                  </span>
                </div>
                <p className="mt-1 text-xs font-medium text-[#C69C88]">{locale === "kk" ? sp.role_title_kk : sp.role_title_ru}</p>
                <p className="mt-3 text-xs leading-relaxed text-[#292522]/75">{locale === "kk" ? sp.bio_kk : sp.bio_ru}</p>
                <button
                  type="button"
                  onClick={() => jumpToBooking({ staffId: sp.id })}
                  className="mt-5 w-full rounded-full border border-[#292522] py-2.5 text-xs font-semibold text-[#292522] transition hover:bg-[#292522] hover:text-[#FAF7F2]"
                >
                  {locale === "kk" ? "Маманға жазылу" : "Записаться к мастеру"}
                </button>
              </div>
            </div>
          ))}
        </div>
      </section>

      {/* 10 & 11. FIRST VISIT PREP + CONTRAINDICATIONS */}
      <section className="border-y border-[#E8D9CA] bg-white/60 py-16">
        <div className="mx-auto grid max-w-7xl gap-10 px-4 sm:px-6 lg:grid-cols-12 lg:px-8">
          <div className="lg:col-span-7">
            <p className="text-xs font-semibold uppercase tracking-[0.2em] text-[#C69C88]">{t.sections.prepEyebrow}</p>
            <h2 className="font-serif-display mt-1 text-3xl font-semibold sm:text-4xl">{t.sections.prepTitle}</h2>
            <div className="mt-6 grid gap-4 sm:grid-cols-2">
              {t.prepSteps.map((step, i) => (
                <div key={step.title} className="rounded-2xl border border-[#E8D9CA] bg-[#FAF7F2] p-5">
                  <span className="font-serif-display text-3xl font-bold text-[#C69C88]">0{i + 1}</span>
                  <h3 className="mt-2 text-sm font-bold text-[#292522]">{step.title}</h3>
                  <p className="mt-1.5 text-xs leading-relaxed text-[#292522]/75">{step.desc}</p>
                </div>
              ))}
            </div>
          </div>

          <div className="rounded-3xl border border-[#C69C88]/40 bg-[#292522] p-7 text-[#FAF7F2] lg:col-span-5">
            <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-[0.2em] text-[#C69C88]">
              <AlertCircle className="h-4 w-4" />
              {t.sections.contraEyebrow}
            </div>
            <h2 className="font-serif-display mt-2 text-3xl font-semibold">{t.sections.contraTitle}</h2>
            <ul className="mt-5 space-y-3 text-xs leading-relaxed text-[#E8D9CA]">
              {t.contraindications.map((item) => (
                <li key={item} className="flex items-start gap-2.5">
                  <span className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-[#C69C88]" />
                  <span>{item}</span>
                </li>
              ))}
            </ul>
          </div>
        </div>
      </section>

      {/* 12 & 13. ABOUT STUDIO & GALLERY */}
      <section className="mx-auto max-w-7xl px-4 py-16 sm:px-6 lg:px-8">
        <div className="grid items-center gap-10 lg:grid-cols-12">
          <div className="space-y-4 lg:col-span-5">
            <p className="text-xs font-semibold uppercase tracking-[0.2em] text-[#C69C88]">{t.sections.aboutEyebrow}</p>
            <h2 className="font-serif-display text-3xl font-semibold sm:text-4xl">{t.sections.aboutTitle}</h2>
            <p className="text-sm leading-relaxed text-[#292522]/80">
              {locale === "kk"
                ? "SÄN Studio — әр қонақтың жайлылығы мен тері саулығын бірінші орынға қоятын эстетикалық кеңістік. Біз тек сертификатталған органикалық пасталар, италиялық полимерлі балауыз және медициналық деңгейдегі диодты лазер қолданамыз."
                : "SÄN Studio — пространство эстетики, где комфорт и здоровье вашей кожи стоят на первом месте. Мы работаем только на сертифицированной органической косметике, итальянских восках и медицинском диодном лазере 808 нм."}
            </p>
            <div className="grid grid-cols-2 gap-3 pt-2 text-xs">
              <div className="rounded-2xl border border-[#E8D9CA] bg-white p-4">
                <p className="font-serif-display text-2xl font-bold text-[#C69C88]">100%</p>
                <p className="mt-1 text-[#292522]/80">{locale === "kk" ? "Бір реттік құралдар" : "Одноразовые материалы"}</p>
              </div>
              <div className="rounded-2xl border border-[#E8D9CA] bg-white p-4">
                <p className="font-serif-display text-2xl font-bold text-[#C69C88]">808 нм</p>
                <p className="mt-1 text-[#292522]/80">{locale === "kk" ? "Сапфирлі лазер" : "Сапфировый лазер"}</p>
              </div>
            </div>
          </div>

          <div id="gallery" className="grid grid-cols-2 gap-4 sm:grid-cols-3 lg:col-span-7">
            {[
              { src: "/images/studio-reception.jpg", label: locale === "kk" ? "Студия ресепшні" : "Ресепшн студии" },
              { src: "/images/sugaring-treatment.jpg", label: locale === "kk" ? "Органикалық шугаринг" : "Органический шугаринг" },
              { src: "/images/waxing-treatment.jpg", label: locale === "kk" ? "Полимерлі балауыз" : "Полимерный воск" },
              { src: "/images/laser-treatment.jpg", label: locale === "kk" ? "Диодты лазер" : "Диодный лазер" },
              { src: "/images/silk-botanical-care.jpg", label: locale === "kk" ? "Ботаникалық күтім" : "Ботанический уход" },
              { src: "/images/hero-smooth-skin.jpg", label: locale === "kk" ? "Тегіс тері эстетикасы" : "Эстетика гладкости" },
            ].map((img) => (
              <div key={img.src} className="group relative overflow-hidden rounded-2xl border border-[#E8D9CA]">
                <img src={img.src} alt={img.label} className="h-44 w-full object-cover transition duration-500 group-hover:scale-105" />
                <div className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-[#292522]/80 to-transparent p-3">
                  <p className="text-[11px] font-medium text-[#FAF7F2]">{img.label}</p>
                </div>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* 14. REVIEWS */}
      <section className="border-y border-[#E8D9CA] bg-white/60 py-16">
        <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
          <p className="text-xs font-semibold uppercase tracking-[0.2em] text-[#C69C88]">{t.sections.reviewsEyebrow}</p>
          <h2 className="font-serif-display mt-1 text-3xl font-semibold sm:text-4xl">{t.sections.reviewsTitle}</h2>

          <div className="mt-8 grid gap-5 md:grid-cols-2 lg:grid-cols-4">
            {data.reviews.map((rev) => (
              <div key={rev.id} className="flex flex-col justify-between rounded-3xl border border-[#E8D9CA] bg-[#FAF7F2] p-5">
                <div>
                  <div className="flex items-center gap-1 text-[#C69C88]">
                    {Array.from({ length: rev.rating }).map((_, idx) => (
                      <Star key={idx} className="h-3.5 w-3.5 fill-[#C69C88]" />
                    ))}
                  </div>
                  <p className="mt-3 text-xs leading-relaxed text-[#292522]/85">&ldquo;{rev.comment}&rdquo;</p>
                  {rev.admin_reply && (
                    <p className="mt-2 rounded-xl bg-[#E8D9CA]/50 p-2 text-[11px] text-[#292522]/80">
                      <strong>Studio:</strong> {rev.admin_reply}
                    </p>
                  )}
                </div>
                <p className="mt-4 text-xs font-bold text-[#292522]">{rev.author_name}</p>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* 15 & 16. FAQ + GIFT CERTIFICATES */}
      <section className="mx-auto max-w-7xl px-4 py-16 sm:px-6 lg:px-8">
        <div className="grid gap-10 lg:grid-cols-12">
          {/* FAQ */}
          <div className="lg:col-span-6">
            <p className="text-xs font-semibold uppercase tracking-[0.2em] text-[#C69C88]">{t.sections.faqEyebrow}</p>
            <h2 className="font-serif-display mt-1 text-3xl font-semibold">{t.sections.faqTitle}</h2>
            <div className="mt-6 space-y-3">
              {t.faqs.map((faq, idx) => (
                <div key={faq.q} className="rounded-2xl border border-[#E8D9CA] bg-white">
                  <button
                    type="button"
                    onClick={() => setOpenFaq(openFaq === idx ? null : idx)}
                    className="flex w-full items-center justify-between px-5 py-4 text-left text-sm font-semibold text-[#292522]"
                  >
                    <span>{faq.q}</span>
                    <ChevronDown className={`h-4 w-4 transition ${openFaq === idx ? "rotate-180" : ""}`} />
                  </button>
                  {openFaq === idx && <p className="border-t border-[#E8D9CA]/60 px-5 py-3.5 text-xs leading-relaxed text-[#292522]/80">{faq.a}</p>}
                </div>
              ))}
            </div>
          </div>

          {/* Gift Certificates */}
          <div id="gift-certificates" className="rounded-3xl border border-[#C69C88]/40 bg-white p-7 shadow-sm lg:col-span-6">
            <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-[0.2em] text-[#C69C88]">
              <Gift className="h-4 w-4" />
              {t.sections.giftEyebrow}
            </div>
            <h2 className="font-serif-display mt-1 text-3xl font-semibold">{t.sections.giftTitle}</h2>

            {giftResult ? (
              <div className="mt-6 rounded-2xl border border-[#C69C88] bg-[#FAF7F2] p-6 text-center">
                <p className="text-xs text-[#A99B89]">{locale === "kk" ? "Сертификат коды:" : "Код сертификата:"}</p>
                <p className="mt-1 font-mono text-2xl font-bold text-[#292522]">{giftResult.code}</p>
                <p className="mt-1 tabular-nums text-sm font-semibold text-[#C69C88]">{formatKzt(giftResult.amountKzt)}</p>
                <button
                  type="button"
                  onClick={() => setGiftResult(null)}
                  className="mt-4 rounded-full border border-[#292522] px-5 py-2 text-xs font-semibold"
                >
                  {locale === "kk" ? "Тағы рәсімдеу" : "Оформить ещё"}
                </button>
              </div>
            ) : (
              <form onSubmit={issueGiftCertificate} className="mt-5 space-y-3">
                <div className="flex flex-wrap gap-2">
                  {[10000, 20000, 35000, 50000].map((amt) => (
                    <button
                      key={amt}
                      type="button"
                      onClick={() => setGiftAmount(amt)}
                      className={`tabular-nums rounded-full px-4 py-1.5 text-xs font-semibold ${
                        giftAmount === amt ? "bg-[#292522] text-[#FAF7F2]" : "border border-[#A99B89]/40 bg-[#FAF7F2]"
                      }`}
                    >
                      {formatKzt(amt)}
                    </button>
                  ))}
                </div>
                <div className="grid gap-3 sm:grid-cols-2">
                  <input
                    required
                    value={giftBuyer}
                    onChange={(e) => setGiftBuyer(e.target.value)}
                    placeholder={locale === "kk" ? "Сіздің атыңыз *" : "Ваше имя *"}
                    className="rounded-xl border border-[#A99B89]/40 bg-[#FAF7F2] px-3.5 py-2.5 text-xs"
                  />
                  <input
                    required
                    value={giftPhone}
                    onChange={(e) => setGiftPhone(e.target.value)}
                    placeholder="+7 701 000 00 00"
                    className="rounded-xl border border-[#A99B89]/40 bg-[#FAF7F2] px-3.5 py-2.5 text-xs"
                  />
                  <input
                    required
                    value={giftRecipient}
                    onChange={(e) => setGiftRecipient(e.target.value)}
                    placeholder={locale === "kk" ? "Алушының аты *" : "Имя получателя *"}
                    className="rounded-xl border border-[#A99B89]/40 bg-[#FAF7F2] px-3.5 py-2.5 text-xs"
                  />
                  <input
                    value={giftMsg}
                    onChange={(e) => setGiftMsg(e.target.value)}
                    placeholder={locale === "kk" ? "Құттықтау мәтіні" : "Пожелание на открытке"}
                    className="rounded-xl border border-[#A99B89]/40 bg-[#FAF7F2] px-3.5 py-2.5 text-xs"
                  />
                </div>
                <button
                  type="submit"
                  disabled={giftLoading}
                  className="w-full rounded-full bg-[#292522] py-3 text-xs font-semibold text-[#FAF7F2] transition hover:bg-[#C69C88] hover:text-[#292522]"
                >
                  {giftLoading ? "..." : locale === "kk" ? "Сертификат жасау" : "Выпустить сертификат"}
                </button>
              </form>
            )}
          </div>
        </div>
      </section>

      {/* 17. BLOG */}
      <section className="border-y border-[#E8D9CA] bg-white/50 py-16">
        <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
          <p className="text-xs font-semibold uppercase tracking-[0.2em] text-[#C69C88]">{t.sections.blogEyebrow}</p>
          <h2 className="font-serif-display mt-1 text-3xl font-semibold sm:text-4xl">{t.sections.blogTitle}</h2>
          <div className="mt-8 grid gap-6 md:grid-cols-3">
            {t.blogPosts.map((post) => (
              <article key={post.id} className="flex flex-col justify-between rounded-3xl border border-[#E8D9CA] bg-[#FAF7F2] p-6">
                <div>
                  <span className="inline-flex items-center gap-1 rounded-full bg-[#E8D9CA]/70 px-3 py-1 text-[10px] font-bold tracking-wider">
                    <BookOpen className="h-3 w-3 text-[#C69C88]" />
                    {post.tag}
                  </span>
                  <h3 className="font-serif-display mt-3 text-2xl font-semibold">{post.title}</h3>
                  <p className="mt-2 text-xs leading-relaxed text-[#292522]/75">{post.excerpt}</p>
                </div>
                <button
                  type="button"
                  onClick={() => setActiveArticle(post)}
                  className="mt-4 inline-flex items-center gap-1 text-xs font-semibold text-[#C69C88] hover:text-[#292522]"
                >
                  {locale === "kk" ? "Оқу" : "Читать статью"} <ArrowRight className="h-3.5 w-3.5" />
                </button>
              </article>
            ))}
          </div>
        </div>
      </section>

      {/* 18. ONLINE BOOKING */}
      <section id="booking" className="mx-auto max-w-6xl px-4 py-16 sm:px-6 lg:px-8">
        <div className="mb-8 text-center">
          <p className="text-xs font-semibold uppercase tracking-[0.2em] text-[#C69C88]">{t.sections.bookingEyebrow}</p>
          <h2 className="font-serif-display mt-1 text-3xl font-semibold sm:text-5xl">{t.sections.bookingTitle}</h2>
        </div>

        <BookingWizard
          locale={locale}
          categories={data.categories}
          services={data.services}
          zones={data.bodyZones}
          staff={data.staff}
          preselectedServiceId={preselectedServiceId}
          preselectedStaffId={preselectedStaffId}
          selectedZoneIds={selectedZoneIds}
          onToggleZone={toggleZone}
          preselectedPromoCode={preselectedPromoCode}
        />
      </section>

      {/* 19. CONTACTS */}
      <section id="contacts" className="border-t border-[#E8D9CA] bg-[#E8D9CA]/30 py-16">
        <div className="mx-auto grid max-w-7xl gap-8 px-4 sm:px-6 lg:grid-cols-12 lg:px-8">
          <div className="space-y-4 lg:col-span-6">
            <p className="text-xs font-semibold uppercase tracking-[0.2em] text-[#C69C88]">{t.sections.contactsEyebrow}</p>
            <h2 className="font-serif-display text-3xl font-semibold sm:text-4xl">{t.sections.contactsTitle}</h2>
            <div className="space-y-3 pt-2 text-sm">
              <p className="flex items-center gap-3">
                <MapPin className="h-4 w-4 text-[#C69C88]" />
                <span>{branch ? (locale === "kk" ? branch.address_kk : branch.address_ru) : sc("contact_address", "")}</span>
              </p>
              <p className="flex items-center gap-3">
                <Phone className="h-4 w-4 text-[#C69C88]" />
                <span>{branch?.phone || sc("contact_phone", "+7 (700) 000-00-00")}</span>
              </p>
              <p className="flex items-center gap-3">
                <Clock className="h-4 w-4 text-[#C69C88]" />
                <span>{sc("working_hours", "09:00 – 21:00")} (Asia/Almaty)</span>
              </p>
              <p className="flex items-center gap-3">
                <Instagram className="h-4 w-4 text-[#C69C88]" />
                <span>{branch?.instagram_handle || sc("contact_instagram", "@san.depil.studio")}</span>
              </p>
            </div>
          </div>

          <div className="rounded-3xl border border-[#A99B89]/30 bg-white p-6 shadow-sm lg:col-span-6">
            <h3 className="font-serif-display text-2xl font-semibold">
              {locale === "kk" ? "WhatsApp арқылы жылдам сұрақ" : "Быстрый вопрос в WhatsApp"}
            </h3>
            <p className="mt-1 text-xs text-[#A99B89]">
              {locale === "kk"
                ? "Хабарламаны дайындап, тікелей студия әкімшісіне жіберіңіз (wa.me)."
                : "Отправьте готовое сообщение администратору студии в один клик (wa.me)."}
            </p>
            <textarea
              rows={3}
              value={waCustomMsg}
              onChange={(e) => setWaCustomMsg(e.target.value)}
              placeholder={defaultWaText}
              className="mt-4 w-full rounded-2xl border border-[#A99B89]/40 bg-[#FAF7F2] p-3 text-xs focus:border-[#292522] focus:outline-none"
            />
            <a
              href={`https://wa.me/${whatsappDigits}?text=${encodeURIComponent(waCustomMsg.trim() || defaultWaText)}`}
              target="_blank"
              rel="noopener noreferrer"
              className="mt-3 inline-flex w-full items-center justify-center gap-2 rounded-full bg-[#292522] py-3 text-xs font-semibold text-[#FAF7F2] transition hover:bg-[#C69C88] hover:text-[#292522]"
            >
              <MessageCircle className="h-4 w-4" />
              {locale === "kk" ? "WhatsApp-қа жазу" : "Написать в WhatsApp"}
            </a>
          </div>
        </div>
      </section>

      {/* 20. FOOTER */}
      <footer className="bg-[#292522] px-4 py-10 text-xs text-[#E8D9CA]/80 sm:px-6 lg:px-8">
        <div className="mx-auto flex max-w-7xl flex-col justify-between gap-6 sm:flex-row sm:items-center">
          <div>
            <p className="font-serif-display text-xl font-semibold tracking-wider text-[#FAF7F2]">
              {sc("studio_name", "SÄN STUDIO")}
            </p>
            <p className="mt-1 text-[11px] text-[#A99B89]">{sc("studio_tagline", "")}</p>
          </div>
          <div className="flex flex-wrap items-center gap-5">
            <Link href="/portal" className="hover:text-[#FAF7F2]">{t.nav.portal}</Link>
            <Link href="/admin" className="hover:text-[#FAF7F2]">{t.nav.admin}</Link>
            <button type="button" onClick={() => setPrivacyModalOpen(true)} className="hover:text-[#FAF7F2]">
              {locale === "kk" ? "Дербес деректер саясаты (ҚР)" : "Политика конфиденциальности (РК)"}
            </button>
          </div>
        </div>
      </footer>

      {/* MOBILE BOTTOM NAVIGATION */}
      <nav
        aria-label="Mobile navigation"
        className="fixed inset-x-0 bottom-0 z-30 flex items-center justify-around border-t border-[#E8D9CA] bg-[#FAF7F2]/95 py-2 backdrop-blur md:hidden"
      >
        <a href="#top" className="flex flex-col items-center gap-0.5 text-[10px] font-medium text-[#292522]">
          <Home className="h-4 w-4" />
          <span>{t.nav.home}</span>
        </a>
        <a href="#services" className="flex flex-col items-center gap-0.5 text-[10px] font-medium text-[#292522]">
          <Layers className="h-4 w-4" />
          <span>{t.nav.services}</span>
        </a>
        <a
          href="#booking"
          className="flex flex-col items-center gap-0.5 rounded-full bg-[#292522] px-3.5 py-1.5 text-[10px] font-semibold text-[#FAF7F2]"
        >
          <Calendar className="h-4 w-4 text-[#C69C88]" />
          <span>{t.nav.booking}</span>
        </a>
        <a href="#promotions" className="flex flex-col items-center gap-0.5 text-[10px] font-medium text-[#292522]">
          <Heart className="h-4 w-4" />
          <span>{t.nav.promos}</span>
        </a>
        <Link href="/portal" className="flex flex-col items-center gap-0.5 text-[10px] font-medium text-[#292522]">
          <User className="h-4 w-4" />
          <span>{t.nav.profile}</span>
        </Link>
      </nav>

      {/* SERVICE DETAILS MODAL */}
      {detailService && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#292522]/60 p-4 backdrop-blur-sm">
          <div className="max-h-[90vh] w-full max-w-lg overflow-y-auto rounded-3xl bg-[#FAF7F2] p-6 shadow-2xl">
            <div className="flex items-start justify-between gap-4">
              <h3 className="font-serif-display text-3xl font-semibold">
                {locale === "kk" ? detailService.name_kk : detailService.name_ru}
              </h3>
              <button type="button" onClick={() => setDetailService(null)} className="rounded-full p-1 hover:bg-[#E8D9CA]">
                <X className="h-5 w-5" />
              </button>
            </div>
            <p className="mt-2 text-xs leading-relaxed text-[#292522]/80">
              {locale === "kk" ? detailService.description_kk : detailService.description_ru}
            </p>
            <div className="mt-4 space-y-3 text-xs">
              <div className="rounded-2xl bg-white p-3.5">
                <p className="font-bold text-[#292522]">{locale === "kk" ? "Дайындық ережелері:" : "Подготовка:"}</p>
                <p className="mt-1 text-[#292522]/80">{locale === "kk" ? detailService.prep_rules_kk : detailService.prep_rules_ru}</p>
              </div>
              <div className="rounded-2xl bg-white p-3.5">
                <p className="font-bold text-[#292522]">{locale === "kk" ? "Қарсы көрсетілімдер:" : "Противопоказания:"}</p>
                <p className="mt-1 text-[#292522]/80">
                  {locale === "kk" ? detailService.contraindications_kk : detailService.contraindications_ru}
                </p>
              </div>
              <div className="rounded-2xl bg-white p-3.5">
                <p className="font-bold text-[#292522]">{locale === "kk" ? "Процедурадан кейінгі күтім:" : "Пост-уход:"}</p>
                <p className="mt-1 text-[#292522]/80">{locale === "kk" ? detailService.aftercare_kk : detailService.aftercare_ru}</p>
              </div>
            </div>
            <div className="mt-5 flex flex-wrap items-center justify-between gap-3">
              <Link
                href={`/services/${detailService.slug}`}
                className="text-xs font-semibold text-[#C69C88] underline"
              >
                {locale === "kk" ? "Толық SEO бетін ашу" : "Открыть страницу услуги"}
              </Link>
              <button
                type="button"
                onClick={() => {
                  const id = detailService.id;
                  setDetailService(null);
                  jumpToBooking({ serviceId: id });
                }}
                className="rounded-full bg-[#292522] px-6 py-2.5 text-xs font-semibold text-[#FAF7F2]"
              >
                {locale === "kk" ? "Осы қызметке жазылу" : "Записаться"}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* BLOG READER MODAL */}
      {activeArticle && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#292522]/60 p-4 backdrop-blur-sm">
          <div className="w-full max-w-lg rounded-3xl bg-[#FAF7F2] p-6 shadow-2xl">
            <div className="flex items-start justify-between">
              <span className="rounded-full bg-[#E8D9CA] px-3 py-1 text-[10px] font-bold">{activeArticle.tag}</span>
              <button type="button" onClick={() => setActiveArticle(null)} className="rounded-full p-1 hover:bg-[#E8D9CA]">
                <X className="h-5 w-5" />
              </button>
            </div>
            <h3 className="font-serif-display mt-3 text-3xl font-semibold">{activeArticle.title}</h3>
            <p className="mt-4 text-sm leading-relaxed text-[#292522]/85">{activeArticle.body}</p>
          </div>
        </div>
      )}

      {/* PRIVACY / PDPA MODAL */}
      {privacyModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#292522]/60 p-4 backdrop-blur-sm">
          <div className="w-full max-w-lg rounded-3xl bg-[#FAF7F2] p-6 shadow-2xl">
            <div className="flex items-center justify-between">
              <h3 className="font-serif-display text-2xl font-semibold">
                {locale === "kk" ? "Дербес деректерді қорғау (ҚР Заңы)" : "Защита персональных данных (Закон РК)"}
              </h3>
              <button type="button" onClick={() => setPrivacyModalOpen(false)}>
                <X className="h-5 w-5" />
              </button>
            </div>
            <p className="mt-3 text-xs leading-relaxed text-[#292522]/80">
              {locale === "kk"
                ? "Біз тек брондау және хабарлама жіберу үшін ең аз қажетті деректерді (аты-жөні, телефон) жинаймыз. Клиенттің интимді процедуралары туралы мәліметтер жарнамалық пикселдерге немесе сыртқы жүйелерге берілмейді. Деректерді өшіруді Admin Settings немесе WhatsApp арқылы сұратуға болады."
                : "Мы собираем только минимально необходимые контактные данные (имя, телефон) для записи и уведомлений. Сведения о деликатных процедурах никогда не передаются в рекламные системы. Продуктовая база размещается с учетом требований законодательства РК о локализации данных."}
            </p>
          </div>
        </div>
      )}

      <AiConsultantWidget locale={locale} aiConfigured={data.aiConfigured} />
      <AnalyticsConsentBanner
        locale={locale}
        ga4Id={data.analytics.ga4MeasurementId}
        metaPixelId={data.analytics.metaPixelId}
      />
    </div>
  );
}
