"use client";

import { useEffect, useState } from "react";
import { motion } from "framer-motion";
import {
  ArrowRight,
  Award,
  Calendar,
  Check,
  ChevronDown,
  Clock,
  Copy,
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
  Trash2,
  X,
} from "lucide-react";
import { Locale, UI_COPY } from "@/lib/i18n";
import { formatKzt } from "@/lib/timezone";
import { BodyZoneItem, InteractiveBodyMap, MethodType } from "./InteractiveBodyMap";
import { BookingWizard, CategoryItem, ServiceItem, StaffItem } from "./BookingWizard";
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
}

interface ServerCalcState {
  items: Array<{ id: string; labelKk: string; labelRu: string; priceKzt: number; durationMinutes: number }>;
  subtotalKzt: number;
  discountKzt: number;
  totalKzt: number;
  totalDurationMinutes: number;
  suggestedPackage: {
    id: string;
    nameKk: string;
    nameRu: string;
    packagePriceKzt: number;
    savingsKzt: number;
    durationMinutes: number;
    zoneCodes: string[];
    method: MethodType;
  } | null;
}

export function HomeClient({ data }: { data: CatalogPayload }) {
  const [locale, setLocale] = useState<Locale>("kk");
  const t = UI_COPY[locale];

  const [activeCategorySlug, setActiveCategorySlug] = useState<string>("all");
  const [selectedZoneIds, setSelectedZoneIds] = useState<string[]>([]);
  const [calcMethod, setCalcMethod] = useState<MethodType>("sugaring");
  const [preselectedServiceId, setPreselectedServiceId] = useState<string>(data.services[0]?.id || "");
  const [preselectedStaffId, setPreselectedStaffId] = useState<string>(data.staff[0]?.id || "");
  const [preselectedPackageId, setPreselectedPackageId] = useState<string | undefined>(undefined);
  const [preselectedPromoCode, setPreselectedPromoCode] = useState<string>("");

  const [serverCalc, setServerCalc] = useState<ServerCalcState | null>(null);
  const [detailService, setDetailService] = useState<CatalogPayload["services"][number] | null>(null);
  const [openFaq, setOpenFaq] = useState<number | null>(0);
  const [copiedCode, setCopiedCode] = useState<string | null>(null);
  const [privacyModalOpen, setPrivacyModalOpen] = useState(false);

  const branch = data.branches[0];
  const sc = (key: string, fallback: string) => data.siteContent[key]?.[locale] || fallback;

  function toggleZone(zoneId: string) {
    setPreselectedPackageId(undefined);
    setSelectedZoneIds((prev) => (prev.includes(zoneId) ? prev.filter((id) => id !== zoneId) : [...prev, zoneId]));
  }

  // Server-recalculated Price & Package Recommendation (Section 10)
  useEffect(() => {
    if (selectedZoneIds.length === 0) {
      setServerCalc(null);
      return;
    }
    let cancelled = false;
    fetch("/api/calculate", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        zoneIds: selectedZoneIds,
        method: calcMethod,
        promoCode: preselectedPromoCode || undefined,
      }),
    })
      .then((r) => r.json())
      .then((res: ServerCalcState) => {
        if (!cancelled) setServerCalc(res);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [selectedZoneIds, calcMethod, preselectedPromoCode]);

  function jumpToBooking(opts?: {
    serviceId?: string;
    staffId?: string;
    packageId?: string;
    promoCode?: string;
    zoneCodes?: string[];
    method?: MethodType;
  }) {
    if (opts?.serviceId) setPreselectedServiceId(opts.serviceId);
    if (opts?.staffId) setPreselectedStaffId(opts.staffId);
    setPreselectedPackageId(opts?.packageId);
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

  const whatsappDigits = branch?.whatsapp_number || sc("contact_whatsapp", "77000000000").replace(/\D/g, "");
  const gis2Url = sc("contact_2gis_url", "https://2gis.kz/almaty");

  return (
    <div id="top" className="min-h-screen bg-[#FAF7F2] pb-20 text-[#292522] md:pb-0">
      {/* HEADER (Section 8 exact links, zero portal/CRM/login clutter) */}
      <header className="sticky top-0 z-40 border-b border-[#E8D9CA] bg-[#FAF7F2]/92 backdrop-blur-md">
        <div className="mx-auto flex max-w-7xl items-center justify-between px-4 py-3.5 sm:px-6 lg:px-8">
          <a href="#top" className="flex items-center gap-2.5">
            <img src="/images/feather-accent.webp" alt="SÄN Studio" className="h-8 w-8 rounded-full object-contain" />
            <div>
              <span className="font-serif-display text-xl font-semibold tracking-wider text-[#292522]">
                {sc("studio_name", "SÄN STUDIO")}
              </span>
              <p className="hidden text-[10px] uppercase tracking-[0.2em] text-[#A99B89] sm:block">
                Quiet Luxury Depilation
              </p>
            </div>
          </a>

          <nav className="hidden items-center gap-5 text-xs font-medium tracking-wide lg:flex">
            <a href="#top" className="hover:text-[#C69C88]">{t.nav.home}</a>
            <a href="#services" className="hover:text-[#C69C88]">{t.nav.services}</a>
            <a href="#prices" className="hover:text-[#C69C88]">{t.nav.prices}</a>
            <a href="#about" className="hover:text-[#C69C88]">{t.nav.about}</a>
            <a href="#interior" className="hover:text-[#C69C88]">{t.nav.interior}</a>
            <a href="#reviews" className="hover:text-[#C69C88]">{t.nav.reviews}</a>
            <a href="#contacts" className="hover:text-[#C69C88]">{t.nav.contacts}</a>
          </nav>

          <div className="flex items-center gap-2.5">
            <div className="inline-flex rounded-full border border-[#A99B89]/40 bg-white p-0.5 text-[11px] font-semibold">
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

            <a
              href="#booking"
              className="rounded-full bg-[#292522] px-4 py-2 text-xs font-semibold text-[#FAF7F2] transition hover:bg-[#C69C88] hover:text-[#292522]"
            >
              {t.nav.booking}
            </a>
          </div>
        </div>
      </header>

      {/* HERO SECTION */}
      <section className="border-b border-[#E8D9CA]">
        <div className="mx-auto grid max-w-7xl items-center gap-10 px-4 py-12 sm:px-6 lg:grid-cols-12 lg:px-8 lg:py-20">
          <motion.div
            initial={{ opacity: 0, y: 14 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.6 }}
            className="space-y-6 lg:col-span-6"
          >
            <p className="inline-flex items-center gap-2 rounded-full border border-[#E8D9CA] bg-[#F3EBE2] px-4 py-1.5 text-[11px] font-semibold uppercase tracking-[0.2em] text-[#292522]">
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
                className="inline-flex items-center gap-2 rounded-full bg-[#292522] px-7 py-4 text-sm font-semibold text-[#FAF7F2] transition hover:bg-[#C69C88] hover:text-[#292522]"
              >
                {t.hero.ctaPrimary}
                <ArrowRight className="h-4 w-4" />
              </a>
              <a
                href="#prices"
                className="inline-flex items-center gap-2 rounded-full border border-[#A99B89] bg-white px-7 py-4 text-sm font-semibold text-[#292522] transition hover:bg-[#F3EBE2]"
              >
                {t.hero.ctaSecondary}
              </a>
            </div>

            <div className="grid grid-cols-1 gap-2.5 pt-4 text-xs text-[#292522]/80 sm:grid-cols-3">
              <div className="flex items-center gap-2 rounded-2xl border border-[#E8D9CA] bg-white px-3 py-2.5">
                <ShieldCheck className="h-4 w-4 shrink-0 text-[#C69C88]" />
                <span>{t.hero.badgeHygiene}</span>
              </div>
              <div className="flex items-center gap-2 rounded-2xl border border-[#E8D9CA] bg-white px-3 py-2.5">
                <Sparkles className="h-4 w-4 shrink-0 text-[#C69C88]" />
                <span>{t.hero.badgeLaser}</span>
              </div>
              <div className="flex items-center gap-2 rounded-2xl border border-[#E8D9CA] bg-white px-3 py-2.5">
                <Clock className="h-4 w-4 shrink-0 text-[#C69C88]" />
                <span>{t.hero.badgeAlmaty}</span>
              </div>
            </div>
          </motion.div>

          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            transition={{ duration: 0.7 }}
            className="grid grid-cols-12 gap-4 lg:col-span-6"
          >
            <div className="col-span-7 overflow-hidden rounded-[2rem] border border-[#E8D9CA] bg-[#F3EBE2]">
              <img
                src="/images/studio-reception.webp"
                alt={locale === "kk" ? "SAN STUDIO ресепшн интерьері" : "Интерьер ресепшн SAN STUDIO"}
                className="h-[340px] w-full object-cover object-[36%_center] sm:h-[460px]"
              />
            </div>
            <div className="col-span-5 flex flex-col gap-4">
              <div className="overflow-hidden rounded-[2rem] border border-[#E8D9CA] bg-[#F3EBE2]">
                <img
                  src="/images/hero-smooth-skin.webp"
                  alt="Smooth skin aesthetic"
                  className="h-[180px] w-full object-cover object-[center_22%] sm:h-[240px]"
                />
              </div>
              <div className="flex flex-1 flex-col justify-between rounded-[2rem] border border-[#E8D9CA] bg-[#F3EBE2] p-5">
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

      {/* SERVICES CATALOG */}
      <section id="services" className="border-b border-[#E8D9CA] bg-[#F3EBE2]/50 py-16">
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
                  activeCategorySlug === "all" ? "bg-[#292522] text-[#FAF7F2]" : "border border-[#E8D9CA] bg-white text-[#292522]"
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
                      : "border border-[#E8D9CA] bg-white text-[#292522]"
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
                  className="group flex flex-col justify-between overflow-hidden rounded-3xl border border-[#E8D9CA] bg-[#FAF7F2] transition hover:border-[#C69C88]"
                >
                  <div>
                    <div className="relative h-48 overflow-hidden">
                      <img
                        src={srv.image_url || "/images/sugaring-treatment.webp"}
                        alt={locale === "kk" ? srv.name_kk : srv.name_ru}
                        className="h-full w-full object-cover object-[center_22%] transition duration-500 group-hover:scale-105"
                      />
                      <span className="absolute left-3 top-3 rounded-full bg-[#292522]/85 px-3 py-1 text-[10px] font-semibold uppercase tracking-wider text-[#FAF7F2]">
                        {locale === "kk" ? cat?.name_kk : cat?.name_ru}
                      </span>
                    </div>
                    <div className="p-5">
                      <h3 className="font-serif-display text-2xl font-semibold text-[#292522]">
                        {locale === "kk" ? srv.name_kk : srv.name_ru}
                      </h3>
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

      {/* OPEN PRICE TABLE (БАҒАЛАР) */}
      <section id="prices" className="mx-auto max-w-7xl px-4 py-16 sm:px-6 lg:px-8">
        <div className="mb-8">
          <p className="text-xs font-semibold uppercase tracking-[0.2em] text-[#C69C88]">{t.sections.pricesEyebrow}</p>
          <h2 className="font-serif-display mt-1 text-3xl font-semibold sm:text-4xl">{t.sections.pricesTitle}</h2>
        </div>

        <div className="overflow-hidden rounded-3xl border border-[#E8D9CA] bg-white">
          <div className="divide-y divide-[#E8D9CA]/70">
            {data.services.map((srv) => (
              <div key={srv.id} className="flex flex-wrap items-center justify-between gap-4 px-5 py-4 hover:bg-[#FAF7F2]">
                <div>
                  <p className="text-sm font-semibold text-[#292522]">{locale === "kk" ? srv.name_kk : srv.name_ru}</p>
                  <p className="text-xs text-[#A99B89]">{srv.duration_minutes} мин</p>
                </div>
                <div className="flex items-center gap-4">
                  <div className="text-right">
                    <span className="tabular-nums text-base font-bold text-[#292522]">
                      {formatKzt(srv.promo_price_kzt ?? srv.price_kzt)}
                    </span>
                    {srv.promo_price_kzt !== null && (
                      <span className="ml-2 tabular-nums text-xs text-[#A99B89] line-through">{formatKzt(srv.price_kzt)}</span>
                    )}
                  </div>
                  <button
                    type="button"
                    onClick={() => jumpToBooking({ serviceId: srv.id })}
                    className="rounded-full border border-[#292522] px-4 py-1.5 text-xs font-semibold hover:bg-[#292522] hover:text-[#FAF7F2]"
                  >
                    {locale === "kk" ? "Жазылу" : "Записаться"}
                  </button>
                </div>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* INTERACTIVE BODY MAP + SERVER PRICE CALCULATOR */}
      <section id="body-map" className="border-y border-[#E8D9CA] bg-[#F3EBE2]/40 py-16">
        <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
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
            onClearZones={() => {
              setSelectedZoneIds([]);
              setPreselectedPackageId(undefined);
            }}
            method={calcMethod}
            onChangeMethod={setCalcMethod}
            onProceedToBook={() => jumpToBooking({ method: calcMethod })}
          />

          {/* Server-Verified Service Calculator + Automatic Cheaper Package Recommendation */}
          <div id="calculator" className="mt-8 rounded-3xl border border-[#E8D9CA] bg-white p-6">
            <div className="flex flex-wrap items-start justify-between gap-4">
              <div>
                <p className="text-xs font-semibold uppercase tracking-[0.18em] text-[#C69C88]">{t.sections.calcEyebrow}</p>
                <h3 className="font-serif-display text-2xl font-semibold">{t.sections.calcTitle}</h3>
              </div>

              {serverCalc && (
                <div className="flex flex-wrap items-center gap-6 text-sm">
                  <div>
                    <p className="text-[11px] text-[#A99B89]">{locale === "kk" ? "Ұзақтығы" : "Длительность"}</p>
                    <p className="tabular-nums font-semibold">{serverCalc.totalDurationMinutes} мин</p>
                  </div>
                  <div>
                    <p className="text-[11px] text-[#A99B89]">{locale === "kk" ? "Жеңілдік" : "Скидка"}</p>
                    <p className="tabular-nums font-semibold text-[#C69C88]">{formatKzt(serverCalc.discountKzt)}</p>
                  </div>
                  <div>
                    <p className="text-[11px] text-[#A99B89]">{locale === "kk" ? "Қорытынды баға" : "Итого"}</p>
                    <p className="font-serif-display tabular-nums text-2xl font-bold text-[#292522]">
                      {formatKzt(serverCalc.totalKzt)}
                    </p>
                  </div>
                </div>
              )}
            </div>

            {serverCalc && serverCalc.items.length > 0 ? (
              <div className="mt-4 space-y-2 border-t border-[#E8D9CA] pt-4">
                {serverCalc.items.map((item) => (
                  <div key={item.id} className="flex items-center justify-between text-xs">
                    <span>{locale === "kk" ? item.labelKk : item.labelRu}</span>
                    <div className="flex items-center gap-3">
                      <span className="tabular-nums font-semibold">{formatKzt(item.priceKzt)}</span>
                      <button
                        type="button"
                        onClick={() => toggleZone(item.id)}
                        className="text-[#A99B89] hover:text-rose-700"
                        aria-label="Remove zone"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </div>
                ))}

                {serverCalc.suggestedPackage && (
                  <div className="mt-4 flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-[#C69C88] bg-[#FAF7F2] p-4 text-xs">
                    <div>
                      <p className="font-bold text-[#292522]">
                        {locale === "kk"
                          ? `Дайын кешен тиімдірек: ${serverCalc.suggestedPackage.nameKk}`
                          : `Готовый комплекс выгоднее: ${serverCalc.suggestedPackage.nameRu}`}
                      </p>
                      <p className="mt-0.5 text-[#C69C88]">
                        {locale === "kk"
                          ? `${formatKzt(serverCalc.suggestedPackage.savingsKzt)} үнемдейсіз!`
                          : `Вы экономите ${formatKzt(serverCalc.suggestedPackage.savingsKzt)}!`}
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() =>
                        jumpToBooking({
                          packageId: serverCalc.suggestedPackage?.id,
                          zoneCodes: serverCalc.suggestedPackage?.zoneCodes,
                          method: serverCalc.suggestedPackage?.method,
                        })
                      }
                      className="rounded-full bg-[#292522] px-5 py-2 font-semibold text-[#FAF7F2]"
                    >
                      {locale === "kk" ? "Кешенмен жазылу" : "Выбрать комплекс"} (
                      {formatKzt(serverCalc.suggestedPackage.packagePriceKzt)})
                    </button>
                  </div>
                )}
              </div>
            ) : (
              <p className="mt-3 text-xs text-[#A99B89]">
                {locale === "kk"
                  ? "Есептеу үшін жоғарыдағы дене картасынан аймақтарды таңдаңыз."
                  : "Выберите зоны на карте тела выше для расчета."}
              </p>
            )}
          </div>
        </div>
      </section>

      {/* PACKAGES & PROMOTIONS */}
      <section id="packages" className="mx-auto max-w-7xl px-4 py-16 sm:px-6 lg:px-8">
        <div className="mb-8">
          <p className="text-xs font-semibold uppercase tracking-[0.2em] text-[#C69C88]">{t.sections.packagesEyebrow}</p>
          <h2 className="font-serif-display mt-1 text-3xl font-semibold sm:text-4xl">{t.sections.packagesTitle}</h2>
        </div>

        <div className="grid gap-5 md:grid-cols-2 lg:grid-cols-4">
          {data.packages.map((pkg) => {
            const savings = Math.round(((pkg.regular_price_kzt - pkg.package_price_kzt) / pkg.regular_price_kzt) * 100);
            const zoneCodes = JSON.parse(pkg.zone_codes_json || "[]") as string[];
            return (
              <div key={pkg.id} className="flex flex-col justify-between rounded-3xl border border-[#E8D9CA] bg-white p-6">
                <div>
                  <span className="inline-block rounded-full bg-[#F3EBE2] px-3 py-1 text-[11px] font-bold text-[#292522]">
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
                    onClick={() => jumpToBooking({ packageId: pkg.id, zoneCodes, method: pkg.method })}
                    className="mt-3 w-full rounded-full bg-[#292522] py-2.5 text-xs font-semibold text-[#FAF7F2] hover:bg-[#C69C88] hover:text-[#292522]"
                  >
                    {locale === "kk" ? "Кешенді таңдау" : "Выбрать комплекс"}
                  </button>
                </div>
              </div>
            );
          })}
        </div>

        {/* PROMOTIONS */}
        <div id="promotions" className="mt-16">
          <p className="text-xs font-semibold uppercase tracking-[0.2em] text-[#C69C88]">{t.sections.promosEyebrow}</p>
          <h2 className="font-serif-display mt-1 text-3xl font-semibold sm:text-4xl">{t.sections.promosTitle}</h2>

          <div className="mt-6 grid gap-5 md:grid-cols-3">
            {data.promotions.map((promo) => (
              <div
                key={promo.id}
                className="flex flex-col justify-between rounded-3xl border border-[#E8D9CA] bg-[#F3EBE2]/60 p-6"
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
                      className="inline-flex items-center gap-1 rounded-full border border-[#A99B89]/50 bg-white px-3 py-1 font-mono text-xs font-bold text-[#292522]"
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
        </div>
      </section>

      {/* ONLINE SMART BOOKING */}
      <section id="booking" className="border-y border-[#E8D9CA] bg-[#F3EBE2]/50 py-16">
        <div className="mx-auto max-w-6xl px-4 sm:px-6 lg:px-8">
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
            preselectedPackageId={preselectedPackageId}
            selectedZoneIds={selectedZoneIds}
            onToggleZone={toggleZone}
            preselectedPromoCode={preselectedPromoCode}
          />
        </div>
      </section>

      {/* ABOUT STUDIO & SPECIALISTS & INTERIOR GALLERY */}
      <section id="about" className="mx-auto max-w-7xl px-4 py-16 sm:px-6 lg:px-8">
        <div className="grid items-center gap-10 lg:grid-cols-12">
          <div className="space-y-4 lg:col-span-5">
            <p className="text-xs font-semibold uppercase tracking-[0.2em] text-[#C69C88]">{t.sections.aboutEyebrow}</p>
            <h2 className="font-serif-display text-3xl font-semibold sm:text-4xl">{t.sections.aboutTitle}</h2>
            <p className="text-sm leading-relaxed text-[#292522]/80">
              {locale === "kk"
                ? "SÄN Studio — әр қонақтың жайлылығы мен тері саулығын бірінші орынға қоятын эстетикалық кеңістік. Біз тек сертификатталған органикалық пасталар, италиялық полимерлі балауыз және медициналық деңгейдегі диодты лазер қолданамыз."
                : "SÄN Studio — пространство эстетики, где комфорт и здоровье кожи на первом месте. Сертифицированная органика, итальянский воск и диодный лазер 808 нм с сапфировым охлаждением."}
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

          <div id="interior" className="space-y-3 lg:col-span-7">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <p className="text-xs font-semibold uppercase tracking-[0.2em] text-[#C69C88]">{t.sections.interiorEyebrow}</p>
                <h3 className="font-serif-display text-2xl font-semibold">{t.sections.interiorTitle}</h3>
              </div>
              <span className="text-[11px] text-[#A99B89]">
                {locale === "kk" ? "Визуалды концепция және процедура үлгілері" : "Концептуальный интерьер и эстетика процедур"}
              </span>
            </div>
            <div className="grid grid-cols-2 gap-4 sm:grid-cols-3">
              {[
                { src: "/images/studio-reception.webp", label: locale === "kk" ? "Ресепшн және күту аймағы" : "Ресепшн и зона ожидания" },
                { src: "/images/sugaring-treatment.webp", label: locale === "kk" ? "Органикалық шугаринг" : "Органический шугаринг" },
                { src: "/images/waxing-treatment.webp", label: locale === "kk" ? "Балауыз процедурасы" : "Полимерный воск" },
                { src: "/images/laser-treatment.webp", label: locale === "kk" ? "Жабдық: диодты лазер" : "Оборудование: диодный лазер" },
                { src: "/images/silk-botanical-care.webp", label: locale === "kk" ? "Күтім құралдары" : "Средства ухода и детали" },
                { src: "/images/hero-smooth-skin.webp", label: locale === "kk" ? "Тазалық пен нәзіктік" : "Эстетика гладкой кожи" },
              ].map((img) => (
                <div key={img.src} className="group relative overflow-hidden rounded-2xl border border-[#E8D9CA]">
                  <img
                    src={img.src}
                    alt={img.label}
                    className={`h-44 w-full object-cover transition duration-500 group-hover:scale-105 ${
                      img.src.includes("hero-smooth-skin")
                        ? "object-[center_22%]"
                        : img.src.includes("studio-reception")
                          ? "object-[36%_center]"
                          : img.src.includes("laser-treatment")
                            ? "object-[center_20%]"
                            : ""
                    }`}
                  />
                  <div className="absolute inset-x-0 bottom-0 bg-[#292522]/75 px-3 py-2">
                    <p className="text-[11px] font-medium text-[#FAF7F2]">{img.label}</p>
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>

        {/* SPECIALISTS */}
        <div className="mt-16">
          <p className="text-xs font-semibold uppercase tracking-[0.2em] text-[#C69C88]">{t.sections.specialistsEyebrow}</p>
          <h2 className="font-serif-display mt-1 text-3xl font-semibold sm:text-4xl">{t.sections.specialistsTitle}</h2>
          <div className="mt-6 grid gap-6 md:grid-cols-3">
            {data.staff.map((sp) => (
              <div key={sp.id} className="overflow-hidden rounded-3xl border border-[#E8D9CA] bg-white">
                <img
                  src={sp.avatar_url || "/images/hero-smooth-skin.webp"}
                  alt={sp.full_name}
                  className="h-60 w-full object-cover object-[center_22%]"
                />
                <div className="p-6">
                  <div className="flex items-center justify-between">
                    <h3 className="font-serif-display text-2xl font-semibold">{sp.full_name}</h3>
                    <span className="inline-flex items-center gap-1 rounded-full bg-[#F3EBE2] px-2.5 py-1 text-[11px] font-semibold">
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
        </div>
      </section>

      {/* PREP + POST-PROCEDURE CARE */}
      <section className="border-y border-[#E8D9CA] bg-white py-16">
        <div className="mx-auto grid max-w-7xl gap-10 px-4 sm:px-6 lg:grid-cols-2 lg:px-8">
          <div>
            <p className="text-xs font-semibold uppercase tracking-[0.2em] text-[#C69C88]">{t.sections.prepEyebrow}</p>
            <h2 className="font-serif-display mt-1 text-3xl font-semibold">{t.sections.prepTitle}</h2>
            <div className="mt-6 grid gap-4 sm:grid-cols-2">
              {t.prepSteps.map((step, i) => (
                <div key={step.title} className="rounded-2xl border border-[#E8D9CA] bg-[#FAF7F2] p-5">
                  <span className="font-serif-display text-3xl font-bold text-[#C69C88]">0{i + 1}</span>
                  <h3 className="mt-2 text-sm font-bold">{step.title}</h3>
                  <p className="mt-1.5 text-xs leading-relaxed text-[#292522]/75">{step.desc}</p>
                </div>
              ))}
            </div>
          </div>

          <div>
            <p className="text-xs font-semibold uppercase tracking-[0.2em] text-[#C69C88]">{t.sections.aftercareEyebrow}</p>
            <h2 className="font-serif-display mt-1 text-3xl font-semibold">{t.sections.aftercareTitle}</h2>
            <div className="mt-6 grid gap-4 sm:grid-cols-2">
              {t.aftercareSteps.map((step, i) => (
                <div key={step.title} className="rounded-2xl border border-[#E8D9CA] bg-[#F3EBE2]/60 p-5">
                  <span className="font-serif-display text-3xl font-bold text-[#292522]">0{i + 1}</span>
                  <h3 className="mt-2 text-sm font-bold">{step.title}</h3>
                  <p className="mt-1.5 text-xs leading-relaxed text-[#292522]/75">{step.desc}</p>
                </div>
              ))}
            </div>
          </div>
        </div>
      </section>

      {/* FAQ + REVIEWS */}
      <section id="reviews" className="mx-auto max-w-7xl px-4 py-16 sm:px-6 lg:px-8">
        <div className="grid gap-10 lg:grid-cols-12">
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
                  {openFaq === idx && (
                    <p className="border-t border-[#E8D9CA]/60 px-5 py-3.5 text-xs leading-relaxed text-[#292522]/80">{faq.a}</p>
                  )}
                </div>
              ))}
            </div>
          </div>

          <div className="lg:col-span-6">
            <p className="text-xs font-semibold uppercase tracking-[0.2em] text-[#C69C88]">{t.sections.reviewsEyebrow}</p>
            <h2 className="font-serif-display mt-1 text-3xl font-semibold">{t.sections.reviewsTitle}</h2>
            <div className="mt-6 grid gap-4 sm:grid-cols-2">
              {data.reviews.map((rev) => (
                <div key={rev.id} className="flex flex-col justify-between rounded-3xl border border-[#E8D9CA] bg-white p-5">
                  <div>
                    <div className="flex items-center gap-1 text-[#C69C88]">
                      {Array.from({ length: rev.rating }).map((_, idx) => (
                        <Star key={idx} className="h-3.5 w-3.5 fill-[#C69C88]" />
                      ))}
                    </div>
                    <p className="mt-3 text-xs leading-relaxed text-[#292522]/85">&ldquo;{rev.comment}&rdquo;</p>
                  </div>
                  <p className="mt-4 text-xs font-bold text-[#292522]">{rev.author_name}</p>
                </div>
              ))}
            </div>
          </div>
        </div>
      </section>

      {/* CONTACTS (Phone, WhatsApp, Instagram, 2GIS, Address, Working Hours) */}
      <section id="contacts" className="border-t border-[#E8D9CA] bg-[#F3EBE2] py-16">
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
              <a
                href={sc("contact_instagram_url", "https://www.instagram.com/sarsembaeeva/")}
                target="_blank"
                rel="noopener noreferrer"
                className="flex items-center gap-3 hover:text-[#C69C88]"
              >
                <Instagram className="h-4 w-4 text-[#C69C88]" />
                <span className="underline decoration-[#C69C88]/50 underline-offset-4">
                  {branch?.instagram_handle || sc("contact_instagram", "@sarsembaeeva")}
                </span>
              </a>
            </div>
          </div>

          <div className="flex flex-col justify-between rounded-3xl border border-[#E8D9CA] bg-white p-7 lg:col-span-6">
            <div>
              <h3 className="font-serif-display text-2xl font-semibold">
                {locale === "kk" ? "Тікелей байланыс және 2GIS бағыты" : "Прямая связь и маршрут в 2GIS"}
              </h3>
              <p className="mt-2 text-xs text-[#A99B89]">
                {locale === "kk"
                  ? "Сұрақтарыңыз болса WhatsApp арқылы жазыңыз немесе студия мекенжайын 2GIS картасынан ашыңыз."
                  : "Напишите в WhatsApp для консультации или откройте маршрут до студии в 2GIS."}
              </p>
            </div>
            <div className="mt-6 flex flex-wrap gap-3">
              <a
                href={`https://wa.me/${whatsappDigits}?text=${encodeURIComponent(
                  locale === "kk" ? "Сәлеметсіз бе! Процедураға жазылғым келеді." : "Здравствуйте! Хочу записаться на процедуру."
                )}`}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex flex-1 items-center justify-center gap-2 rounded-full bg-[#292522] px-6 py-3 text-xs font-semibold text-[#FAF7F2] hover:bg-[#C69C88] hover:text-[#292522]"
              >
                <MessageCircle className="h-4 w-4" /> WhatsApp
              </a>
              <a
                href={gis2Url}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex flex-1 items-center justify-center gap-2 rounded-full border border-[#292522] px-6 py-3 text-xs font-semibold text-[#292522] hover:bg-[#F3EBE2]"
              >
                <MapPin className="h-4 w-4" /> 2GIS Карта
              </a>
            </div>
          </div>
        </div>
      </section>

      {/* FOOTER */}
      <footer className="bg-[#292522] px-4 py-10 text-xs text-[#E8D9CA]/80 sm:px-6 lg:px-8">
        <div className="mx-auto flex max-w-7xl flex-col justify-between gap-6 sm:flex-row sm:items-center">
          <div>
            <p className="font-serif-display text-xl font-semibold tracking-wider text-[#FAF7F2]">
              {sc("studio_name", "SÄN STUDIO")}
            </p>
            <p className="mt-1 text-[11px] text-[#A99B89]">{sc("studio_tagline", "")}</p>
          </div>
          <div className="flex flex-wrap items-center gap-5">
            <a href="#services" className="hover:text-[#FAF7F2]">{t.nav.services}</a>
            <a href="#prices" className="hover:text-[#FAF7F2]">{t.nav.prices}</a>
            <a href="#booking" className="hover:text-[#FAF7F2]">{t.nav.booking}</a>
            <button type="button" onClick={() => setPrivacyModalOpen(true)} className="hover:text-[#FAF7F2]">
              {locale === "kk" ? "Құпиялылық саясаты" : "Политика конфиденциальности"}
            </button>
          </div>
        </div>
      </footer>

      {/* MOBILE BOTTOM NAVIGATION (Clean landing actions only) */}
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
          className="flex flex-col items-center gap-0.5 rounded-full bg-[#292522] px-4 py-1.5 text-[10px] font-semibold text-[#FAF7F2]"
        >
          <Calendar className="h-4 w-4 text-[#C69C88]" />
          <span>{t.nav.booking}</span>
        </a>
        <a href="#prices" className="flex flex-col items-center gap-0.5 text-[10px] font-medium text-[#292522]">
          <Tag className="h-4 w-4" />
          <span>{t.nav.prices}</span>
        </a>
        <a href="#contacts" className="flex flex-col items-center gap-0.5 text-[10px] font-medium text-[#292522]">
          <Phone className="h-4 w-4" />
          <span>{t.nav.contacts}</span>
        </a>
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
                <p className="font-bold text-[#292522]">{locale === "kk" ? "Дайындық:" : "Подготовка:"}</p>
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
            <div className="mt-5 flex justify-end">
              <button
                type="button"
                onClick={() => {
                  const id = detailService.id;
                  setDetailService(null);
                  jumpToBooking({ serviceId: id });
                }}
                className="rounded-full bg-[#292522] px-6 py-2.5 text-xs font-semibold text-[#FAF7F2]"
              >
                {locale === "kk" ? "Жазылу" : "Записаться"}
              </button>
            </div>
          </div>
        </div>
      )}

      {privacyModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#292522]/60 p-4 backdrop-blur-sm">
          <div className="w-full max-w-lg rounded-3xl bg-[#FAF7F2] p-6 shadow-2xl">
            <div className="flex items-center justify-between">
              <h3 className="font-serif-display text-2xl font-semibold">
                {locale === "kk" ? "Дербес деректерді қорғау (ҚР Заңы)" : "Политика конфиденциальности (РК)"}
              </h3>
              <button type="button" onClick={() => setPrivacyModalOpen(false)}>
                <X className="h-5 w-5" />
              </button>
            </div>
            <p className="mt-3 text-xs leading-relaxed text-[#292522]/80">
              {locale === "kk"
                ? "Біз тек онлайн жазылуды растау үшін ең аз байланыс деректерін (аты-жөні, телефон) жинаймыз. Ешқандай аккаунт немесе құпия сөз талап етілмейді."
                : "Мы собираем только минимальные контактные данные (имя и телефон) для подтверждения записи. Регистрация и аккаунты не требуются."}
            </p>
          </div>
        </div>
      )}

      <AnalyticsConsentBanner
        locale={locale}
        ga4Id={data.analytics.ga4MeasurementId}
        metaPixelId={data.analytics.metaPixelId}
      />
    </div>
  );
}
