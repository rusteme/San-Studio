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
import { getIntegrationState, sendTelegramAdminAlert } from "@/lib/integrations/service";
import { todayAlmatyDate } from "@/lib/timezone";

export const dynamic = "force-dynamic";

const RESOURCE_MODULE_MAP: Record<string, AdminModule> = {
  appointments: "appointments",
  calendar: "calendar",
  blocked_slots: "calendar",
  holidays: "calendar",
  customers: "customers",
  staff: "staff",
  services: "services",
  body_zones: "pricing",
  packages: "packages",
  payments: "finance",
  expenses: "finance",
  promotions: "promotions",
  reviews: "reviews",
  site_content: "content",
  integrations: "integrations",
  users: "settings",
  branches: "settings",
  audit_logs: "audit_logs",
  demo_stats: "settings",
};

export async function GET(req: NextRequest) {
  await ensureBootstrapped();
  const session = getAdminSessionFromRequest(req);
  if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const resource = new URL(req.url).searchParams.get("resource") || "";
  const mod = RESOURCE_MODULE_MAP[resource];
  if (!mod) return NextResponse.json({ error: "Unknown resource" }, { status: 400 });
  if (!canReadModule(session.role, mod)) {
    return NextResponse.json({ error: `Forbidden for role ${session.role}` }, { status: 403 });
  }

  const db = await getDb();

  switch (resource) {
    case "appointments":
    case "calendar":
      return NextResponse.json({
        items: await db.all(
          `SELECT a.*, c.full_name as customer_name, c.phone as customer_phone,
                  s.name_kk as service_name_kk, s.name_ru as service_name_ru,
                  st.full_name as staff_name
           FROM appointments a
           JOIN customers c ON c.id = a.customer_id
           JOIN services s ON s.id = a.primary_service_id
           JOIN staff st ON st.id = a.staff_id
           ORDER BY a.start_at DESC
           LIMIT 200`
        ),
        blockedSlots: await db.all(
          `SELECT b.*, st.full_name as staff_name
           FROM blocked_slots b
           JOIN staff st ON st.id = b.staff_id
           ORDER BY b.block_date DESC, b.start_time ASC`
        ),
        holidays: await db.all("SELECT * FROM holidays ORDER BY holiday_date ASC"),
        staff: await db.all("SELECT id, full_name FROM staff WHERE is_active = 1"),
        settings: await db.all(
          "SELECT key, value_kk FROM site_content WHERE key IN ('slot_interval_minutes', 'prep_buffer_minutes')"
        ),
      });
    case "customers":
      return NextResponse.json({ items: await db.all("SELECT * FROM customers ORDER BY created_at DESC LIMIT 200") });
    case "staff":
      return NextResponse.json({
        items: await db.all("SELECT * FROM staff ORDER BY full_name ASC"),
        schedules: await db.all("SELECT * FROM staff_schedules ORDER BY staff_id, day_of_week ASC"),
        breaks: await db.all("SELECT * FROM staff_breaks"),
      });
    case "services":
      return NextResponse.json({
        categories: await db.all("SELECT * FROM service_categories ORDER BY sort_order ASC"),
        items: await db.all("SELECT * FROM services ORDER BY created_at ASC"),
      });
    case "body_zones":
      return NextResponse.json({ items: await db.all("SELECT * FROM body_zones ORDER BY sort_order ASC") });
    case "packages":
      return NextResponse.json({ items: await db.all("SELECT * FROM packages") });
    case "payments":
      return NextResponse.json({
        items: await db.all(
          `SELECT p.*, c.full_name as customer_name, a.booking_code
           FROM payments p
           JOIN customers c ON c.id = p.customer_id
           LEFT JOIN appointments a ON a.id = p.appointment_id
           ORDER BY p.created_at DESC LIMIT 200`
        ),
      });
    case "expenses":
      return NextResponse.json({
        items: await db.all("SELECT * FROM expenses ORDER BY expense_date DESC, created_at DESC LIMIT 200"),
      });
    case "promotions":
      return NextResponse.json({ items: await db.all("SELECT * FROM promotions ORDER BY valid_from DESC") });
    case "reviews":
      return NextResponse.json({ items: await db.all("SELECT * FROM reviews ORDER BY created_at DESC") });
    case "site_content":
      return NextResponse.json({
        items: await db.all("SELECT * FROM site_content ORDER BY key ASC"),
        branch: await db.get("SELECT * FROM branches WHERE is_active = 1 LIMIT 1"),
        ownerUser: await db.get(
          `SELECT u.id, u.email, p.full_name
           FROM users u
           LEFT JOIN profiles p ON p.user_id = u.id
           WHERE u.id = ?`,
          session.userId
        ),
      });
    case "integrations":
      return NextResponse.json({
        items: await Promise.all(
          (["whatsapp", "telegram", "google_calendar", "google_sheets", "ga4", "meta_pixel"] as const).map((p) =>
            getIntegrationState(p)
          )
        ),
        notifications: await db.all("SELECT * FROM notifications ORDER BY created_at DESC LIMIT 30"),
      });
    case "users":
      return NextResponse.json({
        items: await db.all(
          `SELECT u.id, u.email, u.phone, u.role, u.is_active, u.last_login_at, p.full_name
           FROM users u
           LEFT JOIN profiles p ON p.user_id = u.id
           WHERE u.role != 'customer'
           ORDER BY u.created_at ASC`
        ),
        branches: await db.all("SELECT * FROM branches"),
        demoStats: await getDemoStats(),
      });
    case "audit_logs":
      return NextResponse.json({ items: await db.all("SELECT * FROM audit_logs ORDER BY created_at DESC LIMIT 150") });
    default:
      return NextResponse.json({ items: [] });
  }
}

