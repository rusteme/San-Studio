"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { CalendarBoard } from "./CalendarBoard";
import {
  BarChart3,
  Calendar,
  CalendarDays,
  Database,
  Download,
  FileText,
  LayoutDashboard,
  Lock,
  LogOut,
  MessageSquare,
  Plug,
  Settings,
  Sparkles,
  Tag,
  Trash2,
  Users,
} from "lucide-react";
import type { AdminModule } from "@/lib/rbac";
import { formatKzt, todayAlmatyDate, utcIsoToAlmatyParts } from "@/lib/timezone";

interface OverviewData {
  kpis: {
    revenueKzt: number;
    expensesKzt: number;
    netProfitKzt: number;
    averageCheckKzt: number;
    totalAppointments: number;
    pendingAppointments: number;
  };
  demoStats: { demoRecords: number; realRecords: number; demoPurged: boolean };
}

const OWNER_TABS: Array<{ id: AdminModule; label: string; icon: React.ComponentType<{ className?: string }> }> = [
  { id: "dashboard", label: "Шолу / Обзор", icon: LayoutDashboard },
  { id: "calendar", label: "Ақылды күнтізбе", icon: CalendarDays },
  { id: "appointments", label: "Жазылулар / Записи", icon: Calendar },
  { id: "services", label: "Қызметтер / Услуги", icon: Sparkles },
  { id: "staff", label: "Мамандар / Мастера", icon: Users },
  { id: "pricing", label: "Аймақ бағалары", icon: Tag },
  { id: "promotions", label: "Акциялар", icon: Tag },
  { id: "reviews", label: "Пікірлер", icon: MessageSquare },
  { id: "finance", label: "Қаржы / Финансы", icon: BarChart3 },
  { id: "content", label: "Студия және 2GIS", icon: FileText },
  { id: "integrations", label: "Google Calendar & Sheets", icon: Plug },
  { id: "settings", label: "Баптаулар / Settings", icon: Settings },
];

