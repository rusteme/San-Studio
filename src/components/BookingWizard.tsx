"use client";

import { useEffect, useMemo, useState } from "react";
import {
  Calendar,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Clock,
  ExternalLink,
  MapPin,
  Sparkles,
  UserCheck,
} from "lucide-react";
import type { Locale } from "@/lib/i18n";
import { formatKzt, todayAlmatyDate } from "@/lib/timezone";
import { BodyZoneItem, getZonePrice, MethodType } from "./InteractiveBodyMap";

export interface ServiceItem {
  id: string;
  category_id: string;
  slug: string;
  name_kk: string;
  name_ru: string;
  description_kk: string;
  description_ru: string;
  image_url: string | null;
  price_kzt: number;
  promo_price_kzt: number | null;
  duration_minutes: number;
  specialist_ids_json: string;
}

export interface CategoryItem {
  id: string;
  slug: string;
  name_kk: string;
  name_ru: string;
}

export interface StaffItem {
  id: string;
  branch_id: string;
  full_name: string;
  role_title_kk: string;
  role_title_ru: string;
  bio_kk: string;
  bio_ru: string;
  experience_years: number;
  specializations_json: string;
  avatar_url: string | null;
}

interface SmartSlot {
  time: string;
  endTime: string;
  status: "free" | "busy" | "break" | "day_off" | "ended" | "past";
}

interface AvailabilityResponse {
  dayStatus: "working" | "day_off" | "holiday";
  holidayTitleKk?: string;
  holidayTitleRu?: string;
  intervalMinutes: 15 | 30;
  prepBufferMinutes: number;
  allSlots: SmartSlot[];
  slots: Array<{ time: string; startAt: string; endAt: string }>;
  alternatives: {
    sameDayNearest: string[];
    nextAvailableDays: Array<{ date: string; times: string[] }>;
    otherSpecialists: Array<{ staffId: string; staffName: string; times: string[] }>;
  };
}

interface Props {
  locale: Locale;
  categories: CategoryItem[];
  services: ServiceItem[];
  zones: BodyZoneItem[];
  staff: StaffItem[];
  preselectedServiceId?: string;
  preselectedStaffId?: string;
  preselectedPackageId?: string;
  selectedZoneIds: string[];
  onToggleZone: (zoneId: string) => void;
  preselectedPromoCode?: string;
}

