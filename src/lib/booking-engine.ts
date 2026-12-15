import { getDb, newId, runInTransaction } from "./db";
import {
  almatyLocalToUtcIso,
  minutesToTime,
  timeToMinutes,
  todayAlmatyDate,
  utcIsoToAlmatyParts,
} from "./timezone";
import { normalizePhone, sanitizeText } from "./security";
import { writeAuditLog } from "./audit";

export class BookingError extends Error {
  status: number;
  code: string;
  constructor(message: string, status = 400, code = "BOOKING_ERROR") {
    super(message);
    this.status = status;
    this.code = code;
  }
}

export type SlotStatus = "free" | "busy" | "break" | "day_off" | "ended" | "past";

export interface SmartSlot {
  time: string;
  endTime: string;
  startAt: string;
  endAt: string;
  status: SlotStatus;
}

export interface SlotOption {
  time: string;
  startAt: string;
  endAt: string;
}

export interface StaffDayConstraints {
  isWorking: boolean;
  dayStatus: "working" | "day_off" | "holiday";
  holidayTitleKk?: string;
  holidayTitleRu?: string;
  workStartMin: number;
  workEndMin: number;
  intervalMinutes: 15 | 30;
  prepBufferMinutes: number;
  breaks: Array<{ startMin: number; endMin: number }>;
  manualBlocks: Array<{ startMin: number; endMin: number }>;
  busy: Array<{ startMs: number; endMs: number }>;
}

export async function getStudioSchedulingSettings(): Promise<{ intervalMinutes: 15 | 30; prepBufferMinutes: number }> {
  const db = await getDb();
  const intervalRow = await db.get<{ value_kk: string }>(
    "SELECT value_kk FROM site_content WHERE key = 'slot_interval_minutes'"
  );
  const bufferRow = await db.get<{ value_kk: string }>(
    "SELECT value_kk FROM site_content WHERE key = 'prep_buffer_minutes'"
  );

  const intervalMinutes = intervalRow?.value_kk === "15" ? 15 : 30;
  const prepBufferMinutes = Math.max(0, Math.min(60, Number(bufferRow?.value_kk || "10") || 0));
  return { intervalMinutes, prepBufferMinutes };
}

export async function getStaffDayConstraints(
  staffId: string,
  dateStr: string,
  excludeAppointmentId?: string
): Promise<StaffDayConstraints> {
  const db = await getDb();
  const { intervalMinutes, prepBufferMinutes } = await getStudioSchedulingSettings();

  // Check holidays first
  const holiday = await db.get<{ title_kk: string; title_ru: string }>(
    "SELECT title_kk, title_ru FROM holidays WHERE holiday_date = ? AND is_active = 1 LIMIT 1",
    dateStr
  );

  if (holiday) {
    return {
      isWorking: false,
      dayStatus: "holiday",
      holidayTitleKk: holiday.title_kk,
      holidayTitleRu: holiday.title_ru,
      workStartMin: 0,
      workEndMin: 0,
      intervalMinutes,
      prepBufferMinutes,
      breaks: [],
      manualBlocks: [],
      busy: [],
    };
  }

  const sampleUtc = almatyLocalToUtcIso(dateStr, "12:00");
  const { dayOfWeek } = utcIsoToAlmatyParts(sampleUtc);

  const staffRow = await db.get<{ id: string; open_time: string; close_time: string }>(
    `SELECT st.id, b.open_time, b.close_time
     FROM staff st
     JOIN branches b ON b.id = st.branch_id
     WHERE st.id = ?`,
    staffId
  );

  const specificSchedule = await db.get<{
    is_working: number;
    is_day_off: number;
    start_time: string;
    end_time: string;
  }>("SELECT * FROM staff_schedules WHERE staff_id = ? AND specific_date = ? LIMIT 1", staffId, dateStr);

  const weeklySchedule = await db.get<{
    is_working: number;
    is_day_off: number;
    start_time: string;
    end_time: string;
  }>("SELECT * FROM staff_schedules WHERE staff_id = ? AND day_of_week = ? AND specific_date IS NULL LIMIT 1", staffId, dayOfWeek);

  const sched = specificSchedule || weeklySchedule;
  if (!sched || sched.is_working === 0 || sched.is_day_off === 1) {
    return {
      isWorking: false,
      dayStatus: "day_off",
      workStartMin: 0,
      workEndMin: 0,
      intervalMinutes,
      prepBufferMinutes,
      breaks: [],
      manualBlocks: [],
      busy: [],
    };
  }

  const branchOpenMin = staffRow?.open_time ? timeToMinutes(staffRow.open_time) : 0;
  const branchCloseMin = staffRow?.close_time ? timeToMinutes(staffRow.close_time) : 24 * 60;
  const workStartMin = Math.max(branchOpenMin, timeToMinutes(sched.start_time));
  const workEndMin = Math.min(branchCloseMin, timeToMinutes(sched.end_time));

  const breakRows = await db.all<{ start_time: string; end_time: string }>(
    `SELECT start_time, end_time FROM staff_breaks
     WHERE staff_id = ?
       AND (specific_date = ? OR (specific_date IS NULL AND (day_of_week = ? OR day_of_week IS NULL)))`,
    staffId,
    dateStr,
    dayOfWeek
  );

  const manualBlockRows = await db.all<{ start_time: string; end_time: string }>(
    "SELECT start_time, end_time FROM blocked_slots WHERE staff_id = ? AND block_date = ?",
    staffId,
    dateStr
  );

  const dayStartIso = almatyLocalToUtcIso(dateStr, "00:00");
  const dayEndIso = almatyLocalToUtcIso(dateStr, "23:59");

  const aptRows = await db.all<{ id: string; start_at: string; end_at: string }>(
    `SELECT id, start_at, end_at FROM appointments
     WHERE staff_id = ?
       AND status IN ('pending', 'confirmed', 'rescheduled')
       AND start_at < ?
       AND end_at > ?`,
    staffId,
    dayEndIso,
    dayStartIso
  );

  return {
    isWorking: workEndMin > workStartMin,
    dayStatus: "working",
    workStartMin,
    workEndMin,
    intervalMinutes,
    prepBufferMinutes,
    breaks: breakRows.map((b) => ({
      startMin: timeToMinutes(b.start_time),
      endMin: timeToMinutes(b.end_time),
    })),
    manualBlocks: manualBlockRows.map((m) => ({
      startMin: timeToMinutes(m.start_time),
      endMin: timeToMinutes(m.end_time),
    })),
    busy: aptRows
      .filter((a) => a.id !== excludeAppointmentId)
      .map((a) => ({
        startMs: new Date(a.start_at).getTime(),
        // Add cabinet preparation buffer after each existing appointment
        endMs: new Date(a.end_at).getTime() + prepBufferMinutes * 60 * 1000,
      })),
  };
}

