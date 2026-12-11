"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { Calendar, CheckCircle2, ChevronLeft, ChevronRight, Clock, ExternalLink, Sparkles, UserCheck } from "lucide-react";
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

interface Props {
  locale: Locale;
  categories: CategoryItem[];
  services: ServiceItem[];
  zones: BodyZoneItem[];
  staff: StaffItem[];
  preselectedServiceId?: string;
  preselectedStaffId?: string;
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
  selectedZoneIds,
  onToggleZone,
  preselectedPromoCode,
}: Props) {
  const [step, setStep] = useState(1);
  const [serviceId, setServiceId] = useState<string>(preselectedServiceId || services[0]?.id || "");
  const [staffId, setStaffId] = useState<string>(preselectedStaffId || staff[0]?.id || "");
  const [date, setDate] = useState<string>(todayAlmatyDate());
  const [slots, setSlots] = useState<Array<{ time: string; startAt: string; endAt: string }>>([]);
  const [slotsLoading, setSlotsLoading] = useState(false);
  const [selectedTime, setSelectedTime] = useState<string>("");

  const [customerName, setCustomerName] = useState("");
  const [customerPhone, setCustomerPhone] = useState("+7 ");
  const [promoCode, setPromoCode] = useState(preselectedPromoCode || "");
  const [comment, setComment] = useState("");
  const [consentAccepted, setConsentAccepted] = useState(false);

  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [confirmation, setConfirmation] = useState<{
    bookingCode: string;
    totalKzt: number;
    waUrl: string;
    startAt: string;
  } | null>(null);

  useEffect(() => {
    if (preselectedServiceId) setServiceId(preselectedServiceId);
  }, [preselectedServiceId]);

  useEffect(() => {
    if (preselectedStaffId) setStaffId(preselectedStaffId);
  }, [preselectedStaffId]);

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

  const comboDiscount = selectedZones.length >= 3 ? Math.round(computedSubtotal * 0.1) : 0;
  const estimatedTotal = Math.max(0, computedSubtotal - comboDiscount);

  // Compatible specialists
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

  useEffect(() => {
    if (compatibleStaff.length > 0 && !compatibleStaff.some((s) => s.id === staffId)) {
      setStaffId(compatibleStaff[0].id);
    }
  }, [compatibleStaff, staffId]);

  // Fetch live DB availability when on step 4 or 5
  useEffect(() => {
    if (!staffId || !date) return;
    let cancelled = false;
    setSlotsLoading(true);
    setSelectedTime("");
    fetch(`/api/availability?staffId=${encodeURIComponent(staffId)}&date=${encodeURIComponent(date)}&duration=${computedDuration}`)
      .then((r) => r.json())
      .then((data) => {
        if (!cancelled) {
          setSlots(data.slots || []);
          setSlotsLoading(false);
        }
      })
      .catch(() => {
        if (!cancelled) {
          setSlots([]);
          setSlotsLoading(false);
        }
      });
    return () => {
      cancelled = true;
    };
  }, [staffId, date, computedDuration]);

  const stepLabels =
    locale === "kk"
      ? ["Қызмет", "Аймақтар", "Маман", "Күн", "Уақыт", "Деректер", "Растау"]
      : ["Услуга", "Зоны", "Мастер", "Дата", "Время", "Данные", "Подтверждение"];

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

      // Consent-gated anonymized conversion event (NO intimate zone details sent!)
      if (window.localStorage.getItem("san_cookie_consent") === "granted" && typeof window !== "undefined") {
        const w = window as unknown as { gtag?: (...args: unknown[]) => void; fbq?: (...args: unknown[]) => void };
        w.gtag?.("event", "booking_completed", { currency: "KZT", value: data.totalKzt });
        w.fbq?.("track", "Schedule", { currency: "KZT", value: data.totalKzt });
      }

      setConfirmation({
        bookingCode: data.bookingCode,
        totalKzt: data.totalKzt,
        waUrl: data.waUrl,
        startAt: data.startAt,
      });
    } catch {
      setErrorMsg(locale === "kk" ? "Желі қатесі" : "Ошибка сети");
    } finally {
      setSubmitting(false);
    }
  }

  if (confirmation) {
    return (
      <div className="rounded-3xl border border-[#C69C88] bg-white p-8 text-center shadow-lg">
        <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-full bg-[#E8D9CA] text-[#292522]">
          <CheckCircle2 className="h-8 w-8 text-[#C69C88]" />
        </div>
        <h3 className="font-serif-display mt-4 text-3xl font-semibold text-[#292522]">
          {locale === "kk" ? "Жазылу сәтті тіркелді!" : "Запись успешно создана!"}
        </h3>
        <p className="mt-2 text-sm text-[#A99B89]">
          {locale === "kk" ? "Бронь коды:" : "Код брони:"}{" "}
          <strong className="font-mono text-[#292522]">{confirmation.bookingCode}</strong> ·{" "}
          <span className="tabular-nums font-semibold text-[#292522]">{formatKzt(confirmation.totalKzt)}</span>
        </p>
        <p className="mt-1 text-xs text-[#A99B89]">
          {date} · {selectedTime} (Asia/Almaty)
        </p>
        <div className="mt-6 flex flex-wrap justify-center gap-3">
          <a
            href={confirmation.waUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-2 rounded-full bg-[#292522] px-6 py-3 text-sm font-semibold text-[#FAF7F2] transition hover:bg-[#C69C88] hover:text-[#292522]"
          >
            {locale === "kk" ? "WhatsApp арқылы растау" : "Подтвердить в WhatsApp"}
            <ExternalLink className="h-4 w-4" />
          </a>
          <Link
            href="/portal"
            className="rounded-full border border-[#A99B89] px-6 py-3 text-sm font-medium text-[#292522] hover:bg-[#E8D9CA]/40"
          >
            {locale === "kk" ? "Жеке кабинетке өту" : "Перейти в Личный кабинет"}
          </Link>
          <button
            type="button"
            onClick={() => {
              setConfirmation(null);
              setStep(1);
              setSelectedTime("");
            }}
            className="rounded-full px-5 py-3 text-sm text-[#A99B89] hover:text-[#292522]"
          >
            {locale === "kk" ? "Тағы жазылу" : "Новая запись"}
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="rounded-3xl border border-[#A99B89]/30 bg-white/90 p-5 shadow-md backdrop-blur sm:p-8">
      {/* 7-Step Progress Bar */}
      <div className="mb-8 flex items-center justify-between gap-1 overflow-x-auto pb-2">
        {stepLabels.map((label, idx) => {
          const num = idx + 1;
          const active = step === num;
          const done = step > num;
          return (
            <button
              key={label}
              type="button"
              onClick={() => {
                if (done) setStep(num);
              }}
              className={`flex shrink-0 items-center gap-2 rounded-full px-3 py-1.5 text-xs font-medium transition ${
                active
                  ? "bg-[#292522] text-[#FAF7F2]"
                  : done
                    ? "bg-[#E8D9CA] text-[#292522]"
                    : "bg-[#FAF7F2] text-[#A99B89]"
              }`}
            >
              <span className="tabular-nums font-bold">{num}.</span>
              <span>{label}</span>
            </button>
          );
        })}
      </div>

      {/* Step 1: Service */}
      {step === 1 && (
        <div className="space-y-4">
          <h3 className="font-serif-display text-2xl font-semibold">
            {locale === "kk" ? "1. Қызмет түрін таңдаңыз" : "1. Выберите услугу"}
          </h3>
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {services.map((srv) => {
              const selected = srv.id === serviceId;
              const effectivePrice = srv.promo_price_kzt ?? srv.price_kzt;
              return (
                <button
                  key={srv.id}
                  type="button"
                  onClick={() => setServiceId(srv.id)}
                  className={`flex flex-col justify-between rounded-2xl border p-4 text-left transition ${
                    selected ? "border-[#292522] bg-[#E8D9CA]/60 shadow-sm" : "border-[#A99B89]/30 bg-[#FAF7F2]/60 hover:border-[#C69C88]"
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

      {/* Step 2: Zones */}
      {step === 2 && (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="font-serif-display text-2xl font-semibold">
              {locale === "kk" ? "2. Қосымша немесе нақты аймақтар (міндетті емес)" : "2. Выберите зоны (опционально)"}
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
                  onClick={() => onToggleZone(z.id)}
                  className={`flex items-center justify-between rounded-xl border p-3 text-left text-xs transition ${
                    active ? "border-[#292522] bg-[#E8D9CA]/70" : "border-[#A99B89]/30 bg-[#FAF7F2]"
                  }`}
                >
                  <span className="font-medium text-[#292522]">{locale === "kk" ? z.name_kk : z.name_ru}</span>
                  <span className="tabular-nums font-semibold">{formatKzt(getZonePrice(z, methodSlug))}</span>
                </button>
              );
            })}
          </div>
        </div>
      )}

      {/* Step 3: Specialist */}
      {step === 3 && (
        <div className="space-y-4">
          <h3 className="font-serif-display text-2xl font-semibold">
            {locale === "kk" ? "3. Маманды таңдаңыз" : "3. Выберите специалиста"}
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
                    active ? "border-[#292522] bg-[#E8D9CA]/60 shadow-sm" : "border-[#A99B89]/30 bg-[#FAF7F2]"
                  }`}
                >
                  <div className="flex items-center gap-3">
                    <img
                      src={sp.avatar_url || "/images/hero-smooth-skin.jpg"}
                      alt={sp.full_name}
                      className="h-12 w-12 rounded-full object-cover"
                    />
                    <div>
                      <p className="text-sm font-semibold text-[#292522]">{sp.full_name}</p>
                      <p className="text-xs text-[#A99B89]">{locale === "kk" ? sp.role_title_kk : sp.role_title_ru}</p>
                    </div>
                  </div>
                  <p className="mt-3 text-xs text-[#292522]/80">
                    {locale === "kk" ? `Тәжірибе: ${sp.experience_years} жыл` : `Опыт: ${sp.experience_years} лет`}
                  </p>
                </button>
              );
            })}
          </div>
        </div>
      )}

      {/* Step 4: Date */}
      {step === 4 && (
        <div className="space-y-4">
          <h3 className="font-serif-display text-2xl font-semibold">
            {locale === "kk" ? "4. Күнді таңдаңыз (Asia/Almaty)" : "4. Выберите дату (Asia/Almaty)"}
          </h3>
          <div className="max-w-sm">
            <label className="mb-1.5 flex items-center gap-2 text-xs font-medium text-[#A99B89]">
              <Calendar className="h-4 w-4 text-[#C69C88]" />
              {locale === "kk" ? "Келу күні" : "Дата визита"}
            </label>
            <input
              type="date"
              min={todayAlmatyDate()}
              value={date}
              onChange={(e) => setDate(e.target.value)}
              className="w-full rounded-xl border border-[#A99B89]/50 bg-[#FAF7F2] px-4 py-3 text-sm font-medium text-[#292522] focus:border-[#292522] focus:outline-none"
            />
          </div>
        </div>
      )}

      {/* Step 5: Time */}
      {step === 5 && (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="font-serif-display text-2xl font-semibold">
              {locale === "kk" ? "5. Бос уақытты таңдаңыз" : "5. Выберите свободное время"}
            </h3>
            <span className="inline-flex items-center gap-1.5 text-xs text-[#A99B89]">
              <Clock className="h-3.5 w-3.5 text-[#C69C88]" />
              {date} · {computedDuration} мин (Asia/Almaty)
            </span>
          </div>

          {slotsLoading ? (
            <p className="text-sm text-[#A99B89]">{locale === "kk" ? "Бос уақыттар тексерілуде..." : "Загружаем свободные окна..."}</p>
          ) : slots.length === 0 ? (
            <div className="rounded-2xl border border-[#C69C88]/50 bg-[#E8D9CA]/40 p-4 text-sm text-[#292522]">
              {locale === "kk"
                ? "Бұл күні бос уақыт жоқ (маман демалыста немесе барлық уақыт бос емес). Басқа күнді немесе маманды таңдаңыз."
                : "На выбранную дату нет свободных окон (выходной специалиста или полная запись). Пожалуйста, выберите другую дату."}
            </div>
          ) : (
            <div className="grid grid-cols-3 gap-2.5 sm:grid-cols-6">
              {slots.map((slot) => (
                <button
                  key={slot.time}
                  type="button"
                  onClick={() => setSelectedTime(slot.time)}
                  className={`tabular-nums rounded-xl border py-2.5 text-sm font-semibold transition ${
                    selectedTime === slot.time
                      ? "border-[#292522] bg-[#292522] text-[#FAF7F2]"
                      : "border-[#A99B89]/40 bg-[#FAF7F2] text-[#292522] hover:border-[#C69C88]"
                  }`}
                >
                  {slot.time}
                </button>
              ))}
            </div>
          )}
        </div>
      )}

      {/* Step 6: Client Info */}
      {step === 6 && (
        <div className="space-y-4">
          <h3 className="font-serif-display text-2xl font-semibold">
            {locale === "kk" ? "6. Байланыс ақпаратыңыз" : "6. Ваши контактные данные"}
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
                {locale === "kk" ? "Тілек немесе ескерту" : "Комментарий к визиту"}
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

          <label className="flex cursor-pointer items-start gap-2.5 rounded-2xl border border-[#A99B89]/30 bg-[#FAF7F2] p-3.5 text-xs text-[#292522]/85">
            <input
              type="checkbox"
              checked={consentAccepted}
              onChange={(e) => setConsentAccepted(e.target.checked)}
              className="mt-0.5 h-4 w-4 accent-[#292522]"
            />
            <span>
              {locale === "kk"
                ? "Мен жазылу ережелерімен және ҚР дербес деректерді қорғау талаптарына сәйкес минималды деректерді өңдеуге келісемін."
                : "Я согласен(на) с правилами записи и минимальной обработкой контактных данных согласно закону РК о персональных данных."}
            </span>
          </label>
        </div>
      )}

      {/* Step 7: Confirm */}
      {step === 7 && (
        <div className="space-y-4">
          <h3 className="font-serif-display text-2xl font-semibold">
            {locale === "kk" ? "7. Өтінімді тексеру және растау" : "7. Проверка и подтверждение записи"}
          </h3>
          <div className="rounded-2xl border border-[#E8D9CA] bg-[#FAF7F2] p-5 text-sm">
            <div className="grid gap-3 sm:grid-cols-2">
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
                <p className="text-xs text-[#A99B89]">{locale === "kk" ? "Болжамды сома" : "Итоговая стоимость"}</p>
                <p className="font-serif-display tabular-nums text-2xl font-bold text-[#292522]">{formatKzt(estimatedTotal)}</p>
                {promoCode && (
                  <p className="text-xs text-[#C69C88]">
                    {locale === "kk" ? "Промокод растау кезінде тексеріледі:" : "Промокод применится при создании:"} {promoCode}
                  </p>
                )}
              </div>
            </div>
          </div>
          {errorMsg && (
            <div className="rounded-xl border border-red-300 bg-red-50 px-4 py-3 text-xs font-medium text-red-800">{errorMsg}</div>
          )}
        </div>
      )}

      {/* Navigation Footer */}
      <div className="mt-8 flex flex-wrap items-center justify-between gap-3 border-t border-[#E8D9CA] pt-5">
        <div className="flex items-center gap-3 text-xs text-[#A99B89]">
          <Sparkles className="h-4 w-4 text-[#C69C88]" />
          <span className="tabular-nums font-semibold text-[#292522]">{formatKzt(estimatedTotal)}</span>
          <span>· {computedDuration} мин</span>
        </div>

        <div className="flex items-center gap-2.5">
          {step > 1 && (
            <button
              type="button"
              onClick={() => setStep((s) => s - 1)}
              className="inline-flex items-center gap-1 rounded-full border border-[#A99B89]/50 px-4 py-2.5 text-xs font-medium text-[#292522] hover:bg-[#E8D9CA]/40"
            >
              <ChevronLeft className="h-4 w-4" />
              {locale === "kk" ? "Артқа" : "Назад"}
            </button>
          )}

          {step < 7 ? (
            <button
              type="button"
              onClick={() => {
                if (step === 5 && !selectedTime) {
                  setErrorMsg(locale === "kk" ? "Бос уақытты таңдаңыз" : "Выберите свободное время");
                  return;
                }
                if (step === 6 && (!customerName.trim() || customerPhone.replace(/\D/g, "").length < 10 || !consentAccepted)) {
                  setErrorMsg(
                    locale === "kk"
                      ? "Аты-жөніңізді, телефонды және келісімді толтырыңыз"
                      : "Заполните имя, телефон и подтвердите согласие"
                  );
                  return;
                }
                setErrorMsg(null);
                setStep((s) => s + 1);
              }}
              className="inline-flex items-center gap-1.5 rounded-full bg-[#292522] px-6 py-2.5 text-xs font-semibold text-[#FAF7F2] transition hover:bg-[#C69C88] hover:text-[#292522]"
            >
              {locale === "kk" ? "Келесі қадам" : "Далее"}
              <ChevronRight className="h-4 w-4" />
            </button>
          ) : (
            <button
              type="button"
              disabled={submitting}
              onClick={submitBooking}
              className="inline-flex items-center gap-2 rounded-full bg-[#C69C88] px-7 py-3 text-xs font-bold text-[#292522] shadow transition hover:bg-[#E8D9CA] disabled:opacity-50"
            >
              <UserCheck className="h-4 w-4" />
              {submitting
                ? locale === "kk"
                  ? "Тіркелуде..."
                  : "Создаем запись..."
                : locale === "kk"
                  ? "Жазылуды растау"
                  : "Подтвердить запись"}
            </button>
          )}
        </div>
      </div>

      {errorMsg && step < 7 && (
        <p className="mt-3 text-right text-xs font-medium text-red-700">{errorMsg}</p>
      )}
    </div>
  );
}