export function BookingWizard({
  locale,
  categories,
  services,
  zones,
  staff,
  preselectedServiceId,
  preselectedStaffId,
  preselectedPackageId,
  selectedZoneIds,
  onToggleZone,
  preselectedPromoCode,
}: Props) {
  const [stepIndex, setStepIndex] = useState(0);
  const [serviceId, setServiceId] = useState<string>(preselectedServiceId || services[0]?.id || "");
  const [packageId, setPackageId] = useState<string | undefined>(preselectedPackageId);
  const [staffId, setStaffId] = useState<string>(preselectedStaffId || staff[0]?.id || "");
  const [date, setDate] = useState<string>(todayAlmatyDate());

  const [availability, setAvailability] = useState<AvailabilityResponse | null>(null);
  const [slotsLoading, setSlotsLoading] = useState(false);
  const [selectedTime, setSelectedTime] = useState<string>("");
  const [clickedBusyTime, setClickedBusyTime] = useState<string | null>(null);

  const [customerName, setCustomerName] = useState("");
  const [customerPhone, setCustomerPhone] = useState("+7 ");
  const [promoCode, setPromoCode] = useState(preselectedPromoCode || "");
  const [comment, setComment] = useState("");
  const [consentAccepted, setConsentAccepted] = useState(false);

  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [confirmation, setConfirmation] = useState<{
    bookingCode: string;
    servicesLabel: string;
    date: string;
    startTime: string;
    endTime: string;
    totalKzt: number;
    studioAddress: string;
    status: string;
    waUrl: string;
  } | null>(null);

  useEffect(() => {
    if (preselectedServiceId) setServiceId(preselectedServiceId);
  }, [preselectedServiceId]);

  useEffect(() => {
    if (preselectedStaffId) setStaffId(preselectedStaffId);
  }, [preselectedStaffId]);

  useEffect(() => {
    setPackageId(preselectedPackageId);
  }, [preselectedPackageId]);

  useEffect(() => {
    if (preselectedPromoCode) setPromoCode(preselectedPromoCode);
  }, [preselectedPromoCode]);

  const activeService = useMemo(() => services.find((s) => s.id === serviceId) || services[0], [services, serviceId]);
  const activeCategory = useMemo(
    () => categories.find((c) => c.id === activeService?.category_id),
    [categories, activeService]
  );
  const methodSlug = (activeCategory?.slug || "sugaring") as MethodType;
  const selectedZones = useMemo(() => zones.filter((z) => selectedZoneIds.includes(z.id)), [zones, selectedZoneIds]);

  const compatibleStaff = useMemo(() => {
    if (!activeService) return staff;
    try {
      const ids = JSON.parse(activeService.specialist_ids_json || "[]") as string[];
      if (ids.length === 0) return staff;
      const filtered = staff.filter((s) => ids.includes(s.id));
      return filtered.length > 0 ? filtered : staff;
    } catch {
      return staff;
    }
  }, [activeService, staff]);

  // Section 11: Hide specialist selection step if only 1 specialist is available
  const showSpecialistStep = staff.length > 1 && compatibleStaff.length > 1;

  const flowSteps = useMemo(() => {
    const base = [
      { id: "service", kk: "Қызмет", ru: "Услуга" },
      { id: "zones", kk: "Аймақтар және баға", ru: "Зоны и цена" },
    ];
    if (showSpecialistStep) {
      base.push({ id: "specialist", kk: "Маман", ru: "Мастер" });
    }
    base.push(
      { id: "datetime", kk: "Күн мен уақыт", ru: "Дата и время" },
      { id: "details", kk: "Байланыс", ru: "Контакты" },
      { id: "confirm", kk: "Растау", ru: "Подтверждение" }
    );
    return base;
  }, [showSpecialistStep]);

  const currentStepId = flowSteps[Math.min(stepIndex, flowSteps.length - 1)]?.id || "service";

  useEffect(() => {
    if (compatibleStaff.length > 0 && !compatibleStaff.some((s) => s.id === staffId)) {
      setStaffId(compatibleStaff[0].id);
    }
  }, [compatibleStaff, staffId]);

  const computedDuration = useMemo(() => {
    if (selectedZones.length > 0) {
      return selectedZones.reduce((acc, z) => acc + z.duration_minutes, 0);
    }
    return activeService?.duration_minutes || 30;
  }, [selectedZones, activeService]);

  const computedSubtotal = useMemo(() => {
    if (selectedZones.length > 0) {
      return selectedZones.reduce((acc, z) => acc + getZonePrice(z, methodSlug), 0);
    }
    return activeService ? activeService.promo_price_kzt ?? activeService.price_kzt : 0;
  }, [selectedZones, methodSlug, activeService]);

  const comboDiscount = !packageId && selectedZones.length >= 3 ? Math.round(computedSubtotal * 0.1) : 0;
  const estimatedTotal = Math.max(0, computedSubtotal - comboDiscount);

  useEffect(() => {
    if (!staffId || !date) return;
    let cancelled = false;
    setSlotsLoading(true);
    setSelectedTime("");
    setClickedBusyTime(null);
    fetch(
      `/api/availability?staffId=${encodeURIComponent(staffId)}&date=${encodeURIComponent(date)}&duration=${computedDuration}`
    )
      .then((r) => r.json())
      .then((data: AvailabilityResponse) => {
        if (!cancelled) {
          setAvailability(data);
          setSlotsLoading(false);
        }
      })
      .catch(() => {
        if (!cancelled) {
          setAvailability(null);
          setSlotsLoading(false);
        }
      });
    return () => {
      cancelled = true;
    };
  }, [staffId, date, computedDuration]);

  async function submitBooking() {
    setErrorMsg(null);
    setSubmitting(true);
    try {
      const params = new URLSearchParams(window.location.search);
      const res = await fetch("/api/bookings", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          serviceId,
          zoneIds: selectedZoneIds,
          packageId,
          staffId,
          date,
          time: selectedTime,
          customerName,
          customerPhone,
          locale,
          promoCode: promoCode.trim() || undefined,
          comment,
          consentAccepted,
          source: "web",
          utmSource: params.get("utm_source") || undefined,
          utmMedium: params.get("utm_medium") || undefined,
          utmCampaign: params.get("utm_campaign") || undefined,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setErrorMsg(data.error || "Қате орын алды / Произошла ошибка");
        setSubmitting(false);
        return;
      }

      if (window.localStorage.getItem("san_cookie_consent") === "granted" && typeof window !== "undefined") {
        const w = window as unknown as { gtag?: (...args: unknown[]) => void; fbq?: (...args: unknown[]) => void };
        w.gtag?.("event", "booking_completed", { currency: "KZT", value: data.totalKzt });
        w.fbq?.("track", "Schedule", { currency: "KZT", value: data.totalKzt });
      }

      setConfirmation({
        bookingCode: data.bookingCode,
        servicesLabel: data.servicesLabel,
        date: data.date,
        startTime: data.startTime,
        endTime: data.endTime,
        totalKzt: data.totalKzt,
        studioAddress: data.studioAddress,
        status: data.status,
        waUrl: data.waUrl,
      });
    } catch {
      setErrorMsg(locale === "kk" ? "Желі қатесі" : "Ошибка сети");
    } finally {
      setSubmitting(false);
    }
  }

  if (confirmation) {
    return (
      <div className="rounded-3xl border border-[#C69C88] bg-[#FAF7F2] p-7 shadow-lg sm:p-10">
        <div className="text-center">
          <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-full bg-[#E8D9CA] text-[#292522]">
            <CheckCircle2 className="h-8 w-8 text-[#C69C88]" />
          </div>
          <h3 className="font-serif-display mt-4 text-3xl font-semibold text-[#292522]">
            {locale === "kk" ? "Жазылуыңыз сәтті расталды!" : "Ваша запись успешно оформлена!"}
          </h3>
          <p className="mt-1 text-xs text-[#A99B89]">
            {locale === "kk" ? "Тіркелусіз, аккаунтсыз жылдам бронь" : "Мгновенная бронь без регистрации и аккаунта"}
          </p>
        </div>

        {/* All 8 required confirmation fields */}
        <div className="mt-7 grid gap-4 rounded-2xl border border-[#E8D9CA] bg-white p-5 text-xs sm:grid-cols-2">
          <div>
            <p className="text-[#A99B89]">{locale === "kk" ? "Бронь нөмірі" : "Номер брони"}</p>
            <p className="mt-0.5 font-mono text-base font-bold text-[#292522]">{confirmation.bookingCode}</p>
          </div>
          <div>
            <p className="text-[#A99B89]">{locale === "kk" ? "Жазылу статусы" : "Статус записи"}</p>
            <span className="mt-0.5 inline-block rounded-full bg-[#E8D9CA] px-3 py-0.5 font-semibold text-[#292522]">
              {confirmation.status === "pending"
                ? locale === "kk"
                  ? "Растау күтілуде (Pending)"
                  : "Ожидает подтверждения (Pending)"
                : confirmation.status}
            </span>
          </div>
          <div className="sm:col-span-2">
            <p className="text-[#A99B89]">{locale === "kk" ? "Қызметтер" : "Услуги"}</p>
            <p className="mt-0.5 text-sm font-semibold text-[#292522]">{confirmation.servicesLabel}</p>
          </div>
          <div>
            <p className="text-[#A99B89]">{locale === "kk" ? "Күні" : "Дата"}</p>
            <p className="mt-0.5 font-semibold text-[#292522]">{confirmation.date}</p>
          </div>
          <div>
            <p className="text-[#A99B89]">{locale === "kk" ? "Басталу және аяқталу уақыты (Asia/Almaty)" : "Время начала и окончания"}</p>
            <p className="mt-0.5 tabular-nums font-semibold text-[#292522]">
              {confirmation.startTime} – {confirmation.endTime}
            </p>
          </div>
          <div>
            <p className="text-[#A99B89]">{locale === "kk" ? "Жалпы сомасы" : "Общая сумма"}</p>
            <p className="font-serif-display tabular-nums mt-0.5 text-2xl font-bold text-[#292522]">
              {formatKzt(confirmation.totalKzt)}
            </p>
          </div>
          <div>
            <p className="text-[#A99B89]">{locale === "kk" ? "Студия мекенжайы" : "Адрес студии"}</p>
            <p className="mt-0.5 flex items-center gap-1 font-medium text-[#292522]">
              <MapPin className="h-3.5 w-3.5 text-[#C69C88]" />
              {confirmation.studioAddress}
            </p>
          </div>
        </div>

        <div className="mt-6 flex flex-wrap justify-center gap-3">
          <a
            href={confirmation.waUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-2 rounded-full bg-[#292522] px-6 py-3 text-xs font-semibold text-[#FAF7F2] transition hover:bg-[#C69C88] hover:text-[#292522]"
          >
            {locale === "kk" ? "WhatsApp арқылы еске салғыш алу" : "Получить подтверждение в WhatsApp"}
            <ExternalLink className="h-3.5 w-3.5" />
          </a>
          <button
            type="button"
            onClick={() => {
              setConfirmation(null);
              setStepIndex(0);
              setSelectedTime("");
            }}
            className="rounded-full border border-[#A99B89] px-6 py-3 text-xs font-medium text-[#292522] hover:bg-[#E8D9CA]/40"
          >
            {locale === "kk" ? "Жаңа жазылу" : "Новая запись"}
          </button>
        </div>
      </div>
    );
  }

  const slotBadgeStyle = (st: SmartSlot["status"], isSelected: boolean) => {
    if (isSelected) return "border-[#292522] bg-[#292522] text-[#FAF7F2]";
    if (st === "free") return "border-[#A99B89]/40 bg-[#FAF7F2] text-[#292522] hover:border-[#C69C88]";
    if (st === "break") return "border-amber-200 bg-amber-50/70 text-amber-800 cursor-pointer";
    if (st === "busy") return "border-[#E8D9CA] bg-[#F3EBE2] text-[#A99B89] line-through cursor-pointer";
    return "border-transparent bg-[#F3EBE2]/50 text-[#A99B89]/50 cursor-not-allowed";
  };

  return (
    <div className="rounded-3xl border border-[#A99B89]/30 bg-white p-5 shadow-sm sm:p-8">
      {/* Progress Steps */}
      <div className="mb-7 flex items-center gap-1.5 overflow-x-auto pb-2">
        {flowSteps.map((s, idx) => {
          const active = idx === stepIndex;
          const done = idx < stepIndex;
          return (
            <button
              key={s.id}
              type="button"
              onClick={() => {
                if (done) setStepIndex(idx);
              }}
              className={`flex shrink-0 items-center gap-1.5 rounded-full px-3.5 py-1.5 text-xs font-medium transition ${
                active
                  ? "bg-[#292522] text-[#FAF7F2]"
                  : done
                    ? "bg-[#E8D9CA] text-[#292522]"
                    : "bg-[#F3EBE2] text-[#A99B89]"
              }`}
            >
              <span className="tabular-nums font-bold">{idx + 1}.</span>
              <span>{locale === "kk" ? s.kk : s.ru}</span>
            </button>
          );
        })}
      </div>

      {/* Step: Service */}
      {currentStepId === "service" && (
        <div className="space-y-4">
          <h3 className="font-serif-display text-2xl font-semibold">
            {locale === "kk" ? "Қызмет түрін таңдаңыз" : "Выберите услугу"}
          </h3>
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {services.map((srv) => {
              const selected = srv.id === serviceId;
              const effectivePrice = srv.promo_price_kzt ?? srv.price_kzt;
              return (
                <button
                  key={srv.id}
                  type="button"
                  onClick={() => {
                    setServiceId(srv.id);
                    setPackageId(undefined);
                  }}
                  className={`flex flex-col justify-between rounded-2xl border p-4 text-left transition ${
                    selected ? "border-[#292522] bg-[#F3EBE2]" : "border-[#E8D9CA] bg-[#FAF7F2]/70 hover:border-[#C69C88]"
                  }`}
                >
                  <div>
                    <p className="text-sm font-semibold text-[#292522]">{locale === "kk" ? srv.name_kk : srv.name_ru}</p>
                    <p className="mt-1 line-clamp-2 text-xs text-[#A99B89]">
                      {locale === "kk" ? srv.description_kk : srv.description_ru}
                    </p>
                  </div>
                  <div className="mt-3 flex items-center justify-between text-xs">
                    <span className="text-[#A99B89]">{srv.duration_minutes} мин</span>
                    <span className="tabular-nums font-bold text-[#292522]">{formatKzt(effectivePrice)}</span>
                  </div>
                </button>
              );
            })}
          </div>
        </div>
      )}

      {/* Step: Zones & Price/Duration */}
      {currentStepId === "zones" && (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="font-serif-display text-2xl font-semibold">
              {locale === "kk" ? "Аймақтарды таңдаңыз және бағасын көріңіз" : "Выберите зоны и проверьте стоимость"}
            </h3>
            <span className="text-xs text-[#C69C88]">
              {locale === "kk" ? "3+ аймаққа −10% жеңілдік" : "−10% при выборе от 3 зон"}
            </span>
          </div>
          <div className="grid gap-2.5 sm:grid-cols-2 lg:grid-cols-3">
            {zones.map((z) => {
              const active = selectedZoneIds.includes(z.id);
              return (
                <button
                  key={z.id}
                  type="button"
                  onClick={() => {
                    setPackageId(undefined);
                    onToggleZone(z.id);
                  }}
                  className={`flex items-center justify-between rounded-xl border p-3 text-left text-xs transition ${
                    active ? "border-[#292522] bg-[#E8D9CA]/80" : "border-[#E8D9CA] bg-[#FAF7F2]"
                  }`}
                >
                  <div>
                    <p className="font-medium text-[#292522]">{locale === "kk" ? z.name_kk : z.name_ru}</p>
                    <p className="text-[11px] text-[#A99B89]">{z.duration_minutes} мин</p>
                  </div>
                  <span className="tabular-nums font-semibold">{formatKzt(getZonePrice(z, methodSlug))}</span>
                </button>
              );
            })}
          </div>
        </div>
      )}

      {/* Step: Specialist (shown only if >1 compatible specialist) */}
      {currentStepId === "specialist" && (
        <div className="space-y-4">
          <h3 className="font-serif-display text-2xl font-semibold">
            {locale === "kk" ? "Маманды таңдаңыз" : "Выберите специалиста"}
          </h3>
          <div className="grid gap-4 sm:grid-cols-3">
            {compatibleStaff.map((sp) => {
              const active = sp.id === staffId;
              return (
                <button
                  key={sp.id}
                  type="button"
                  onClick={() => setStaffId(sp.id)}
                  className={`rounded-2xl border p-4 text-left transition ${
                    active ? "border-[#292522] bg-[#F3EBE2]" : "border-[#E8D9CA] bg-[#FAF7F2]"
                  }`}
                >
                  <div className="flex items-center gap-3">
                    <img
                      src={sp.avatar_url || "/images/hero-smooth-skin.webp"}
                      alt={sp.full_name}
                      className="h-12 w-12 rounded-full object-cover"
                    />
                    <div>
                      <p className="text-sm font-semibold text-[#292522]">{sp.full_name}</p>
                      <p className="text-xs text-[#A99B89]">{locale === "kk" ? sp.role_title_kk : sp.role_title_ru}</p>
                    </div>
                  </div>
                  <p className="mt-3 text-xs text-[#292522]/75">
                    {locale === "kk" ? `Тәжірибе: ${sp.experience_years} жыл` : `Опыт: ${sp.experience_years} лет`}
                  </p>
                </button>
              );
            })}
          </div>
        </div>
      )}

      {/* Step: Smart Calendar Date & Time */}
      {currentStepId === "datetime" && (
        <div className="space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h3 className="font-serif-display text-2xl font-semibold">
                {locale === "kk" ? "Күнді және бос уақытты таңдаңыз" : "Выберите дату и свободное время"}
              </h3>
              <p className="text-xs text-[#A99B89]">
                Asia/Almaty · {computedDuration} мин ·{" "}
                {availability ? `${availability.intervalMinutes} мин интервал` : ""}
              </p>
            </div>
            <div className="flex items-center gap-2">
              <Calendar className="h-4 w-4 text-[#C69C88]" />
              <input
                type="date"
                min={todayAlmatyDate()}
                value={date}
                onChange={(e) => setDate(e.target.value)}
                className="rounded-xl border border-[#A99B89]/50 bg-[#FAF7F2] px-3.5 py-2 text-sm font-medium text-[#292522]"
              />
            </div>
          </div>

          {/* 5 Calendar Status Legend */}
          <div className="flex flex-wrap gap-3 text-[11px] text-[#292522]/80">
            <span className="inline-flex items-center gap-1.5">
              <span className="h-2.5 w-2.5 rounded-full border border-[#A99B89] bg-[#FAF7F2]" />
              {locale === "kk" ? "Бос" : "Свободно"}
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="h-2.5 w-2.5 rounded-full bg-[#E8D9CA]" />
              {locale === "kk" ? "Бос емес" : "Занято"}
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="h-2.5 w-2.5 rounded-full bg-amber-200" />
              {locale === "kk" ? "Үзіліс" : "Перерыв"}
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="h-2.5 w-2.5 rounded-full bg-[#A99B89]/30" />
              {locale === "kk" ? "Өтіп кеткен / Жұмыс күні аяқталған" : "Прошло / День завершен"}
            </span>
          </div>

          {slotsLoading ? (
            <p className="text-sm text-[#A99B89]">{locale === "kk" ? "Күнтізбе тексерілуде..." : "Проверяем расписание..."}</p>
          ) : availability?.dayStatus === "day_off" || availability?.dayStatus === "holiday" ? (
            <div className="rounded-2xl border border-[#C69C88]/50 bg-[#F3EBE2] p-5 text-xs">
              <p className="font-bold text-[#292522]">
                {availability.dayStatus === "holiday"
                  ? locale === "kk"
                    ? `Мереке күні (Демалыс): ${availability.holidayTitleKk}`
                    : `Праздничный день: ${availability.holidayTitleRu}`
                  : locale === "kk"
                    ? "Демалыс күні: бұл күні маман қабылдамайды"
                    : "Выходной день: специалист не ведет прием"}
              </p>
            </div>
          ) : (
            <div className="grid grid-cols-3 gap-2 sm:grid-cols-6">
              {(availability?.allSlots || []).map((slot) => {
                const isFree = slot.status === "free";
                const isSelected = selectedTime === slot.time;
                return (
                  <button
                    key={slot.time}
                    type="button"
                    disabled={slot.status === "past" || slot.status === "ended"}
                    onClick={() => {
                      if (isFree) {
                        setSelectedTime(slot.time);
                        setClickedBusyTime(null);
                      } else if (slot.status === "busy" || slot.status === "break") {
                        setClickedBusyTime(slot.time);
                      }
                    }}
                    className={`tabular-nums rounded-xl border py-2.5 text-xs font-semibold transition ${slotBadgeStyle(
                      slot.status,
                      isSelected
                    )}`}
                  >
                    <span>{slot.time}</span>
                    {slot.status === "break" && (
                      <span className="block text-[9px] font-normal">
                        {locale === "kk" ? "Үзіліс" : "Перерыв"}
                      </span>
                    )}
                    {slot.status === "busy" && (
                      <span className="block text-[9px] font-normal">
                        {locale === "kk" ? "Бос емес" : "Занято"}
                      </span>
                    )}
                  </button>
                );
              })}
            </div>
          )}

          {/* Section 13: Smart Alternatives for Busy Slots / Empty Days */}
          {(clickedBusyTime ||
            (availability && availability.slots.length === 0 && !slotsLoading)) &&
            availability?.alternatives && (
              <div className="rounded-2xl border border-[#C69C88] bg-[#FAF7F2] p-4 text-xs">
                <p className="font-bold text-[#292522]">
                  {clickedBusyTime
                    ? locale === "kk"
                      ? `${clickedBusyTime} уақыты бос емес. Жақын балама уақыттар:`
                      : `Время ${clickedBusyTime} занято. Ближайшие альтернативы:`
                    : locale === "kk"
                      ? "Бұл күні бос уақыт жоқ. Ең жақын бос күндер мен мамандар:"
                      : "На эту дату свободных окон нет. Ближайшие доступные варианты:"}
                </p>

                {availability.alternatives.sameDayNearest.length > 0 && (
                  <div className="mt-2 flex flex-wrap items-center gap-2">
                    <span className="text-[#A99B89]">{locale === "kk" ? "Осы күні:" : "В этот день:"}</span>
                    {availability.alternatives.sameDayNearest.map((t) => (
                      <button
                        key={t}
                        type="button"
                        onClick={() => {
                          setSelectedTime(t);
                          setClickedBusyTime(null);
                        }}
                        className="rounded-full bg-[#292522] px-3 py-1 font-semibold text-[#FAF7F2]"
                      >
                        {t}
                      </button>
                    ))}
                  </div>
                )}

                {availability.alternatives.otherSpecialists.length > 0 && (
                  <div className="mt-2 space-y-1">
                    <span className="text-[#A99B89]">{locale === "kk" ? "Басқа мамандарда:" : "У других мастеров:"}</span>
                    <div className="flex flex-wrap gap-2">
                      {availability.alternatives.otherSpecialists.map((alt) => (
                        <button
                          key={alt.staffId}
                          type="button"
                          onClick={() => {
                            setStaffId(alt.staffId);
                            setClickedBusyTime(null);
                          }}
                          className="rounded-full border border-[#C69C88] bg-white px-3 py-1 font-medium text-[#292522]"
                        >
                          {alt.staffName} ({alt.times.slice(0, 2).join(", ")})
                        </button>
                      ))}
                    </div>
                  </div>
                )}

                {availability.alternatives.nextAvailableDays.length > 0 && (
                  <div className="mt-2 flex flex-wrap items-center gap-2">
                    <span className="text-[#A99B89]">{locale === "kk" ? "Келесі күндер:" : "Ближайшие даты:"}</span>
                    {availability.alternatives.nextAvailableDays.map((d) => (
                      <button
                        key={d.date}
                        type="button"
                        onClick={() => setDate(d.date)}
                        className="rounded-full border border-[#A99B89]/50 bg-white px-3 py-1 font-medium text-[#292522]"
                      >
                        {d.date} ({d.times[0]})
                      </button>
                    ))}
                  </div>
                )}
              </div>
            )}
        </div>
      )}

      {/* Step: Client Details & Consent */}
      {currentStepId === "details" && (
        <div className="space-y-4">
          <h3 className="font-serif-display text-2xl font-semibold">
            {locale === "kk" ? "Аты-жөніңіз бен телефоныңыз" : "Ваше имя и номер телефона"}
          </h3>
          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-xs font-medium text-[#A99B89]">
                {locale === "kk" ? "Аты-жөніңіз *" : "Ваше имя *"}
              </label>
              <input
                type="text"
                value={customerName}
                onChange={(e) => setCustomerName(e.target.value)}
                placeholder={locale === "kk" ? "Айгерім" : "Алина"}
                className="w-full rounded-xl border border-[#A99B89]/50 bg-[#FAF7F2] px-4 py-2.5 text-sm focus:border-[#292522] focus:outline-none"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-[#A99B89]">
                {locale === "kk" ? "Телефон (WhatsApp) *" : "Телефон (WhatsApp) *"}
              </label>
              <input
                type="tel"
                value={customerPhone}
                onChange={(e) => setCustomerPhone(e.target.value)}
                placeholder="+7 701 000 00 00"
                className="w-full rounded-xl border border-[#A99B89]/50 bg-[#FAF7F2] px-4 py-2.5 text-sm focus:border-[#292522] focus:outline-none"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-[#A99B89]">
                {locale === "kk" ? "Промокод (бар болса)" : "Промокод (если есть)"}
              </label>
              <input
                type="text"
                value={promoCode}
                onChange={(e) => setPromoCode(e.target.value.toUpperCase())}
                placeholder="FIRST20"
                className="w-full rounded-xl border border-[#A99B89]/50 bg-[#FAF7F2] px-4 py-2.5 text-sm uppercase focus:border-[#292522] focus:outline-none"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-[#A99B89]">
                {locale === "kk" ? "Ескерту (міндетті емес)" : "Комментарий (необязательно)"}
              </label>
              <input
                type="text"
                value={comment}
                onChange={(e) => setComment(e.target.value)}
                placeholder={locale === "kk" ? "Сезімтал тері..." : "Чувствительная кожа..."}
                className="w-full rounded-xl border border-[#A99B89]/50 bg-[#FAF7F2] px-4 py-2.5 text-sm focus:border-[#292522] focus:outline-none"
              />
            </div>
          </div>

          <label className="flex cursor-pointer items-start gap-2.5 rounded-2xl border border-[#E8D9CA] bg-[#FAF7F2] p-3.5 text-xs text-[#292522]/85">
            <input
              type="checkbox"
              checked={consentAccepted}
              onChange={(e) => setConsentAccepted(e.target.checked)}
              className="mt-0.5 h-4 w-4 accent-[#292522]"
            />
            <span>
              {locale === "kk"
                ? "Мен жазылу ережелерімен және дербес деректерді өңдеуге келісім беремін."
                : "Я даю согласие на обработку контактных данных для подтверждения и напоминания о записи."}
            </span>
          </label>
        </div>
      )}

      {/* Step: Confirmation Summary */}
      {currentStepId === "confirm" && (
        <div className="space-y-4">
          <h3 className="font-serif-display text-2xl font-semibold">
            {locale === "kk" ? "Жазылуды тексеру және растау" : "Проверьте детали записи"}
          </h3>
          <div className="grid gap-3 rounded-2xl border border-[#E8D9CA] bg-[#FAF7F2] p-5 text-sm sm:grid-cols-2">
            <div>
              <p className="text-xs text-[#A99B89]">{locale === "kk" ? "Қызмет" : "Услуга"}</p>
              <p className="font-semibold">{locale === "kk" ? activeService?.name_kk : activeService?.name_ru}</p>
              {selectedZones.length > 0 && (
                <p className="mt-1 text-xs text-[#292522]/75">
                  {selectedZones.map((z) => (locale === "kk" ? z.name_kk : z.name_ru)).join(", ")}
                </p>
              )}
            </div>
            <div>
              <p className="text-xs text-[#A99B89]">{locale === "kk" ? "Маман және уақыт" : "Мастер и время"}</p>
              <p className="font-semibold">{staff.find((s) => s.id === staffId)?.full_name}</p>
              <p className="text-xs text-[#292522]/80">
                {date} · {selectedTime} (Asia/Almaty, ~{computedDuration} мин)
              </p>
            </div>
            <div>
              <p className="text-xs text-[#A99B89]">{locale === "kk" ? "Клиент" : "Клиент"}</p>
              <p className="font-semibold">{customerName}</p>
              <p className="text-xs text-[#292522]/80">{customerPhone}</p>
            </div>
            <div>
              <p className="text-xs text-[#A99B89]">{locale === "kk" ? "Болжамды сома" : "Итоговая сумма"}</p>
              <p className="font-serif-display tabular-nums text-2xl font-bold text-[#292522]">{formatKzt(estimatedTotal)}</p>
            </div>
          </div>
          {errorMsg && (
            <div className="rounded-xl border border-red-300 bg-red-50 px-4 py-3 text-xs font-medium text-red-800">{errorMsg}</div>
          )}
        </div>
      )}

      {/* Navigation Footer */}
      <div className="mt-7 flex flex-wrap items-center justify-between gap-3 border-t border-[#E8D9CA] pt-5">
        <div className="flex items-center gap-3 text-xs text-[#A99B89]">
          <Sparkles className="h-4 w-4 text-[#C69C88]" />
          <span className="tabular-nums font-semibold text-[#292522]">{formatKzt(estimatedTotal)}</span>
          <span className="inline-flex items-center gap-1">
            <Clock className="h-3.5 w-3.5" /> {computedDuration} мин
          </span>
        </div>

        <div className="flex items-center gap-2.5">
          {stepIndex > 0 && (
            <button
              type="button"
              onClick={() => setStepIndex((i) => i - 1)}
              className="inline-flex items-center gap-1 rounded-full border border-[#A99B89]/50 px-4 py-2.5 text-xs font-medium text-[#292522] hover:bg-[#F3EBE2]"
            >
              <ChevronLeft className="h-4 w-4" />
              {locale === "kk" ? "Артқа" : "Назад"}
            </button>
          )}

          {stepIndex < flowSteps.length - 1 ? (
            <button
              type="button"
              onClick={() => {
                if (currentStepId === "datetime" && !selectedTime) {
                  setErrorMsg(locale === "kk" ? "Бос уақытты таңдаңыз" : "Выберите свободное время");
                  return;
                }
                if (
                  currentStepId === "details" &&
                  (!customerName.trim() || customerPhone.replace(/\D/g, "").length < 10 || !consentAccepted)
                ) {
                  setErrorMsg(
                    locale === "kk"
                      ? "Аты-жөніңізді, телефонды және келісімді толтырыңыз"
                      : "Заполните имя, телефон и подтвердите согласие"
                  );
                  return;
                }
                setErrorMsg(null);
                setStepIndex((i) => i + 1);
              }}
              className="inline-flex items-center gap-1.5 rounded-full bg-[#292522] px-6 py-2.5 text-xs font-semibold text-[#FAF7F2] transition hover:bg-[#C69C88] hover:text-[#292522]"
            >
              {locale === "kk" ? "Келесі" : "Далее"}
              <ChevronRight className="h-4 w-4" />
            </button>
          ) : (
            <button
              type="button"
              disabled={submitting}
              onClick={submitBooking}
              className="inline-flex items-center gap-2 rounded-full bg-[#C69C88] px-7 py-3 text-xs font-bold text-[#292522] transition hover:bg-[#E8D9CA] disabled:opacity-50"
            >
              <UserCheck className="h-4 w-4" />
              {submitting
                ? locale === "kk"
                  ? "Тіркелуде..."
                  : "Записываем..."
                : locale === "kk"
                  ? "Жазылуды растау"
                  : "Подтвердить запись"}
            </button>
          )}
        </div>
      </div>

      {errorMsg && currentStepId !== "confirm" && (
        <p className="mt-3 text-right text-xs font-medium text-red-700">{errorMsg}</p>
      )}
    </div>
  );
}
