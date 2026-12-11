"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import {
  ArrowLeft,
  Calendar,
  Clock,
  Gift,
  LogOut,
  RefreshCw,
  Settings,
  Sparkles,
  Star,
  XCircle,
} from "lucide-react";
import { formatKzt, todayAlmatyDate, utcIsoToAlmatyParts } from "@/lib/timezone";

interface PortalData {
  customer: {
    id: string;
    full_name: string;
    phone: string;
    email: string | null;
    preferred_locale: "kk" | "ru";
    loyalty_points: number;
    total_spent_kzt: number;
    notify_whatsapp: number;
    notify_telegram: number;
    marketing_consent: number;
  };
  appointments: Array<{
    id: string;
    booking_code: string;
    staff_id: string;
    staff_name: string;
    primary_service_id: string;
    service_name_kk: string;
    service_name_ru: string;
    start_at: string;
    end_at: string;
    status: string;
    total_kzt: number;
  }>;
  memberships: Array<{
    id: string;
    name_kk: string;
    name_ru: string;
    remaining_sessions: number;
    total_sessions: number;
    expires_at: string;
    status: string;
  }>;
  loyaltyTransactions: Array<{
    id: string;
    delta_points: number;
    reason: string;
    created_at: string;
  }>;
  activePromotions: Array<{
    code: string;
    title_kk: string;
    title_ru: string;
    discount_type: string;
    discount_value: number;
  }>;
}

