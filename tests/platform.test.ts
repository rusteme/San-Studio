import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";

const testDbPath = path.join(process.cwd(), "data", `test-studio-${Date.now()}.db`);
process.env.SQLITE_DB_PATH = testDbPath;

import { getDb, newId, resetDbConnectionForTest } from "../src/lib/db/index";
import { ensureBootstrapped } from "../src/lib/db/seed";
import {
  BookingError,
  calculateServicesAndSuggestPackage,
  createBookingTransactional,
  getAvailableSlots,
  getBusySlotAlternatives,
  getSmartDayCalendar,
  rescheduleAppointmentTransactional,
  updateAppointmentStatusTransactional,
} from "../src/lib/booking-engine";
import { canReadModule, canWriteModule } from "../src/lib/rbac";
import { getIntegrationState } from "../src/lib/integrations/service";

function futureWorkingDate(targetDowExclude: number): string {
  const now = new Date();
  for (let i = 2; i < 15; i++) {
    const d = new Date(now.getTime() + i * 86400_000);
    if (d.getUTCDay() !== targetDowExclude) {
      return d.toISOString().slice(0, 10);
    }
  }
  return "2027-01-15";
}

function nextWeekdayDate(targetDow: number): string {
  const now = new Date();
  for (let i = 1; i < 14; i++) {
    const d = new Date(now.getTime() + i * 86400_000);
    if (d.getUTCDay() === targetDow) {
      return d.toISOString().slice(0, 10);
    }
  }
  return "2027-01-10";
}

test.before(() => {
  ensureBootstrapped();
});

test.after(() => {
  resetDbConnectionForTest();
  for (const suffix of ["", "-wal", "-shm"]) {
    const p = `${testDbPath}${suffix}`;
    if (fs.existsSync(p)) fs.unlinkSync(p);
  }
});

test("1. Full guest booking flow (no account) & double-booking prevention", () => {
  const date = futureWorkingDate(0);
  const slotsBefore = getAvailableSlots({ staffId: "st-aliya", date, durationMinutes: 30 });
  assert.ok(slotsBefore.some((s) => s.time === "10:00"), "10:00 should be free initially");
  assert.ok(!slotsBefore.some((s) => s.time === "13:00"), "13:00 lunch break should be excluded");

  const booking = createBookingTransactional({
    serviceId: "srv-sugar-bikini",
    staffId: "st-aliya",
    date,
    time: "10:00",
    customerName: "Аружан Тест",
    customerPhone: "+77019991122",
    locale: "kk",
    consentAccepted: true,
  });

  assert.ok(booking.bookingCode.startsWith("SAN-"));
  assert.equal(booking.totalKzt, 6900);
  assert.equal(booking.startTime, "10:00");
  assert.equal(booking.endTime, "10:30");

  // Second client attempts exact same slot (or inside 10 min prep buffer 10:30) -> must fail 409
  assert.throws(
    () =>
      createBookingTransactional({
        serviceId: "srv-sugar-bikini",
        staffId: "st-aliya",
        date,
        time: "10:00",
        customerName: "Екінші Клиент",
        customerPhone: "+77019993344",
        locale: "ru",
        consentAccepted: true,
      }),
    (err: unknown) => err instanceof BookingError && err.status === 409 && err.code === "DOUBLE_BOOKING_CONFLICT"
  );

  // 10:30 is blocked by 10-minute prep buffer after 10:00–10:30 appointment
  const slotsAfter = getAvailableSlots({ staffId: "st-aliya", date, durationMinutes: 30 });
  assert.ok(!slotsAfter.some((s) => s.time === "10:00"));
  assert.ok(!slotsAfter.some((s) => s.time === "10:30"), "10:30 should be blocked by 10m prep buffer");
});