export async function getSmartDayCalendar(params: {
  staffId: string;
  date: string;
  durationMinutes: number;
  excludeAppointmentId?: string;
}): Promise<{
  dayStatus: "working" | "day_off" | "holiday";
  holidayTitleKk?: string;
  holidayTitleRu?: string;
  intervalMinutes: 15 | 30;
  prepBufferMinutes: number;
  allSlots: SmartSlot[];
  freeSlots: SlotOption[];
}> {
  const { staffId, date, durationMinutes, excludeAppointmentId } = params;
  const db = await getDb();
  const { intervalMinutes, prepBufferMinutes } = await getStudioSchedulingSettings();

  const staff = await db.get<{ id: string; is_active: number }>(
    "SELECT id, is_active FROM staff WHERE id = ?",
    staffId
  );
  if (!staff || staff.is_active !== 1) {
    return {
      dayStatus: "day_off",
      intervalMinutes,
      prepBufferMinutes,
      allSlots: [],
      freeSlots: [],
    };
  }

  const constraints = await getStaffDayConstraints(staffId, date, excludeAppointmentId);
  if (!constraints.isWorking) {
    return {
      dayStatus: constraints.dayStatus,
      holidayTitleKk: constraints.holidayTitleKk,
      holidayTitleRu: constraints.holidayTitleRu,
      intervalMinutes: constraints.intervalMinutes,
      prepBufferMinutes: constraints.prepBufferMinutes,
      allSlots: [],
      freeSlots: [],
    };
  }

  const nowMs = Date.now();
  const allSlots: SmartSlot[] = [];
  const freeSlots: SlotOption[] = [];

  for (
    let startMin = constraints.workStartMin;
    startMin < constraints.workEndMin;
    startMin += constraints.intervalMinutes
  ) {
    const serviceEndMin = startMin + durationMinutes;
    const occupiedEndMin = serviceEndMin + constraints.prepBufferMinutes;
    const timeStr = minutesToTime(startMin);
    const endTimeStr = minutesToTime(serviceEndMin);
    const startAt = almatyLocalToUtcIso(date, timeStr);
    const startMs = new Date(startAt).getTime();
    const serviceEndMs = startMs + durationMinutes * 60 * 1000;
    const occupiedEndMs = startMs + (durationMinutes + constraints.prepBufferMinutes) * 60 * 1000;

    let status: SlotStatus = "free";

    if (serviceEndMin > constraints.workEndMin) {
      status = "ended";
    } else if (startMs < nowMs + 15 * 60 * 1000) {
      status = "past";
    } else if (constraints.breaks.some((b) => startMin < b.endMin && serviceEndMin > b.startMin)) {
      status = "break";
    } else if (constraints.manualBlocks.some((m) => startMin < m.endMin && occupiedEndMin > m.startMin)) {
      status = "busy";
    } else if (constraints.busy.some((b) => startMs < b.endMs && occupiedEndMs > b.startMs)) {
      status = "busy";
    }

    allSlots.push({
      time: timeStr,
      endTime: endTimeStr,
      startAt,
      endAt: new Date(serviceEndMs).toISOString(),
      status,
    });

    if (status === "free") {
      freeSlots.push({
        time: timeStr,
        startAt,
        endAt: new Date(serviceEndMs).toISOString(),
      });
    }
  }

  return {
    dayStatus: constraints.dayStatus,
    intervalMinutes: constraints.intervalMinutes,
    prepBufferMinutes: constraints.prepBufferMinutes,
    allSlots,
    freeSlots,
  };
}