export default function ClientPortalPage() {
  const [checking, setChecking] = useState(true);
  const [authenticated, setAuthenticated] = useState(false);
  const [data, setData] = useState<PortalData | null>(null);
  const [locale, setLocale] = useState<"kk" | "ru">("kk");

  // OTP Auth
  const [phone, setPhone] = useState("+7 ");
  const [fullName, setFullName] = useState("");
  const [otpSent, setOtpSent] = useState(false);
  const [otpCode, setOtpCode] = useState("");
  const [previewOtp, setPreviewOtp] = useState<string | null>(null);
  const [authError, setAuthError] = useState<string | null>(null);

  // Reschedule modal
  const [rescheduleTarget, setRescheduleTarget] = useState<PortalData["appointments"][number] | null>(null);
  const [resDate, setResDate] = useState(todayAlmatyDate());
  const [resSlots, setResSlots] = useState<Array<{ time: string }>>([]);
  const [resTime, setResTime] = useState("");
  const [portalMsg, setPortalMsg] = useState<string | null>(null);

  // Review state
  const [reviewRating, setReviewRating] = useState(5);
  const [reviewComment, setReviewComment] = useState("");

  // Profile edit
  const [editName, setEditName] = useState("");
  const [editEmail, setEditEmail] = useState("");
  const [notifyWa, setNotifyWa] = useState(true);
  const [notifyTg, setNotifyTg] = useState(false);
  const [mktConsent, setMktConsent] = useState(false);

  async function loadPortal() {
    setChecking(true);
    const res = await fetch("/api/portal/me");
    if (res.ok) {
      const json = (await res.json()) as PortalData;
      setAuthenticated(true);
      setData(json);
      setLocale(json.customer.preferred_locale || "kk");
      setEditName(json.customer.full_name);
      setEditEmail(json.customer.email || "");
      setNotifyWa(Boolean(json.customer.notify_whatsapp));
      setNotifyTg(Boolean(json.customer.notify_telegram));
      setMktConsent(Boolean(json.customer.marketing_consent));
    } else {
      setAuthenticated(false);
    }
    setChecking(false);
  }

  useEffect(() => {
    loadPortal();
  }, []);

  useEffect(() => {
    if (!rescheduleTarget) return;
    fetch(`/api/availability?staffId=${rescheduleTarget.staff_id}&date=${resDate}&duration=30&excludeId=${rescheduleTarget.id}`)
      .then((r) => r.json())
      .then((j) => setResSlots(j.slots || []));
  }, [rescheduleTarget, resDate]);

  async function requestOtp(e: React.FormEvent) {
    e.preventDefault();
    setAuthError(null);
    const res = await fetch("/api/portal/auth", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "request", phone, fullName }),
    });
    const j = await res.json();
    if (!res.ok) {
      setAuthError(j.error);
      return;
    }
    setOtpSent(true);
    if (j.previewCode) setPreviewOtp(j.previewCode);
  }

  async function verifyOtp(e: React.FormEvent) {
    e.preventDefault();
    setAuthError(null);
    const res = await fetch("/api/portal/auth", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "verify", phone, code: otpCode, fullName }),
    });
    const j = await res.json();
    if (!res.ok) {
      setAuthError(j.error);
      return;
    }
    await loadPortal();
  }

  async function cancelBooking(id: string) {
    await fetch("/api/portal/me", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "cancel", appointmentId: id }),
    });
    setPortalMsg(locale === "kk" ? "Жазылу тоқтатылды" : "Запись отменена");
    await loadPortal();
  }

  async function confirmReschedule() {
    if (!rescheduleTarget || !resTime) return;
    const res = await fetch("/api/portal/me", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        action: "reschedule",
        appointmentId: rescheduleTarget.id,
        date: resDate,
        time: resTime,
      }),
    });
    if (res.ok) {
      setRescheduleTarget(null);
      setPortalMsg(locale === "kk" ? "Жазылу уақыты сәтті ауыстырылды" : "Запись успешно перенесена");
      await loadPortal();
    } else {
      const j = await res.json();
      setPortalMsg(j.error);
    }
  }

  async function submitReview(e: React.FormEvent) {
    e.preventDefault();
    const res = await fetch("/api/portal/me", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "submit_review", rating: reviewRating, comment: reviewComment }),
    });
    if (res.ok) {
      setReviewComment("");
      setPortalMsg(locale === "kk" ? "Пікіріңіз модерацияға жіберілді!" : "Отзыв отправлен на модерацию!");
    }
  }

  async function saveProfile(e: React.FormEvent) {
    e.preventDefault();
    const res = await fetch("/api/portal/me", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        fullName: editName,
        email: editEmail,
        preferredLocale: locale,
        notifyWhatsapp: notifyWa,
        notifyTelegram: notifyTg,
        marketingConsent: mktConsent,
      }),
    });
    if (res.ok) {
      setPortalMsg(locale === "kk" ? "Профиль сақталды" : "Профиль сохранён");
      await loadPortal();
    }
  }

  async function logout() {
    await fetch("/api/portal/auth", { method: "DELETE" });
    setAuthenticated(false);
    setData(null);
  }

  if (checking) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-[#FAF7F2] text-sm text-[#A99B89]">
        Жүктелуде / Загрузка...
      </div>
    );
  }

  if (!authenticated || !data) {
    return (
      <main className="flex min-h-screen items-center justify-center bg-[#FAF7F2] px-4 py-12">
        <div className="w-full max-w-md rounded-3xl border border-[#E8D9CA] bg-white p-8 shadow-xl">
          <Link href="/" className="inline-flex items-center gap-1.5 text-xs text-[#A99B89] hover:text-[#292522]">
            <ArrowLeft className="h-4 w-4" /> Басты бетке / На главную
          </Link>
          <h1 className="font-serif-display mt-4 text-3xl font-semibold text-[#292522]">
            Жеке кабинет / Личный кабинет
          </h1>
          <p className="mt-1 text-xs text-[#A99B89]">
            Телефон нөмірі және бір реттік код арқылы қауіпсіз кіру
          </p>

          {!otpSent ? (
            <form onSubmit={requestOtp} className="mt-6 space-y-4">
              <div>
                <label className="mb-1 block text-xs font-medium text-[#A99B89]">Телефон нөмірі *</label>
                <input
                  required
                  value={phone}
                  onChange={(e) => setPhone(e.target.value)}
                  placeholder="+7 701 555 01 01"
                  className="w-full rounded-xl border border-[#A99B89]/50 bg-[#FAF7F2] px-4 py-3 text-sm"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium text-[#A99B89]">Аты-жөніңіз (жаңа клиенттерге)</label>
                <input
                  value={fullName}
                  onChange={(e) => setFullName(e.target.value)}
                  placeholder="Айгерім"
                  className="w-full rounded-xl border border-[#A99B89]/50 bg-[#FAF7F2] px-4 py-3 text-sm"
                />
              </div>
              {authError && <p className="text-xs font-medium text-red-700">{authError}</p>}
              <button
                type="submit"
                className="w-full rounded-full bg-[#292522] py-3.5 text-xs font-semibold text-[#FAF7F2] hover:bg-[#C69C88] hover:text-[#292522]"
              >
                Код алу / Получить код
              </button>
              <p className="text-[11px] text-[#A99B89]">
                Демо клиент нөмірі: <strong>+77015550101</strong>
              </p>
            </form>
          ) : (
            <form onSubmit={verifyOtp} className="mt-6 space-y-4">
              {previewOtp && (
                <div className="rounded-2xl border border-[#C69C88] bg-[#FAF7F2] p-3 text-xs text-[#292522]">
                  WhatsApp API бапталмаған (Not Configured) — жергілікті тексеру коды:{" "}
                  <strong className="font-mono text-sm">{previewOtp}</strong>
                </div>
              )}
              <div>
                <label className="mb-1 block text-xs font-medium text-[#A99B89]">6 таңбалы код *</label>
                <input
                  required
                  value={otpCode}
                  onChange={(e) => setOtpCode(e.target.value)}
                  placeholder="123456"
                  maxLength={6}
                  className="w-full rounded-xl border border-[#A99B89]/50 bg-[#FAF7F2] px-4 py-3 text-center font-mono text-lg tracking-widest"
                />
              </div>
              {authError && <p className="text-xs font-medium text-red-700">{authError}</p>}
              <button
                type="submit"
                className="w-full rounded-full bg-[#292522] py-3.5 text-xs font-semibold text-[#FAF7F2]"
              >
                Кіру / Войти
              </button>
              <button
                type="button"
                onClick={() => setOtpSent(false)}
                className="w-full text-xs text-[#A99B89] hover:text-[#292522]"
              >
                Басқа нөмір енгізу
              </button>
            </form>
          )}
        </div>
      </main>
    );
  }

  const upcoming = data.appointments.filter((a) => ["pending", "confirmed", "rescheduled"].includes(a.status));
  const history = data.appointments.filter((a) => !["pending", "confirmed", "rescheduled"].includes(a.status));

  return (
    <main className="min-h-screen bg-[#FAF7F2] px-4 py-8 text-[#292522] sm:px-6 lg:px-8">
      <div className="mx-auto max-w-6xl space-y-8">
        {/* Header */}
        <div className="flex flex-wrap items-center justify-between gap-4 border-b border-[#E8D9CA] pb-5">
          <div>
            <Link href="/" className="inline-flex items-center gap-1.5 text-xs text-[#A99B89] hover:text-[#292522]">
              <ArrowLeft className="h-4 w-4" /> SÄN Studio
            </Link>
            <h1 className="font-serif-display mt-1 text-3xl font-semibold">
              {locale === "kk" ? `Сәлем, ${data.customer.full_name}` : `Здравствуйте, ${data.customer.full_name}`}
            </h1>
            <p className="text-xs text-[#A99B89]">{data.customer.phone}</p>
          </div>

          <div className="flex items-center gap-3">
            <Link
              href="/#booking"
              className="rounded-full bg-[#292522] px-5 py-2.5 text-xs font-semibold text-[#FAF7F2] hover:bg-[#C69C88] hover:text-[#292522]"
            >
              {locale === "kk" ? "Қайта жазылу" : "Записаться снова"}
            </Link>
            <button
              type="button"
              onClick={logout}
              className="inline-flex items-center gap-1.5 rounded-full border border-[#A99B89]/50 px-4 py-2 text-xs font-medium hover:bg-[#E8D9CA]/40"
            >
              <LogOut className="h-3.5 w-3.5" />
              {locale === "kk" ? "Шығу" : "Выйти"}
            </button>
          </div>
        </div>

        {portalMsg && (
          <div className="rounded-2xl border border-[#C69C88] bg-white px-4 py-3 text-xs font-semibold text-[#292522]">
            {portalMsg}
          </div>
        )}

        {/* Top KPI Cards: Bonuses, Memberships, Total Spend */}
        <div className="grid gap-4 sm:grid-cols-3">
          <div className="rounded-3xl bg-[#292522] p-6 text-[#FAF7F2]">
            <p className="flex items-center gap-2 text-xs uppercase tracking-widest text-[#C69C88]">
              <Sparkles className="h-4 w-4" /> {locale === "kk" ? "Бонустар" : "Бонусный баланс"}
            </p>
            <p className="font-serif-display tabular-nums mt-2 text-4xl font-bold">
              {data.customer.loyalty_points} ₸
            </p>
          </div>
          <div className="rounded-3xl border border-[#E8D9CA] bg-white p-6">
            <p className="flex items-center gap-2 text-xs uppercase tracking-widest text-[#A99B89]">
              <Gift className="h-4 w-4 text-[#C69C88]" /> {locale === "kk" ? "Абонемент қалдығы" : "Абонементы"}
            </p>
            <p className="font-serif-display tabular-nums mt-2 text-3xl font-bold">
              {data.memberships.reduce((acc, m) => acc + m.remaining_sessions, 0)}{" "}
              <span className="text-base font-normal text-[#A99B89]">{locale === "kk" ? "сеанс" : "визитов"}</span>
            </p>
          </div>
          <div className="rounded-3xl border border-[#E8D9CA] bg-white p-6">
            <p className="text-xs uppercase tracking-widest text-[#A99B89]">
              {locale === "kk" ? "Белсенді промокодтар" : "Доступные промокоды"}
            </p>
            <div className="mt-2 flex flex-wrap gap-2">
              {data.activePromotions.map((p) => (
                <span key={p.code} className="rounded-full bg-[#E8D9CA]/60 px-3 py-1 font-mono text-xs font-bold">
                  {p.code}
                </span>
              ))}
            </div>
          </div>
        </div>

        {/* Upcoming & History */}
        <div className="grid gap-8 lg:grid-cols-12">
          <div className="space-y-6 lg:col-span-7">
            <div className="rounded-3xl border border-[#E8D9CA] bg-white p-6">
              <h2 className="font-serif-display text-2xl font-semibold">
                {locale === "kk" ? "Алдағы жазылулар" : "Предстоящие записи"}
              </h2>
              {upcoming.length === 0 ? (
                <p className="mt-3 text-xs text-[#A99B89]">
                  {locale === "kk" ? "Алдағы жазылулар жоқ" : "Нет предстоящих записей"}
                </p>
              ) : (
                <div className="mt-4 space-y-3">
                  {upcoming.map((apt) => {
                    const local = utcIsoToAlmatyParts(apt.start_at);
                    return (
                      <div key={apt.id} className="rounded-2xl border border-[#E8D9CA] bg-[#FAF7F2] p-4">
                        <div className="flex flex-wrap items-start justify-between gap-2">
                          <div>
                            <span className="rounded-full bg-[#292522] px-2.5 py-0.5 font-mono text-[10px] text-[#FAF7F2]">
                              {apt.booking_code} · {apt.status}
                            </span>
                            <p className="mt-2 text-sm font-bold">
                              {locale === "kk" ? apt.service_name_kk : apt.service_name_ru}
                            </p>
                            <p className="mt-1 flex items-center gap-3 text-xs text-[#A99B89]">
                              <span className="inline-flex items-center gap-1">
                                <Calendar className="h-3.5 w-3.5 text-[#C69C88]" /> {local.date}
                              </span>
                              <span className="inline-flex items-center gap-1">
                                <Clock className="h-3.5 w-3.5 text-[#C69C88]" /> {local.time} (Almaty)
                              </span>
                              <span>· {apt.staff_name}</span>
                            </p>
                          </div>
                          <span className="tabular-nums text-sm font-bold">{formatKzt(apt.total_kzt)}</span>
                        </div>
                        <div className="mt-3 flex flex-wrap gap-2">
                          <button
                            type="button"
                            onClick={() => {
                              setRescheduleTarget(apt);
                              setResDate(local.date);
                              setResTime("");
                            }}
                            className="inline-flex items-center gap-1 rounded-full border border-[#292522] px-3.5 py-1.5 text-[11px] font-semibold hover:bg-[#E8D9CA]/50"
                          >
                            <RefreshCw className="h-3 w-3" />
                            {locale === "kk" ? "Уақытын ауыстыру" : "Перенести"}
                          </button>
                          <button
                            type="button"
                            onClick={() => cancelBooking(apt.id)}
                            className="inline-flex items-center gap-1 rounded-full border border-red-300 px-3.5 py-1.5 text-[11px] font-semibold text-red-700 hover:bg-red-50"
                          >
                            <XCircle className="h-3 w-3" />
                            {locale === "kk" ? "Бас тарту" : "Отменить"}
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>

            <div className="rounded-3xl border border-[#E8D9CA] bg-white p-6">
              <h2 className="font-serif-display text-2xl font-semibold">
                {locale === "kk" ? "Қызметтер тарихы" : "История визитов"}
              </h2>
              <div className="mt-4 space-y-2.5">
                {history.length === 0 ? (
                  <p className="text-xs text-[#A99B89]">{locale === "kk" ? "Тарих бос" : "История пока пуста"}</p>
                ) : (
                  history.map((apt) => {
                    const local = utcIsoToAlmatyParts(apt.start_at);
                    return (
                      <div key={apt.id} className="flex items-center justify-between rounded-2xl bg-[#FAF7F2] px-4 py-3 text-xs">
                        <div>
                          <p className="font-semibold">{locale === "kk" ? apt.service_name_kk : apt.service_name_ru}</p>
                          <p className="text-[#A99B89]">
                            {local.date} {local.time} · {apt.staff_name} · {apt.status}
                          </p>
                        </div>
                        <div className="flex items-center gap-3">
                          <span className="tabular-nums font-bold">{formatKzt(apt.total_kzt)}</span>
                          <Link href="/#booking" className="font-semibold text-[#C69C88] hover:underline">
                            {locale === "kk" ? "Қайта жазылу" : "Повторить"}
                          </Link>
                        </div>
                      </div>
                    );
                  })
                )}
              </div>
            </div>

            {/* Leave Review */}
            <form onSubmit={submitReview} className="rounded-3xl border border-[#E8D9CA] bg-white p-6">
              <h2 className="font-serif-display text-2xl font-semibold">
                {locale === "kk" ? "Пікір қалдыру" : "Оставить отзыв"}
              </h2>
              <div className="mt-3 flex gap-1">
                {[1, 2, 3, 4, 5].map((r) => (
                  <button key={r} type="button" onClick={() => setReviewRating(r)}>
                    <Star className={`h-5 w-5 ${r <= reviewRating ? "fill-[#C69C88] text-[#C69C88]" : "text-[#A99B89]"}`} />
                  </button>
                ))}
              </div>
              <textarea
                required
                rows={3}
                value={reviewComment}
                onChange={(e) => setReviewComment(e.target.value)}
                placeholder={locale === "kk" ? "Әсеріңізбен бөлісіңіз..." : "Поделитесь впечатлениями о визите..."}
                className="mt-3 w-full rounded-2xl border border-[#A99B89]/40 bg-[#FAF7F2] p-3 text-xs"
              />
              <button
                type="submit"
                className="mt-3 rounded-full bg-[#292522] px-5 py-2.5 text-xs font-semibold text-[#FAF7F2]"
              >
                {locale === "kk" ? "Пікір жіберу" : "Отправить отзыв"}
              </button>
            </form>
          </div>

          {/* Right: Memberships, Loyalty History, Profile Settings */}
          <div className="space-y-6 lg:col-span-5">
            <div className="rounded-3xl border border-[#E8D9CA] bg-white p-6">
              <h2 className="font-serif-display text-2xl font-semibold">
                {locale === "kk" ? "Менің абонементтерім" : "Мои абонементы"}
              </h2>
              <div className="mt-3 space-y-2.5">
                {data.memberships.length === 0 ? (
                  <p className="text-xs text-[#A99B89]">{locale === "kk" ? "Белсенді абонемент жоқ" : "Нет активных абонементов"}</p>
                ) : (
                  data.memberships.map((m) => (
                    <div key={m.id} className="rounded-2xl bg-[#FAF7F2] p-4 text-xs">
                      <p className="font-bold">{locale === "kk" ? m.name_kk : m.name_ru}</p>
                      <p className="mt-1 text-[#C69C88]">
                        {locale === "kk" ? "Қалды:" : "Осталось:"}{" "}
                        <strong>
                          {m.remaining_sessions} / {m.total_sessions}
                        </strong>{" "}
                        · {m.status}
                      </p>
                    </div>
                  ))
                )}
              </div>
            </div>

            <div className="rounded-3xl border border-[#E8D9CA] bg-white p-6">
              <h2 className="font-serif-display text-2xl font-semibold">
                {locale === "kk" ? "Бонус тарихы" : "История бонусов"}
              </h2>
              <div className="mt-3 space-y-2 text-xs">
                {data.loyaltyTransactions.map((tx) => (
                  <div key={tx.id} className="flex items-center justify-between border-b border-[#E8D9CA]/60 pb-2">
                    <span className="text-[#292522]/80">{tx.reason}</span>
                    <span className={`tabular-nums font-bold ${tx.delta_points >= 0 ? "text-emerald-700" : "text-red-700"}`}>
                      {tx.delta_points >= 0 ? `+${tx.delta_points}` : tx.delta_points}
                    </span>
                  </div>
                ))}
              </div>
            </div>

            <form onSubmit={saveProfile} className="rounded-3xl border border-[#E8D9CA] bg-white p-6 space-y-3">
              <h2 className="flex items-center gap-2 font-serif-display text-2xl font-semibold">
                <Settings className="h-5 w-5 text-[#C69C88]" />
                {locale === "kk" ? "Жеке ақпарат және хабарламалар" : "Профиль и уведомления"}
              </h2>
              <input
                value={editName}
                onChange={(e) => setEditName(e.target.value)}
                className="w-full rounded-xl border border-[#A99B89]/40 bg-[#FAF7F2] px-3.5 py-2 text-xs"
                placeholder="Аты-жөні"
              />
              <input
                value={editEmail}
                onChange={(e) => setEditEmail(e.target.value)}
                className="w-full rounded-xl border border-[#A99B89]/40 bg-[#FAF7F2] px-3.5 py-2 text-xs"
                placeholder="Email"
              />
              <select
                value={locale}
                onChange={(e) => setLocale(e.target.value as "kk" | "ru")}
                className="w-full rounded-xl border border-[#A99B89]/40 bg-[#FAF7F2] px-3.5 py-2 text-xs"
              >
                <option value="kk">Қазақ тілі</option>
                <option value="ru">Русский язык</option>
              </select>
              <label className="flex items-center gap-2 text-xs">
                <input type="checkbox" checked={notifyWa} onChange={(e) => setNotifyWa(e.target.checked)} />
                <span>WhatsApp хабарламалары</span>
              </label>
              <label className="flex items-center gap-2 text-xs">
                <input type="checkbox" checked={notifyTg} onChange={(e) => setNotifyTg(e.target.checked)} />
                <span>Telegram еске салулары</span>
              </label>
              <label className="flex items-center gap-2 text-xs">
                <input type="checkbox" checked={mktConsent} onChange={(e) => setMktConsent(e.target.checked)} />
                <span>Акциялар мен жеңілдіктер туралы ақпарат</span>
              </label>
              <button type="submit" className="w-full rounded-full bg-[#292522] py-2.5 text-xs font-semibold text-[#FAF7F2]">
                {locale === "kk" ? "Сақтау" : "Сохранить"}
              </button>
            </form>
          </div>
        </div>
      </div>

      {/* Reschedule Modal */}
      {rescheduleTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#292522]/60 p-4">
          <div className="w-full max-w-md rounded-3xl bg-[#FAF7F2] p-6 shadow-2xl">
            <h3 className="font-serif-display text-2xl font-semibold">
              {locale === "kk" ? "Жаңа уақытты таңдаңыз" : "Выберите новое время"}
            </h3>
            <input
              type="date"
              min={todayAlmatyDate()}
              value={resDate}
              onChange={(e) => setResDate(e.target.value)}
              className="mt-4 w-full rounded-xl border border-[#A99B89]/40 bg-white px-3.5 py-2.5 text-sm"
            />
            <div className="mt-4 grid grid-cols-4 gap-2">
              {resSlots.map((s) => (
                <button
                  key={s.time}
                  type="button"
                  onClick={() => setResTime(s.time)}
                  className={`rounded-xl border py-2 text-xs font-semibold ${
                    resTime === s.time ? "bg-[#292522] text-[#FAF7F2]" : "bg-white"
                  }`}
                >
                  {s.time}
                </button>
              ))}
            </div>
            <div className="mt-5 flex justify-end gap-2">
              <button type="button" onClick={() => setRescheduleTarget(null)} className="rounded-full px-4 py-2 text-xs">
                {locale === "kk" ? "Болдырмау" : "Отмена"}
              </button>
              <button
                type="button"
                disabled={!resTime}
                onClick={confirmReschedule}
                className="rounded-full bg-[#292522] px-5 py-2 text-xs font-semibold text-[#FAF7F2] disabled:opacity-40"
              >
                {locale === "kk" ? "Растау" : "Подтвердить"}
              </button>
            </div>
          </div>
        </div>
      )}
    </main>
  );
}
