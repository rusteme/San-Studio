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

test.before(async () => {
  await ensureBootstrapped();
});

test.after(() => {
  resetDbConnectionForTest();
  for (const suffix of ["", "-wal", "-shm"]) {
    const p = `${testDbPath}${suffix}`;
    if (fs.existsSync(p)) fs.unlinkSync(p);
  }
});

test("1. Full guest booking flow (no account) & double-booking prevention", async () => {
  const date = futureWorkingDate(0);
  const slotsBefore = await getAvailableSlots({ staffId: "st-owner", date, durationMinutes: 30 });
  assert.ok(slotsBefore.some((s) => s.time === "10:00"), "10:00 should be free initially");
  assert.ok(!slotsBefore.some((s) => s.time === "13:00"), "13:00 lunch break should be excluded");

  const booking = await createBookingTransactional({
    serviceId: "srv-sugar-bikini",
    staffId: "st-owner",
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
  assert.ok(booking.studioAddress.includes("Түркістан"));

  await assert.rejects(
    async () =>
      createBookingTransactional({
        serviceId: "srv-sugar-bikini",
        staffId: "st-owner",
        date,
        time: "10:00",
        customerName: "Екінші Клиент",
        customerPhone: "+77019993344",
        locale: "ru",
        consentAccepted: true,
      }),
    (err: unknown) => err instanceof BookingError && err.status === 409 && err.code === "DOUBLE_BOOKING_CONFLICT"
  );

  const slotsAfter = await getAvailableSlots({ staffId: "st-owner", date, durationMinutes: 30 });
  assert.ok(!slotsAfter.some((s) => s.time === "10:00"));
  assert.ok(!slotsAfter.some((s) => s.time === "10:30"), "10:30 should be blocked by 10m prep buffer");
});

test("2. Smart Calendar: 15-min interval, manual blocked slots, holidays & alternatives", async () => {
  const db = await getDb();
  const date = futureWorkingDate(0);

  await db.run(`INSERT OR REPLACE INTO site_content (key, value_kk, value_ru) VALUES ('slot_interval_minutes', '15', '15')`);
  const cal15 = await getSmartDayCalendar({ staffId: "st-owner", date, durationMinutes: 30 });
  assert.equal(cal15.intervalMinutes, 15);
  assert.ok(cal15.allSlots.some((s) => s.time === "09:15"));

  await db.run(
    `INSERT INTO blocked_slots (id, staff_id, block_date, start_time, end_time, block_type, reason)
     VALUES (?, 'st-owner', ?, '11:00', '12:00', 'manual_block', 'Cleaning')`,
    newId(),
    date
  );

  const calBlocked = await getSmartDayCalendar({ staffId: "st-owner", date, durationMinutes: 30 });
  const slot1100 = calBlocked.allSlots.find((s) => s.time === "11:00");
  assert.equal(slot1100?.status, "busy");

  const alts = await getBusySlotAlternatives({ staffId: "st-owner", date, durationMinutes: 30, preferredTime: "11:00" });
  assert.ok(alts.sameDayNearest.length > 0);
  assert.ok(alts.nextAvailableDays.length > 0);

  const holidayDate = nextWeekdayDate(3);
  await db.run(
    `INSERT INTO holidays (id, holiday_date, title_kk, title_ru, is_active) VALUES (?, ?, 'Наурыз', 'Наурыз', 1)`,
    newId(),
    holidayDate
  );
  const calHoliday = await getSmartDayCalendar({ staffId: "st-owner", date: holidayDate, durationMinutes: 30 });
  assert.equal(calHoliday.dayStatus, "holiday");
  assert.equal(calHoliday.freeSlots.length, 0);

  await db.run(`INSERT OR REPLACE INTO site_content (key, value_kk, value_ru) VALUES ('slot_interval_minutes', '30', '30')`);
});

test("3. Server Price Calculator & Cheaper Package Recommendation", async () => {
  const calc = await calculateServicesAndSuggestPackage({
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

test("4. Specialist day off enforcement", async () => {
  const db = await getDb();
  const sunday = nextWeekdayDate(0);
  await db.run("UPDATE staff_schedules SET is_working = 0, is_day_off = 1 WHERE staff_id = 'st-owner' AND day_of_week = 0");

  const slots = await getAvailableSlots({ staffId: "st-owner", date: sunday, durationMinutes: 30 });
  assert.equal(slots.length, 0);

  await assert.rejects(
    async () =>
      createBookingTransactional({
        serviceId: "srv-sugar-bikini",
        staffId: "st-owner",
        date: sunday,
        time: "11:00",
        customerName: "Демалыс Клиент",
        customerPhone: "+77019995566",
        consentAccepted: true,
      }),
    (err: unknown) => err instanceof BookingError && err.code === "STAFF_DAY_OFF"
  );

  await db.run("UPDATE staff_schedules SET is_working = 1, is_day_off = 0 WHERE staff_id = 'st-owner' AND day_of_week = 0");
});

test("5. Reschedule, Cancel & RBAC + Honest Unconfigured Integrations", async () => {
  const db = await getDb();
  const date = futureWorkingDate(0);
  const booking = await createBookingTransactional({
    serviceId: "srv-sugar-legs",
    staffId: "st-owner",
    date,
    time: "15:00",
    customerName: "Бонус Клиент",
    customerPhone: "+77017771122",
    consentAccepted: true,
  });

  await rescheduleAppointmentTransactional({
    appointmentId: booking.appointmentId,
    date,
    time: "16:30",
    actorId: "usr-owner-1",
    actorRole: "owner",
  });

  await updateAppointmentStatusTransactional({
    appointmentId: booking.appointmentId,
    status: "cancelled",
    actorId: "usr-owner-1",
    actorRole: "owner",
  });

  const row = (await db.get<{ status: string }>("SELECT status FROM appointments WHERE id = ?", booking.appointmentId))!;
  assert.equal(row.status, "cancelled");

  assert.equal(canWriteModule("owner", "integrations"), true);
  assert.equal(canReadModule("customer", "dashboard"), false);
  assert.equal((await getIntegrationState("google_calendar")).status, "not_configured");
  assert.equal((await getIntegrationState("google_sheets")).status, "not_configured");
  assert.equal((await getIntegrationState("telegram")).status, "not_configured");
});
