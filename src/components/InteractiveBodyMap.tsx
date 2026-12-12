"use client";

import { useState } from "react";
import { Check, RotateCcw, Sparkles, Clock } from "lucide-react";
import type { Locale } from "@/lib/i18n";
import { formatKzt } from "@/lib/timezone";

export interface BodyZoneItem {
  id: string;
  code: string;
  svg_region_id: string;
  view_side: "front" | "back" | "both";
  name_kk: string;
  name_ru: string;
  sugaring_price_kzt: number;
  wax_price_kzt: number;
  laser_price_kzt: number;
  skincare_price_kzt: number;
  duration_minutes: number;
  is_sensitive: number;
}

export type MethodType = "sugaring" | "wax" | "laser" | "skincare";

interface Props {
  locale: Locale;
  zones: BodyZoneItem[];
  selectedZoneIds: string[];
  onToggleZone: (zoneId: string) => void;
  onClearZones: () => void;
  method: MethodType;
  onChangeMethod: (m: MethodType) => void;
  onProceedToBook: () => void;
}

export function getZonePrice(zone: BodyZoneItem, method: MethodType): number {
  if (method === "laser") return zone.laser_price_kzt;
  if (method === "wax") return zone.wax_price_kzt;
  if (method === "skincare") return zone.skincare_price_kzt;
  return zone.sugaring_price_kzt;
}

