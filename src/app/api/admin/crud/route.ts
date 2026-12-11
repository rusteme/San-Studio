import { NextRequest, NextResponse } from "next/server";
import { ensureBootstrapped, getDemoStats, purgeDemoData, seedDemoDataset } from "@/lib/db/seed";
import { getDb, newId, runInTransaction } from "@/lib/db";
import { AdminModule, canReadModule, canWriteModule, getAdminSessionFromRequest } from "@/lib/rbac";
import { writeAuditLog } from "@/lib/audit";
import { hashPassword, normalizePhone, sanitizeText } from "@/lib/security";
import {
  BookingError,
  rescheduleAppointmentTransactional,
  updateAppointmentStatusTransactional,
} from "@/lib/booking-engine";
import {
  createRocketChatAdapter,
  getIntegrationState,
  sendTelegramAdminAlert,
} from "@/lib/integrations/service";
import { enqueueWorkflowJobs, processAutomationQueue } from "@/lib/automation/engine";
import { todayAlmatyDate } from "@/lib/timezone";

export const dynamic = "force-dynamic";

const RESOURCE_MODULE_MAP: Record<string, AdminModule> = {
  appointments: "appointments",
  calendar: "calendar",
  customers: "customers",
  staff: "staff",
  services: "services",
  body_zones: "pricing",
  packages: "packages",
  memberships: "memberships",
  customer_memberships: "memberships",
  loyalty: "loyalty",
  payments: "finance",
  expenses: "finance",
  inventory: "inventory",
  promotions: "promotions",
  gift_certificates: "gift_certificates",
  reviews: "reviews",
  site_content: "content",
  crm_leads: "crm",
  crm_notes: "crm",
  automation_workflows: "automation",
  automation_jobs: "automation",
  integrations: "integrations",
  users: "settings",
  branches: "settings",
  audit_logs: "audit_logs",
  notifications: "integrations",
  demo_stats: "settings",
};