export async function getAvailableSlots(params: {
  staffId: string;
  date: string;
  durationMinutes: number;
  stepMinutes?: number;
  excludeAppointmentId?: string;
}): Promise<SlotOption[]> {
  return (await getSmartDayCalendar(params)).freeSlots;
}

function addDays(dateStr: string, days: number): string {
  const [y, m, d] = dateStr.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d + days)).toISOString().slice(0, 10);
}

export async function getBusySlotAlternatives(params: {
  staffId: string;
  date: string;
  durationMinutes: number;
  preferredTime?: string;
}) {
  const { staffId, date, durationMinutes, preferredTime } = params;
  const db = await getDb();

  const current = await getSmartDayCalendar({ staffId, date, durationMinutes });
  let sameDayNearest = current.freeSlots;

  if (preferredTime && /^\d{2}:\d{2}$/.test(preferredTime)) {
    const targetMin = timeToMinutes(preferredTime);
    sameDayNearest = [...current.freeSlots]
      .sort((a, b) => Math.abs(timeToMinutes(a.time) - targetMin) - Math.abs(timeToMinutes(b.time) - targetMin))
      .slice(0, 4);
  } else {
    sameDayNearest = current.freeSlots.slice(0, 4);
  }

  // Next available days (up to 3 dates within next 10 days)
  const nextAvailableDays: Array<{ date: string; times: string[] }> = [];
  const baseDate = date < todayAlmatyDate() ? todayAlmatyDate() : date;
  for (let offset = 1; offset <= 10 && nextAvailableDays.length < 3; offset++) {
    const d = addDays(baseDate, offset);
    const daySlots = (await getSmartDayCalendar({ staffId, date: d, durationMinutes })).freeSlots;
    if (daySlots.length > 0) {
      nextAvailableDays.push({ date: d, times: daySlots.slice(0, 4).map((s) => s.time) });
    }
  }

  // Other specialists available on the same date
  const otherStaffRows = await db.all<{ id: string; full_name: string }>(
    "SELECT id, full_name FROM staff WHERE is_active = 1 AND id != ?",
    staffId
  );

  const otherSpecialists: Array<{ staffId: string; staffName: string; times: string[] }> = [];
  for (const sp of otherStaffRows) {
    const slots = (await getSmartDayCalendar({ staffId: sp.id, date, durationMinutes })).freeSlots;
    if (slots.length > 0) {
      otherSpecialists.push({
        staffId: sp.id,
        staffName: sp.full_name,
        times: slots.slice(0, 4).map((s) => s.time),
      });
    }
  }

  return {
    sameDayNearest: sameDayNearest.map((s) => s.time),
    nextAvailableDays,
    otherSpecialists,
  };
}

export interface CalculationResult {
  items: Array<{
    id: string;
    labelKk: string;
    labelRu: string;
    priceKzt: number;
    durationMinutes: number;
  }>;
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
    method: string;
  } | null;
}