export function InteractiveBodyMap({
  locale,
  zones,
  selectedZoneIds,
  onToggleZone,
  onClearZones,
  method,
  onChangeMethod,
  onProceedToBook,
}: Props) {
  const [view, setView] = useState<"front" | "back">("front");
  const [hoveredCode, setHoveredCode] = useState<string | null>(null);

  const selectedZones = zones.filter((z) => selectedZoneIds.includes(z.id));
  const subtotal = selectedZones.reduce((acc, z) => acc + getZonePrice(z, method), 0);
  const discount = selectedZones.length >= 3 ? Math.round(subtotal * 0.1) : 0;
  const total = subtotal - discount;
  const totalMinutes = selectedZones.reduce((acc, z) => acc + z.duration_minutes, 0);

  const zoneByCode = new Map(zones.map((z) => [z.code, z]));

  function renderHotspot(code: string, cx: number, cy: number, rx: number, ry: number, angle = 0) {
    const zone = zoneByCode.get(code);
    if (!zone) return null;
    const isSelected = selectedZoneIds.includes(zone.id);
    const isHovered = hoveredCode === code;

    return (
      <g
        key={code + "-" + cx}
        transform={angle ? `rotate(${angle} ${cx} ${cy})` : undefined}
        role="button"
        tabIndex={0}
        aria-pressed={isSelected}
        aria-label={locale === "kk" ? zone.name_kk : zone.name_ru}
        onClick={() => onToggleZone(zone.id)}
        onKeyDown={(e) => {
          if (e.key === "Enter" || e.key === " ") {
            e.preventDefault();
            onToggleZone(zone.id);
          }
        }}
        onMouseEnter={() => setHoveredCode(code)}
        onMouseLeave={() => setHoveredCode(null)}
        className="cursor-pointer outline-none"
      >
        <ellipse
          cx={cx}
          cy={cy}
          rx={rx}
          ry={ry}
          fill={isSelected ? "#C69C88" : isHovered ? "#E8D9CA" : "#C69C88"}
          fillOpacity={isSelected ? 0.65 : isHovered ? 0.55 : 0.22}
          stroke={isSelected ? "#292522" : "#C69C88"}
          strokeWidth={isSelected ? 2 : 1.2}
          className="transition-all duration-200"
        />
        <circle
          cx={cx}
          cy={cy}
          r={isSelected ? 5 : 3.5}
          fill={isSelected ? "#292522" : "#FAF7F2"}
          stroke="#292522"
          strokeWidth={1.2}
        />
      </g>
    );
  }

  const methods: Array<{ id: MethodType; kk: string; ru: string }> = [
    { id: "sugaring", kk: "Шугаринг", ru: "Шугаринг" },
    { id: "wax", kk: "Балауыз", ru: "Воск" },
    { id: "laser", kk: "Лазер 808 нм", ru: "Лазер 808 нм" },
    { id: "skincare", kk: "Тері күтімі", ru: "Уход за кожей" },
  ];

  const hoveredZone = hoveredCode ? zoneByCode.get(hoveredCode) : null;

  return (
    <div className="grid gap-8 lg:grid-cols-12 lg:items-start">
      {/* Left: Interactive SVG Silhouette */}
      <div className="rounded-3xl border border-[#A99B89]/30 bg-white/80 p-6 shadow-sm backdrop-blur lg:col-span-5">
        <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
          <div className="inline-flex rounded-full bg-[#E8D9CA]/60 p-1">
            <button
              type="button"
              onClick={() => setView("front")}
              className={`rounded-full px-4 py-1.5 text-xs font-semibold transition ${
                view === "front" ? "bg-[#292522] text-[#FAF7F2]" : "text-[#292522]/70 hover:text-[#292522]"
              }`}
            >
              {locale === "kk" ? "Алдыңғы көрініс" : "Вид спереди"}
            </button>
            <button
              type="button"
              onClick={() => setView("back")}
              className={`rounded-full px-4 py-1.5 text-xs font-semibold transition ${
                view === "back" ? "bg-[#292522] text-[#FAF7F2]" : "text-[#292522]/70 hover:text-[#292522]"
              }`}
            >
              {locale === "kk" ? "Артқы көрініс" : "Вид сзади"}
            </button>
          </div>
          {selectedZoneIds.length > 0 && (
            <button
              type="button"
              onClick={onClearZones}
              className="inline-flex items-center gap-1 text-xs font-medium text-[#A99B89] hover:text-[#292522]"
            >
              <RotateCcw className="h-3.5 w-3.5" />
              {locale === "kk" ? "Тазалау" : "Сбросить"}
            </button>
          )}
        </div>

        <div className="relative mx-auto flex max-w-[290px] flex-col items-center">
          <svg viewBox="0 0 260 520" className="h-[420px] w-full select-none" role="img" aria-label="Interactive Body Map">
            {/* Refined Minimalist Anatomical Silhouette */}
            <g fill="#E8D9CA" fillOpacity="0.45" stroke="#A99B89" strokeWidth="1.5" strokeLinejoin="round">
              {/* Head & Neck */}
              <ellipse cx="130" cy="44" rx="22" ry="27" />
              <path d="M119 69 L119 88 Q130 92 141 88 L141 69" />
              {/* Torso & Arms */}
              <path d="M88 94 Q130 85 172 94 L194 162 L206 254 Q206 266 196 266 L186 260 L172 182 L166 142 L162 232 L176 286 L168 485 Q162 492 152 485 L138 320 L130 302 L122 320 L108 485 Q98 492 92 485 L84 286 L98 232 L94 142 L88 182 L74 260 L64 266 Q54 266 54 254 L66 162 Z" />
            </g>

            <g>
              {renderHotspot("arms_full", 78, 165, 10, 25, 11)}
              {renderHotspot("arms_full", 182, 165, 10, 25, -11)}
              {renderHotspot("arms_half", 69, 222, 10, 26, 9)}
              {renderHotspot("arms_half", 191, 222, 10, 26, -9)}
            </g>
            {view === "front" ? (
              <g>
                {renderHotspot("face", 130, 51, 14, 10)}
                {renderHotspot("neck", 130, 82, 13, 8)}
                {renderHotspot("underarms", 95, 136, 11, 12)}
                {renderHotspot("underarms", 165, 136, 11, 12)}
                {renderHotspot("abdomen", 130, 206, 22, 24)}
                {renderHotspot("bikini_classic", 130, 262, 26, 12)}
                {renderHotspot("bikini_deep", 130, 282, 18, 13)}
                {renderHotspot("thighs", 107, 344, 15, 36)}
                {renderHotspot("thighs", 153, 344, 15, 36)}
                {renderHotspot("lower_legs", 103, 434, 12, 38)}
                {renderHotspot("lower_legs", 157, 434, 12, 38)}
              </g>
            ) : (
              <g>
                {renderHotspot("neck", 130, 82, 14, 9)}
                {renderHotspot("back_upper", 130, 142, 30, 28)}
                {renderHotspot("lower_back", 130, 208, 25, 18)}
                {renderHotspot("glutes", 130, 266, 36, 22)}
                {renderHotspot("thighs", 107, 344, 15, 36)}
                {renderHotspot("thighs", 153, 344, 15, 36)}
                {renderHotspot("lower_legs", 103, 434, 12, 38)}
                {renderHotspot("lower_legs", 157, 434, 12, 38)}
              </g>
            )}
          </svg>

          <div className="mt-2 min-h-[28px] text-center text-xs text-[#292522]/80">
            {hoveredZone ? (
              <span className="inline-flex items-center gap-2 rounded-full bg-[#E8D9CA]/70 px-3 py-1 font-medium">
                {locale === "kk" ? hoveredZone.name_kk : hoveredZone.name_ru} ·{" "}
                <strong className="tabular-nums">{formatKzt(getZonePrice(hoveredZone, method))}</strong>
              </span>
            ) : (
              <span className="text-[#A99B89]">
                {locale === "kk" ? "Аймақты басып таңдаңыз" : "Нажмите на зону на силуэте"}
              </span>
            )}
          </div>
        </div>
      </div>

      {/* Right: Method selector + Accessible Text Checklist + Live Totals */}
      <div className="space-y-6 lg:col-span-7">
        {/* Method Tabs */}
        <div className="flex flex-wrap gap-2">
          {methods.map((m) => (
            <button
              key={m.id}
              type="button"
              onClick={() => onChangeMethod(m.id)}
              className={`rounded-full px-5 py-2.5 text-sm font-medium transition ${
                method === m.id
                  ? "bg-[#292522] text-[#FAF7F2] shadow-sm"
                  : "border border-[#A99B89]/40 bg-white/70 text-[#292522] hover:bg-[#E8D9CA]/50"
              }`}
            >
              {locale === "kk" ? m.kk : m.ru}
            </button>
          ))}
        </div>

        {/* Accessible Zone Checklist */}
        <div className="grid gap-2.5 sm:grid-cols-2">
          {zones.map((zone) => {
            const active = selectedZoneIds.includes(zone.id);
            const price = getZonePrice(zone, method);
            return (
              <button
                key={zone.id}
                type="button"
                onClick={() => onToggleZone(zone.id)}
                className={`flex items-center justify-between rounded-2xl border p-3.5 text-left transition ${
                  active
                    ? "border-[#292522] bg-[#E8D9CA]/60 shadow-sm"
                    : "border-[#A99B89]/30 bg-white/70 hover:border-[#C69C88]"
                }`}
              >
                <div className="flex items-center gap-3">
                  <span
                    className={`flex h-5 w-5 shrink-0 items-center justify-center rounded-md border transition ${
                      active ? "border-[#292522] bg-[#292522] text-[#FAF7F2]" : "border-[#A99B89]"
                    }`}
                  >
                    {active && <Check className="h-3.5 w-3.5" />}
                  </span>
                  <div>
                    <p className="text-sm font-medium text-[#292522]">
                      {locale === "kk" ? zone.name_kk : zone.name_ru}
                    </p>
                    <p className="text-[11px] text-[#A99B89]">{zone.duration_minutes} мин</p>
                  </div>
                </div>
                <span className="tabular-nums text-sm font-semibold text-[#292522]">{formatKzt(price)}</span>
              </button>
            );
          })}
        </div>

        {/* Live Calculation Summary Card */}
        <div className="rounded-3xl border border-[#C69C88]/50 bg-[#292522] p-6 text-[#FAF7F2] shadow-lg">
          <div className="flex flex-wrap items-center justify-between gap-4">
            <div>
              <p className="text-xs uppercase tracking-widest text-[#C69C88]">
                {locale === "kk" ? "Есептелген жиынтық" : "Предварительный расчет"}
              </p>
              <div className="mt-1 flex items-baseline gap-3">
                <span className="font-serif-display tabular-nums text-4xl font-semibold text-[#FAF7F2]">
                  {formatKzt(total)}
                </span>
                {discount > 0 && (
                  <span className="tabular-nums text-sm text-[#A99B89] line-through">{formatKzt(subtotal)}</span>
                )}
              </div>
              <div className="mt-2 flex flex-wrap items-center gap-4 text-xs text-[#E8D9CA]">
                <span className="inline-flex items-center gap-1.5">
                  <Sparkles className="h-3.5 w-3.5 text-[#C69C88]" />
                  {selectedZones.length} {locale === "kk" ? "аймақ таңдалды" : "зон выбрано"}
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <Clock className="h-3.5 w-3.5 text-[#C69C88]" />
                  ~{totalMinutes || 0} {locale === "kk" ? "минут" : "мин"}
                </span>
                {discount > 0 && (
                  <span className="rounded-full bg-[#C69C88]/20 px-2.5 py-0.5 font-medium text-[#C69C88]">
                    −10% {locale === "kk" ? "кешен жеңілдігі" : "комбо-скидка"} ({formatKzt(discount)})
                  </span>
                )}
              </div>
            </div>

            <button
              type="button"
              onClick={onProceedToBook}
              disabled={selectedZones.length === 0}
              className="rounded-full bg-[#C69C88] px-7 py-3.5 text-sm font-semibold text-[#292522] transition hover:bg-[#E8D9CA] disabled:cursor-not-allowed disabled:opacity-40"
            >
              {locale === "kk" ? "Осы аймақтарға жазылу" : "Записаться на выбранные зоны"}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
