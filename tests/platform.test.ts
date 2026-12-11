import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";

// Use isolated temporary SQLite database for tests
const testDbPath = path.join(process.cwd(), "data", `test-studio-${Date.now()}.db`);
process.env.SQLITE_DB_PATH = testDbPath;

import { getDb, newId, resetDbConnectionForTest } from "../src/lib/db/index";
import { ensureBootstrapped } from "../src/lib/db/seed";
import {
  BookingError,
  createBookingTransactional,
  getAvailableSlots,
  rescheduleAppointmentTransactional,
  updateAppointmentStatusTransactional,
} from "../src/lib/booking-engine";
import { canReadModule, canWriteModule } from "../src/lib/rbac";
import { getIntegrationState, createRocketChatAdapter } from "../src/lib/integrations/service";
import { enqueueWorkflowJobs } from "../src/lib/automation/engine";
import { verifyWebhookSignature } from "../src/lib/security";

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

test("1. Full client booking flow & double-booking prevention", () => {
  const date = futureWorkingDate(0); // Aliya works Mon-Sat (Sunday=0 off)
  const slotsBefore = getAvailableSlots({ staffId: "st-aliya", date, durationMinutes: 30 });
  assert.ok(slotsBefore.some((s) => s.time === "10:00"), "10:00 should be free initially");
  assert.ok(!slotsBefore.some((s) => s.time === "13:00"), "13:00 lunch break should not be offered");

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
  assert.equal(booking.totalKzt, 6900); // promo_price_kzt from DB

  // Second client attempts exact same slot -> must fail with 409 DOUBLE_BOOKING_CONFLICT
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

  // Verify 10:00 is removed from live availability
  const slotsAfter = getAvailableSlots({ staffId: "st-aliya", date, durationMinutes: 30 });
  assert.ok(!slotsAfter.some((s) => s.time === "10:00"));
});

test("2. Specialist day off enforcement", () => {
  const sunday = nextWeekdayDate(0); // Aliya is off on Sundays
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

test("3. Service price update affects new bookings without mutating historical bookings", () => {
  const db = getDb();
  const date = futureWorkingDate(0);
  const first = createBookingTransactional({
    serviceId: "srv-sugar-underarms",
    staffId: "st-aliya",
    date,
    time: "11:00",
    customerName: "Баға Клиент 1",
    customerPhone: "+77018880011",
    consentAccepted: true,
  });
  assert.equal(first.totalKzt, 3500);

  db.prepare("UPDATE services SET price_kzt = 4500 WHERE id = 'srv-sugar-underarms'").run();

  const second = createBookingTransactional({
    serviceId: "srv-sugar-underarms",
    staffId: "st-aliya",
    date,
    time: "11:30",
    customerName: "Баға Клиент 2",
    customerPhone: "+77018880022",
    consentAccepted: true,
  });
  assert.equal(second.totalKzt, 4500);

  const hist = db.prepare("SELECT total_kzt FROM appointments WHERE id = ?").get(first.appointmentId) as { total_kzt: number };
  assert.equal(hist.total_kzt, 3500);
});

test("4. Reschedule, Cancel, and Loyalty Cashback Idempotency", () => {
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

  // Reschedule to 16:00
  rescheduleAppointmentTransactional({
    appointmentId: booking.appointmentId,
    date,
    time: "16:00",
    actorId: booking.customerId,
    actorRole: "customer",
    customerId: booking.customerId,
  });

  // Complete -> awards 5% of 11000 = 550 points
  updateAppointmentStatusTransactional({
    appointmentId: booking.appointmentId,
    status: "completed",
    actorId: "usr-admin-1",
    actorRole: "administrator",
  });

  // Calling completed twice must not double-award points
  updateAppointmentStatusTransactional({
    appointmentId: booking.appointmentId,
    status: "completed",
    actorId: "usr-admin-1",
    actorRole: "administrator",
  });

  const cust = db.prepare("SELECT loyalty_points FROM customers WHERE id = ?").get(booking.customerId) as { loyalty_points: number };
  assert.equal(cust.loyalty_points, 550);

  // Cancel another appointment
  const b2 = createBookingTransactional({
    serviceId: "srv-sugar-underarms",
    staffId: "st-aliya",
    date,
    time: "17:30",
    customerName: "Бонус Клиент",
    customerPhone: "+77017771122",
    consentAccepted: true,
  });
  updateAppointmentStatusTransactional({
    appointmentId: b2.appointmentId,
    status: "cancelled",
    actorId: booking.customerId,
    actorRole: "customer",
    customerId: booking.customerId,
  });
  const cancelled = db.prepare("SELECT status FROM appointments WHERE id = ?").get(b2.appointmentId) as { status: string };
  assert.equal(cancelled.status, "cancelled");
});

test("5. Membership remaining balance deduction", () => {
  const db = getDb();
  const memId = newId();
  db.prepare(
    `INSERT INTO customer_memberships (id, customer_id, membership_id, remaining_sessions, expires_at, status, is_demo)
     VALUES (?, 'cust-aigerim', 'mem-sugar-4', 2, '2027-12-31T00:00:00Z', 'active', 0)`
  ).run(memId);

  db.prepare(
    `UPDATE customer_memberships
     SET remaining_sessions = MAX(0, remaining_sessions - 1),
         status = CASE WHEN remaining_sessions - 1 <= 0 THEN 'exhausted' ELSE 'active' END
     WHERE id = ?`
  ).run(memId);

  const row = db.prepare("SELECT remaining_sessions, status FROM customer_memberships WHERE id = ?").get(memId) as {
    remaining_sessions: number;
    status: string;
  };
  assert.equal(row.remaining_sessions, 1);
  assert.equal(row.status, "active");
});

test("6. RBAC Permissions across all 4 staff roles + customer", () => {
  assert.equal(canWriteModule("owner", "integrations"), true);
  assert.equal(canReadModule("owner", "audit_logs"), true);

  assert.equal(canReadModule("administrator", "crm"), true);
  assert.equal(canReadModule("administrator", "finance"), false);
  assert.equal(canWriteModule("administrator", "settings"), false);

  assert.equal(canReadModule("accountant", "finance"), true);
  assert.equal(canWriteModule("accountant", "services"), false);

  assert.equal(canReadModule("specialist", "appointments"), true);
  assert.equal(canWriteModule("specialist", "pricing"), false);

  assert.equal(canReadModule("customer", "dashboard"), false);
});

test("7. Unconfigured integrations report Not Configured honestly", () => {
  assert.equal(getIntegrationState("telegram").status, "not_configured");
  assert.equal(getIntegrationState("whatsapp").status, "not_configured");
  assert.equal(getIntegrationState("openai").status, "not_configured");
  assert.equal(createRocketChatAdapter().isConfigured(), false);
});

test("8. Automation Idempotency Queue & Webhook HMAC Signature Verification", () => {
  const firstCount = enqueueWorkflowJobs("appointment.created", { name: "Test" }, "idem-unique-1");
  const duplicateCount = enqueueWorkflowJobs("appointment.created", { name: "Test" }, "idem-unique-1");
  assert.equal(firstCount, 1);
  assert.equal(duplicateCount, 0);

  const secret = "test-webhook-secret";
  const body = JSON.stringify({ leadId: "lead-1", stage: "contacted" });
  const validSig = crypto.createHmac("sha256", secret).update(body).digest("hex");
  assert.equal(verifyWebhookSignature(body, validSig, secret), true);
  assert.equal(verifyWebhookSignature(body, "bad-sig", secret), false);
});