export async function GET(req: NextRequest) {
  ensureBootstrapped();
  const session = getAdminSessionFromRequest(req);
  if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const resource = new URL(req.url).searchParams.get("resource") || "";
  const mod = RESOURCE_MODULE_MAP[resource];
  if (!mod) return NextResponse.json({ error: "Unknown resource" }, { status: 400 });
  if (!canReadModule(session.role, mod)) {
    return NextResponse.json({ error: `Forbidden for role ${session.role}` }, { status: 403 });
  }

  const db = getDb();

  switch (resource) {
    case "appointments":
    case "calendar":
      return NextResponse.json({
        items: db
          .prepare(
            `SELECT a.*, c.full_name as customer_name, c.phone as customer_phone,
                    s.name_kk as service_name_kk, s.name_ru as service_name_ru,
                    st.full_name as staff_name
             FROM appointments a
             JOIN customers c ON c.id = a.customer_id
             JOIN services s ON s.id = a.primary_service_id
             JOIN staff st ON st.id = a.staff_id
             ORDER BY a.start_at DESC
             LIMIT 200`
          )
          .all(),
      });
    case "customers":
      return NextResponse.json({
        items: db.prepare("SELECT * FROM customers ORDER BY created_at DESC LIMIT 200").all(),
      });
    case "staff":
      return NextResponse.json({
        items: db.prepare("SELECT * FROM staff ORDER BY full_name ASC").all(),
        schedules: db.prepare("SELECT * FROM staff_schedules ORDER BY staff_id, day_of_week ASC").all(),
        breaks: db.prepare("SELECT * FROM staff_breaks").all(),
      });
    case "services":
      return NextResponse.json({
        categories: db.prepare("SELECT * FROM service_categories ORDER BY sort_order ASC").all(),
        items: db.prepare("SELECT * FROM services ORDER BY created_at ASC").all(),
      });
    case "body_zones":
      return NextResponse.json({
        items: db.prepare("SELECT * FROM body_zones ORDER BY sort_order ASC").all(),
      });
    case "packages":
      return NextResponse.json({ items: db.prepare("SELECT * FROM packages").all() });
    case "memberships":
      return NextResponse.json({
        items: db.prepare("SELECT * FROM memberships").all(),
        assigned: db
          .prepare(
            `SELECT cm.*, c.full_name as customer_name, c.phone as customer_phone, m.name_kk, m.name_ru
             FROM customer_memberships cm
             JOIN customers c ON c.id = cm.customer_id
             JOIN memberships m ON m.id = cm.membership_id
             ORDER BY cm.created_at DESC`
          )
          .all(),
      });
    case "loyalty":
      return NextResponse.json({
        items: db
          .prepare(
            `SELECT l.*, c.full_name as customer_name, c.phone as customer_phone
             FROM loyalty_transactions l
             JOIN customers c ON c.id = l.customer_id
             ORDER BY l.created_at DESC LIMIT 100`
          )
          .all(),
      });
    case "payments":
      return NextResponse.json({
        items: db
          .prepare(
            `SELECT p.*, c.full_name as customer_name, a.booking_code
             FROM payments p
             JOIN customers c ON c.id = p.customer_id
             LEFT JOIN appointments a ON a.id = p.appointment_id
             ORDER BY p.created_at DESC LIMIT 200`
          )
          .all(),
      });
    case "expenses":
      return NextResponse.json({
        items: db.prepare("SELECT * FROM expenses ORDER BY expense_date DESC, created_at DESC LIMIT 200").all(),
      });
    case "inventory":
      return NextResponse.json({
        items: db.prepare("SELECT * FROM inventory ORDER BY name_kk ASC").all(),
        transactions: db
          .prepare(
            `SELECT t.*, i.sku, i.name_kk
             FROM inventory_transactions t
             JOIN inventory i ON i.id = t.inventory_id
             ORDER BY t.created_at DESC LIMIT 50`
          )
          .all(),
      });
    case "promotions":
      return NextResponse.json({ items: db.prepare("SELECT * FROM promotions ORDER BY valid_from DESC").all() });
    case "gift_certificates":
      return NextResponse.json({ items: db.prepare("SELECT * FROM gift_certificates ORDER BY created_at DESC").all() });
    case "reviews":
      return NextResponse.json({ items: db.prepare("SELECT * FROM reviews ORDER BY created_at DESC").all() });
    case "site_content":
      return NextResponse.json({ items: db.prepare("SELECT * FROM site_content ORDER BY key ASC").all() });
    case "crm_leads":
      return NextResponse.json({
        items: db.prepare("SELECT * FROM crm_leads ORDER BY updated_at DESC").all(),
        notes: db
          .prepare(
            `SELECT n.*, p.full_name as author_name
             FROM crm_notes n
             LEFT JOIN profiles p ON p.user_id = n.author_id
             ORDER BY n.created_at DESC LIMIT 100`
          )
          .all(),
      });
    case "automation_workflows":
      return NextResponse.json({
        items: db.prepare("SELECT * FROM automation_workflows ORDER BY created_at DESC").all(),
        jobs: db
          .prepare(
            `SELECT j.*, w.name as workflow_name
             FROM automation_jobs j
             JOIN automation_workflows w ON w.id = j.workflow_id
             ORDER BY j.created_at DESC LIMIT 60`
          )
          .all(),
      });
    case "integrations":
      return NextResponse.json({
        items: (["whatsapp", "telegram", "rocketchat", "openai", "ga4", "meta_pixel"] as const).map((p) =>
          getIntegrationState(p)
        ),
        notifications: db.prepare("SELECT * FROM notifications ORDER BY created_at DESC LIMIT 40").all(),
      });
    case "users":
      return NextResponse.json({
        items: db
          .prepare(
            `SELECT u.id, u.email, u.phone, u.role, u.is_active, u.last_login_at, p.full_name
             FROM users u
             LEFT JOIN profiles p ON p.user_id = u.id
             WHERE u.role != 'customer'
             ORDER BY u.created_at ASC`
          )
          .all(),
        branches: db.prepare("SELECT * FROM branches").all(),
        demoStats: getDemoStats(),
      });
    case "audit_logs":
      return NextResponse.json({
        items: db.prepare("SELECT * FROM audit_logs ORDER BY created_at DESC LIMIT 150").all(),
      });
    default:
      return NextResponse.json({ items: [] });
  }
}

