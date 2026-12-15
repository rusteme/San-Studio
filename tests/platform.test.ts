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
  const slotsBefore = getAvailableSlots({ staffId: "st-owner", date, durationMinutes: 30 });
  assert.ok(slotsBefore.some((s) => s.time === "10:00"), "10:00 should be free initially");
  assert.ok(!slotsBefore.some((s) => s.time === "13:00"), "13:00 lunch break should be excluded");

  const booking = createBookingTransactional({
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

  assert.throws(
    () =>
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

  const slotsAfter = getAvailableSlots({ staffId: "st-owner", date, durationMinutes: 30 });
  assert.ok(!slotsAfter.some((s) => s.time === "10:00"));
  assert.ok(!slotsAfter.some((s) => s.time === "10:30"), "10:30 should be blocked by 10m prep buffer");
});

test("2. Smart Calendar: 15-min interval, manual blocked slots, holidays & alternatives", () => {
  const db = getDb();
  const date = futureWorkingDate(0);

  db.prepare(`INSERT OR REPLACE INTO site_content (key, value_kk, value_ru) VALUES ('slot_interval_minutes', '15', '15')`).run();
  const cal15 = getSmartDayCalendar({ staffId: "st-owner", date, durationMinutes: 30 });
  assert.equal(cal15.intervalMinutes, 15);
  assert.ok(cal15.allSlots.some((s) => s.time === "09:15"));

  db.prepare(
    `INSERT INTO blocked_slots (id, staff_id, block_date, start_time, end_time, block_type, reason)
     VALUES (?, 'st-owner', ?, '11:00', '12:00', 'manual_block', 'Cleaning')`
  ).run(newId(), date);

  const calBlocked = getSmartDayCalendar({ staffId: "st-owner", date, durationMinutes: 30 });
  const slot1100 = calBlocked.allSlots.find((s) => s.time === "11:00");
  assert.equal(slot1100?.status, "busy");

  const alts = getBusySlotAlternatives({ staffId: "st-owner", date, durationMinutes: 30, preferredTime: "11:00" });
  assert.ok(alts.sameDayNearest.length > 0);
  assert.ok(alts.nextAvailableDays.length > 0);

  const holidayDate = nextWeekdayDate(3);
  db.prepare(`INSERT INTO holidays (id, holiday_date, title_kk, title_ru, is_active) VALUES (?, ?, 'Наурыз', 'Наурыз', 1)`).run(
    newId(),
    holidayDate
  );
  const calHoliday = getSmartDayCalendar({ staffId: "st-owner", date: holidayDate, durationMinutes: 30 });
  assert.equal(calHoliday.dayStatus, "holiday");
  assert.equal(calHoliday.freeSlots.length, 0);

  db.prepare(`INSERT OR REPLACE INTO site_content (key, value_kk, value_ru) VALUES ('slot_interval_minutes', '30', '30')`).run();
});

test("3. Server Price Calculator & Cheaper Package Recommendation", () => {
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
  const db = getDb();
  const sunday = nextWeekdayDate(0);
  db.prepare("UPDATE staff_schedules SET is_working = 0, is_day_off = 1 WHERE staff_id = 'st-owner' AND day_of_week = 0").run();

  const slots = getAvailableSlots({ staffId: "st-owner", date: sunday, durationMinutes: 30 });
  assert.equal(slots.length, 0);

  assert.throws(
    () =>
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

  db.prepare("UPDATE staff_schedules SET is_working = 1, is_day_off = 0 WHERE staff_id = 'st-owner' AND day_of_week = 0").run();
});

test("5. Reschedule, Cancel & RBAC + Honest Unconfigured Integrations", () => {
  const db = getDb();
  const date = futureWorkingDate(0);
  const booking = createBookingTransactional({
    serviceId: "srv-sugar-legs",
    staffId: "st-owner",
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

import { GET, POST } from "../src/app/api/admin/calendar-board/route";
import { NextRequest } from "next/server";
import { signSessionToken } from "../src/lib/security";

test("Calendar week, authorization, concurrent holds and scoped release", async () => {
  const owner=getDb().prepare("SELECT id FROM users WHERE role='owner' AND is_active=1").get() as {id:string};
  const token=signSessionToken({userId:owner.id,role:"owner",name:"Test"});
  const date=futureWorkingDate(0);
  const url="https://example.org/api/admin/calendar-board";
  const headers={origin:"https://example.org",cookie:"san_admin_session="+token,"content-type":"application/json"};
  const params={staffId:"st-owner",date,month:date.slice(0,7),view:"week"};
  const read=()=>GET(new NextRequest(url+"?"+new URLSearchParams(params),{headers}));
  assert.equal((await GET(new NextRequest(url))).status,403);
  const board=await (await read()).json();
  assert.equal(board.days.length,7);
  assert.equal(new Date(board.days[0].date).getUTCDay(),1);
  const startTime=board.calendar.freeSlots[0].time;
  const post=(extra:Record<string,string>={})=>POST(new NextRequest(url,{method:"POST",headers,body:JSON.stringify({...params,startTime,duration:30,action:"reserve",...extra})}));
  assert.deepEqual((await Promise.all([post(),post()])).map(r=>r.status).sort(),[201,409]);
  const {blocks}=await (await read()).json();
  const cancel={action:"cancel",id:blocks.find((b:{start_time:string})=>b.start_time===startTime).id};
  assert.equal((await post({...cancel,date:"2035-03-01"})).status,404);
  assert.equal((await post(cancel)).status,200);
  assert.equal((await post(cancel)).status,404);
});
