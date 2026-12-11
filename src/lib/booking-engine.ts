import { getDb, newId, runInTransaction } from "./db";
import {
  almatyLocalToUtcIso,
  minutesToTime,
  timeToMinutes,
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

export interface SlotOption {
  time: string;
  startAt: string;
  endAt: string;
}

export interface StaffDayConstraints {
  isWorking: boolean;
  workStartMin: number;
  workEndMin: number;
  breaks: Array<{ startMin: number; endMin: number }>;
  busy: Array<{ startMs: number; endMs: number }>;
}

export function getStaffDayConstraints(staffId: string, dateStr: string, excludeAppointmentId?: string): StaffDayConstraints {
  const db = getDb();
  const sampleUtc = almatyLocalToUtcIso(dateStr, "12:00");
  const { dayOfWeek } = utcIsoToAlmatyParts(sampleUtc);

  // Specific date schedule overrides recurring day_of_week
  const specificSchedule = db
    .prepare("SELECT * FROM staff_schedules WHERE staff_id = ? AND specific_date = ? LIMIT 1")
    .get(staffId, dateStr) as
    | { is_working: number; is_day_off: number; start_time: string; end_time: string }
    | undefined;

  const weeklySchedule = db
    .prepare("SELECT * FROM staff_schedules WHERE staff_id = ? AND day_of_week = ? AND specific_date IS NULL LIMIT 1")
    .get(staffId, dayOfWeek) as
    | { is_working: number; is_day_off: number; start_time: string; end_time: string }
    | undefined;

  const sched = specificSchedule || weeklySchedule;
  if (!sched || sched.is_working === 0 || sched.is_day_off === 1) {
    return { isWorking: false, workStartMin: 0, workEndMin: 0, breaks: [], busy: [] };
  }

  const breakRows = db
    .prepare(
      `SELECT start_time, end_time FROM staff_breaks
       WHERE staff_id = ?
         AND (specific_date = ? OR (specific_date IS NULL AND (day_of_week = ? OR day_of_week IS NULL)))`
    )
    .all(staffId, dateStr, dayOfWeek) as Array<{ start_time: string; end_time: string }>;

  const dayStartIso = almatyLocalToUtcIso(dateStr, "00:00");
  const dayEndIso = almatyLocalToUtcIso(dateStr, "23:59");

  const aptRows = db
    .prepare(
      `SELECT id, start_at, end_at FROM appointments
       WHERE staff_id = ?
         AND status IN ('pending', 'confirmed', 'rescheduled')
         AND start_at < ?
         AND end_at > ?`
    )
    .all(staffId, dayEndIso, dayStartIso) as Array<{ id: string; start_at: string; end_at: string }>;

  return {
    isWorking: true,
    workStartMin: timeToMinutes(sched.start_time),
    workEndMin: timeToMinutes(sched.end_time),
    breaks: breakRows.map((b) => ({
      startMin: timeToMinutes(b.start_time),
      endMin: timeToMinutes(b.end_time),
    })),
    busy: aptRows
      .filter((a) => a.id !== excludeAppointmentId)
      .map((a) => ({
        startMs: new Date(a.start_at).getTime(),
        endMs: new Date(a.end_at).getTime(),
      })),
  };
}

export function getAvailableSlots(params: {
  staffId: string;
  date: string;
  durationMinutes: number;
  stepMinutes?: number;
  excludeAppointmentId?: string;
}): SlotOption[] {
  const { staffId, date, durationMinutes, stepMinutes = 30, excludeAppointmentId } = params;
  const db = getDb();

  const staff = db.prepare("SELECT id, is_active FROM staff WHERE id = ?").get(staffId) as
    | { id: string; is_active: number }
    | undefined;
  if (!staff || staff.is_active !== 1) return [];

  const constraints = getStaffDayConstraints(staffId, date, excludeAppointmentId);
  if (!constraints.isWorking) return [];

  const nowMs = Date.now();
  const slots: SlotOption[] = [];

  for (let startMin = constraints.workStartMin; startMin + durationMinutes <= constraints.workEndMin; startMin += stepMinutes) {
    const endMin = startMin + durationMinutes;

    // Check breaks overlap
    const hitsBreak = constraints.breaks.some((b) => startMin < b.endMin && endMin > b.startMin);
    if (hitsBreak) continue;

    const timeStr = minutesToTime(startMin);
    const startAt = almatyLocalToUtcIso(date, timeStr);
    const startMs = new Date(startAt).getTime();
    const endMs = startMs + durationMinutes * 60 * 1000;

    // Skip past slots for today (allow 15 min buffer)
    if (startMs < nowMs + 15 * 60 * 1000) continue;

    // Check existing appointments overlap
    const hitsAppointment = constraints.busy.some((b) => startMs < b.endMs && endMs > b.startMs);
    if (hitsAppointment) continue;

    slots.push({
      time: timeStr,
      startAt,
      endAt: new Date(endMs).toISOString(),
    });
  }

  return slots;
}

export interface CreateBookingInput {
  branchId?: string;
  serviceId: string;
  zoneIds?: string[];
  staffId: string;
  date: string; // YYYY-MM-DD in Asia/Almaty
  time: string; // HH:mm in Asia/Almaty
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
  startAt: string;
  endAt: string;
  subtotalKzt: number;
  discountKzt: number;
  bonusUsedKzt: number;
  totalKzt: number;
  status: string;
}

export function createBookingTransactional(input: CreateBookingInput): BookingResult {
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

  return runInTransaction((db) => {
    // 1. Validate service & category
    const service = db
      .prepare(
        `SELECT s.*, c.slug as category_slug
         FROM services s
         JOIN service_categories c ON c.id = s.category_id
         WHERE s.id = ? AND s.is_active = 1`
      )
      .get(input.serviceId) as
      | {
          id: string;
          category_slug: string;
          name_kk: string;
          name_ru: string;
          price_kzt: number;
          promo_price_kzt: number | null;
          duration_minutes: number;
        }
      | undefined;

    if (!service) {
      throw new BookingError("Қызмет табылмады / Услуга не найдена", 404, "SERVICE_NOT_FOUND");
    }

    // 2. Validate staff & branch
    const staff = db
      .prepare("SELECT id, branch_id, full_name, is_active FROM staff WHERE id = ? AND is_active = 1")
      .get(input.staffId) as { id: string; branch_id: string; full_name: string; is_active: number } | undefined;

    if (!staff) {
      throw new BookingError("Маман табылмады / Специалист не найден", 404, "STAFF_NOT_FOUND");
    }

    const branchId = input.branchId || staff.branch_id;

    // 3. Calculate price & duration from DB (service + optional zones)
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

    if (zoneIds.length > 0) {
      const priceCol =
        service.category_slug === "laser"
          ? "laser_price_kzt"
          : service.category_slug === "wax"
            ? "wax_price_kzt"
            : service.category_slug === "skincare"
              ? "skincare_price_kzt"
              : "sugaring_price_kzt";

      for (const zId of zoneIds) {
        const zone = db
          .prepare(`SELECT id, name_kk, name_ru, duration_minutes, ${priceCol} as zone_price FROM body_zones WHERE id = ? AND is_active = 1`)
          .get(zId) as { id: string; name_kk: string; name_ru: string; duration_minutes: number; zone_price: number } | undefined;
        if (zone) {
          subtotalKzt += zone.zone_price;
          totalDuration += zone.duration_minutes;
          items.push({
            serviceId: service.id,
            zoneId: zone.id,
            labelKk: `${service.name_kk} · ${zone.name_kk}`,
            labelRu: `${service.name_ru} · ${zone.name_ru}`,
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

    // Multi-zone automatic combo discount (10% for 3+ zones)
    let discountKzt = 0;
    if (items.length >= 3) {
      discountKzt += Math.round(subtotalKzt * 0.1);
    }

    // 4. Validate Promo Code if provided
    let appliedPromoCode: string | null = null;
    if (input.promoCode && input.promoCode.trim().length > 0) {
      const code = input.promoCode.trim().toUpperCase();
      const promo = db
        .prepare("SELECT * FROM promotions WHERE code = ? AND is_active = 1")
        .get(code) as
        | {
            id: string;
            code: string;
            discount_type: "percent" | "fixed";
            discount_value: number;
            min_order_kzt: number;
            usage_limit: number | null;
            used_count: number;
            valid_until: string | null;
          }
        | undefined;

      if (!promo) {
        throw new BookingError("Промокод жарамсыз / Промокод недействителен", 400, "INVALID_PROMO");
      }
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

      db.prepare("UPDATE promotions SET used_count = used_count + 1 WHERE id = ?").run(promo.id);
    }

    // 5. Verify slot availability INSIDE exclusive transaction (Double Booking Prevention!)
    const startAt = almatyLocalToUtcIso(input.date, input.time);
    const startMs = new Date(startAt).getTime();
    const endMs = startMs + totalDuration * 60 * 1000;
    const endAt = new Date(endMs).toISOString();

    const constraints = getStaffDayConstraints(staff.id, input.date);
    if (!constraints.isWorking) {
      throw new BookingError("Бұл күні маман демалыста / В этот день у специалиста выходной", 409, "STAFF_DAY_OFF");
    }

    const startMin = timeToMinutes(input.time);
    const endMin = startMin + totalDuration;
    if (startMin < constraints.workStartMin || endMin > constraints.workEndMin) {
      throw new BookingError("Таңдалған уақыт жұмыс кестесінен тыс / Время вне рабочего графика", 409, "OUTSIDE_SCHEDULE");
    }

    const hitsBreak = constraints.breaks.some((b) => startMin < b.endMin && endMin > b.startMin);
    if (hitsBreak) {
      throw new BookingError("Таңдалған уақыт маман үзілісіне сәйкес келеді / Пересечение с перерывом", 409, "STAFF_BREAK");
    }

    const conflict = db
      .prepare(
        `SELECT id FROM appointments
         WHERE staff_id = ?
           AND status IN ('pending', 'confirmed', 'rescheduled')
           AND start_at < ?
           AND end_at > ?
         LIMIT 1`
      )
      .get(staff.id, endAt, startAt) as { id: string } | undefined;

    if (conflict) {
      throw new BookingError(
        "Кешіріңіз, бұл уақыт бос емес. Басқа уақытты таңдаңыз / Выбранное время уже занято",
        409,
        "DOUBLE_BOOKING_CONFLICT"
      );
    }

    // 6. Upsert customer
    let customer = db
      .prepare("SELECT id, user_id, loyalty_points FROM customers WHERE phone = ?")
      .get(normalizedPhone) as { id: string; user_id: string | null; loyalty_points: number } | undefined;

    if (!customer) {
      const custId = newId();
      db.prepare(
        `INSERT INTO customers (id, full_name, phone, email, preferred_locale, loyalty_points, total_spent_kzt, marketing_consent, is_demo)
         VALUES (?, ?, ?, ?, ?, 0, 0, ?, 0)`
      ).run(
        custId,
        cleanName,
        normalizedPhone,
        input.customerEmail ? sanitizeText(input.customerEmail) : null,
        input.locale || "kk",
        input.marketingConsent ? 1 : 0
      );
      customer = { id: custId, user_id: null, loyalty_points: 0 };
    } else {
      db.prepare("UPDATE customers SET full_name = ?, updated_at = datetime('now') WHERE id = ?").run(cleanName, customer.id);
    }

    // 7. Optional loyalty bonus deduction
    let bonusUsedKzt = 0;
    const requestedBonus = Math.max(0, Math.floor(input.useBonusPoints || 0));
    if (requestedBonus > 0 && customer.loyalty_points > 0) {
      const maxAllowable = Math.max(0, subtotalKzt - discountKzt);
      bonusUsedKzt = Math.min(requestedBonus, customer.loyalty_points, maxAllowable);
      if (bonusUsedKzt > 0) {
        db.prepare("UPDATE customers SET loyalty_points = loyalty_points - ? WHERE id = ?").run(bonusUsedKzt, customer.id);
      }
    }

    const totalKzt = Math.max(0, subtotalKzt - discountKzt - bonusUsedKzt);

    // 8. Record consent
    db.prepare(
      `INSERT INTO consent_records (id, customer_id, phone, consent_type, granted, policy_version)
       VALUES (?, ?, ?, 'booking_terms', 1, '2026.1')`
    ).run(newId(), customer.id, normalizedPhone);

    // 9. Insert Appointment & Items
    const appointmentId = newId();
    const bookingCode = `SAN-${Math.floor(100000 + Math.random() * 899999)}`;

    db.prepare(
      `INSERT INTO appointments (
        id, booking_code, branch_id, customer_id, staff_id, primary_service_id,
        start_at, end_at, status, subtotal_kzt, discount_kzt, bonus_used_kzt, total_kzt,
        promo_code, source, utm_source, utm_medium, utm_campaign, client_comment, is_demo
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'pending', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0)`
    ).run(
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
      input.comment ? sanitizeText(input.comment) : ""
    );

    if (bonusUsedKzt > 0) {
      db.prepare(
        `INSERT INTO loyalty_transactions (id, customer_id, appointment_id, delta_points, reason, is_demo)
         VALUES (?, ?, ?, ?, ?, 0)`
      ).run(newId(), customer.id, appointmentId, -bonusUsedKzt, `Бонус қолданылды · ${bookingCode}`);
    }

    for (const item of items) {
      db.prepare(
        `INSERT INTO appointment_items (id, appointment_id, service_id, body_zone_id, label_kk, label_ru, price_kzt, duration_minutes)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
      ).run(newId(), appointmentId, item.serviceId, item.zoneId, item.labelKk, item.labelRu, item.priceKzt, item.durationMinutes);
    }

    // 10. Create/Update CRM Lead
    const existingLead = db
      .prepare("SELECT id FROM crm_leads WHERE phone = ? ORDER BY created_at DESC LIMIT 1")
      .get(normalizedPhone) as { id: string } | undefined;
    if (existingLead) {
      db.prepare(
        `UPDATE crm_leads SET stage = 'booking_confirmed', estimated_value_kzt = ?, updated_at = datetime('now') WHERE id = ?`
      ).run(totalKzt, existingLead.id);
    } else {
      db.prepare(
        `INSERT INTO crm_leads (id, customer_id, full_name, phone, stage, source, estimated_value_kzt, is_demo)
         VALUES (?, ?, ?, ?, 'booking_confirmed', ?, ?, 0)`
      ).run(newId(), customer.id, cleanName, normalizedPhone, input.source || "web", totalKzt);
    }

    // 11. Audit Log
    writeAuditLog({
      actorId: customer.user_id,
      actorRole: "customer",
      action: "appointment.created",
      entityType: "appointment",
      entityId: appointmentId,
      diff: { bookingCode, startAt, totalKzt, staffId: staff.id, customerId: customer.id },
      ip: input.ip,
    });

    return {
      appointmentId,
      bookingCode,
      customerId: customer.id,
      startAt,
      endAt,
      subtotalKzt,
      discountKzt,
      bonusUsedKzt,
      totalKzt,
      status: "pending",
    };
  });
}

export function rescheduleAppointmentTransactional(params: {
  appointmentId: string;
  date: string;
  time: string;
  actorId: string;
  actorRole: string;
  customerId?: string;
}): { startAt: string; endAt: string } {
  return runInTransaction((db) => {
    const apt = db
      .prepare("SELECT * FROM appointments WHERE id = ?")
      .get(params.appointmentId) as
      | {
          id: string;
          customer_id: string;
          staff_id: string;
          start_at: string;
          end_at: string;
          status: string;
        }
      | undefined;

    if (!apt) throw new BookingError("Жазылу табылмады / Запись не найдена", 404, "NOT_FOUND");
    if (params.customerId && apt.customer_id !== params.customerId) {
      throw new BookingError("Рұқсат жоқ / Нет доступа", 403, "FORBIDDEN");
    }
    if (["cancelled", "completed"].includes(apt.status)) {
      throw new BookingError("Бұл жазылуды ауыстыру мүмкін емес / Невозможно перенести", 400, "INVALID_STATE");
    }

    const durationMs = new Date(apt.end_at).getTime() - new Date(apt.start_at).getTime();
    const durationMin = Math.max(15, Math.round(durationMs / 60000));

    const startAt = almatyLocalToUtcIso(params.date, params.time);
    const endAt = new Date(new Date(startAt).getTime() + durationMin * 60000).toISOString();

    const constraints = getStaffDayConstraints(apt.staff_id, params.date, apt.id);
    if (!constraints.isWorking) {
      throw new BookingError("Бұл күні маман демалыста", 409, "STAFF_DAY_OFF");
    }
    const startMin = timeToMinutes(params.time);
    const endMin = startMin + durationMin;
    if (startMin < constraints.workStartMin || endMin > constraints.workEndMin) {
      throw new BookingError("Уақыт кестеден тыс", 409, "OUTSIDE_SCHEDULE");
    }
    if (constraints.breaks.some((b) => startMin < b.endMin && endMin > b.startMin)) {
      throw new BookingError("Үзіліс уақыты", 409, "STAFF_BREAK");
    }

    const conflict = db
      .prepare(
        `SELECT id FROM appointments
         WHERE staff_id = ? AND id != ? AND status IN ('pending', 'confirmed', 'rescheduled')
           AND start_at < ? AND end_at > ? LIMIT 1`
      )
      .get(apt.staff_id, apt.id, endAt, startAt) as { id: string } | undefined;

    if (conflict) {
      throw new BookingError("Таңдалған уақыт бос емес", 409, "DOUBLE_BOOKING_CONFLICT");
    }

    db.prepare(
      `UPDATE appointments SET start_at = ?, end_at = ?, status = 'rescheduled', updated_at = datetime('now') WHERE id = ?`
    ).run(startAt, endAt, apt.id);

    writeAuditLog({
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

export function updateAppointmentStatusTransactional(params: {
  appointmentId: string;
  status: "pending" | "confirmed" | "completed" | "cancelled" | "no_show" | "rescheduled";
  actorId: string;
  actorRole: string;
  customerId?: string;
}): void {
  runInTransaction((db) => {
    const apt = db
      .prepare("SELECT * FROM appointments WHERE id = ?")
      .get(params.appointmentId) as
      | {
          id: string;
          booking_code: string;
          customer_id: string;
          total_kzt: number;
          status: string;
        }
      | undefined;

    if (!apt) throw new BookingError("Жазылу табылмады", 404, "NOT_FOUND");
    if (params.customerId && apt.customer_id !== params.customerId) {
      throw new BookingError("Рұқсат жоқ", 403, "FORBIDDEN");
    }

    db.prepare("UPDATE appointments SET status = ?, updated_at = datetime('now') WHERE id = ?").run(params.status, apt.id);

    // Award 5% cashback points on completion (idempotent check)
    if (params.status === "completed") {
      const existingBonus = db
        .prepare("SELECT id FROM loyalty_transactions WHERE appointment_id = ? AND delta_points > 0 LIMIT 1")
        .get(apt.id);
      if (!existingBonus && apt.total_kzt > 0) {
        const points = Math.round(apt.total_kzt * 0.05);
        db.prepare("UPDATE customers SET loyalty_points = loyalty_points + ? WHERE id = ?").run(points, apt.customer_id);
        db.prepare(
          `INSERT INTO loyalty_transactions (id, customer_id, appointment_id, delta_points, reason, is_demo)
           VALUES (?, ?, ?, ?, ?, 0)`
        ).run(newId(), apt.customer_id, apt.id, points, `5% кэшбэк · ${apt.booking_code}`);
      }
    }

    writeAuditLog({
      actorId: params.actorId,
      actorRole: params.actorRole,
      action: `appointment.status_${params.status}`,
      entityType: "appointment",
      entityId: apt.id,
      diff: { from: apt.status, to: params.status },
    });
  });
}