test("2. Smart Calendar: 15-min interval, manual blocked slots, holidays & alternatives", () => {
  const db = getDb();
  const date = futureWorkingDate(0);

  // Switch interval to 15 min
  db.prepare(`INSERT OR REPLACE INTO site_content (key, value_kk, value_ru) VALUES ('slot_interval_minutes', '15', '15')`).run();
  const cal15 = getSmartDayCalendar({ staffId: "st-aliya", date, durationMinutes: 30 });
  assert.equal(cal15.intervalMinutes, 15);
  assert.ok(cal15.allSlots.some((s) => s.time === "09:15"));

  // Manual owner block 11:00 - 12:00
  db.prepare(
    `INSERT INTO blocked_slots (id, staff_id, block_date, start_time, end_time, block_type, reason)
     VALUES (?, 'st-aliya', ?, '11:00', '12:00', 'manual_block', 'Cleaning')`
  ).run(newId(), date);

  const calBlocked = getSmartDayCalendar({ staffId: "st-aliya", date, durationMinutes: 30 });
  const slot1100 = calBlocked.allSlots.find((s) => s.time === "11:00");
  assert.equal(slot1100?.status, "busy");

  // Busy-slot alternatives should return nearest free times & other specialists
  const alts = getBusySlotAlternatives({ staffId: "st-aliya", date, durationMinutes: 30, preferredTime: "11:00" });
  assert.ok(alts.sameDayNearest.length > 0);
  assert.ok(alts.nextAvailableDays.length > 0);

  // Holiday blocks whole day (use Wednesday so Sunday remains day_off test)
  const holidayDate = nextWeekdayDate(3);
  db.prepare(`INSERT INTO holidays (id, holiday_date, title_kk, title_ru, is_active) VALUES (?, ?, 'Наурыз', 'Наурыз', 1)`).run(
    newId(),
    holidayDate
  );
  const calHoliday = getSmartDayCalendar({ staffId: "st-aliya", date: holidayDate, durationMinutes: 30 });
  assert.equal(calHoliday.dayStatus, "holiday");
  assert.equal(calHoliday.freeSlots.length, 0);

  // Restore default 30 min interval
  db.prepare(`INSERT OR REPLACE INTO site_content (key, value_kk, value_ru) VALUES ('slot_interval_minutes', '30', '30')`).run();
});

test("3. Server Price Calculator & Cheaper Package Recommendation", () => {
  // Select Deep Bikini + Underarms + Lower Legs in Sugaring -> 8500 + 3500 + 6000 = 18000 (-10% = 16200)
  // Ready package pkg-sugar-s3 covers those 3 zones for 14700 -> savings 1500 KZT!
  const calc = calculateServicesAndSuggestPackage({
    zoneIds: ["zn-bikini-deep", "zn-underarms", "zn-lower-legs"],
    method: "sugaring",
  });
  assert.equal(calc.subtotalKzt, 18000);
  assert.equal(calc.discountKzt, 1800);
  assert.equal(calc.totalKzt, 16200);
  assert.ok(calc.suggestedPackage !== null);
  assert.equal(calc.suggestedPackage?.packagePriceKzt, 14700);
  assert.equal(calc.suggestedPackage?.savingsKzt, 1500);
});

test("4. Specialist day off enforcement", () => {
  const sunday = nextWeekdayDate(0);
  const slots = getAvailableSlots({ staffId: "st-aliya", date: sunday, durationMinutes: 30 });
  assert.equal(slots.length, 0);

  assert.throws(
    () =>
      createBookingTransactional({
        serviceId: "srv-sugar-bikini",
        staffId: "st-aliya",
        date: sunday,
        time: "11:00",
        customerName: "Демалыс Клиент",
        customerPhone: "+77019995566",
        consentAccepted: true,
      }),
    (err: unknown) => err instanceof BookingError && err.code === "STAFF_DAY_OFF"
  );
});

test("5. Reschedule, Cancel & RBAC + Honest Unconfigured Integrations", () => {
  const db = getDb();
  const date = futureWorkingDate(0);
  const booking = createBookingTransactional({
    serviceId: "srv-sugar-legs",
    staffId: "st-aliya",
    date,
    time: "15:00",
    customerName: "Бонус Клиент",
    customerPhone: "+77017771122",
    consentAccepted: true,
  });

  rescheduleAppointmentTransactional({
    appointmentId: booking.appointmentId,
    date,
    time: "16:30",
    actorId: "usr-owner-1",
    actorRole: "owner",
  });

  updateAppointmentStatusTransactional({
    appointmentId: booking.appointmentId,
    status: "cancelled",
    actorId: "usr-owner-1",
    actorRole: "owner",
  });

  const row = db.prepare("SELECT status FROM appointments WHERE id = ?").get(booking.appointmentId) as { status: string };
  assert.equal(row.status, "cancelled");

  assert.equal(canWriteModule("owner", "integrations"), true);
  assert.equal(canReadModule("customer", "dashboard"), false);
  assert.equal(getIntegrationState("google_calendar").status, "not_configured");
  assert.equal(getIntegrationState("google_sheets").status, "not_configured");
  assert.equal(getIntegrationState("telegram").status, "not_configured");
});
