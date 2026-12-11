import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { ensureBootstrapped } from "@/lib/db/seed";
import { getDb, newId } from "@/lib/db";
import { getClientSessionFromRequest } from "@/lib/rbac";
import {
  BookingError,
  rescheduleAppointmentTransactional,
  updateAppointmentStatusTransactional,
} from "@/lib/booking-engine";
import { sanitizeText } from "@/lib/security";
import { writeAuditLog } from "@/lib/audit";

export async function GET(req: NextRequest) {
  ensureBootstrapped();
  const session = getClientSessionFromRequest(req);
  if (!session || !session.customerId) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const db = getDb();
  const customer = db.prepare("SELECT * FROM customers WHERE id = ?").get(session.customerId);
  if (!customer) return NextResponse.json({ error: "Customer not found" }, { status: 404 });

  const appointments = db
    .prepare(
      `SELECT a.*, s.name_kk as service_name_kk, s.name_ru as service_name_ru, st.full_name as staff_name
       FROM appointments a
       JOIN services s ON s.id = a.primary_service_id
       JOIN staff st ON st.id = a.staff_id
       WHERE a.customer_id = ?
       ORDER BY a.start_at DESC`
    )
    .all(session.customerId);

  const memberships = db
    .prepare(
      `SELECT cm.*, m.name_kk, m.name_ru, m.total_sessions, m.discount_percent
       FROM customer_memberships cm
       JOIN memberships m ON m.id = cm.membership_id
       WHERE cm.customer_id = ?
       ORDER BY cm.created_at DESC`
    )
    .all(session.customerId);

  const loyaltyTransactions = db
    .prepare("SELECT * FROM loyalty_transactions WHERE customer_id = ? ORDER BY created_at DESC LIMIT 30")
    .all(session.customerId);

  const activePromotions = db
    .prepare("SELECT code, title_kk, title_ru, discount_type, discount_value, min_order_kzt FROM promotions WHERE is_active = 1")
    .all();

  return NextResponse.json({
    customer,
    appointments,
    memberships,
    loyaltyTransactions,
    activePromotions,
  });
}

const profileUpdateSchema = z.object({
  fullName: z.string().min(2).max(100),
  email: z.string().email().optional().or(z.literal("")),
  preferredLocale: z.enum(["kk", "ru"]),
  notifyWhatsapp: z.boolean(),
  notifyTelegram: z.boolean(),
  marketingConsent: z.boolean(),
});

export async function PATCH(req: NextRequest) {
  ensureBootstrapped();
  const session = getClientSessionFromRequest(req);
  if (!session || !session.customerId) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const body = await req.json();
  const parsed = profileUpdateSchema.safeParse(body);
  if (!parsed.success) return NextResponse.json({ error: "Validation error" }, { status: 400 });

  const db = getDb();
  db.prepare(
    `UPDATE customers
     SET full_name = ?, email = ?, preferred_locale = ?, notify_whatsapp = ?, notify_telegram = ?, marketing_consent = ?, updated_at = datetime('now')
     WHERE id = ?`
  ).run(
    sanitizeText(parsed.data.fullName),
    parsed.data.email ? sanitizeText(parsed.data.email) : null,
    parsed.data.preferredLocale,
    parsed.data.notifyWhatsapp ? 1 : 0,
    parsed.data.notifyTelegram ? 1 : 0,
    parsed.data.marketingConsent ? 1 : 0,
    session.customerId
  );

  writeAuditLog({
    actorId: session.customerId,
    actorRole: "customer",
    action: "customer.profile_updated",
    entityType: "customer",
    entityId: session.customerId,
  });

  return NextResponse.json({ ok: true });
}

export async function POST(req: NextRequest) {
  ensureBootstrapped();
  const session = getClientSessionFromRequest(req);
  if (!session || !session.customerId) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const body = await req.json();
  try {
    if (body?.action === "cancel") {
      updateAppointmentStatusTransactional({
        appointmentId: String(body.appointmentId),
        status: "cancelled",
        actorId: session.customerId,
        actorRole: "customer",
        customerId: session.customerId,
      });
      return NextResponse.json({ ok: true });
    }

    if (body?.action === "reschedule") {
      const res = rescheduleAppointmentTransactional({
        appointmentId: String(body.appointmentId),
        date: String(body.date),
        time: String(body.time),
        actorId: session.customerId,
        actorRole: "customer",
        customerId: session.customerId,
      });
      return NextResponse.json({ ok: true, ...res });
    }

    if (body?.action === "submit_review") {
      const rating = Math.max(1, Math.min(5, Number(body.rating || 5)));
      const comment = sanitizeText(String(body.comment || ""));
      if (comment.length < 5) {
        return NextResponse.json({ error: "Пікір тым қысқа / Отзыв слишком короткий" }, { status: 400 });
      }
      const db = getDb();
      const cust = db.prepare("SELECT full_name FROM customers WHERE id = ?").get(session.customerId) as { full_name: string };
      db.prepare(
        `INSERT INTO reviews (id, customer_id, appointment_id, service_id, author_name, rating, comment, status, is_demo)
         VALUES (?, ?, ?, ?, ?, ?, ?, 'pending', 0)`
      ).run(
        newId(),
        session.customerId,
        body.appointmentId || null,
        body.serviceId || null,
        cust?.full_name || "Клиент",
        rating,
        comment
      );
      return NextResponse.json({ ok: true, moderation: "pending" }, { status: 201 });
    }

    return NextResponse.json({ error: "Unknown action" }, { status: 400 });
  } catch (err) {
    if (err instanceof BookingError) {
      return NextResponse.json({ error: err.message, code: err.code }, { status: err.status });
    }
    return NextResponse.json({ error: "Server error" }, { status: 500 });
  }
}