export async function POST(req: NextRequest) {
  ensureBootstrapped();
  const session = getAdminSessionFromRequest(req);
  if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const body = await req.json();
  const action = String(body?.action || "");
  const mod = String(body?.module || "") as AdminModule;

  if (!mod || !canWriteModule(session.role, mod)) {
    return NextResponse.json({ error: `Forbidden: write permission required for ${mod}` }, { status: 403 });
  }

  const db = getDb();

  try {
    switch (action) {
      case "appointment.status": {
        updateAppointmentStatusTransactional({
          appointmentId: String(body.id),
          status: body.status,
          actorId: session.userId,
          actorRole: session.role,
        });
        if (body.status === "completed") {
          const apt = db
            .prepare("SELECT a.*, c.full_name, c.phone FROM appointments a JOIN customers c ON c.id = a.customer_id WHERE a.id = ?")
            .get(String(body.id)) as { id: string; customer_id: string; full_name: string; phone: string; booking_code: string } | undefined;
          if (apt) {
            enqueueWorkflowJobs(
              "appointment.completed",
              { appointmentId: apt.id, customerId: apt.customer_id, name: apt.full_name, phone: apt.phone, code: apt.booking_code },
              apt.id
            );
            await processAutomationQueue(5);
          }
        }
        if (body.status === "cancelled") {
          await sendTelegramAdminAlert("❌ Жазылудан бас тартылды / Отмена записи", `ID: ${body.id}`);
        }
        return NextResponse.json({ ok: true });
      }

      case "appointment.reschedule": {
        const res = rescheduleAppointmentTransactional({
          appointmentId: String(body.id),
          date: String(body.date),
          time: String(body.time),
          actorId: session.userId,
          actorRole: session.role,
        });
        return NextResponse.json({ ok: true, ...res });
      }

      case "payment.record": {
        const apt = db
          .prepare("SELECT id, customer_id, total_kzt, booking_code FROM appointments WHERE id = ?")
          .get(String(body.appointmentId)) as
          | { id: string; customer_id: string; total_kzt: number; booking_code: string }
          | undefined;
        if (!apt) return NextResponse.json({ error: "Appointment not found" }, { status: 404 });

        const amount = Number(body.amountKzt ?? apt.total_kzt);
        const method = String(body.method || "kaspi");
        const payId = newId();

        runInTransaction((tx) => {
          tx.prepare(
            `INSERT INTO payments (id, appointment_id, customer_id, amount_kzt, method, status, confirmed_by, confirmed_at, is_demo)
             VALUES (?, ?, ?, ?, ?, 'confirmed', ?, datetime('now'), 0)`
          ).run(payId, apt.id, apt.customer_id, amount, method, session.userId);
          tx.prepare("UPDATE customers SET total_spent_kzt = total_spent_kzt + ? WHERE id = ?").run(amount, apt.customer_id);
        });

        writeAuditLog({
          actorId: session.userId,
          actorRole: session.role,
          action: "payment.confirmed",
          entityType: "payment",
          entityId: payId,
          diff: { amount, method, bookingCode: apt.booking_code },
        });
        await sendTelegramAdminAlert("💳 Төлем расталды / Оплата подтверждена", `Бронь: ${apt.booking_code}\nСома: ${amount} ₸ (${method})`);
        return NextResponse.json({ ok: true, id: payId }, { status: 201 });
      }

      case "expense.create": {
        const branch = db.prepare("SELECT id FROM branches LIMIT 1").get() as { id: string } | undefined;
        if (!branch) return NextResponse.json({ error: "No active branch" }, { status: 400 });
        const id = newId();
        db.prepare(
          `INSERT INTO expenses (id, branch_id, category, title, amount_kzt, expense_date, recorded_by, is_demo)
           VALUES (?, ?, ?, ?, ?, ?, ?, 0)`
        ).run(
          id,
          branch.id,
          sanitizeText(String(body.category || "operational")),
          sanitizeText(String(body.title || "")),
          Math.max(0, Number(body.amountKzt || 0)),
          String(body.expenseDate || todayAlmatyDate()),
          session.userId
        );
        writeAuditLog({
          actorId: session.userId,
          actorRole: session.role,
          action: "expense.created",
          entityType: "expense",
          entityId: id,
          diff: { amountKzt: body.amountKzt, title: body.title },
        });
        return NextResponse.json({ ok: true, id }, { status: 201 });
      }

      case "service.upsert": {
        const id = body.id ? String(body.id) : newId();
        const slug = String(body.slug || `service-${Date.now()}`).toLowerCase().replace(/[^a-z0-9-]/g, "-");
        if (body.id) {
          db.prepare(
            `UPDATE services
             SET category_id = ?, name_kk = ?, name_ru = ?, description_kk = ?, description_ru = ?,
                 price_kzt = ?, promo_price_kzt = ?, duration_minutes = ?,
                 prep_rules_kk = ?, prep_rules_ru = ?, contraindications_kk = ?, contraindications_ru = ?,
                 aftercare_kk = ?, aftercare_ru = ?, is_active = ?, updated_at = datetime('now')
             WHERE id = ?`
          ).run(
            body.categoryId,
            sanitizeText(body.nameKk),
            sanitizeText(body.nameRu),
            sanitizeText(body.descriptionKk || ""),
            sanitizeText(body.descriptionRu || ""),
            Number(body.priceKzt),
            body.promoPriceKzt ? Number(body.promoPriceKzt) : null,
            Number(body.durationMinutes || 30),
            sanitizeText(body.prepRulesKk || ""),
            sanitizeText(body.prepRulesRu || ""),
            sanitizeText(body.contraindicationsKk || ""),
            sanitizeText(body.contraindicationsRu || ""),
            sanitizeText(body.aftercareKk || ""),
            sanitizeText(body.aftercareRu || ""),
            body.isActive ? 1 : 0,
            id
          );
        } else {
          db.prepare(
            `INSERT INTO services (
              id, category_id, slug, name_kk, name_ru, description_kk, description_ru, image_url,
              price_kzt, promo_price_kzt, duration_minutes,
              prep_rules_kk, prep_rules_ru, contraindications_kk, contraindications_ru, aftercare_kk, aftercare_ru,
              is_active, is_demo
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0)`
          ).run(
            id,
            body.categoryId,
            slug,
            sanitizeText(body.nameKk),
            sanitizeText(body.nameRu),
            sanitizeText(body.descriptionKk || ""),
            sanitizeText(body.descriptionRu || ""),
            body.imageUrl || "/images/sugaring-treatment.jpg",
            Number(body.priceKzt),
            body.promoPriceKzt ? Number(body.promoPriceKzt) : null,
            Number(body.durationMinutes || 30),
            sanitizeText(body.prepRulesKk || ""),
            sanitizeText(body.prepRulesRu || ""),
            sanitizeText(body.contraindicationsKk || ""),
            sanitizeText(body.contraindicationsRu || ""),
            sanitizeText(body.aftercareKk || ""),
            sanitizeText(body.aftercareRu || ""),
            body.isActive !== false ? 1 : 0
          );
        }
        writeAuditLog({
          actorId: session.userId,
          actorRole: session.role,
          action: body.id ? "service.updated" : "service.created",
          entityType: "service",
          entityId: id,
          diff: { nameKk: body.nameKk, priceKzt: body.priceKzt },
        });
        return NextResponse.json({ ok: true, id });
      }

      case "service.delete": {
        db.prepare("UPDATE services SET is_active = 0 WHERE id = ?").run(String(body.id));
        writeAuditLog({ actorId: session.userId, actorRole: session.role, action: "service.deactivated", entityType: "service", entityId: String(body.id) });
        return NextResponse.json({ ok: true });
      }

      case "zone.update_price": {
        db.prepare(
          `UPDATE body_zones
           SET sugaring_price_kzt = ?, wax_price_kzt = ?, laser_price_kzt = ?, skincare_price_kzt = ?, duration_minutes = ?
           WHERE id = ?`
        ).run(
          Number(body.sugaringPriceKzt),
          Number(body.waxPriceKzt),
          Number(body.laserPriceKzt),
          Number(body.skincarePriceKzt),
          Number(body.durationMinutes),
          String(body.id)
        );
        writeAuditLog({
          actorId: session.userId,
          actorRole: session.role,
          action: "body_zone.price_updated",
          entityType: "body_zone",
          entityId: String(body.id),
          diff: { sugaring: body.sugaringPriceKzt, wax: body.waxPriceKzt, laser: body.laserPriceKzt },
        });
        return NextResponse.json({ ok: true });
      }

      case "staff.upsert": {
        const branch = db.prepare("SELECT id FROM branches LIMIT 1").get() as { id: string } | undefined;
        if (!branch) return NextResponse.json({ error: "Branch missing" }, { status: 400 });
        const id = body.id ? String(body.id) : newId();
        if (body.id) {
          db.prepare(
            `UPDATE staff SET full_name = ?, role_title_kk = ?, role_title_ru = ?, experience_years = ?, is_active = ? WHERE id = ?`
          ).run(sanitizeText(body.fullName), sanitizeText(body.roleTitleKk), sanitizeText(body.roleTitleRu), Number(body.experienceYears || 1), body.isActive ? 1 : 0, id);
        } else {
          db.prepare(
            `INSERT INTO staff (id, branch_id, full_name, role_title_kk, role_title_ru, bio_kk, bio_ru, experience_years, avatar_url, is_active, is_demo)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, '/images/hero-smooth-skin.jpg', 1, 0)`
          ).run(id, branch.id, sanitizeText(body.fullName), sanitizeText(body.roleTitleKk), sanitizeText(body.roleTitleRu), sanitizeText(body.bioKk || ""), sanitizeText(body.bioRu || ""), Number(body.experienceYears || 1));
          for (let d = 0; d <= 6; d++) {
            db.prepare(
              `INSERT INTO staff_schedules (id, staff_id, day_of_week, is_working, start_time, end_time, is_day_off)
               VALUES (?, ?, ?, 1, '09:00', '20:00', 0)`
            ).run(newId(), id, d);
          }
        }
        writeAuditLog({ actorId: session.userId, actorRole: session.role, action: "staff.saved", entityType: "staff", entityId: id });
        return NextResponse.json({ ok: true, id });
      }

      case "staff.schedule_update": {
        db.prepare(
          `UPDATE staff_schedules SET is_working = ?, is_day_off = ?, start_time = ?, end_time = ? WHERE staff_id = ? AND day_of_week = ? AND specific_date IS NULL`
        ).run(body.isWorking ? 1 : 0, body.isWorking ? 0 : 1, String(body.startTime), String(body.endTime), String(body.staffId), Number(body.dayOfWeek));
        writeAuditLog({ actorId: session.userId, actorRole: session.role, action: "staff.schedule_updated", entityType: "staff", entityId: String(body.staffId), diff: body });
        return NextResponse.json({ ok: true });
      }

      case "customer.update": {
        db.prepare("UPDATE customers SET full_name = ?, tags_json = ? WHERE id = ?").run(
          sanitizeText(body.fullName),
          JSON.stringify(body.tags || []),
          String(body.id)
        );
        return NextResponse.json({ ok: true });
      }

      case "loyalty.adjust": {
        const delta = Number(body.deltaPoints);
        const custId = String(body.customerId);
        runInTransaction((tx) => {
          tx.prepare("UPDATE customers SET loyalty_points = MAX(0, loyalty_points + ?) WHERE id = ?").run(delta, custId);
          tx.prepare("INSERT INTO loyalty_transactions (id, customer_id, delta_points, reason, is_demo) VALUES (?, ?, ?, ?, 0)").run(
            newId(),
            custId,
            delta,
            sanitizeText(body.reason || "Admin adjustment")
          );
        });
        writeAuditLog({ actorId: session.userId, actorRole: session.role, action: "loyalty.adjusted", entityType: "customer", entityId: custId, diff: { delta } });
        return NextResponse.json({ ok: true });
      }

      case "membership.assign": {
        const mem = db.prepare("SELECT * FROM memberships WHERE id = ?").get(String(body.membershipId)) as
          | { id: string; total_sessions: number; validity_days: number }
          | undefined;
        if (!mem) return NextResponse.json({ error: "Membership not found" }, { status: 404 });
        const exp = new Date(Date.now() + mem.validity_days * 86400_000).toISOString();
        const id = newId();
        db.prepare(
          `INSERT INTO customer_memberships (id, customer_id, membership_id, remaining_sessions, expires_at, status, is_demo)
           VALUES (?, ?, ?, ?, ?, 'active', 0)`
        ).run(id, String(body.customerId), mem.id, mem.total_sessions, exp);
        return NextResponse.json({ ok: true, id });
      }

      case "membership.deduct": {
        db.prepare(
          `UPDATE customer_memberships
           SET remaining_sessions = MAX(0, remaining_sessions - 1),
               status = CASE WHEN remaining_sessions - 1 <= 0 THEN 'exhausted' ELSE 'active' END
           WHERE id = ?`
        ).run(String(body.customerMembershipId));
        return NextResponse.json({ ok: true });
      }

      case "package.create": {
        const id = newId();
        db.prepare(
          `INSERT INTO packages (id, slug, name_kk, name_ru, description_kk, description_ru, zone_codes_json, method, regular_price_kzt, package_price_kzt, duration_minutes, is_active, is_demo)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, 0)`
        ).run(
          id,
          `pkg-${Date.now()}`,
          sanitizeText(body.nameKk),
          sanitizeText(body.nameRu),
          sanitizeText(body.descriptionKk || ""),
          sanitizeText(body.descriptionRu || ""),
          JSON.stringify(body.zoneCodes || []),
          body.method || "sugaring",
          Number(body.regularPriceKzt),
          Number(body.packagePriceKzt),
          Number(body.durationMinutes || 60)
        );
        return NextResponse.json({ ok: true, id });
      }

      case "membership.create": {
        const id = newId();
        db.prepare(
          `INSERT INTO memberships (id, slug, name_kk, name_ru, description_kk, description_ru, total_sessions, validity_days, price_kzt, discount_percent, is_active, is_demo)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, 0)`
        ).run(
          id,
          `mem-${Date.now()}`,
          sanitizeText(body.nameKk),
          sanitizeText(body.nameRu),
          sanitizeText(body.descriptionKk || ""),
          sanitizeText(body.descriptionRu || ""),
          Number(body.totalSessions || 4),
          Number(body.validityDays || 120),
          Number(body.priceKzt),
          Number(body.discountPercent || 15)
        );
        return NextResponse.json({ ok: true, id });
      }

      case "inventory.adjust": {
        const invId = String(body.id);
        const delta = Number(body.delta);
        runInTransaction((tx) => {
          tx.prepare("UPDATE inventory SET quantity = MAX(0, quantity + ?), updated_at = datetime('now') WHERE id = ?").run(delta, invId);
          tx.prepare("INSERT INTO inventory_transactions (id, inventory_id, delta, reason, actor_id) VALUES (?, ?, ?, ?, ?)").run(
            newId(),
            invId,
            delta,
            sanitizeText(body.reason || "Stock movement"),
            session.userId
          );
        });
        return NextResponse.json({ ok: true });
      }

      case "inventory.create": {
        const branch = db.prepare("SELECT id FROM branches LIMIT 1").get() as { id: string } | undefined;
        if (!branch) return NextResponse.json({ error: "No branch" }, { status: 400 });
        const id = newId();
        db.prepare(
          `INSERT INTO inventory (id, branch_id, sku, name_kk, name_ru, unit, quantity, min_threshold, unit_cost_kzt, is_demo)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 0)`
        ).run(id, branch.id, sanitizeText(body.sku), sanitizeText(body.nameKk), sanitizeText(body.nameRu), sanitizeText(body.unit || "pcs"), Number(body.quantity || 0), Number(body.minThreshold || 3), Number(body.unitCostKzt || 0));
        return NextResponse.json({ ok: true, id });
      }

      case "promotion.create": {
        const id = newId();
        db.prepare(
          `INSERT INTO promotions (id, code, title_kk, title_ru, description_kk, description_ru, discount_type, discount_value, min_order_kzt, is_active, is_demo)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 1, 0)`
        ).run(
          id,
          String(body.code).trim().toUpperCase(),
          sanitizeText(body.titleKk),
          sanitizeText(body.titleRu),
          sanitizeText(body.descriptionKk || ""),
          sanitizeText(body.descriptionRu || ""),
          body.discountType === "fixed" ? "fixed" : "percent",
          Number(body.discountValue),
          Number(body.minOrderKzt || 0)
        );
        return NextResponse.json({ ok: true, id });
      }

      case "promotion.toggle": {
        db.prepare("UPDATE promotions SET is_active = ? WHERE id = ?").run(body.isActive ? 1 : 0, String(body.id));
        return NextResponse.json({ ok: true });
      }

      case "gift_certificate.redeem": {
        const cert = db.prepare("SELECT * FROM gift_certificates WHERE id = ?").get(String(body.id)) as
          | { id: string; remaining_kzt: number }
          | undefined;
        if (!cert) return NextResponse.json({ error: "Not found" }, { status: 404 });
        const deduct = Math.min(cert.remaining_kzt, Math.max(0, Number(body.amountKzt || cert.remaining_kzt)));
        const rem = cert.remaining_kzt - deduct;
        db.prepare("UPDATE gift_certificates SET remaining_kzt = ?, status = ? WHERE id = ?").run(
          rem,
          rem === 0 ? "redeemed" : "active",
          cert.id
        );
        return NextResponse.json({ ok: true });
      }

      case "review.moderate": {
        db.prepare("UPDATE reviews SET status = ?, admin_reply = ? WHERE id = ?").run(
          body.status,
          body.adminReply ? sanitizeText(body.adminReply) : null,
          String(body.id)
        );
        return NextResponse.json({ ok: true });
      }

      case "site_content.update": {
        db.prepare(
          `INSERT INTO site_content (key, value_kk, value_ru, updated_by, updated_at)
           VALUES (?, ?, ?, ?, datetime('now'))
           ON CONFLICT(key) DO UPDATE SET value_kk = excluded.value_kk, value_ru = excluded.value_ru, updated_by = excluded.updated_by, updated_at = datetime('now')`
        ).run(String(body.key), String(body.valueKk || ""), String(body.valueRu || ""), session.userId);
        writeAuditLog({ actorId: session.userId, actorRole: session.role, action: "site_content.updated", entityType: "site_content", entityId: String(body.key) });
        return NextResponse.json({ ok: true });
      }

      case "crm.move_stage": {
        db.prepare("UPDATE crm_leads SET stage = ?, updated_at = datetime('now') WHERE id = ?").run(
          String(body.stage),
          String(body.id)
        );
        const lead = db.prepare("SELECT * FROM crm_leads WHERE id = ?").get(String(body.id)) as
          | { id: string; full_name: string; phone: string; stage: string; estimated_value_kzt: number }
          | undefined;
        if (lead) {
          const rc = createRocketChatAdapter();
          if (rc.isConfigured()) {
            await rc.pushLeadUpdate({
              leadId: lead.id,
              fullName: lead.full_name,
              phone: lead.phone,
              stage: lead.stage,
              estimatedValueKzt: lead.estimated_value_kzt,
            });
          }
        }
        return NextResponse.json({ ok: true });
      }

      case "crm.create_lead": {
        const id = newId();
        db.prepare(
          `INSERT INTO crm_leads (id, full_name, phone, stage, source, estimated_value_kzt, is_demo)
           VALUES (?, ?, ?, 'new_lead', ?, ?, 0)`
        ).run(id, sanitizeText(body.fullName), normalizePhone(body.phone), sanitizeText(body.source || "manual"), Number(body.estimatedValueKzt || 0));
        await sendTelegramAdminAlert("🌿 Жаңа CRM лид / Новый лид", `${body.fullName} (${body.phone})`);
        return NextResponse.json({ ok: true, id }, { status: 201 });
      }

      case "crm.add_note": {
        db.prepare("INSERT INTO crm_notes (id, customer_id, lead_id, author_id, note) VALUES (?, ?, ?, ?, ?)").run(
          newId(),
          body.customerId || null,
          body.leadId || null,
          session.userId,
          sanitizeText(body.note)
        );
        return NextResponse.json({ ok: true });
      }

      case "crm.sync_rocketchat": {
        const lead = db.prepare("SELECT * FROM crm_leads WHERE id = ?").get(String(body.leadId)) as
          | { id: string; full_name: string; phone: string; stage: string; estimated_value_kzt: number }
          | undefined;
        if (!lead) return NextResponse.json({ error: "Lead not found" }, { status: 404 });
        const adapter = createRocketChatAdapter();
        const result = await adapter.pushLeadUpdate({
          leadId: lead.id,
          fullName: lead.full_name,
          phone: lead.phone,
          stage: lead.stage,
          estimatedValueKzt: lead.estimated_value_kzt,
        });
        return NextResponse.json(result);
      }

      case "automation.save": {
        const id = body.id ? String(body.id) : newId();
        if (body.id) {
          db.prepare(
            `UPDATE automation_workflows SET name = ?, trigger_event = ?, nodes_json = ?, is_active = ?, updated_at = datetime('now') WHERE id = ?`
          ).run(sanitizeText(body.name), String(body.triggerEvent), JSON.stringify(body.nodes || []), body.isActive ? 1 : 0, id);
        } else {
          db.prepare(
            `INSERT INTO automation_workflows (id, name, trigger_event, nodes_json, is_active, is_demo)
             VALUES (?, ?, ?, ?, ?, 0)`
          ).run(id, sanitizeText(body.name), String(body.triggerEvent), JSON.stringify(body.nodes || []), body.isActive ? 1 : 0);
        }
        return NextResponse.json({ ok: true, id });
      }

      case "automation.test": {
        const wf = db.prepare("SELECT * FROM automation_workflows WHERE id = ?").get(String(body.id)) as
          | { id: string; trigger_event: string }
          | undefined;
        if (!wf) return NextResponse.json({ error: "Workflow not found" }, { status: 404 });
        const jobId = newId();
        db.prepare(
          `INSERT INTO automation_jobs (id, workflow_id, idempotency_key, payload_json, status, attempts, max_attempts)
           VALUES (?, ?, ?, ?, 'queued', 0, 3)`
        ).run(
          jobId,
          wf.id,
          `manual-test:${wf.id}:${Date.now()}`,
          JSON.stringify({ name: "Тест Клиент", phone: "+77000000000", code: "TEST-01", time: "15:00", total: 12000, notify_whatsapp: true })
        );
        const result = await processAutomationQueue(5);
        return NextResponse.json({ ok: true, jobId, ...result });
      }

      case "integration.save": {
        const provider = String(body.provider);
        const config = body.config || {};
        const hasValues = Object.values(config).some((v) => String(v || "").trim().length > 0);
        db.prepare(
          `UPDATE integrations
           SET config_json = ?, is_enabled = ?, status = ?, updated_at = datetime('now')
           WHERE provider = ?`
        ).run(JSON.stringify(config), body.isEnabled ? 1 : 0, hasValues ? "configured" : "not_configured", provider);
        writeAuditLog({ actorId: session.userId, actorRole: session.role, action: "integration.updated", entityType: "integration", entityId: provider });
        return NextResponse.json({ ok: true, state: getIntegrationState(provider as never) });
      }

      case "integration.telegram_test": {
        const res = await sendTelegramAdminAlert("🔔 SÄN Studio Тест / Daily Report", `Бүгінгі күн: ${todayAlmatyDate()} (Asia/Almaty)`);
        return NextResponse.json(res);
      }

      case "user.create": {
        const id = newId();
        const email = String(body.email).trim().toLowerCase();
        db.prepare("INSERT INTO users (id, email, phone, password_hash, role, is_active) VALUES (?, ?, ?, ?, ?, 1)").run(
          id,
          email,
          body.phone ? normalizePhone(body.phone) : null,
          hashPassword(String(body.password)),
          String(body.role)
        );
        db.prepare("INSERT INTO profiles (user_id, full_name, preferred_locale) VALUES (?, ?, 'kk')").run(id, sanitizeText(body.fullName));
        writeAuditLog({ actorId: session.userId, actorRole: session.role, action: "user.created", entityType: "user", entityId: id, diff: { email, role: body.role } });
        return NextResponse.json({ ok: true, id }, { status: 201 });
      }

      case "branch.update": {
        db.prepare(
          `UPDATE branches SET name_kk = ?, name_ru = ?, address_kk = ?, address_ru = ?, phone = ?, whatsapp_number = ?, instagram_handle = ?, open_time = ?, close_time = ? WHERE id = ?`
        ).run(
          sanitizeText(body.nameKk),
          sanitizeText(body.nameRu),
          sanitizeText(body.addressKk),
          sanitizeText(body.addressRu),
          sanitizeText(body.phone),
          String(body.whatsappNumber).replace(/\D/g, ""),
          sanitizeText(body.instagramHandle || ""),
          String(body.openTime || "09:00"),
          String(body.closeTime || "21:00"),
          String(body.id)
        );
        return NextResponse.json({ ok: true });
      }

      case "demo.purge": {
        purgeDemoData();
        writeAuditLog({ actorId: session.userId, actorRole: session.role, action: "demo_data.purged", entityType: "system" });
        return NextResponse.json({ ok: true, demoStats: getDemoStats() });
      }

      case "demo.restore": {
        seedDemoDataset();
        writeAuditLog({ actorId: session.userId, actorRole: session.role, action: "demo_data.restored", entityType: "system" });
        return NextResponse.json({ ok: true, demoStats: getDemoStats() });
      }

      case "backup.export": {
        const tables = ["branches", "staff", "staff_schedules", "services", "body_zones", "customers", "appointments", "payments", "expenses", "promotions", "reviews", "site_content"];
        const dump: Record<string, unknown[]> = {};
        for (const t of tables) {
          dump[t] = db.prepare(`SELECT * FROM ${t}`).all();
        }
        writeAuditLog({ actorId: session.userId, actorRole: session.role, action: "database.backup_exported", entityType: "system" });
        return NextResponse.json({ exportedAt: new Date().toISOString(), tables: dump });
      }

      default:
        return NextResponse.json({ error: `Unknown action: ${action}` }, { status: 400 });
    }
  } catch (err) {
    if (err instanceof BookingError) {
      return NextResponse.json({ error: err.message, code: err.code }, { status: err.status });
    }
    return NextResponse.json({ error: err instanceof Error ? err.message : "Server error" }, { status: 500 });
  }
}