export async function POST(req: NextRequest) {
  await ensureBootstrapped();
  const session = getAdminSessionFromRequest(req);
  if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const body = await req.json();
  const action = String(body?.action || "");
  const mod = String(body?.module || "") as AdminModule;

  if (!mod || !canWriteModule(session.role, mod)) {
    return NextResponse.json({ error: `Forbidden: write permission required for ${mod}` }, { status: 403 });
  }

  const db = await getDb();

  try {
    switch (action) {
      case "appointment.status": {
        await updateAppointmentStatusTransactional({
          appointmentId: String(body.id),
          status: body.status,
          actorId: session.userId,
          actorRole: session.role,
        });
        if (body.status === "cancelled") {
          await sendTelegramAdminAlert("❌ Жазылудан бас тартылды / Отмена записи", `ID: ${body.id}`);
        }
        return NextResponse.json({ ok: true });
      }

      case "appointment.reschedule": {
        const res = await rescheduleAppointmentTransactional({
          appointmentId: String(body.id),
          date: String(body.date),
          time: String(body.time),
          actorId: session.userId,
          actorRole: session.role,
        });
        return NextResponse.json({ ok: true, ...res });
      }

      case "calendar.block_slot": {
        const id = newId();
        await db.run(
          `INSERT INTO blocked_slots (id, staff_id, block_date, start_time, end_time, block_type, reason)
           VALUES (?, ?, ?, ?, ?, ?, ?)`,
          id,
          String(body.staffId),
          String(body.blockDate),
          String(body.startTime),
          String(body.endTime),
          body.blockType === "personal" ? "personal" : "manual_block",
          sanitizeText(body.reason || "Уақыт жабық / Закрыто")
        );
        await writeAuditLog({ actorId: session.userId, actorRole: session.role, action: "calendar.slot_blocked", entityType: "blocked_slot", entityId: id });
        return NextResponse.json({ ok: true, id }, { status: 201 });
      }

      case "calendar.unblock_slot": {
        await db.run("DELETE FROM blocked_slots WHERE id = ?", String(body.id));
        return NextResponse.json({ ok: true });
      }

      case "calendar.add_holiday": {
        const id = newId();
        await db.run(
          `INSERT OR REPLACE INTO holidays (id, holiday_date, title_kk, title_ru, is_active)
           VALUES (?, ?, ?, ?, 1)`,
          id,
          String(body.holidayDate),
          sanitizeText(body.titleKk),
          sanitizeText(body.titleRu || body.titleKk)
        );
        return NextResponse.json({ ok: true, id }, { status: 201 });
      }

      case "calendar.remove_holiday": {
        await db.run("DELETE FROM holidays WHERE id = ?", String(body.id));
        return NextResponse.json({ ok: true });
      }

      case "calendar.update_settings": {
        const interval = body.slotIntervalMinutes === 15 ? "15" : "30";
        const buffer = String(Math.max(0, Math.min(60, Number(body.prepBufferMinutes || 0))));
        await db.run(
          `INSERT OR REPLACE INTO site_content (key, value_kk, value_ru, updated_by, updated_at)
           VALUES ('slot_interval_minutes', ?, ?, ?, datetime('now'))`,
          interval,
          interval,
          session.userId
        );
        await db.run(
          `INSERT OR REPLACE INTO site_content (key, value_kk, value_ru, updated_by, updated_at)
           VALUES ('prep_buffer_minutes', ?, ?, ?, datetime('now'))`,
          buffer,
          buffer,
          session.userId
        );
        await writeAuditLog({ actorId: session.userId, actorRole: session.role, action: "calendar.settings_updated", entityType: "site_content", diff: { interval, buffer } });
        return NextResponse.json({ ok: true });
      }

      case "payment.record": {
        const apt = await db.get<{ id: string; customer_id: string; total_kzt: number; booking_code: string }>(
          "SELECT id, customer_id, total_kzt, booking_code FROM appointments WHERE id = ?",
          String(body.appointmentId)
        );
        if (!apt) return NextResponse.json({ error: "Appointment not found" }, { status: 404 });

        const amount = Number(body.amountKzt ?? apt.total_kzt);
        const method = String(body.method || "kaspi");
        const payId = newId();

        await runInTransaction(async (tx) => {
          await tx.run(
            `INSERT INTO payments (id, appointment_id, customer_id, amount_kzt, method, status, confirmed_by, confirmed_at, is_demo)
             VALUES (?, ?, ?, ?, ?, 'confirmed', ?, datetime('now'), 0)`,
            payId,
            apt.id,
            apt.customer_id,
            amount,
            method,
            session.userId
          );
          await tx.run("UPDATE customers SET total_spent_kzt = total_spent_kzt + ? WHERE id = ?", amount, apt.customer_id);
        });

        await writeAuditLog({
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
        const branch = await db.get<{ id: string }>("SELECT id FROM branches LIMIT 1");
        if (!branch) return NextResponse.json({ error: "No active branch" }, { status: 400 });
        const id = newId();
        await db.run(
          `INSERT INTO expenses (id, branch_id, category, title, amount_kzt, expense_date, recorded_by, is_demo)
           VALUES (?, ?, ?, ?, ?, ?, ?, 0)`,
          id,
          branch.id,
          sanitizeText(String(body.category || "operational")),
          sanitizeText(String(body.title || "")),
          Math.max(0, Number(body.amountKzt || 0)),
          String(body.expenseDate || todayAlmatyDate()),
          session.userId
        );
        return NextResponse.json({ ok: true, id }, { status: 201 });
      }

      case "service.upsert": {
        const id = body.id ? String(body.id) : newId();
        const slug = String(body.slug || `service-${Date.now()}`).toLowerCase().replace(/[^a-z0-9-]/g, "-");
        if (body.id) {
          await db.run(
            `UPDATE services
             SET category_id = ?, name_kk = ?, name_ru = ?, description_kk = ?, description_ru = ?,
                 price_kzt = ?, promo_price_kzt = ?, duration_minutes = ?, is_active = ?, updated_at = datetime('now')
             WHERE id = ?`,
            body.categoryId,
            sanitizeText(body.nameKk),
            sanitizeText(body.nameRu),
            sanitizeText(body.descriptionKk || ""),
            sanitizeText(body.descriptionRu || ""),
            Number(body.priceKzt),
            body.promoPriceKzt ? Number(body.promoPriceKzt) : null,
            Number(body.durationMinutes || 30),
            body.isActive ? 1 : 0,
            id
          );
        } else {
          await db.run(
            `INSERT INTO services (
              id, category_id, slug, name_kk, name_ru, description_kk, description_ru, image_url,
              price_kzt, promo_price_kzt, duration_minutes, is_active, is_demo
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0)`,
            id,
            body.categoryId,
            slug,
            sanitizeText(body.nameKk),
            sanitizeText(body.nameRu),
            sanitizeText(body.descriptionKk || ""),
            sanitizeText(body.descriptionRu || ""),
            body.imageUrl || "/images/sugaring-treatment.webp",
            Number(body.priceKzt),
            body.promoPriceKzt ? Number(body.promoPriceKzt) : null,
            Number(body.durationMinutes || 30),
            body.isActive !== false ? 1 : 0
          );
        }
        return NextResponse.json({ ok: true, id });
      }

      case "service.delete": {
        await db.run("UPDATE services SET is_active = 0 WHERE id = ?", String(body.id));
        return NextResponse.json({ ok: true });
      }

      case "zone.update_price": {
        await db.run(
          `UPDATE body_zones
           SET sugaring_price_kzt = ?, wax_price_kzt = ?, laser_price_kzt = ?, skincare_price_kzt = ?, duration_minutes = ?
           WHERE id = ?`,
          Number(body.sugaringPriceKzt),
          Number(body.waxPriceKzt),
          Number(body.laserPriceKzt),
          Number(body.skincarePriceKzt),
          Number(body.durationMinutes),
          String(body.id)
        );
        return NextResponse.json({ ok: true });
      }

      case "staff.upsert": {
        const branch = await db.get<{ id: string }>("SELECT id FROM branches LIMIT 1");
        if (!branch) return NextResponse.json({ error: "Branch missing" }, { status: 400 });
        const id = body.id ? String(body.id) : newId();
        if (body.id) {
          await db.run(
            `UPDATE staff SET full_name = ?, role_title_kk = ?, role_title_ru = ?, experience_years = ?, is_active = ? WHERE id = ?`,
            sanitizeText(body.fullName),
            sanitizeText(body.roleTitleKk),
            sanitizeText(body.roleTitleRu),
            Number(body.experienceYears || 1),
            body.isActive ? 1 : 0,
            id
          );
        } else {
          await db.run(
            `INSERT INTO staff (id, branch_id, full_name, role_title_kk, role_title_ru, bio_kk, bio_ru, experience_years, avatar_url, is_active, is_demo)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, '/images/hero-smooth-skin.webp', 1, 0)`,
            id,
            branch.id,
            sanitizeText(body.fullName),
            sanitizeText(body.roleTitleKk),
            sanitizeText(body.roleTitleRu),
            sanitizeText(body.bioKk || ""),
            sanitizeText(body.bioRu || ""),
            Number(body.experienceYears || 1)
          );
          for (let d = 0; d <= 6; d++) {
            await db.run(
              `INSERT INTO staff_schedules (id, staff_id, day_of_week, is_working, start_time, end_time, is_day_off)
               VALUES (?, ?, ?, 1, '09:00', '20:00', 0)`,
              newId(),
              id,
              d
            );
          }
        }
        return NextResponse.json({ ok: true, id });
      }

      case "promotion.create": {
        const id = newId();
        await db.run(
          `INSERT INTO promotions (id, code, title_kk, title_ru, description_kk, description_ru, discount_type, discount_value, min_order_kzt, is_active, is_demo)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 1, 0)`,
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
        await db.run("UPDATE promotions SET is_active = ? WHERE id = ?", body.isActive ? 1 : 0, String(body.id));
        return NextResponse.json({ ok: true });
      }

      case "review.moderate": {
        await db.run(
          "UPDATE reviews SET status = ?, admin_reply = ? WHERE id = ?",
          body.status,
          body.adminReply ? sanitizeText(body.adminReply) : null,
          String(body.id)
        );
        return NextResponse.json({ ok: true });
      }

      case "site_content.update": {
        await db.run(
          `INSERT INTO site_content (key, value_kk, value_ru, updated_by, updated_at)
           VALUES (?, ?, ?, ?, datetime('now'))
           ON CONFLICT(key) DO UPDATE SET value_kk = excluded.value_kk, value_ru = excluded.value_ru, updated_by = excluded.updated_by, updated_at = datetime('now')`,
          String(body.key),
          String(body.valueKk || ""),
          String(body.valueRu || ""),
          session.userId
        );
        return NextResponse.json({ ok: true });
      }

      case "studio.save_profile": {
        const branch = await db.get<{ id: string }>("SELECT id FROM branches LIMIT 1");
        const studioName = sanitizeText(String(body.studioName || "SÄN STUDIO"));
        const addressKk = sanitizeText(String(body.addressKk || ""));
        const addressRu = sanitizeText(String(body.addressRu || body.addressKk || ""));
        const phone = sanitizeText(String(body.phone || ""));
        const whatsapp = String(body.whatsappNumber || "").replace(/\D/g, "");
        const instagram = sanitizeText(String(body.instagramHandle || ""));
        const gis2Url = String(body.gis2Url || "").trim();
        const openTime = String(body.openTime || "09:00");
        const closeTime = String(body.closeTime || "21:00");
        const workingHoursText = `${openTime} – ${closeTime}`;

        await runInTransaction(async (tx) => {
          if (branch) {
            await tx.run(
              `UPDATE branches
               SET name_kk = ?, name_ru = ?, address_kk = ?, address_ru = ?, phone = ?, whatsapp_number = ?, instagram_handle = ?, open_time = ?, close_time = ?, is_demo = 0
               WHERE id = ?`,
              studioName,
              studioName,
              addressKk,
              addressRu,
              phone,
              whatsapp,
              instagram,
              openTime,
              closeTime,
              branch.id
            );
          } else {
            await tx.run(
              `INSERT INTO branches (id, name_kk, name_ru, city, address_kk, address_ru, phone, whatsapp_number, instagram_handle, open_time, close_time, is_active, is_demo)
               VALUES ('br-main', ?, ?, 'Almaty', ?, ?, ?, ?, ?, ?, ?, 1, 0)`,
              studioName,
              studioName,
              addressKk,
              addressRu,
              phone,
              whatsapp,
              instagram,
              openTime,
              closeTime
            );
          }

          const contentUpdates: Array<[string, string, string]> = [
            ["studio_name", studioName, studioName],
            ["contact_address", addressKk, addressRu],
            ["contact_phone", phone, phone],
            ["contact_whatsapp", whatsapp, whatsapp],
            ["contact_instagram", instagram, instagram],
            ["contact_2gis_url", gis2Url, gis2Url],
            ["working_hours", `Күн сайын ${workingHoursText}`, `Ежедневно ${workingHoursText}`],
          ];

          for (const [k, kk, ru] of contentUpdates) {
            await tx.run(
              `INSERT INTO site_content (key, value_kk, value_ru, updated_by, updated_at)
               VALUES (?, ?, ?, ?, datetime('now'))
               ON CONFLICT(key) DO UPDATE SET value_kk = excluded.value_kk, value_ru = excluded.value_ru, updated_by = excluded.updated_by, updated_at = datetime('now')`,
              k,
              kk,
              ru,
              session.userId
            );
          }

          if (body.ownerName) {
            await tx.run(
              "UPDATE profiles SET full_name = ?, updated_at = datetime('now') WHERE user_id = ?",
              sanitizeText(String(body.ownerName)),
              session.userId
            );
          }
          if (body.ownerEmail) {
            await tx.run(
              "UPDATE users SET email = ?, updated_at = datetime('now') WHERE id = ?",
              String(body.ownerEmail).trim().toLowerCase(),
              session.userId
            );
          }
          if (body.newPassword && String(body.newPassword).length >= 6) {
            await tx.run(
              "UPDATE users SET password_hash = ?, updated_at = datetime('now') WHERE id = ?",
              hashPassword(String(body.newPassword)),
              session.userId
            );
          }
        });

        await writeAuditLog({
          actorId: session.userId,
          actorRole: session.role,
          action: "studio.profile_updated",
          entityType: "branch",
          diff: { studioName, phone, addressKk },
        });
        return NextResponse.json({ ok: true });
      }

      case "staff.deactivate": {
        await db.run("UPDATE staff SET is_active = 0 WHERE id = ?", String(body.id));
        return NextResponse.json({ ok: true });
      }

      case "integration.telegram_test": {
        const res = await sendTelegramAdminAlert("🔔 SÄN Studio Тест", `Күні: ${todayAlmatyDate()} (Asia/Almaty)`);
        return NextResponse.json(res);
      }

      case "user.create": {
        const id = newId();
        const email = String(body.email).trim().toLowerCase();
        await db.run(
          "INSERT INTO users (id, email, phone, password_hash, role, is_active) VALUES (?, ?, ?, ?, ?, 1)",
          id,
          email,
          body.phone ? normalizePhone(body.phone) : null,
          hashPassword(String(body.password)),
          String(body.role)
        );
        await db.run(
          "INSERT INTO profiles (user_id, full_name, preferred_locale) VALUES (?, ?, 'kk')",
          id,
          sanitizeText(body.fullName)
        );
        return NextResponse.json({ ok: true, id }, { status: 201 });
      }

      case "demo.purge": {
        await purgeDemoData();
        return NextResponse.json({ ok: true, demoStats: await getDemoStats() });
      }

      case "demo.restore": {
        await seedDemoDataset();
        return NextResponse.json({ ok: true, demoStats: await getDemoStats() });
      }

      case "backup.export": {
        const tables = ["branches", "staff", "staff_schedules", "services", "body_zones", "customers", "appointments", "holidays", "blocked_slots", "payments", "expenses", "promotions", "reviews", "site_content"];
        const dump: Record<string, unknown[]> = {};
        for (const t of tables) {
          dump[t] = await db.all(`SELECT * FROM ${t}`);
        }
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