export async function calculateServicesAndSuggestPackage(params: {
  serviceId?: string;
  zoneIds?: string[];
  method?: "sugaring" | "wax" | "laser" | "skincare";
  promoCode?: string;
}): Promise<CalculationResult> {
  const db = await getDb();
  const zoneIds = Array.from(new Set(params.zoneIds || []));
  let method = params.method || "sugaring";

  const items: CalculationResult["items"] = [];
  let subtotalKzt = 0;
  let totalDurationMinutes = 0;

  if (params.serviceId) {
    const srv = await db.get<{
      id: string;
      category_slug: "sugaring" | "wax" | "laser" | "skincare";
      name_kk: string;
      name_ru: string;
      price_kzt: number;
      promo_price_kzt: number | null;
      duration_minutes: number;
    }>(
      `SELECT s.*, c.slug as category_slug
       FROM services s
       JOIN service_categories c ON c.id = s.category_id
       WHERE s.id = ? AND s.is_active = 1`,
      params.serviceId
    );

    if (srv) {
      method = srv.category_slug;
      if (zoneIds.length === 0) {
        const price = srv.promo_price_kzt ?? srv.price_kzt;
        subtotalKzt = price;
        totalDurationMinutes = srv.duration_minutes;
        items.push({
          id: srv.id,
          labelKk: srv.name_kk,
          labelRu: srv.name_ru,
          priceKzt: price,
          durationMinutes: srv.duration_minutes,
        });
      }
    }
  }

  const selectedZoneCodes: string[] = [];
  if (zoneIds.length > 0) {
    const priceCol =
      method === "laser"
        ? "laser_price_kzt"
        : method === "wax"
          ? "wax_price_kzt"
          : method === "skincare"
            ? "skincare_price_kzt"
            : "sugaring_price_kzt";

    for (const zId of zoneIds) {
      const zone = await db.get<{
        id: string;
        code: string;
        name_kk: string;
        name_ru: string;
        duration_minutes: number;
        zone_price: number;
      }>(
        `SELECT id, code, name_kk, name_ru, duration_minutes, ${priceCol} as zone_price FROM body_zones WHERE id = ? AND is_active = 1`,
        zId
      );
      if (zone) {
        selectedZoneCodes.push(zone.code);
        subtotalKzt += zone.zone_price;
        totalDurationMinutes += zone.duration_minutes;
        items.push({
          id: zone.id,
          labelKk: zone.name_kk,
          labelRu: zone.name_ru,
          priceKzt: zone.zone_price,
          durationMinutes: zone.duration_minutes,
        });
      }
    }
  }

  let discountKzt = items.length >= 3 ? Math.round(subtotalKzt * 0.1) : 0;

  if (params.promoCode && params.promoCode.trim().length > 0) {
    const promo = await db.get<{
      discount_type: "percent" | "fixed";
      discount_value: number;
      min_order_kzt: number;
    }>("SELECT * FROM promotions WHERE code = ? AND is_active = 1", params.promoCode.trim().toUpperCase());
    if (promo && subtotalKzt >= promo.min_order_kzt) {
      const pDisc =
        promo.discount_type === "percent"
          ? Math.round(((subtotalKzt - discountKzt) * promo.discount_value) / 100)
          : promo.discount_value;
      discountKzt += Math.min(pDisc, subtotalKzt - discountKzt);
    }
  }

  const totalKzt = Math.max(0, subtotalKzt - discountKzt);

  // Suggest cheaper ready-made package if one covers selected zones or gives better value
  let suggestedPackage: CalculationResult["suggestedPackage"] = null;
  if (selectedZoneCodes.length >= 2) {
    const packages = await db.all<{
      id: string;
      name_kk: string;
      name_ru: string;
      zone_codes_json: string;
      method: string;
      package_price_kzt: number;
      duration_minutes: number;
    }>("SELECT * FROM packages WHERE method = ? AND is_active = 1", method);

    for (const pkg of packages) {
      const pkgZones = JSON.parse(pkg.zone_codes_json || "[]") as string[];
      const coversAllSelected = selectedZoneCodes.every((code) => pkgZones.includes(code));
      if (coversAllSelected && pkg.package_price_kzt < totalKzt) {
        const savings = totalKzt - pkg.package_price_kzt;
        if (!suggestedPackage || savings > suggestedPackage.savingsKzt) {
          suggestedPackage = {
            id: pkg.id,
            nameKk: pkg.name_kk,
            nameRu: pkg.name_ru,
            packagePriceKzt: pkg.package_price_kzt,
            savingsKzt: savings,
            durationMinutes: pkg.duration_minutes,
            zoneCodes: pkgZones,
            method: pkg.method,
          };
        }
      }
    }
  }

  return {
    items,
    subtotalKzt,
    discountKzt,
    totalKzt,
    totalDurationMinutes,
    suggestedPackage,
  };
}

export interface CreateBookingInput {
  branchId?: string;
  serviceId: string;
  zoneIds?: string[];
  packageId?: string;
  staffId: string;
  date: string;
  time: string;
  customerName: string;
  customerPhone: string;
  customerEmail?: string;
  locale?: "kk" | "ru";
  promoCode?: string;
  useBonusPoints?: number;
  comment?: string;
  consentAccepted: boolean;
  marketingConsent?: boolean;
  source?: string;
  utmSource?: string;
  utmMedium?: string;
  utmCampaign?: string;
  ip?: string;
}

export interface BookingResult {
  appointmentId: string;
  bookingCode: string;
  customerId: string;
  servicesLabel: string;
  date: string;
  startTime: string;
  endTime: string;
  startAt: string;
  endAt: string;
  subtotalKzt: number;
  discountKzt: number;
  bonusUsedKzt: number;
  totalKzt: number;
  studioAddress: string;
  status: string;
}

