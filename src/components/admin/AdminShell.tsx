"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import {
  Activity,
  Award,
  BarChart3,
  Boxes,
  Calendar,
  CalendarDays,
  CreditCard,
  Database,
  Download,
  FileText,
  Gift,
  LayoutDashboard,
  LogOut,
  MessageSquare,
  Package,
  Plug,
  Settings,
  Shield,
  Sparkles,
  Tag,
  Users,
  Workflow,
} from "lucide-react";
import type { AdminModule } from "@/lib/rbac";
import { formatKzt, todayAlmatyDate, utcIsoToAlmatyParts } from "@/lib/timezone";
import { AutomationBuilder, JobRecord, WorkflowRecord } from "./AutomationBuilder";
import { CrmBoard, CrmLeadRecord, CrmNoteRecord } from "./CrmBoard";

interface OverviewData {
  kpis: {
    revenueKzt: number;
    expensesKzt: number;
    netProfitKzt: number;
    averageCheckKzt: number;
    confirmedPaymentsCount: number;
    totalAppointments: number;
    pendingAppointments: number;
    activeCustomers: number;
    newCustomersCount: number;
    returningCustomersCount: number;
    lowStockCount: number;
  };
  revenueByService: Array<{ id: string; name_kk: string; revenue_kzt: number; payments_count: number }>;
  revenueBySpecialist: Array<{ id: string; full_name: string; revenue_kzt: number; visits_count: number }>;
  demoStats: { demoRecords: number; realRecords: number; demoPurged: boolean };
}

const MODULE_META: Array<{ id: AdminModule; label: string; icon: React.ComponentType<{ className?: string }> }> = [
  { id: "dashboard", label: "Dashboard", icon: LayoutDashboard },
  { id: "calendar", label: "Calendar", icon: CalendarDays },
  { id: "appointments", label: "Appointments", icon: Calendar },
  { id: "customers", label: "Customers", icon: Users },
  { id: "staff", label: "Staff", icon: Award },
  { id: "services", label: "Services", icon: Sparkles },
  { id: "pricing", label: "Pricing", icon: Tag },
  { id: "packages", label: "Packages", icon: Package },
  { id: "memberships", label: "Memberships", icon: CreditCard },
  { id: "loyalty", label: "Loyalty", icon: Sparkles },
  { id: "finance", label: "Finance", icon: BarChart3 },
  { id: "inventory", label: "Inventory", icon: Boxes },
  { id: "promotions", label: "Promotions", icon: Tag },
  { id: "gift_certificates", label: "Gift Certificates", icon: Gift },
  { id: "reviews", label: "Reviews", icon: MessageSquare },
  { id: "content", label: "Content Management", icon: FileText },
  { id: "crm", label: "CRM", icon: Activity },
  { id: "automation", label: "Automation", icon: Workflow },
  { id: "integrations", label: "Integrations", icon: Plug },
  { id: "settings", label: "Settings", icon: Settings },
  { id: "audit_logs", label: "Audit Logs", icon: Shield },
];