export function AdminShell() {
  const [checking, setChecking] = useState(true);
  const [session, setSession] = useState<{ role: string; name: string } | null>(null);
  const [allowedModules, setAllowedModules] = useState<AdminModule[]>([]);
  const [activeMod, setActiveMod] = useState<AdminModule>("calendar");

  const [email, setEmail] = useState("sarsembaeeva@gmail.com");
  const [password, setPassword] = useState("");
  const [loginError, setLoginError] = useState<string | null>(null);

  const [overview, setOverview] = useState<OverviewData | null>(null);
  const [resourceData, setResourceData] = useState<Record<string, unknown>>({});
  const [toast, setToast] = useState<string | null>(null);

  // Smart Calendar Controls
  const [slotInterval, setSlotInterval] = useState<15 | 30>(30);
  const [prepBuffer, setPrepBuffer] = useState("10");
  const [blockForm, setBlockForm] = useState({
    staffId: "st-owner",
    blockDate: todayAlmatyDate(),
    startTime: "16:00",
    endTime: "17:00",
    blockType: "manual_block",
    reason: "Жеке шаруа / Личное время",
  });
  const [holidayForm, setHolidayForm] = useState({ holidayDate: "", titleKk: "", titleRu: "" });
  const [newService, setNewService] = useState({ nameKk: "", nameRu: "", priceKzt: "7000", durationMinutes: "30", categoryId: "cat-sugaring" });
  const [newStaff, setNewStaff] = useState({ fullName: "", roleTitleKk: "", roleTitleRu: "", experienceYears: "3" });
  const [newExpense, setNewExpense] = useState({ title: "", amountKzt: "" });

  const notify = (msg: string) => {
    setToast(msg);
    setTimeout(() => setToast(null), 3500);
  };

  const loadAuth = useCallback(async () => {
    setChecking(true);
    const res = await fetch("/api/admin/auth");
    const j = await res.json();
    if (j.authenticated) {
      setSession({ role: j.session.role, name: j.session.name });
      setAllowedModules(j.allowedModules || []);
      if (!(j.allowedModules || []).includes(activeMod)) {
        setActiveMod(j.allowedModules?.[0] || "dashboard");
      }
    } else {
      setSession(null);
    }
    setChecking(false);
  }, [activeMod]);

  const loadModuleData = useCallback(async (mod: AdminModule) => {
    if (mod === "dashboard" || mod === "finance") {
      const ov = await fetch("/api/admin/overview");
      if (ov.ok) setOverview(await ov.json());
    }

    const resMap: Partial<Record<AdminModule, string[]>> = {
      calendar: ["calendar"],
      appointments: ["appointments"],
      services: ["services"],
      staff: ["staff"],
      pricing: ["body_zones"],
      finance: ["payments", "expenses"],
      promotions: ["promotions"],
      reviews: ["reviews"],
      content: ["site_content"],
      integrations: ["integrations", "site_content"],
      settings: ["users"],
    };

    const keys = resMap[mod] || [];
    const nextData: Record<string, unknown> = {};
    for (const k of keys) {
      const r = await fetch(`/api/admin/crud?resource=${k}`);
      if (r.ok) {
        const json = await r.json();
        nextData[k] = json;
        if (k === "calendar" && Array.isArray(json.settings)) {
          const iv = json.settings.find((s: { key: string; value_kk: string }) => s.key === "slot_interval_minutes");
          const bf = json.settings.find((s: { key: string; value_kk: string }) => s.key === "prep_buffer_minutes");
          if (iv) setSlotInterval(iv.value_kk === "15" ? 15 : 30);
          if (bf) setPrepBuffer(bf.value_kk || "10");
        }
      }
    }
    setResourceData(nextData);
  }, []);

  useEffect(() => {
    loadAuth();
  }, [loadAuth]);

  useEffect(() => {
    if (session) loadModuleData(activeMod);
  }, [session, activeMod, loadModuleData]);

  async function login(e: React.FormEvent) {
    e.preventDefault();
    setLoginError(null);
    const res = await fetch("/api/admin/auth", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ email, password }),
    });
    const j = await res.json();
    if (!res.ok) {
      setLoginError(j.error);
      return;
    }
    await loadAuth();
  }

  async function logout() {
    await fetch("/api/admin/auth", { method: "DELETE" });
    setSession(null);
  }

  async function postAction(payload: Record<string, unknown>, successMsg = "Сақталды / Сохранено") {
    const res = await fetch("/api/admin/crud", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    });
    const j = await res.json();
    if (!res.ok) {
      notify(j.error || "Қате / Ошибка");
      return null;
    }
    notify(successMsg);
    await loadModuleData(activeMod);
    return j;
  }

  if (checking) {
    return <div className="flex min-h-screen items-center justify-center bg-[#FAF7F2] text-sm">Жүктелуде...</div>;
  }

  if (!session) {
    return (
      <main className="flex min-h-screen items-center justify-center bg-[#FAF7F2] px-4">
        <div className="w-full max-w-md rounded-3xl border border-[#E8D9CA] bg-white p-8 shadow-sm">
          <Link href="/" className="text-xs text-[#A99B89] hover:text-[#292522]">
            ← Лендинг сайтқа оралу
          </Link>
          <h1 className="font-serif-display mt-3 text-3xl font-semibold text-[#292522]">SÄN Studio · Бизнес иесі панелі</h1>
          <p className="mt-1 text-xs text-[#A99B89]">Тек студия иесі мен мамандарға арналған басқару бөлімі</p>
          <form onSubmit={login} className="mt-6 space-y-4">
            <div>
              <label className="mb-1 block text-xs font-medium text-[#A99B89]">Email</label>
              <input
                type="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                className="w-full rounded-xl border border-[#A99B89]/40 bg-[#FAF7F2] px-4 py-2.5 text-sm"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-[#A99B89]">Құпия сөз / Пароль</label>
              <input
                type="password"
                required
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                className="w-full rounded-xl border border-[#A99B89]/40 bg-[#FAF7F2] px-4 py-2.5 text-sm"
              />
            </div>
            {loginError && <p className="text-xs font-semibold text-red-700">{loginError}</p>}
            <button type="submit" className="w-full rounded-full bg-[#292522] py-3 text-xs font-semibold text-[#FAF7F2]">
              Кіру / Войти
            </button>
          </form>
          
        </div>
      </main>
    );
  }

  return (
    <div className="flex min-h-screen bg-[#FAF7F2] text-[#292522]">
      <aside className="hidden w-64 shrink-0 flex-col border-r border-[#E8D9CA] bg-[#292522] p-4 text-[#FAF7F2] lg:flex">
        <div className="mb-5 border-b border-white/10 pb-4">
          <Link href="/" className="font-serif-display text-2xl font-semibold tracking-wider text-[#FAF7F2]">
            SÄN STUDIO
          </Link>
          <p className="mt-1 text-[11px] text-[#C69C88]">{session.name}</p>
        </div>

        <nav className="flex-1 space-y-1 overflow-y-auto pr-1">
          {OWNER_TABS.filter((m) => allowedModules.includes(m.id)).map((m) => {
            const Icon = m.icon;
            const active = activeMod === m.id;
            return (
              <button
                key={m.id}
                type="button"
                onClick={() => setActiveMod(m.id)}
                className={`flex w-full items-center gap-2.5 rounded-xl px-3 py-2 text-left text-xs font-medium transition ${
                  active ? "bg-[#C69C88] text-[#292522] font-bold" : "text-[#E8D9CA]/80 hover:bg-white/10"
                }`}
              >
                <Icon className="h-4 w-4 shrink-0" />
                <span>{m.label}</span>
              </button>
            );
          })}
        </nav>

        <button
          type="button"
          onClick={logout}
          className="mt-4 flex items-center justify-center gap-2 rounded-xl border border-white/20 py-2.5 text-xs hover:bg-white/10"
        >
          <LogOut className="h-3.5 w-3.5" /> Шығу
        </button>
      </aside>

      <main className="flex-1 overflow-x-hidden p-4 sm:p-8">
        <div className="mb-4 flex items-center justify-between gap-3 lg:hidden">
          <select
            value={activeMod}
            onChange={(e) => setActiveMod(e.target.value as AdminModule)}
            className="flex-1 rounded-xl border border-[#A99B89]/40 bg-white px-3 py-2 text-sm font-semibold"
          >
            {OWNER_TABS.filter((m) => allowedModules.includes(m.id)).map((m) => (
              <option key={m.id} value={m.id}>
                {m.label}
              </option>
            ))}
          </select>
          <button type="button" onClick={logout} className="rounded-xl bg-[#292522] px-3 py-2 text-xs text-white">
            Шығу
          </button>
        </div>

        <div className="mb-6 flex flex-wrap items-center justify-between gap-3">
          <h1 className="font-serif-display text-3xl font-semibold">
            {OWNER_TABS.find((m) => m.id === activeMod)?.label}
          </h1>
          {toast && <span className="rounded-full bg-[#292522] px-4 py-1.5 text-xs font-semibold text-[#FAF7F2]">{toast}</span>}
        </div>

        {/* DASHBOARD */}
        {activeMod === "dashboard" && overview && (
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <div className="rounded-2xl bg-[#292522] p-5 text-[#FAF7F2]">
              <p className="text-xs text-[#C69C88]">Расталған кіріс</p>
              <p className="font-serif-display tabular-nums mt-1 text-3xl font-bold">{formatKzt(overview.kpis.revenueKzt)}</p>
            </div>
            <div className="rounded-2xl border border-[#E8D9CA] bg-white p-5">
              <p className="text-xs text-[#A99B89]">Таза пайда</p>
              <p className="font-serif-display tabular-nums mt-1 text-3xl font-bold">{formatKzt(overview.kpis.netProfitKzt)}</p>
            </div>
            <div className="rounded-2xl border border-[#E8D9CA] bg-white p-5">
              <p className="text-xs text-[#A99B89]">Орташа чек</p>
              <p className="font-serif-display tabular-nums mt-1 text-3xl font-bold">{formatKzt(overview.kpis.averageCheckKzt)}</p>
            </div>
            <div className="rounded-2xl border border-[#E8D9CA] bg-white p-5">
              <p className="text-xs text-[#A99B89]">Жазылулар</p>
              <p className="font-serif-display tabular-nums mt-1 text-3xl font-bold">
                {overview.kpis.totalAppointments} ({overview.kpis.pendingAppointments} pending)
              </p>
            </div>
          </div>
        )}

        {activeMod === "calendar" && <div className="mb-6"><CalendarBoard staff={(resourceData.calendar as { staff?: Array<{id:string;full_name:string}> })?.staff || []}/></div>}
        {/* SMART CALENDAR CONTROLS (Interval 15/30, Buffer, Manual Block, Holidays) */}
        {activeMod === "calendar" && (
          <div className="space-y-6">
            <div className="rounded-2xl border border-[#E8D9CA] bg-white p-5">
              <h3 className="text-sm font-bold">Күнтізбе интервалы және кабинетті дайындау уақыты</h3>
              <div className="mt-3 flex flex-wrap items-end gap-4 text-xs">
                <div>
                  <label className="block text-[#A99B89]">Интервал (минут)</label>
                  <select
                    value={slotInterval}
                    onChange={(e) => setSlotInterval(Number(e.target.value) === 15 ? 15 : 30)}
                    className="mt-1 rounded-xl border border-[#A99B89]/40 bg-[#FAF7F2] px-3 py-2 font-semibold"
                  >
                    <option value={15}>15 минут</option>
                    <option value={30}>30 минут</option>
                  </select>
                </div>
                <div>
                  <label className="block text-[#A99B89]">Кабинет дайындау буфері (мин)</label>
                  <input
                    type="number"
                    min={0}
                    max={60}
                    value={prepBuffer}
                    onChange={(e) => setPrepBuffer(e.target.value)}
                    className="mt-1 w-28 rounded-xl border border-[#A99B89]/40 bg-[#FAF7F2] px-3 py-2"
                  />
                </div>
                <button
                  type="button"
                  onClick={() =>
                    postAction({
                      module: "calendar",
                      action: "calendar.update_settings",
                      slotIntervalMinutes: slotInterval,
                      prepBufferMinutes: Number(prepBuffer),
                    })
                  }
                  className="rounded-full bg-[#292522] px-5 py-2.5 font-semibold text-white"
                >
                  Сақтау
                </button>
              </div>
            </div>

            <div className="grid gap-6 lg:grid-cols-2">
              {/* Manual Slot Block */}
              <div className="rounded-2xl border border-[#E8D9CA] bg-white p-5">
                <h3 className="flex items-center gap-2 text-sm font-bold">
                  <Lock className="h-4 w-4 text-[#C69C88]" /> Уақытты қолмен жабу (Жеке шаруа / Блок)
                </h3>
                <div className="mt-3 grid gap-2.5 text-xs sm:grid-cols-2">
                  <select
                    value={blockForm.staffId}
                    onChange={(e) => setBlockForm({ ...blockForm, staffId: e.target.value })}
                    className="rounded-xl border border-[#A99B89]/40 bg-[#FAF7F2] px-3 py-2"
                  >
                    {((resourceData.calendar as { staff?: Array<{ id: string; full_name: string }> })?.staff || []).map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.full_name}
                      </option>
                    ))}
                  </select>
                  <input
                    type="date"
                    value={blockForm.blockDate}
                    onChange={(e) => setBlockForm({ ...blockForm, blockDate: e.target.value })}
                    className="rounded-xl border border-[#A99B89]/40 bg-[#FAF7F2] px-3 py-2"
                  />
                  <input
                    type="time"
                    value={blockForm.startTime}
                    onChange={(e) => setBlockForm({ ...blockForm, startTime: e.target.value })}
                    className="rounded-xl border border-[#A99B89]/40 bg-[#FAF7F2] px-3 py-2"
                  />
                  <input
                    type="time"
                    value={blockForm.endTime}
                    onChange={(e) => setBlockForm({ ...blockForm, endTime: e.target.value })}
                    className="rounded-xl border border-[#A99B89]/40 bg-[#FAF7F2] px-3 py-2"
                  />
                  <input
                    value={blockForm.reason}
                    onChange={(e) => setBlockForm({ ...blockForm, reason: e.target.value })}
                    placeholder="Себебі"
                    className="rounded-xl border border-[#A99B89]/40 bg-[#FAF7F2] px-3 py-2 sm:col-span-2"
                  />
                </div>
                <button
                  type="button"
                  onClick={() => postAction({ module: "calendar", action: "calendar.block_slot", ...blockForm }, "Уақыт жабылды")}
                  className="mt-3 rounded-full bg-[#292522] px-5 py-2 text-xs font-semibold text-white"
                >
                  Уақытты жабу
                </button>

                <div className="mt-4 space-y-2 text-xs">
                  {((resourceData.calendar as { blockedSlots?: Array<Record<string, unknown>> })?.blockedSlots || []).map((b) => (
                    <div key={String(b.id)} className="flex items-center justify-between rounded-xl bg-[#FAF7F2] px-3 py-2">
                      <span>
                        {String(b.block_date)} · {String(b.start_time)}–{String(b.end_time)} ({String(b.staff_name)})
                      </span>
                      <button
                        type="button"
                        onClick={() => postAction({ module: "calendar", action: "calendar.unblock_slot", id: b.id })}
                        className="text-rose-700"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  ))}
                </div>
              </div>

              {/* Holidays */}
              <div className="rounded-2xl border border-[#E8D9CA] bg-white p-5">
                <h3 className="text-sm font-bold">Мереке және арнайы демалыс күндері</h3>
                <div className="mt-3 grid gap-2.5 text-xs">
                  <input
                    type="date"
                    value={holidayForm.holidayDate}
                    onChange={(e) => setHolidayForm({ ...holidayForm, holidayDate: e.target.value })}
                    className="rounded-xl border border-[#A99B89]/40 bg-[#FAF7F2] px-3 py-2"
                  />
                  <input
                    placeholder="Мереке атауы (ҚАЗ)"
                    value={holidayForm.titleKk}
                    onChange={(e) => setHolidayForm({ ...holidayForm, titleKk: e.target.value })}
                    className="rounded-xl border border-[#A99B89]/40 bg-[#FAF7F2] px-3 py-2"
                  />
                </div>
                <button
                  type="button"
                  onClick={() => {
                    if (!holidayForm.holidayDate || !holidayForm.titleKk) return;
                    postAction({ module: "calendar", action: "calendar.add_holiday", ...holidayForm }, "Мереке қосылды");
                    setHolidayForm({ holidayDate: "", titleKk: "", titleRu: "" });
                  }}
                  className="mt-3 rounded-full bg-[#292522] px-5 py-2 text-xs font-semibold text-white"
                >
                  + Демалыс/Мереке қосу
                </button>
                <div className="mt-4 space-y-2 text-xs">
                  {((resourceData.calendar as { holidays?: Array<Record<string, unknown>> })?.holidays || []).map((h) => (
                    <div key={String(h.id)} className="flex items-center justify-between rounded-xl bg-[#FAF7F2] px-3 py-2">
                      <span>
                        {String(h.holiday_date)} — {String(h.title_kk)}
                      </span>
                      <button
                        type="button"
                        onClick={() => postAction({ module: "calendar", action: "calendar.remove_holiday", id: h.id })}
                        className="text-rose-700"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          </div>
        )}

        {/* APPOINTMENTS */}
        {activeMod === "appointments" && (
          <div className="rounded-2xl border border-[#E8D9CA] bg-white p-5 overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-[#E8D9CA] text-[#A99B89]">
                <tr>
                  <th className="py-2">Код</th>
                  <th className="py-2">Клиент</th>
                  <th className="py-2">Қызмет / Маман</th>
                  <th className="py-2">Уақыты</th>
                  <th className="py-2">Сома</th>
                  <th className="py-2">Статус</th>
                  <th className="py-2">Төлем</th>
                </tr>
              </thead>
              <tbody>
                {((resourceData.appointments as { items?: Array<Record<string, unknown>> })?.items || []).map((apt) => {
                  const local = utcIsoToAlmatyParts(String(apt.start_at));
                  return (
                    <tr key={String(apt.id)} className="border-b border-[#E8D9CA]/40">
                      <td className="py-3 font-mono font-bold">{String(apt.booking_code)}</td>
                      <td className="py-3">
                        <p className="font-semibold">{String(apt.customer_name)}</p>
                        <p className="text-[11px] text-[#A99B89]">{String(apt.customer_phone)}</p>
                      </td>
                      <td className="py-3">
                        <p>{String(apt.service_name_kk)}</p>
                        <p className="text-[11px] text-[#C69C88]">{String(apt.staff_name)}</p>
                      </td>
                      <td className="py-3 tabular-nums">
                        {local.date} {local.time}
                      </td>
                      <td className="py-3 tabular-nums font-bold">{formatKzt(Number(apt.total_kzt))}</td>
                      <td className="py-3">
                        <select
                          value={String(apt.status)}
                          onChange={(e) =>
                            postAction({ module: "appointments", action: "appointment.status", id: apt.id, status: e.target.value })
                          }
                          className="rounded-lg border border-[#E8D9CA] bg-[#FAF7F2] px-2 py-1 text-xs font-semibold"
                        >
                          {["pending", "confirmed", "completed", "cancelled", "no_show", "rescheduled"].map((st) => (
                            <option key={st} value={st}>
                              {st}
                            </option>
                          ))}
                        </select>
                      </td>
                      <td className="py-3">
                        <button
                          type="button"
                          onClick={() =>
                            postAction({
                              module: "finance",
                              action: "payment.record",
                              appointmentId: apt.id,
                              amountKzt: apt.total_kzt,
                              method: "kaspi",
                            })
                          }
                          className="rounded-full bg-[#292522] px-3 py-1 text-[11px] font-semibold text-white"
                        >
                          + Төлем
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}

        {/* SERVICES */}
        {activeMod === "services" && (
          <div className="space-y-5">
            <form
              onSubmit={(e) => {
                e.preventDefault();
                postAction({ module: "services", action: "service.upsert", ...newService });
                setNewService({ ...newService, nameKk: "", nameRu: "" });
              }}
              className="grid gap-3 rounded-2xl border border-[#E8D9CA] bg-white p-4 sm:grid-cols-5"
            >
              <input
                required
                placeholder="Атауы (ҚАЗ)"
                value={newService.nameKk}
                onChange={(e) => setNewService({ ...newService, nameKk: e.target.value })}
                className="rounded-xl border border-[#A99B89]/40 bg-[#FAF7F2] px-3 py-2 text-xs"
              />
              <input
                required
                placeholder="Название (РУС)"
                value={newService.nameRu}
                onChange={(e) => setNewService({ ...newService, nameRu: e.target.value })}
                className="rounded-xl border border-[#A99B89]/40 bg-[#FAF7F2] px-3 py-2 text-xs"
              />
              <input
                required
                type="number"
                placeholder="Бағасы ₸"
                value={newService.priceKzt}
                onChange={(e) => setNewService({ ...newService, priceKzt: e.target.value })}
                className="rounded-xl border border-[#A99B89]/40 bg-[#FAF7F2] px-3 py-2 text-xs"
              />
              <select
                value={newService.categoryId}
                onChange={(e) => setNewService({ ...newService, categoryId: e.target.value })}
                className="rounded-xl border border-[#A99B89]/40 bg-[#FAF7F2] px-3 py-2 text-xs"
              >
                <option value="cat-sugaring">Шугаринг</option>
                <option value="cat-wax">Балауыз</option>
                <option value="cat-laser">Лазер</option>
                <option value="cat-skincare">Тері күтімі</option>
              </select>
              <button type="submit" className="rounded-full bg-[#292522] px-4 py-2 text-xs font-semibold text-white">
                + Қызмет қосу
              </button>
            </form>

            <div className="rounded-2xl border border-[#E8D9CA] bg-white p-5 text-xs">
              {((resourceData.services as { items?: Array<Record<string, unknown>> })?.items || []).map((s) => (
                <div key={String(s.id)} className="flex justify-between border-b border-[#E8D9CA]/40 py-2.5">
                  <span className="font-semibold">
                    {String(s.name_kk)} / {String(s.name_ru)} ({String(s.duration_minutes)} мин)
                  </span>
                  <div className="flex items-center gap-4">
                    <span className="tabular-nums font-bold">{formatKzt(Number(s.price_kzt))}</span>
                    <button
                      type="button"
                      onClick={() => postAction({ module: "services", action: "service.delete", id: s.id })}
                      className="text-rose-700"
                    >
                      Өшіру
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* PRICING / PROMOTIONS / REVIEWS / FINANCE / CONTENT */}
        {activeMod === "pricing" && (
          <div className="rounded-2xl border border-[#E8D9CA] bg-white p-5 text-xs">
            {((resourceData.body_zones as { items?: Array<Record<string, unknown>> })?.items || []).map((z) => (
              <div key={String(z.id)} className="flex flex-wrap items-center justify-between gap-2 border-b border-[#E8D9CA]/40 py-2.5">
                <span className="font-semibold">{String(z.name_kk)}</span>
                <span className="tabular-nums">
                  Шугаринг: {formatKzt(Number(z.sugaring_price_kzt))} · Балауыз: {formatKzt(Number(z.wax_price_kzt))} · Лазер:{" "}
                  {formatKzt(Number(z.laser_price_kzt))}
                </span>
              </div>
            ))}
          </div>
        )}

        {activeMod === "promotions" && (
          <div className="grid gap-3 md:grid-cols-3">
            {((resourceData.promotions as { items?: Array<Record<string, unknown>> })?.items || []).map((p) => (
              <div key={String(p.id)} className="rounded-2xl border border-[#E8D9CA] bg-white p-4 text-xs">
                <div className="flex justify-between">
                  <strong className="font-mono">{String(p.code)}</strong>
                  <button
                    type="button"
                    onClick={() => postAction({ module: "promotions", action: "promotion.toggle", id: p.id, isActive: !p.is_active })}
                    className="rounded-full bg-[#E8D9CA] px-2.5 py-0.5 text-[10px]"
                  >
                    {p.is_active ? "Белсенді" : "Өшірулі"}
                  </button>
                </div>
                <p className="mt-2 font-semibold">{String(p.title_kk)}</p>
              </div>
            ))}
          </div>
        )}

        {activeMod === "reviews" && (
          <div className="space-y-3">
            {((resourceData.reviews as { items?: Array<Record<string, unknown>> })?.items || []).map((r) => (
              <div key={String(r.id)} className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-[#E8D9CA] bg-white p-4 text-xs">
                <div>
                  <p className="font-bold">
                    {String(r.author_name)} · {String(r.rating)}★ ({String(r.status)})
                  </p>
                  <p className="mt-1">{String(r.comment)}</p>
                </div>
                <div className="flex gap-2">
                  <button
                    type="button"
                    onClick={() => postAction({ module: "reviews", action: "review.moderate", id: r.id, status: "approved" })}
                    className="rounded-full bg-emerald-700 px-3 py-1 text-white"
                  >
                    Мақұлдау
                  </button>
                  <button
                    type="button"
                    onClick={() => postAction({ module: "reviews", action: "review.moderate", id: r.id, status: "hidden" })}
                    className="rounded-full bg-stone-500 px-3 py-1 text-white"
                  >
                    Жасыру
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}

        {activeMod === "finance" && overview && (
          <div className="space-y-5">
            <div className="flex flex-wrap justify-between gap-3">
              <div className="flex gap-4 text-xs">
                <span>
                  Кіріс: <strong>{formatKzt(overview.kpis.revenueKzt)}</strong>
                </span>
                <span>
                  Шығыс: <strong>{formatKzt(overview.kpis.expensesKzt)}</strong>
                </span>
                <span>
                  Таза пайда: <strong>{formatKzt(overview.kpis.netProfitKzt)}</strong>
                </span>
              </div>
              <div className="flex gap-2">
                <a href="/api/admin/overview?export=csv" className="inline-flex items-center gap-1 rounded-full border px-4 py-2 text-xs">
                  <Download className="h-3.5 w-3.5" /> CSV
                </a>
                <a href="/api/admin/overview?export=xls" className="inline-flex items-center gap-1 rounded-full bg-[#292522] px-4 py-2 text-xs text-white">
                  <Download className="h-3.5 w-3.5" /> Excel (.xls)
                </a>
              </div>
            </div>
            <form
              onSubmit={(e) => {
                e.preventDefault();
                postAction({ module: "finance", action: "expense.create", ...newExpense, expenseDate: todayAlmatyDate() });
                setNewExpense({ title: "", amountKzt: "" });
              }}
              className="flex flex-wrap gap-3 rounded-2xl border border-[#E8D9CA] bg-white p-4"
            >
              <input
                required
                placeholder="Шығыс атауы"
                value={newExpense.title}
                onChange={(e) => setNewExpense({ ...newExpense, title: e.target.value })}
                className="flex-1 rounded-xl border border-[#A99B89]/40 bg-[#FAF7F2] px-3 py-2 text-xs"
              />
              <input
                required
                type="number"
                placeholder="Сома ₸"
                value={newExpense.amountKzt}
                onChange={(e) => setNewExpense({ ...newExpense, amountKzt: e.target.value })}
                className="w-36 rounded-xl border border-[#A99B89]/40 bg-[#FAF7F2] px-3 py-2 text-xs"
              />
              <button type="submit" className="rounded-full bg-[#292522] px-5 py-2 text-xs font-semibold text-white">
                + Шығыс қосу
              </button>
            </form>
          </div>
        )}

        {activeMod === "staff" && (
          <div className="space-y-5">
            <form
              onSubmit={(e) => {
                e.preventDefault();
                postAction({ module: "staff", action: "staff.upsert", ...newStaff }, "Маман қосылды");
                setNewStaff({ fullName: "", roleTitleKk: "", roleTitleRu: "", experienceYears: "3" });
              }}
              className="grid gap-3 rounded-2xl border border-[#E8D9CA] bg-white p-4 sm:grid-cols-4"
            >
              <input
                required
                placeholder="Аты-жөні (Мысалы: Аружан)"
                value={newStaff.fullName}
                onChange={(e) => setNewStaff({ ...newStaff, fullName: e.target.value })}
                className="rounded-xl border border-[#A99B89]/40 bg-[#FAF7F2] px-3 py-2 text-xs"
              />
              <input
                required
                placeholder="Мамандығы (ҚАЗ)"
                value={newStaff.roleTitleKk}
                onChange={(e) => setNewStaff({ ...newStaff, roleTitleKk: e.target.value })}
                className="rounded-xl border border-[#A99B89]/40 bg-[#FAF7F2] px-3 py-2 text-xs"
              />
              <input
                required
                placeholder="Должность (РУС)"
                value={newStaff.roleTitleRu}
                onChange={(e) => setNewStaff({ ...newStaff, roleTitleRu: e.target.value })}
                className="rounded-xl border border-[#A99B89]/40 bg-[#FAF7F2] px-3 py-2 text-xs"
              />
              <button type="submit" className="rounded-full bg-[#292522] px-4 py-2 text-xs font-semibold text-white">
                + Маман қосу
              </button>
            </form>
            <div className="grid gap-4 md:grid-cols-3">
              {((resourceData.staff as { items?: Array<Record<string, unknown>> })?.items || []).map((sp) => (
                <div key={String(sp.id)} className="flex flex-col justify-between rounded-2xl border border-[#E8D9CA] bg-white p-4 text-xs">
                  <div>
                    <p className="text-sm font-bold">{String(sp.full_name)}</p>
                    <p className="text-[#C69C88]">{String(sp.role_title_kk)}</p>
                    <p className="mt-2 text-[#A99B89]">
                      Тәжірибе: {String(sp.experience_years)} жыл · {sp.is_active ? "Белсенді" : "Өшірілген"}
                    </p>
                  </div>
                  {Boolean(sp.is_active) && (
                    <button
                      type="button"
                      onClick={() => postAction({ module: "staff", action: "staff.deactivate", id: sp.id }, "Маман өшірілді")}
                      className="mt-3 self-start text-rose-700 hover:underline"
                    >
                      Өшіру
                    </button>
                  )}
                </div>
              ))}
            </div>
          </div>
        )}

        {activeMod === "content" && (
          <div className="space-y-6">
            <StudioOwnerProfileForm
              branch={(resourceData.site_content as { branch?: Record<string, string> })?.branch}
              ownerUser={(resourceData.site_content as { ownerUser?: { email?: string; full_name?: string } })?.ownerUser}
              contentItems={(resourceData.site_content as { items?: Array<{ key: string; value_kk: string; value_ru: string }> })?.items || []}
              onSave={(payload) => postAction({ module: "content", action: "studio.save_profile", ...payload }, "Студия және иесі деректері сақталды!")}
            />

            <div className="space-y-3 rounded-2xl border border-[#E8D9CA] bg-white p-5">
              <h3 className="text-sm font-bold">Басты бет мәтіндері (ҚАЗ / РУС)</h3>
              {((resourceData.site_content as { items?: Array<{ key: string; value_kk: string; value_ru: string }> })?.items || [])
                .filter((c) => !["demo_data_purged", "slot_interval_minutes", "prep_buffer_minutes"].includes(c.key))
                .map((c) => (
                  <ContentRowEditor
                    key={c.key}
                    item={c}
                    onSave={(valueKk, valueRu) =>
                      postAction({ module: "content", action: "site_content.update", key: c.key, valueKk, valueRu })
                    }
                  />
                ))}
            </div>
          </div>
        )}

        {/* OWNER GOOGLE CALENDAR & GOOGLE SHEETS + WHATSAPP/TELEGRAM */}
        {activeMod === "integrations" && (
          <div className="space-y-5">
            <div className="rounded-2xl border border-[#C69C88] bg-[#F3EBE2] p-4 text-xs text-[#292522]">
              <strong>Ескерту:</strong> Google аккаунт / Service Account тек бизнес иесінің <strong>Google Calendar</strong> және{" "}
              <strong>Google Sheets</strong> интеграциясын бастапқы баптауы үшін қажет. Клиенттерге ешқандай аккаунт пен кіру қажет емес.
            </div>

            <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
              {((resourceData.integrations as { items?: Array<{ provider: string; status: string }> })?.items || []).map((intg) => (
                <div key={intg.provider} className="rounded-2xl border border-[#E8D9CA] bg-white p-5 text-xs">
                  <div className="flex items-center justify-between">
                    <span className="text-sm font-bold uppercase">{intg.provider.replace("_", " ")}</span>
                    <span
                      className={`rounded-full px-2.5 py-0.5 text-[10px] font-bold uppercase ${
                        intg.status === "configured" ? "bg-emerald-100 text-emerald-800" : "bg-amber-100 text-amber-800"
                      }`}
                    >
                      {intg.status === "configured" ? "Configured" : "Not Configured"}
                    </span>
                  </div>
                  <p className="mt-2 text-[#A99B89]">
                    {intg.status === "configured"
                      ? "Интеграция белсенді"
                      : "API кілттері .env файлында көрсетілмеген"}
                  </p>
                  {intg.provider === "telegram" && (
                    <button
                      type="button"
                      onClick={() => postAction({ module: "integrations", action: "integration.telegram_test" })}
                      className="mt-3 rounded-full border border-[#292522] px-3 py-1.5 text-[11px] font-semibold"
                    >
                      Telegram тест жіберу
                    </button>
                  )}
                </div>
              ))}
            </div>
          </div>
        )}

        {activeMod === "settings" && (
          <div className="rounded-2xl border border-[#C69C88] bg-white p-5">
            <h3 className="flex items-center gap-2 text-sm font-bold">
              <Database className="h-4 w-4 text-[#C69C88]" /> Демо деректер және Резервтік көшірме
            </h3>
            <div className="mt-4 flex flex-wrap gap-3">
              <button
                type="button"
                onClick={() => postAction({ module: "settings", action: "demo.purge" }, "Демо деректер өшірілді")}
                className="rounded-full border border-rose-400 px-4 py-2 text-xs font-semibold text-rose-700"
              >
                Демо деректерді өшіру (Production Mode)
              </button>
              <button
                type="button"
                onClick={() => postAction({ module: "settings", action: "demo.restore" }, "Демо деректер қалпына келтірілді")}
                className="rounded-full border border-[#A99B89] px-4 py-2 text-xs font-semibold"
              >
                Демо деректерді қалпына келтіру
              </button>
              <button
                type="button"
                onClick={async () => {
                  const data = await postAction({ module: "settings", action: "backup.export" }, "Backup дайын");
                  if (data) {
                    const blob = new Blob([JSON.stringify(data, null, 2)], { type: "application/json" });
                    const url = URL.createObjectURL(blob);
                    const a = document.createElement("a");
                    a.href = url;
                    a.download = `san-studio-backup-${todayAlmatyDate()}.json`;
                    a.click();
                  }
                }}
                className="inline-flex items-center gap-1.5 rounded-full bg-[#292522] px-5 py-2 text-xs font-semibold text-white"
              >
                <Download className="h-3.5 w-3.5" /> JSON Backup жүктеу
              </button>
            </div>
          </div>
        )}
      </main>
    </div>
  );
}

function StudioOwnerProfileForm({
  branch,
  ownerUser,
  contentItems,
  onSave,
}: {
  branch?: Record<string, string>;
  ownerUser?: { email?: string; full_name?: string };
  contentItems: Array<{ key: string; value_kk: string; value_ru: string }>;
  onSave: (payload: Record<string, string>) => void;
}) {
  const getVal = (k: string, fallback = "") => contentItems.find((i) => i.key === k)?.value_kk || fallback;

  const [studioName, setStudioName] = useState(branch?.name_kk || getVal("studio_name", "SÄN STUDIO"));
  const [addressKk, setAddressKk] = useState(branch?.address_kk || getVal("contact_address"));
  const [addressRu, setAddressRu] = useState(branch?.address_ru || "");
  const [phone, setPhone] = useState(branch?.phone || getVal("contact_phone"));
  const [whatsappNumber, setWhatsappNumber] = useState(branch?.whatsapp_number || getVal("contact_whatsapp"));
  const [instagramHandle, setInstagramHandle] = useState(branch?.instagram_handle || getVal("contact_instagram"));
  const [gis2Url, setGis2Url] = useState(getVal("contact_2gis_url", "https://2gis.kz/almaty"));
  const [openTime, setOpenTime] = useState(branch?.open_time || "09:00");
  const [closeTime, setCloseTime] = useState(branch?.close_time || "21:00");
  const [ownerName, setOwnerName] = useState(ownerUser?.full_name || "");
  const [ownerEmail, setOwnerEmail] = useState(ownerUser?.email || "");
  const [newPassword, setNewPassword] = useState("");

  useEffect(() => {
    if (branch) {
      setStudioName(branch.name_kk || "SÄN STUDIO");
      setAddressKk(branch.address_kk || "");
      setAddressRu(branch.address_ru || "");
      setPhone(branch.phone || "");
      setWhatsappNumber(branch.whatsapp_number || "");
      setInstagramHandle(branch.instagram_handle || "");
      setOpenTime(branch.open_time || "09:00");
      setCloseTime(branch.close_time || "21:00");
    }
    if (ownerUser) {
      setOwnerName(ownerUser.full_name || "");
      setOwnerEmail(ownerUser.email || "");
    }
  }, [branch, ownerUser]);

  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        onSave({
          studioName,
          addressKk,
          addressRu: addressRu || addressKk,
          phone,
          whatsappNumber,
          instagramHandle,
          gis2Url,
          openTime,
          closeTime,
          ownerName,
          ownerEmail,
          newPassword,
        });
        setNewPassword("");
      }}
      className="rounded-2xl border border-[#C69C88] bg-white p-5 space-y-4"
    >
      <h3 className="text-sm font-bold text-[#292522]">Менің студиям және бизнес иесінің деректері</h3>
      <div className="grid gap-3 text-xs sm:grid-cols-2 lg:grid-cols-3">
        <div>
          <label className="mb-1 block text-[#A99B89]">Студия атауы</label>
          <input value={studioName} onChange={(e) => setStudioName(e.target.value)} className="w-full rounded-xl border border-[#A99B89]/40 bg-[#FAF7F2] px-3 py-2" />
        </div>
        <div>
          <label className="mb-1 block text-[#A99B89]">Телефон</label>
          <input value={phone} onChange={(e) => setPhone(e.target.value)} className="w-full rounded-xl border border-[#A99B89]/40 bg-[#FAF7F2] px-3 py-2" />
        </div>
        <div>
          <label className="mb-1 block text-[#A99B89]">WhatsApp нөмірі (770...)</label>
          <input value={whatsappNumber} onChange={(e) => setWhatsappNumber(e.target.value)} className="w-full rounded-xl border border-[#A99B89]/40 bg-[#FAF7F2] px-3 py-2" />
        </div>
        <div>
          <label className="mb-1 block text-[#A99B89]">Мекенжай (ҚАЗ)</label>
          <input value={addressKk} onChange={(e) => setAddressKk(e.target.value)} className="w-full rounded-xl border border-[#A99B89]/40 bg-[#FAF7F2] px-3 py-2" />
        </div>
        <div>
          <label className="mb-1 block text-[#A99B89]">Адрес (РУС)</label>
          <input value={addressRu} onChange={(e) => setAddressRu(e.target.value)} className="w-full rounded-xl border border-[#A99B89]/40 bg-[#FAF7F2] px-3 py-2" />
        </div>
        <div>
          <label className="mb-1 block text-[#A99B89]">Instagram</label>
          <input value={instagramHandle} onChange={(e) => setInstagramHandle(e.target.value)} className="w-full rounded-xl border border-[#A99B89]/40 bg-[#FAF7F2] px-3 py-2" />
        </div>
        <div>
          <label className="mb-1 block text-[#A99B89]">2GIS сілтемесі</label>
          <input value={gis2Url} onChange={(e) => setGis2Url(e.target.value)} className="w-full rounded-xl border border-[#A99B89]/40 bg-[#FAF7F2] px-3 py-2" />
        </div>
        <div>
          <label className="mb-1 block text-[#A99B89]">Ашылу уақыты</label>
          <input type="time" value={openTime} onChange={(e) => setOpenTime(e.target.value)} className="w-full rounded-xl border border-[#A99B89]/40 bg-[#FAF7F2] px-3 py-2" />
        </div>
        <div>
          <label className="mb-1 block text-[#A99B89]">Жабылу уақыты</label>
          <input type="time" value={closeTime} onChange={(e) => setCloseTime(e.target.value)} className="w-full rounded-xl border border-[#A99B89]/40 bg-[#FAF7F2] px-3 py-2" />
        </div>
        <div>
          <label className="mb-1 block text-[#A99B89]">Иесінің аты-жөні</label>
          <input value={ownerName} onChange={(e) => setOwnerName(e.target.value)} className="w-full rounded-xl border border-[#A99B89]/40 bg-[#FAF7F2] px-3 py-2" />
        </div>
        <div>
          <label className="mb-1 block text-[#A99B89]">Иесінің Email (кіру логині)</label>
          <input type="email" value={ownerEmail} onChange={(e) => setOwnerEmail(e.target.value)} className="w-full rounded-xl border border-[#A99B89]/40 bg-[#FAF7F2] px-3 py-2" />
        </div>
        <div>
          <label className="mb-1 block text-[#A99B89]">Жаңа құпия сөз (міндетті емес)</label>
          <input type="password" value={newPassword} onChange={(e) => setNewPassword(e.target.value)} placeholder="Өзгерту үшін 6+ таңба" className="w-full rounded-xl border border-[#A99B89]/40 bg-[#FAF7F2] px-3 py-2" />
        </div>
      </div>
      <button type="submit" className="rounded-full bg-[#292522] px-6 py-2.5 text-xs font-semibold text-[#FAF7F2] hover:bg-[#C69C88] hover:text-[#292522]">
        Барлық деректерді сақтау
      </button>
    </form>
  );
}

function ContentRowEditor({
  item,
  onSave,
}: {
  item: { key: string; value_kk: string; value_ru: string };
  onSave: (kk: string, ru: string) => void;
}) {
  const [kk, setKk] = useState(item.value_kk);
  const [ru, setRu] = useState(item.value_ru);

  return (
    <div className="grid gap-2 border-b border-[#E8D9CA]/50 pb-3 sm:grid-cols-12 sm:items-center">
      <span className="font-mono text-xs font-bold sm:col-span-3">{item.key}</span>
      <input
        value={kk}
        onChange={(e) => setKk(e.target.value)}
        className="rounded-xl border border-[#A99B89]/40 bg-[#FAF7F2] px-3 py-1.5 text-xs sm:col-span-4"
      />
      <input
        value={ru}
        onChange={(e) => setRu(e.target.value)}
        className="rounded-xl border border-[#A99B89]/40 bg-[#FAF7F2] px-3 py-1.5 text-xs sm:col-span-4"
      />
      <button
        type="button"
        onClick={() => onSave(kk, ru)}
        className="rounded-full bg-[#292522] px-3 py-1.5 text-[11px] font-semibold text-white sm:col-span-1"
      >
        OK
      </button>
    </div>
  );
}