export async function createBookingTransactional(input: CreateBookingInput): Promise<BookingResult> {
  if (!input.consentAccepted) {
    throw new BookingError("Дербес деректерді өңдеуге келісім қажет / Требуется согласие на обработку данных", 400, "CONSENT_REQUIRED");
  }

  const normalizedPhone = normalizePhone(input.customerPhone);
  if (normalizedPhone.length < 11) {
    throw new BookingError("Телефон нөмірі қате / Некорректный номер телефона", 400, "INVALID_PHONE");
  }

  const cleanName = sanitizeText(input.customerName);
  if (cleanName.length < 2) {
    throw new BookingError("Аты-жөніңізді енгізіңіз / Укажите имя", 400, "INVALID_NAME");
  }

  return runInTransaction(async (db) => {
    const service = await db.get<{
      id: string;
      category_slug: string;
      category_name_kk: string;
      category_name_ru: string;
      name_kk: string;
      name_ru: string;
      price_kzt: number;
      promo_price_kzt: number | null;
      duration_minutes: number;
    }>(
      `SELECT s.*, c.slug as category_slug, c.name_kk as category_name_kk, c.name_ru as category_name_ru
       FROM services s
       JOIN service_categories c ON c.id = s.category_id
       WHERE s.id = ? AND s.is_active = 1`,
      input.serviceId
    );

    if (!service) {
      throw new BookingError("Қызмет табылмады / Услуга не найдена", 404, "SERVICE_NOT_FOUND");
    }

    const staff = await db.get<{ id: string; branch_id: string; full_name: string; is_active: number }>(
      "SELECT id, branch_id, full_name, is_active FROM staff WHERE id = ? AND is_active = 1",
      input.staffId
    );

    if (!staff) {
      throw new BookingError("Маман табылмады / Специалист не найден", 404, "STAFF_NOT_FOUND");
    }

    const branchId = input.branchId || staff.branch_id;
    const branch = await db.get<{ address_kk: string; address_ru: string }>(
      "SELECT address_kk, address_ru FROM branches WHERE id = ?",
      branchId
    );

    const zoneIds = Array.from(new Set(input.zoneIds || []));
    let subtotalKzt = 0;
    let totalDuration = 0;
    const items: Array<{
      serviceId: string | null;
      zoneId: string | null;
      labelKk: string;
      labelRu: string;
      priceKzt: number;
      durationMinutes: number;
    }> = [];

    if (input.packageId) {
      const pkg = await db.get<{
        id: string;
        name_kk: string;
        name_ru: string;
        package_price_kzt: number;
        duration_minutes: number;
      }>("SELECT * FROM packages WHERE id = ? AND is_active = 1", input.packageId);
      if (pkg) {
        subtotalKzt = pkg.package_price_kzt;
        totalDuration = pkg.duration_minutes;
        items.push({
          serviceId: service.id,
          zoneId: null,
          labelKk: pkg.name_kk,
          labelRu: pkg.name_ru,
          priceKzt: pkg.package_price_kzt,
          durationMinutes: pkg.duration_minutes,
        });
      }
    }

    if (items.length === 0 && zoneIds.length > 0) {
      const priceCol =
        service.category_slug === "laser"
          ? "laser_price_kzt"
          : service.category_slug === "wax"
            ? "wax_price_kzt"
            : service.category_slug === "skincare"
              ? "skincare_price_kzt"
              : "sugaring_price_kzt";

      for (const zId of zoneIds) {
        const zone = await db.get<{
          id: string;
          name_kk: string;
          name_ru: string;
          duration_minutes: number;
          zone_price: number;
        }>(
          `SELECT id, name_kk, name_ru, duration_minutes, ${priceCol} as zone_price FROM body_zones WHERE id = ? AND is_active = 1`,
          zId
        );
        if (zone) {
          subtotalKzt += zone.zone_price;
          totalDuration += zone.duration_minutes;
          items.push({
            serviceId: service.id,
            zoneId: zone.id,
            labelKk: `${service.category_name_kk} · ${zone.name_kk}`,
            labelRu: `${service.category_name_ru} · ${zone.name_ru}`,
            priceKzt: zone.zone_price,
            durationMinutes: zone.duration_minutes,
          });
        }
      }
    }

    if (items.length === 0) {
      const basePrice = service.promo_price_kzt !== null ? service.promo_price_kzt : service.price_kzt;
      subtotalKzt = basePrice;
      totalDuration = service.duration_minutes;
      items.push({
        serviceId: service.id,
        zoneId: null,
        labelKk: service.name_kk,
        labelRu: service.name_ru,
        priceKzt: basePrice,
        durationMinutes: service.duration_minutes,
      });
    }

    let discountKzt = !input.packageId && items.length >= 3 ? Math.round(subtotalKzt * 0.1) : 0;

    let appliedPromoCode: string | null = null;
    let appliedPromoId: string | null = null;
    if (input.promoCode && input.promoCode.trim().length > 0) {
      const code = input.promoCode.trim().toUpperCase();
      const promo = await db.get<{
        id: string;
        code: string;
        discount_type: "percent" | "fixed";
        discount_value: number;
        min_order_kzt: number;
        usage_limit: number | null;
        used_count: number;
        valid_until: string | null;
      }>("SELECT * FROM promotions WHERE code = ? AND is_active = 1", code);

      if (!promo) throw new BookingError("Промокод жарамсыз / Промокод недействителен", 400, "INVALID_PROMO");
      if (promo.valid_until && new Date(promo.valid_until).getTime() < Date.now()) {
        throw new BookingError("Промокод мерзімі өткен / Срок промокода истек", 400, "EXPIRED_PROMO");
      }
      if (promo.usage_limit !== null && promo.used_count >= promo.usage_limit) {
        throw new BookingError("Промокод лимиті таусылды / Лимит промокода исчерпан", 400, "PROMO_LIMIT_REACHED");
      }
      if (subtotalKzt < promo.min_order_kzt) {
        throw new BookingError(`Ең төменгі тапсырыс: ${promo.min_order_kzt} ₸`, 400, "PROMO_MIN_ORDER");
      }

      const promoDisc =
        promo.discount_type === "percent"
          ? Math.round(((subtotalKzt - discountKzt) * promo.discount_value) / 100)
          : promo.discount_value;
      discountKzt += Math.min(promoDisc, subtotalKzt - discountKzt);
      appliedPromoCode = promo.code;
      appliedPromoId = promo.id;
    }

    const startAt = almatyLocalToUtcIso(input.date, input.time);
    const startMs = new Date(startAt).getTime();
    if (startMs < Date.now() + 5 * 60 * 1000) {
      throw new BookingError("Өтіп кеткен уақытқа жазылу мүмкін емес / Нельзя записаться на прошедшее время", 400, "PAST_SLOT");
    }
    const endMs = startMs + totalDuration * 60 * 1000;
    const endAt = new Date(endMs).toISOString();

    const constraints = await getStaffDayConstraints(staff.id, input.date);
    if (!constraints.isWorking) {
      const errCode = constraints.dayStatus === "holiday" ? "HOLIDAY_CLOSED" : "STAFF_DAY_OFF";
      throw new BookingError("Бұл күні маман демалыста / Выходной или праздничный день", 409, errCode);
    }

    const startMin = timeToMinutes(input.time);
    const endMin = startMin + totalDuration;
    const occupiedEndMin = endMin + constraints.prepBufferMinutes;
    if (startMin < constraints.workStartMin || endMin > constraints.workEndMin) {
      throw new BookingError("Таңдалған уақыт жұмыс кестесінен тыс / Время вне рабочего графика", 409, "OUTSIDE_SCHEDULE");
    }
    if (constraints.breaks.some((b) => startMin < b.endMin && endMin > b.startMin)) {
      throw new BookingError("Таңдалған уақыт маман үзілісіне сәйкес келеді / Пересечение с перерывом", 409, "STAFF_BREAK");
    }
    if (constraints.manualBlocks.some((m) => startMin < m.endMin && occupiedEndMin > m.startMin)) {
      throw new BookingError("Бұл уақыт студиямен жабылған / Время заблокировано студией", 409, "SLOT_BLOCKED");
    }

    const occupiedEndIso = new Date(endMs + constraints.prepBufferMinutes * 60 * 1000).toISOString();
    const conflict = await db.get<{ id: string }>(
      `SELECT id FROM appointments
       WHERE staff_id = ?
         AND status IN ('pending', 'confirmed', 'rescheduled')
         AND start_at < ?
         AND end_at > ?
       LIMIT 1`,
      staff.id,
      occupiedEndIso,
      startAt
    );

    if (conflict) {
      throw new BookingError(
        "Кешіріңіз, бұл уақыт бос емес. Балама уақытты таңдаңыз / Выбранное время уже занято",
        409,
        "DOUBLE_BOOKING_CONFLICT"
      );
    }

    let customer = await db.get<{ id: string; user_id: string | null; loyalty_points: number }>(
      "SELECT id, user_id, loyalty_points FROM customers WHERE phone = ?",
      normalizedPhone
    );

    if (!customer) {
      const custId = newId();
      await db.run(
        `INSERT INTO customers (id, full_name, phone, email, preferred_locale, loyalty_points, total_spent_kzt, marketing_consent, is_demo)
         VALUES (?, ?, ?, ?, ?, 0, 0, ?, 0)`,
        custId,
        cleanName,
        normalizedPhone,
        input.customerEmail ? sanitizeText(input.customerEmail) : null,
        input.locale || "kk",
        input.marketingConsent ? 1 : 0
      );
      customer = { id: custId, user_id: null, loyalty_points: 0 };
    } else {
      await db.run(
        "UPDATE customers SET full_name = ?, updated_at = datetime('now') WHERE id = ?",
        cleanName,
        customer.id
      );
    }

    let bonusUsedKzt = 0;
    const requestedBonus = Math.max(0, Math.floor(input.useBonusPoints || 0));
    if (requestedBonus > 0 && customer.loyalty_points > 0) {
      const maxAllowable = Math.max(0, subtotalKzt - discountKzt);
      bonusUsedKzt = Math.min(requestedBonus, customer.loyalty_points, maxAllowable);
    }

    const totalKzt = Math.max(0, subtotalKzt - discountKzt - bonusUsedKzt);

    const appointmentId = newId();
    const bookingCode = `SAN-${Math.floor(100000 + Math.random() * 899999)}`;

    // Atomic single-statement guard prevents double-booking across concurrent D1 requests
    const insertRes = await db.run(
      `INSERT INTO appointments (
        id, booking_code, branch_id, customer_id, staff_id, primary_service_id,
        start_at, end_at, status, subtotal_kzt, discount_kzt, bonus_used_kzt, total_kzt,
        promo_code, source, utm_source, utm_medium, utm_campaign, client_comment, is_demo
      )
      SELECT ?, ?, ?, ?, ?, ?, ?, ?, 'pending', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0
      WHERE NOT EXISTS (
        SELECT 1 FROM appointments
        WHERE staff_id = ?
          AND status IN ('pending', 'confirmed', 'rescheduled')
          AND start_at < ?
          AND end_at > ?
      )`,
      appointmentId,
      bookingCode,
      branchId,
      customer.id,
      staff.id,
      service.id,
      startAt,
      endAt,
      subtotalKzt,
      discountKzt,
      bonusUsedKzt,
      totalKzt,
      appliedPromoCode,
      input.source || "web",
      input.utmSource || null,
      input.utmMedium || null,
      input.utmCampaign || null,
      input.comment ? sanitizeText(input.comment) : "",
      staff.id,
      occupiedEndIso,
      startAt
    );

    if (insertRes.changes === 0) {
      throw new BookingError(
        "Кешіріңіз, бұл уақыт бос емес. Балама уақытты таңдаңыз / Выбранное время уже занято",
        409,
        "DOUBLE_BOOKING_CONFLICT"
      );
    }

    if (appliedPromoId) {
      await db.run("UPDATE promotions SET used_count = used_count + 1 WHERE id = ?", appliedPromoId);
    }

    if (bonusUsedKzt > 0) {
      await db.run("UPDATE customers SET loyalty_points = loyalty_points - ? WHERE id = ?", bonusUsedKzt, customer.id);
      await db.run(
        `INSERT INTO loyalty_transactions (id, customer_id, appointment_id, delta_points, reason, is_demo)
         VALUES (?, ?, ?, ?, ?, 0)`,
        newId(),
        customer.id,
        appointmentId,
        -bonusUsedKzt,
        `Бонус қолданылды · ${bookingCode}`
      );
    }

    await db.run(
      `INSERT INTO consent_records (id, customer_id, phone, consent_type, granted, policy_version)
       VALUES (?, ?, ?, 'booking_terms', 1, '2026.1')`,
      newId(),
      customer.id,
      normalizedPhone
    );

    for (const item of items) {
      await db.run(
        `INSERT INTO appointment_items (id, appointment_id, service_id, body_zone_id, label_kk, label_ru, price_kzt, duration_minutes)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
        newId(),
        appointmentId,
        item.serviceId,
        item.zoneId,
        item.labelKk,
        item.labelRu,
        item.priceKzt,
        item.durationMinutes
      );
    }

    await writeAuditLog({
      actorId: customer.user_id,
      actorRole: "customer",
      action: "appointment.created",
      entityType: "appointment",
      entityId: appointmentId,
      diff: { bookingCode, startAt, totalKzt, staffId: staff.id, customerId: customer.id },
      ip: input.ip,
    });

    const endParts = utcIsoToAlmatyParts(endAt);
    const servicesLabel = items.map((i) => (input.locale === "ru" ? i.labelRu : i.labelKk)).join(", ");
    const studioAddress =
      (input.locale === "ru" ? branch?.address_ru : branch?.address_kk) ||
      "Түркістан қ., Тәуке хан даңғылы, 118 (2-қабат)";

    return {
      appointmentId,
      bookingCode,
      customerId: customer.id,
      servicesLabel,
      date: input.date,
      startTime: input.time,
      endTime: endParts.time,
      startAt,
      endAt,
      subtotalKzt,
      discountKzt,
      bonusUsedKzt,
      totalKzt,
      studioAddress,
      status: "pending",
    };
  });
}

export async function rescheduleAppointmentTransactional(params: {
  appointmentId: string;
  date: string;
  time: string;
  actorId: string;
  actorRole: string;
  customerId?: string;
}): Promise<{ startAt: string; endAt: string }> {
  return runInTransaction(async (db) => {
    const apt = await db.get<{
      id: string;
      customer_id: string;
      staff_id: string;
      start_at: string;
      end_at: string;
      status: string;
    }>("SELECT * FROM appointments WHERE id = ?", params.appointmentId);

    if (!apt) throw new BookingError("Жазылу табылмады / Запись не найдена", 404, "NOT_FOUND");
    if (params.customerId && apt.customer_id !== params.customerId) {
      throw new BookingError("Рұқсат жоқ / Нет доступа", 403, "FORBIDDEN");
    }
    if (["cancelled", "completed"].includes(apt.status)) {
      throw new BookingError("Бұл жазылуды ауыстыру мүмкін емес", 400, "INVALID_STATE");
    }

    const durationMin = Math.max(15, Math.round((new Date(apt.end_at).getTime() - new Date(apt.start_at).getTime()) / 60000));
    const startAt = almatyLocalToUtcIso(params.date, params.time);
    const endAt = new Date(new Date(startAt).getTime() + durationMin * 60000).toISOString();

    const constraints = await getStaffDayConstraints(apt.staff_id, params.date, apt.id);
    if (!constraints.isWorking) throw new BookingError("Бұл күні маман демалыста", 409, "STAFF_DAY_OFF");

    const startMin = timeToMinutes(params.time);
    const endMin = startMin + durationMin;
    if (startMin < constraints.workStartMin || endMin > constraints.workEndMin) {
      throw new BookingError("Уақыт кестеден тыс", 409, "OUTSIDE_SCHEDULE");
    }
    if (constraints.breaks.some((b) => startMin < b.endMin && endMin > b.startMin)) {
      throw new BookingError("Үзіліс уақыты", 409, "STAFF_BREAK");
    }

    const updRes = await db.run(
      `UPDATE appointments
       SET start_at = ?, end_at = ?, status = 'rescheduled', updated_at = datetime('now')
       WHERE id = ?
         AND NOT EXISTS (
           SELECT 1 FROM appointments
           WHERE staff_id = ? AND id != ? AND status IN ('pending', 'confirmed', 'rescheduled')
             AND start_at < ? AND end_at > ?
         )`,
      startAt,
      endAt,
      apt.id,
      apt.staff_id,
      apt.id,
      endAt,
      startAt
    );
    if (updRes.changes === 0) {
      throw new BookingError("Таңдалған уақыт бос емес", 409, "DOUBLE_BOOKING_CONFLICT");
    }

    await writeAuditLog({
      actorId: params.actorId,
      actorRole: params.actorRole,
      action: "appointment.rescheduled",
      entityType: "appointment",
      entityId: apt.id,
      diff: { oldStartAt: apt.start_at, newStartAt: startAt },
    });

    return { startAt, endAt };
  });
}

export async function updateAppointmentStatusTransactional(params: {
  appointmentId: string;
  status: "pending" | "confirmed" | "completed" | "cancelled" | "no_show" | "rescheduled";
  actorId: string;
  actorRole: string;
  customerId?: string;
}): Promise<void> {
  await runInTransaction(async (db) => {
    const apt = await db.get<{
      id: string;
      booking_code: string;
      customer_id: string;
      total_kzt: number;
      status: string;
    }>("SELECT * FROM appointments WHERE id = ?", params.appointmentId);

    if (!apt) throw new BookingError("Жазылу табылмады", 404, "NOT_FOUND");
    if (params.customerId && apt.customer_id !== params.customerId) {
      throw new BookingError("Рұқсат жоқ", 403, "FORBIDDEN");
    }

    await db.run(
      "UPDATE appointments SET status = ?, updated_at = datetime('now') WHERE id = ?",
      params.status,
      apt.id
    );

    if (params.status === "completed") {
      const existingBonus = await db.get<{ id: string }>(
        "SELECT id FROM loyalty_transactions WHERE appointment_id = ? AND delta_points > 0 LIMIT 1",
        apt.id
      );
      if (!existingBonus && apt.total_kzt > 0) {
        const points = Math.round(apt.total_kzt * 0.05);
        await db.run(
          "UPDATE customers SET loyalty_points = loyalty_points + ? WHERE id = ?",
          points,
          apt.customer_id
        );
        await db.run(
          `INSERT INTO loyalty_transactions (id, customer_id, appointment_id, delta_points, reason, is_demo)
           VALUES (?, ?, ?, ?, ?, 0)`,
          newId(),
          apt.customer_id,
          apt.id,
          points,
          `5% кэшбэк · ${apt.booking_code}`
        );
      }
    }

    await writeAuditLog({
      actorId: params.actorId,
      actorRole: params.actorRole,
      action: `appointment.status_${params.status}`,
      entityType: "appointment",
      entityId: apt.id,
      diff: { from: apt.status, to: params.status },
    });
  });
}