export function AdminShell() {
  const [checking, setChecking] = useState(true);
  const [session, setSession] = useState<{ role: string; name: string } | null>(null);
  const [allowedModules, setAllowedModules] = useState<AdminModule[]>([]);
  const [activeMod, setActiveMod] = useState<AdminModule>("dashboard");

  // Login form
  const [email, setEmail] = useState("owner@sanstudio.kz");
  const [password, setPassword] = useState("");
  const [loginError, setLoginError] = useState<string | null>(null);

  // Module data
  const [overview, setOverview] = useState<OverviewData | null>(null);
  const [resourceData, setResourceData] = useState<Record<string, unknown>>({});
  const [toast, setToast] = useState<string | null>(null);

  // Interactive form states
  const [newService, setNewService] = useState({ nameKk: "", nameRu: "", priceKzt: "7000", durationMinutes: "30", categoryId: "cat-sugaring" });
  const [newExpense, setNewExpense] = useState({ title: "", category: "consumables", amountKzt: "" });
  const [newPromo, setNewPromo] = useState({ code: "", titleKk: "", titleRu: "", discountValue: "15" });
  const [newStaff, setNewStaff] = useState({ fullName: "", roleTitleKk: "", roleTitleRu: "", experienceYears: "3" });
  const [newUser, setNewUser] = useState({ email: "", fullName: "", role: "administrator", password: "" });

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
      customers: ["customers"],
      staff: ["staff"],
      services: ["services"],
      pricing: ["body_zones"],
      packages: ["packages"],
      memberships: ["memberships", "customers"],
      loyalty: ["loyalty", "customers"],
      finance: ["payments", "expenses"],
      inventory: ["inventory"],
      promotions: ["promotions"],
      gift_certificates: ["gift_certificates"],
      reviews: ["reviews"],
      content: ["site_content"],
      crm: ["crm_leads"],
      automation: ["automation_workflows"],
      integrations: ["integrations"],
      settings: ["users"],
      audit_logs: ["audit_logs"],
    };

    const keys = resMap[mod] || [];
    const nextData: Record<string, unknown> = {};
    for (const k of keys) {
      const r = await fetch(`/api/admin/crud?resource=${k}`);
      if (r.ok) nextData[k] = await r.json();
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

  async function postAdminAction(payload: Record<string, unknown>, successMsg = "Орындалды / Выполнено") {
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
        <div className="w-full max-w-md rounded-3xl border border-[#E8D9CA] bg-white p-8 shadow-xl">
          <Link href="/" className="text-xs text-[#A99B89] hover:text-[#292522]">
            ← Клиенттік сайтқа оралу
          </Link>
          <h1 className="font-serif-display mt-3 text-3xl font-semibold text-[#292522]">SÄN Studio Admin</h1>
          <p className="mt-1 text-xs text-[#A99B89]">Role-Based Access Control (Owner / Admin / Specialist / Accountant)</p>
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
                placeholder="••••••••"
                className="w-full rounded-xl border border-[#A99B89]/40 bg-[#FAF7F2] px-4 py-2.5 text-sm"
              />
            </div>
            {loginError && <p className="text-xs font-semibold text-red-700">{loginError}</p>}
            <button type="submit" className="w-full rounded-full bg-[#292522] py-3 text-xs font-semibold text-[#FAF7F2]">
              Кіру / Войти
            </button>
          </form>
          <div className="mt-5 rounded-2xl bg-[#FAF7F2] p-3 text-[11px] text-[#A99B89]">
            <p className="font-semibold text-[#292522]">Рөлдік аккаунттар (құпия сөз: SanStudio2026!):</p>
            <p>owner@sanstudio.kz · admin@sanstudio.kz</p>
            <p>specialist@sanstudio.kz · accountant@sanstudio.kz</p>
          </div>
        </div>
      </main>
    );
  }

  return (
    <div className="flex min-h-screen bg-[#FAF7F2] text-[#292522]">
      {/* Sidebar */}
      <aside className="hidden w-64 shrink-0 flex-col border-r border-[#E8D9CA] bg-[#292522] p-4 text-[#FAF7F2] lg:flex">
        <div className="mb-5 border-b border-white/10 pb-4">
          <Link href="/" className="font-serif-display text-2xl font-semibold tracking-wider text-[#FAF7F2]">
            SÄN STUDIO
          </Link>
          <p className="mt-1 text-[11px] text-[#C69C88]">
            {session.name} · <span className="uppercase">{session.role}</span>
          </p>
        </div>

        <nav className="flex-1 space-y-1 overflow-y-auto pr-1">
          {MODULE_META.filter((m) => allowedModules.includes(m.id)).map((m) => {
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

      {/* Main Content */}
      <main className="flex-1 overflow-x-hidden p-4 sm:p-8">
        {/* Mobile Module Switcher */}
        <div className="mb-4 flex items-center justify-between gap-3 lg:hidden">
          <select
            value={activeMod}
            onChange={(e) => setActiveMod(e.target.value as AdminModule)}
            className="flex-1 rounded-xl border border-[#A99B89]/40 bg-white px-3 py-2 text-sm font-semibold"
          >
            {MODULE_META.filter((m) => allowedModules.includes(m.id)).map((m) => (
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
            {MODULE_META.find((m) => m.id === activeMod)?.label}
          </h1>
          {toast && (
            <span className="rounded-full bg-[#292522] px-4 py-1.5 text-xs font-semibold text-[#FAF7F2]">{toast}</span>
          )}
        </div>

        {/* DASHBOARD */}
        {activeMod === "dashboard" && overview && (
          <div className="space-y-6">
            {overview.demoStats.demoRecords > 0 && (
              <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-[#C69C88] bg-[#E8D9CA]/40 px-4 py-3 text-xs">
                <span>
                  <strong>Демо деректер белсенді:</strong> {overview.demoStats.demoRecords} демо жазба /{" "}
                  {overview.demoStats.realRecords} нақты жазба. Өндіріске шығар алдында Settings → Demo Data бөлімінен өшіруге болады.
                </span>
              </div>
            )}

            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
              <div className="rounded-2xl bg-[#292522] p-5 text-[#FAF7F2]">
                <p className="text-xs text-[#C69C88]">Расталған кіріс (Confirmed)</p>
                <p className="font-serif-display tabular-nums mt-1 text-3xl font-bold">{formatKzt(overview.kpis.revenueKzt)}</p>
              </div>
              <div className="rounded-2xl border border-[#E8D9CA] bg-white p-5">
                <p className="text-xs text-[#A99B89]">Таза пайда (Net Profit)</p>
                <p className="font-serif-display tabular-nums mt-1 text-3xl font-bold">{formatKzt(overview.kpis.netProfitKzt)}</p>
              </div>
              <div className="rounded-2xl border border-[#E8D9CA] bg-white p-5">
                <p className="text-xs text-[#A99B89]">Орташа чек</p>
                <p className="font-serif-display tabular-nums mt-1 text-3xl font-bold">{formatKzt(overview.kpis.averageCheckKzt)}</p>
              </div>
              <div className="rounded-2xl border border-[#E8D9CA] bg-white p-5">
                <p className="text-xs text-[#A99B89]">Жазылулар / Күтуде</p>
                <p className="font-serif-display tabular-nums mt-1 text-3xl font-bold">
                  {overview.kpis.totalAppointments}{" "}
                  <span className="text-base text-[#C69C88]">({overview.kpis.pendingAppointments} pending)</span>
                </p>
              </div>
            </div>

            <div className="grid gap-6 lg:grid-cols-2">
              <div className="rounded-2xl border border-[#E8D9CA] bg-white p-5">
                <h3 className="text-sm font-bold">Қызмет бойынша табыс</h3>
                <div className="mt-3 space-y-2 text-xs">
                  {overview.revenueByService.map((r) => (
                    <div key={r.id} className="flex items-center justify-between border-b border-[#E8D9CA]/50 pb-2">
                      <span>{r.name_kk}</span>
                      <span className="tabular-nums font-bold">{formatKzt(r.revenue_kzt)}</span>
                    </div>
                  ))}
                </div>
              </div>
              <div className="rounded-2xl border border-[#E8D9CA] bg-white p-5">
                <h3 className="text-sm font-bold">Маман бойынша табыс және клиенттер</h3>
                <div className="mt-3 space-y-2 text-xs">
                  {overview.revenueBySpecialist.map((r) => (
                    <div key={r.id} className="flex items-center justify-between border-b border-[#E8D9CA]/50 pb-2">
                      <span>{r.full_name} ({r.visits_count})</span>
                      <span className="tabular-nums font-bold">{formatKzt(r.revenue_kzt)}</span>
                    </div>
                  ))}
                  <p className="pt-2 text-[#A99B89]">
                    Жаңа клиенттер: <strong>{overview.kpis.newCustomersCount}</strong> · Тұрақты:{" "}
                    <strong>{overview.kpis.returningCustomersCount}</strong>
                  </p>
                </div>
              </div>
            </div>
          </div>
        )}

        {/* CALENDAR & APPOINTMENTS */}
        {(activeMod === "appointments" || activeMod === "calendar") && (
          <div className="rounded-2xl border border-[#E8D9CA] bg-white p-5">
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="border-b border-[#E8D9CA] text-[#A99B89]">
                  <tr>
                    <th className="py-2">Code</th>
                    <th className="py-2">Client</th>
                    <th className="py-2">Service / Specialist</th>
                    <th className="py-2">Time (Asia/Almaty)</th>
                    <th className="py-2">Total</th>
                    <th className="py-2">Status</th>
                    <th className="py-2">Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {(((resourceData.appointments || resourceData.calendar) as { items?: Array<Record<string, unknown>> })?.items || []).map(
                    (apt) => {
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
                                postAdminAction({
                                  module: "appointments",
                                  action: "appointment.status",
                                  id: apt.id,
                                  status: e.target.value,
                                })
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
                                postAdminAction(
                                  {
                                    module: "finance",
                                    action: "payment.record",
                                    appointmentId: apt.id,
                                    amountKzt: apt.total_kzt,
                                    method: "kaspi",
                                  },
                                  "Kaspi төлем расталды"
                                )
                              }
                              className="rounded-full bg-[#292522] px-3 py-1 text-[11px] font-semibold text-[#FAF7F2]"
                            >
                              + Төлем
                            </button>
                          </td>
                        </tr>
                      );
                    }
                  )}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {/* CUSTOMERS */}
        {activeMod === "customers" && (
          <div className="rounded-2xl border border-[#E8D9CA] bg-white p-5">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-[#E8D9CA] text-[#A99B89]">
                <tr>
                  <th className="py-2">Аты-жөні</th>
                  <th className="py-2">Телефон</th>
                  <th className="py-2">Шығын</th>
                  <th className="py-2">Бонус</th>
                  <th className="py-2">Тегтер</th>
                </tr>
              </thead>
              <tbody>
                {((resourceData.customers as { items?: Array<Record<string, unknown>> })?.items || []).map((c) => (
                  <tr key={String(c.id)} className="border-b border-[#E8D9CA]/40">
                    <td className="py-2.5 font-semibold">{String(c.full_name)}</td>
                    <td className="py-2.5">{String(c.phone)}</td>
                    <td className="py-2.5 tabular-nums">{formatKzt(Number(c.total_spent_kzt))}</td>
                    <td className="py-2.5 tabular-nums font-bold text-[#C69C88]">{String(c.loyalty_points)} ₸</td>
                    <td className="py-2.5">{String(c.tags_json)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        {/* STAFF */}
        {activeMod === "staff" && (
          <div className="space-y-5">
            <form
              onSubmit={(e) => {
                e.preventDefault();
                postAdminAction({ module: "staff", action: "staff.upsert", ...newStaff });
              }}
              className="flex flex-wrap gap-3 rounded-2xl border border-[#E8D9CA] bg-white p-4"
            >
              <input
                required
                placeholder="Аты-жөні"
                value={newStaff.fullName}
                onChange={(e) => setNewStaff({ ...newStaff, fullName: e.target.value })}
                className="rounded-xl border border-[#A99B89]/40 bg-[#FAF7F2] px-3 py-2 text-xs"
              />
              <input
                required
                placeholder="Лауазымы (ҚАЗ)"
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
              <button type="submit" className="rounded-full bg-[#292522] px-5 py-2 text-xs font-semibold text-white">
                + Маман қосу
              </button>
            </form>
            <div className="grid gap-4 md:grid-cols-3">
              {((resourceData.staff as { items?: Array<Record<string, unknown>> })?.items || []).map((sp) => (
                <div key={String(sp.id)} className="rounded-2xl border border-[#E8D9CA] bg-white p-4 text-xs">
                  <p className="text-sm font-bold">{String(sp.full_name)}</p>
                  <p className="text-[#C69C88]">{String(sp.role_title_kk)}</p>
                  <p className="mt-2 text-[#A99B89]">Тәжірибе: {String(sp.experience_years)} жыл</p>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* SERVICES */}
        {activeMod === "services" && (
          <div className="space-y-5">
            <form
              onSubmit={(e) => {
                e.preventDefault();
                postAdminAction({ module: "services", action: "service.upsert", ...newService });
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

            <div className="rounded-2xl border border-[#E8D9CA] bg-white p-5">
              <table className="w-full text-left text-xs">
                <thead className="border-b border-[#E8D9CA] text-[#A99B89]">
                  <tr>
                    <th className="py-2">Атауы</th>
                    <th className="py-2">Бағасы</th>
                    <th className="py-2">Ұзақтығы</th>
                    <th className="py-2">Статус</th>
                    <th className="py-2">Әрекет</th>
                  </tr>
                </thead>
                <tbody>
                  {((resourceData.services as { items?: Array<Record<string, unknown>> })?.items || []).map((s) => (
                    <tr key={String(s.id)} className="border-b border-[#E8D9CA]/40">
                      <td className="py-2.5 font-semibold">{String(s.name_kk)} / {String(s.name_ru)}</td>
                      <td className="py-2.5 tabular-nums">{formatKzt(Number(s.price_kzt))}</td>
                      <td className="py-2.5">{String(s.duration_minutes)} мин</td>
                      <td className="py-2.5">{s.is_active ? "Белсенді" : "Өшірулі"}</td>
                      <td className="py-2.5">
                        <button
                          type="button"
                          onClick={() => postAdminAction({ module: "services", action: "service.delete", id: s.id })}
                          className="text-rose-700 hover:underline"
                        >
                          Өшіру
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {/* PRICING (BODY ZONES) */}
        {activeMod === "pricing" && (
          <div className="rounded-2xl border border-[#E8D9CA] bg-white p-5">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-[#E8D9CA] text-[#A99B89]">
                <tr>
                  <th className="py-2">Аймақ</th>
                  <th className="py-2">Шугаринг (₸)</th>
                  <th className="py-2">Балауыз (₸)</th>
                  <th className="py-2">Лазер (₸)</th>
                  <th className="py-2">Сақтау</th>
                </tr>
              </thead>
              <tbody>
                {((resourceData.body_zones as { items?: Array<Record<string, unknown>> })?.items || []).map((z) => (
                  <tr key={String(z.id)} className="border-b border-[#E8D9CA]/40">
                    <td className="py-2.5 font-semibold">{String(z.name_kk)}</td>
                    <td className="py-2.5 tabular-nums">{formatKzt(Number(z.sugaring_price_kzt))}</td>
                    <td className="py-2.5 tabular-nums">{formatKzt(Number(z.wax_price_kzt))}</td>
                    <td className="py-2.5 tabular-nums">{formatKzt(Number(z.laser_price_kzt))}</td>
                    <td className="py-2.5">
                      <button
                        type="button"
                        onClick={() =>
                          postAdminAction({
                            module: "pricing",
                            action: "zone.update_price",
                            id: z.id,
                            sugaringPriceKzt: Number(z.sugaring_price_kzt) + 500,
                            waxPriceKzt: z.wax_price_kzt,
                            laserPriceKzt: z.laser_price_kzt,
                            skincarePriceKzt: z.skincare_price_kzt,
                            durationMinutes: z.duration_minutes,
                          })
                        }
                        className="rounded-full border border-[#292522] px-3 py-1 text-[11px]"
                      >
                        +500 ₸ (Шугаринг)
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        {/* PACKAGES / MEMBERSHIPS / LOYALTY / PROMOTIONS / GIFT CERTIFICATES / REVIEWS / INVENTORY */}
        {activeMod === "finance" && overview && (
          <div className="space-y-6">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex gap-4 text-xs">
                <span>Кіріс (расталған): <strong>{formatKzt(overview.kpis.revenueKzt)}</strong></span>
                <span>Шығыс: <strong>{formatKzt(overview.kpis.expensesKzt)}</strong></span>
                <span>Таза пайда: <strong>{formatKzt(overview.kpis.netProfitKzt)}</strong></span>
              </div>
              <div className="flex gap-2">
                <a
                  href="/api/admin/overview?export=csv"
                  className="inline-flex items-center gap-1.5 rounded-full border border-[#292522] bg-white px-4 py-2 text-xs font-semibold"
                >
                  <Download className="h-3.5 w-3.5" /> CSV экспорт
                </a>
                <a
                  href="/api/admin/overview?export=xls"
                  className="inline-flex items-center gap-1.5 rounded-full bg-[#292522] px-4 py-2 text-xs font-semibold text-white"
                >
                  <Download className="h-3.5 w-3.5" /> Excel (.xls) экспорт
                </a>
              </div>
            </div>

            <form
              onSubmit={(e) => {
                e.preventDefault();
                postAdminAction({ module: "finance", action: "expense.create", ...newExpense, expenseDate: todayAlmatyDate() });
                setNewExpense({ title: "", category: "consumables", amountKzt: "" });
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
                placeholder="Сома (₸)"
                value={newExpense.amountKzt}
                onChange={(e) => setNewExpense({ ...newExpense, amountKzt: e.target.value })}
                className="w-36 rounded-xl border border-[#A99B89]/40 bg-[#FAF7F2] px-3 py-2 text-xs"
              />
              <button type="submit" className="rounded-full bg-[#292522] px-5 py-2 text-xs font-semibold text-white">
                + Шығыс қосу
              </button>
            </form>

            <div className="grid gap-5 lg:grid-cols-2">
              <div className="rounded-2xl border border-[#E8D9CA] bg-white p-5 text-xs">
                <h3 className="mb-3 text-sm font-bold">Төлемдер (Payments)</h3>
                {((resourceData.payments as { items?: Array<Record<string, unknown>> })?.items || []).map((p) => (
                  <div key={String(p.id)} className="flex justify-between border-b border-[#E8D9CA]/40 py-2">
                    <span>{String(p.customer_name)} ({String(p.method)}) · {String(p.status)}</span>
                    <strong className="tabular-nums">{formatKzt(Number(p.amount_kzt))}</strong>
                  </div>
                ))}
              </div>
              <div className="rounded-2xl border border-[#E8D9CA] bg-white p-5 text-xs">
                <h3 className="mb-3 text-sm font-bold">Шығыстар (Expenses)</h3>
                {((resourceData.expenses as { items?: Array<Record<string, unknown>> })?.items || []).map((ex) => (
                  <div key={String(ex.id)} className="flex justify-between border-b border-[#E8D9CA]/40 py-2">
                    <span>{String(ex.title)} ({String(ex.expense_date)})</span>
                    <strong className="tabular-nums text-rose-700">−{formatKzt(Number(ex.amount_kzt))}</strong>
                  </div>
                ))}
              </div>
            </div>
          </div>
        )}

        {activeMod === "inventory" && (
          <div className="rounded-2xl border border-[#E8D9CA] bg-white p-5 text-xs">
            <table className="w-full text-left">
              <thead className="border-b border-[#E8D9CA] text-[#A99B89]">
                <tr>
                  <th className="py-2">SKU</th>
                  <th className="py-2">Атауы</th>
                  <th className="py-2">Қалдық</th>
                  <th className="py-2">Әрекет</th>
                </tr>
              </thead>
              <tbody>
                {((resourceData.inventory as { items?: Array<Record<string, unknown>> })?.items || []).map((i) => (
                  <tr key={String(i.id)} className="border-b border-[#E8D9CA]/40">
                    <td className="py-2.5 font-mono">{String(i.sku)}</td>
                    <td className="py-2.5 font-semibold">{String(i.name_kk)}</td>
                    <td className="py-2.5 tabular-nums font-bold">{String(i.quantity)} {String(i.unit)}</td>
                    <td className="py-2.5 flex gap-2">
                      <button
                        type="button"
                        onClick={() => postAdminAction({ module: "inventory", action: "inventory.adjust", id: i.id, delta: 1, reason: "Кіріс" })}
                        className="rounded-full border px-2.5 py-1"
                      >
                        +1
                      </button>
                      <button
                        type="button"
                        onClick={() => postAdminAction({ module: "inventory", action: "inventory.adjust", id: i.id, delta: -1, reason: "Шығыс" })}
                        className="rounded-full border px-2.5 py-1"
                      >
                        −1
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        {activeMod === "promotions" && (
          <div className="space-y-4">
            <form
              onSubmit={(e) => {
                e.preventDefault();
                postAdminAction({ module: "promotions", action: "promotion.create", ...newPromo, discountType: "percent" });
                setNewPromo({ code: "", titleKk: "", titleRu: "", discountValue: "15" });
              }}
              className="flex flex-wrap gap-3 rounded-2xl border border-[#E8D9CA] bg-white p-4"
            >
              <input
                required
                placeholder="Код (SPRING15)"
                value={newPromo.code}
                onChange={(e) => setNewPromo({ ...newPromo, code: e.target.value })}
                className="rounded-xl border border-[#A99B89]/40 bg-[#FAF7F2] px-3 py-2 text-xs uppercase"
              />
              <input
                required
                placeholder="Тақырып (ҚАЗ)"
                value={newPromo.titleKk}
                onChange={(e) => setNewPromo({ ...newPromo, titleKk: e.target.value })}
                className="rounded-xl border border-[#A99B89]/40 bg-[#FAF7F2] px-3 py-2 text-xs"
              />
              <input
                required
                placeholder="Заголовок (РУС)"
                value={newPromo.titleRu}
                onChange={(e) => setNewPromo({ ...newPromo, titleRu: e.target.value })}
                className="rounded-xl border border-[#A99B89]/40 bg-[#FAF7F2] px-3 py-2 text-xs"
              />
              <input
                type="number"
                value={newPromo.discountValue}
                onChange={(e) => setNewPromo({ ...newPromo, discountValue: e.target.value })}
                className="w-20 rounded-xl border border-[#A99B89]/40 bg-[#FAF7F2] px-3 py-2 text-xs"
              />
              <button type="submit" className="rounded-full bg-[#292522] px-4 py-2 text-xs font-semibold text-white">
                + Акция қосу
              </button>
            </form>
            <div className="grid gap-3 md:grid-cols-3">
              {((resourceData.promotions as { items?: Array<Record<string, unknown>> })?.items || []).map((p) => (
                <div key={String(p.id)} className="rounded-2xl border border-[#E8D9CA] bg-white p-4 text-xs">
                  <div className="flex justify-between">
                    <strong className="font-mono">{String(p.code)}</strong>
                    <button
                      type="button"
                      onClick={() => postAdminAction({ module: "promotions", action: "promotion.toggle", id: p.id, isActive: !p.is_active })}
                      className="rounded-full bg-[#E8D9CA] px-2.5 py-0.5 text-[10px]"
                    >
                      {p.is_active ? "Белсенді" : "Өшірулі"}
                    </button>
                  </div>
                  <p className="mt-2 font-semibold">{String(p.title_kk)}</p>
                </div>
              ))}
            </div>
          </div>
        )}

        {(activeMod === "packages" || activeMod === "memberships" || activeMod === "loyalty" || activeMod === "gift_certificates") && (
          <div className="rounded-2xl border border-[#E8D9CA] bg-white p-5 text-xs space-y-3">
            {((resourceData[activeMod === "memberships" ? "memberships" : activeMod] as { items?: Array<Record<string, unknown>> })?.items || []).map(
              (item, idx) => (
                <div key={String(item.id || idx)} className="flex flex-wrap items-center justify-between gap-2 border-b border-[#E8D9CA]/40 pb-2">
                  <span className="font-semibold">
                    {String(item.name_kk || item.code || item.customer_name || item.reason)}
                  </span>
                  <span className="tabular-nums text-[#C69C88]">
                    {item.package_price_kzt
                      ? formatKzt(Number(item.package_price_kzt))
                      : item.price_kzt
                        ? formatKzt(Number(item.price_kzt))
                        : item.remaining_kzt !== undefined
                          ? `${formatKzt(Number(item.remaining_kzt))} (${String(item.status)})`
                          : `${String(item.delta_points)} ₸`}
                  </span>
                </div>
              )
            )}
          </div>
        )}

        {activeMod === "reviews" && (
          <div className="space-y-3">
            {((resourceData.reviews as { items?: Array<Record<string, unknown>> })?.items || []).map((r) => (
              <div key={String(r.id)} className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-[#E8D9CA] bg-white p-4 text-xs">
                <div>
                  <p className="font-bold">{String(r.author_name)} · {String(r.rating)}★ ({String(r.status)})</p>
                  <p className="mt-1 text-[#292522]/80">{String(r.comment)}</p>
                </div>
                <div className="flex gap-2">
                  <button
                    type="button"
                    onClick={() => postAdminAction({ module: "reviews", action: "review.moderate", id: r.id, status: "approved" })}
                    className="rounded-full bg-emerald-700 px-3 py-1 text-white"
                  >
                    Мақұлдау
                  </button>
                  <button
                    type="button"
                    onClick={() => postAdminAction({ module: "reviews", action: "review.moderate", id: r.id, status: "hidden" })}
                    className="rounded-full bg-stone-500 px-3 py-1 text-white"
                  >
                    Жасыру
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}

        {activeMod === "content" && (
          <div className="space-y-3 rounded-2xl border border-[#E8D9CA] bg-white p-5">
            {((resourceData.site_content as { items?: Array<{ key: string; value_kk: string; value_ru: string }> })?.items || [])
              .filter((c) => c.key !== "demo_data_purged")
              .map((c) => (
                <ContentRowEditor
                  key={c.key}
                  item={c}
                  onSave={(valueKk, valueRu) =>
                    postAdminAction({ module: "content", action: "site_content.update", key: c.key, valueKk, valueRu })
                  }
                />
              ))}
          </div>
        )}

        {activeMod === "crm" && (
          <CrmBoard
            leads={((resourceData.crm_leads as { items?: CrmLeadRecord[] })?.items || [])}
            notes={((resourceData.crm_leads as { notes?: CrmNoteRecord[] })?.notes || [])}
            onReload={() => loadModuleData("crm")}
          />
        )}

        {activeMod === "automation" && (
          <AutomationBuilder
            workflows={((resourceData.automation_workflows as { items?: WorkflowRecord[] })?.items || [])}
            jobs={((resourceData.automation_workflows as { jobs?: JobRecord[] })?.jobs || [])}
            onReload={() => loadModuleData("automation")}
          />
        )}

        {activeMod === "integrations" && (
          <div className="space-y-5">
            <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
              {((resourceData.integrations as { items?: Array<{ provider: string; status: string; isEnabled: boolean }> })?.items || []).map(
                (intg) => (
                  <div key={intg.provider} className="rounded-2xl border border-[#E8D9CA] bg-white p-5 text-xs">
                    <div className="flex items-center justify-between">
                      <span className="text-sm font-bold uppercase">{intg.provider}</span>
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
                        ? "API кілті белсенді"
                        : "API кілттері .env немесе интеграция баптауларында көрсетілмеген"}
                    </p>
                    {intg.provider === "telegram" && (
                      <button
                        type="button"
                        onClick={() => postAdminAction({ module: "integrations", action: "integration.telegram_test" }, "Telegram тест тексерілді")}
                        className="mt-3 rounded-full border border-[#292522] px-3 py-1.5 text-[11px] font-semibold"
                      >
                        Telegram тест жіберу
                      </button>
                    )}
                  </div>
                )
              )}
            </div>
          </div>
        )}

        {activeMod === "settings" && (
          <div className="space-y-6">
            {/* Demo Data Control & Backup */}
            <div className="rounded-2xl border border-[#C69C88] bg-white p-5">
              <h3 className="flex items-center gap-2 text-sm font-bold">
                <Database className="h-4 w-4 text-[#C69C88]" /> Демо деректер және Резервтік көшірме (Backup)
              </h3>
              <div className="mt-4 flex flex-wrap gap-3">
                <button
                  type="button"
                  onClick={() => postAdminAction({ module: "settings", action: "demo.purge" }, "Демо деректер өшірілді")}
                  className="rounded-full border border-rose-400 px-4 py-2 text-xs font-semibold text-rose-700 hover:bg-rose-50"
                >
                  Демо деректерді толық өшіру (Production Mode)
                </button>
                <button
                  type="button"
                  onClick={() => postAdminAction({ module: "settings", action: "demo.restore" }, "Демо деректер қалпына келтірілді")}
                  className="rounded-full border border-[#A99B89] px-4 py-2 text-xs font-semibold"
                >
                  Демо деректерді қалпына келтіру
                </button>
                <button
                  type="button"
                  onClick={async () => {
                    const data = await postAdminAction({ module: "settings", action: "backup.export" }, "Backup жасалды");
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

            {/* Staff User Roles */}
            <form
              onSubmit={(e) => {
                e.preventDefault();
                postAdminAction({ module: "settings", action: "user.create", ...newUser });
                setNewUser({ email: "", fullName: "", role: "administrator", password: "" });
              }}
              className="flex flex-wrap gap-3 rounded-2xl border border-[#E8D9CA] bg-white p-4"
            >
              <input
                required
                type="email"
                placeholder="Email"
                value={newUser.email}
                onChange={(e) => setNewUser({ ...newUser, email: e.target.value })}
                className="rounded-xl border border-[#A99B89]/40 bg-[#FAF7F2] px-3 py-2 text-xs"
              />
              <input
                required
                placeholder="Аты-жөні"
                value={newUser.fullName}
                onChange={(e) => setNewUser({ ...newUser, fullName: e.target.value })}
                className="rounded-xl border border-[#A99B89]/40 bg-[#FAF7F2] px-3 py-2 text-xs"
              />
              <select
                value={newUser.role}
                onChange={(e) => setNewUser({ ...newUser, role: e.target.value })}
                className="rounded-xl border border-[#A99B89]/40 bg-[#FAF7F2] px-3 py-2 text-xs"
              >
                <option value="owner">Owner</option>
                <option value="administrator">Administrator</option>
                <option value="specialist">Specialist</option>
                <option value="accountant">Accountant</option>
              </select>
              <input
                required
                type="password"
                placeholder="Құпия сөз"
                value={newUser.password}
                onChange={(e) => setNewUser({ ...newUser, password: e.target.value })}
                className="rounded-xl border border-[#A99B89]/40 bg-[#FAF7F2] px-3 py-2 text-xs"
              />
              <button type="submit" className="rounded-full bg-[#292522] px-4 py-2 text-xs font-semibold text-white">
                + Пайдаланушы қосу
              </button>
            </form>
          </div>
        )}

        {activeMod === "audit_logs" && (
          <div className="rounded-2xl border border-[#E8D9CA] bg-white p-5 text-xs">
            <table className="w-full text-left">
              <thead className="border-b border-[#E8D9CA] text-[#A99B89]">
                <tr>
                  <th className="py-2">Time</th>
                  <th className="py-2">Role</th>
                  <th className="py-2">Action</th>
                  <th className="py-2">Entity</th>
                </tr>
              </thead>
              <tbody>
                {((resourceData.audit_logs as { items?: Array<Record<string, unknown>> })?.items || []).map((log) => (
                  <tr key={String(log.id)} className="border-b border-[#E8D9CA]/40">
                    <td className="py-2 text-[#A99B89]">{String(log.created_at)}</td>
                    <td className="py-2 font-semibold">{String(log.actor_role)}</td>
                    <td className="py-2 font-mono">{String(log.action)}</td>
                    <td className="py-2">{String(log.entity_type)} ({String(log.entity_id || "-")})</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </main>
    </div>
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
