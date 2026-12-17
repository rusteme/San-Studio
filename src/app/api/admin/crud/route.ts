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
import {saveWeek,commitments,clock,dateOK} from "@/lib/schedule";
import { todayAlmatyDate,timeToMinutes } from "@/lib/timezone";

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

  const own=session.role==="specialist"?session.userId:null;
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
             WHERE (? IS NULL OR st.user_id=?)
             ORDER BY a.start_at DESC
             LIMIT 200`
          )
          .all(own,own),
        blockedSlots: db
          .prepare(
            `SELECT b.*, st.full_name as staff_name
             FROM blocked_slots b
             JOIN staff st ON st.id = b.staff_id
             WHERE (? IS NULL OR st.user_id=?)
             ORDER BY b.block_date DESC, b.start_time ASC`
          )
          .all(own,own),
        holidays: db.prepare("SELECT * FROM holidays ORDER BY holiday_date ASC").all(),
        staff: db.prepare("SELECT id, full_name FROM staff WHERE is_active = 1 AND (? IS NULL OR user_id=?)").all(own,own),
        settings: db
          .prepare("SELECT key, value_kk FROM site_content WHERE key IN ('slot_interval_minutes', 'prep_buffer_minutes')")
          .all(),
      });
    case "customers":
      return NextResponse.json({ items: db.prepare("SELECT * FROM customers ORDER BY created_at DESC LIMIT 200").all() });
    case "staff":
      return NextResponse.json({
        items: db.prepare("SELECT * FROM staff ORDER BY full_name ASC").all(),
        schedules: db.prepare("SELECT * FROM staff_schedules ORDER BY staff_id, day_of_week ASC").all(),
        breaks: db.prepare("SELECT * FROM staff_breaks").all(),
      });
    case "services":
      return NextResponse.json({
        staff: db.prepare("SELECT id,full_name FROM staff WHERE is_active=1 ORDER BY full_name").all(),
        categories: db.prepare("SELECT * FROM service_categories ORDER BY sort_order ASC").all(),
        items: db.prepare("SELECT * FROM services ORDER BY created_at ASC").all(),
      });
    case "body_zones":
      return NextResponse.json({ items: db.prepare("SELECT * FROM body_zones ORDER BY sort_order ASC").all() });
    case "packages":
      return NextResponse.json({ items: db.prepare("SELECT * FROM packages").all() });
    case "payments":
      return NextResponse.json({
        whatsapp:db.prepare(`SELECT b.id,b.start_time,b.block_date,st.full_name,w.amount_kzt,w.method FROM blocked_slots b JOIN staff st ON st.id=b.staff_id LEFT JOIN whatsapp_receipts w ON w.block_id=b.id WHERE b.reason='WhatsApp booking' AND b.block_date<=? ORDER BY b.block_date DESC,b.start_time DESC LIMIT 250`).all(todayAlmatyDate()),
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
    case "promotions":
      return NextResponse.json({ items: db.prepare("SELECT * FROM promotions ORDER BY valid_from DESC").all() });
    case "reviews":
      return NextResponse.json({ items: db.prepare("SELECT * FROM reviews ORDER BY created_at DESC").all() });
    case "site_content":
      return NextResponse.json({
        items: db.prepare("SELECT * FROM site_content ORDER BY key ASC").all(),
        branch: db.prepare("SELECT * FROM branches WHERE is_active = 1 LIMIT 1").get(),
        ownerUser: db
          .prepare(
            `SELECT u.id, u.email, p.full_name
             FROM users u
             LEFT JOIN profiles p ON p.user_id = u.id
             WHERE u.id = ?`
          )
          .get(session.userId),
      });
    case "integrations":
      return NextResponse.json({
        items: (["whatsapp", "telegram", "google_calendar", "google_sheets", "ga4", "meta_pixel"] as const).map((p) =>
          getIntegrationState(p)
        ),
        notifications: db.prepare("SELECT * FROM notifications ORDER BY created_at DESC LIMIT 30").all(),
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
      return NextResponse.json({ items: db.prepare("SELECT * FROM audit_logs ORDER BY created_at DESC LIMIT 150").all() });
    default:
      return NextResponse.json({ items: [] });
  }
}

export async function POST(req: NextRequest) {
  ensureBootstrapped();
  const session = getAdminSessionFromRequest(req);
  if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const body = await req.json().catch(()=>null);
  const action = String(body?.action || "");
  const mod = String(body?.module || "") as AdminModule;

  const modules:Record<string,AdminModule>={
    appointment:"appointments",calendar:"calendar",payment:"finance",expense:"finance",service:"services",
    zone:"pricing",staff:"staff",promotion:"promotions",review:"reviews",site_content:"content",studio:"content",
    integration:"integrations",user:"settings",demo:"settings"
  };
  if (req.headers.get("origin")!==req.nextUrl.origin || !mod || modules[action.split(".")[0]]!==mod || !canWriteModule(session.role, mod)) {
    return NextResponse.json({ error: `Forbidden: write permission required for ${mod}` }, { status: 403 });
  }

  const db = getDb();

  if(session.role==="specialist" && (mod!=="appointments" || !db.prepare("SELECT a.id FROM appointments a JOIN staff s ON s.id=a.staff_id WHERE a.id=? AND s.user_id=? AND s.is_active=1").get(String(body.id),session.userId))) return NextResponse.json({error:"Forbidden"},{status:403});
  try {
    if(action.startsWith("demo.")&&(globalThis.getSanStudioStorage||process.env.NODE_ENV==="production"))return NextResponse.json({error:"Production қорғалған"},{status:403});
    switch (action) {
      case "appointment.status": {
        updateAppointmentStatusTransactional({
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
        const res = rescheduleAppointmentTransactional({
          appointmentId: String(body.id),
          date: String(body.date),
          time: String(body.time),
          actorId: session.userId,
          actorRole: session.role,
        });
        return NextResponse.json({ ok: true, ...res });
      }

      case "staff.schedule": {
        saveWeek(String(body.staffId),body.week);
        writeAuditLog({actorId:session.userId,actorRole:session.role,action,entityType:"staff",entityId:body.staffId});
        return NextResponse.json({ok:true});
      }
      case "calendar.block_slot": {
        if(!dateOK(body.blockDate)||!clock(body.startTime)||!clock(body.endTime)||body.endTime<=body.startTime||body.blockDate<todayAlmatyDate()||typeof body.staffId!=="string"||sanitizeText(String(body.reason||""))==="WhatsApp booking")throw new BookingError("Уақыт қате",400,"INVALID_RANGE");
        if(commitments(body.staffId,body.blockDate).some(b=>b.start<body.endTime&&timeToMinutes(b.finish)+b.buffer>timeToMinutes(body.startTime))||db.prepare("SELECT id FROM blocked_slots WHERE staff_id=? AND block_date=? AND start_time<? AND end_time>?").get(body.staffId,body.blockDate,body.endTime,body.startTime))throw new BookingError("Бұл аралықта жазылу бар",409,"CONFLICT");
        const id = newId();
        db.prepare(
          `INSERT INTO blocked_slots (id, staff_id, block_date, start_time, end_time, block_type, reason)
           VALUES (?, ?, ?, ?, ?, ?, ?)`
        ).run(
          id,
          String(body.staffId),
          String(body.blockDate),
          String(body.startTime),
          String(body.endTime),
          body.blockType === "personal" ? "personal" : "manual_block",
          sanitizeText(body.reason || "Уақыт жабық / Закрыто")
        );
        writeAuditLog({ actorId: session.userId, actorRole: session.role, action: "calendar.slot_blocked", entityType: "blocked_slot", entityId: id });
        return NextResponse.json({ ok: true, id }, { status: 201 });
      }

      case "calendar.unblock_slot": {
        db.prepare("DELETE FROM blocked_slots WHERE id = ? AND coalesce(reason,'')!='WhatsApp booking'").run(String(body.id));
        return NextResponse.json({ ok: true });
      }

      case "calendar.add_holiday": {
        if(!dateOK(body.holidayDate)||body.holidayDate<todayAlmatyDate())throw new BookingError("Күн қате",400,"INVALID_DATE");
        if(commitments(null,body.holidayDate).length)throw new BookingError("Бұл күні жазылу бар",409,"CONFLICT");
        const id = newId();
        db.prepare(
          `INSERT OR REPLACE INTO holidays (id, holiday_date, title_kk, title_ru, is_active)
           VALUES (?, ?, ?, ?, 1)`
        ).run(id, String(body.holidayDate), sanitizeText(body.titleKk), sanitizeText(body.titleRu || body.titleKk));
        return NextResponse.json({ ok: true, id }, { status: 201 });
      }

      case "calendar.remove_holiday": {
        db.prepare("DELETE FROM holidays WHERE id = ?").run(String(body.id));
        return NextResponse.json({ ok: true });
      }

      case "calendar.update_settings": {
        const interval = body.slotIntervalMinutes === 15 ? "15" : "30";
        const buffer = String(Math.max(0, Math.min(60, Number(body.prepBufferMinutes || 0))));
        db.prepare(
          `INSERT OR REPLACE INTO site_content (key, value_kk, value_ru, updated_by, updated_at)
           VALUES ('slot_interval_minutes', ?, ?, ?, datetime('now'))`
        ).run(interval, interval, session.userId);
        db.prepare(
          `INSERT OR REPLACE INTO site_content (key, value_kk, value_ru, updated_by, updated_at)
           VALUES ('prep_buffer_minutes', ?, ?, ?, datetime('now'))`
        ).run(buffer, buffer, session.userId);
        writeAuditLog({ actorId: session.userId, actorRole: session.role, action: "calendar.settings_updated", entityType: "site_content", diff: { interval, buffer } });
        return NextResponse.json({ ok: true });
      }

      case "payment.whatsapp": {
        const {id,amountKzt,method}=body;
        if(typeof id!=="string"||!Number.isSafeInteger(amountKzt)||amountKzt<=0||amountKzt>100000000||!["kaspi","card","cash"].includes(method))throw new BookingError("Сома немесе төлем түрі қате",400,"INVALID_PAYMENT");
        runInTransaction(tx=>{
         const block=tx.prepare("SELECT id FROM blocked_slots WHERE id=? AND reason='WhatsApp booking' AND block_date<=?").get(id,todayAlmatyDate());
         if(!block||tx.prepare("SELECT block_id FROM whatsapp_receipts WHERE block_id=?").get(id))throw new BookingError("Жазылу жоқ немесе төлем бұрын тіркелген",409,"DUPLICATE");
         tx.prepare("INSERT INTO whatsapp_receipts(block_id,amount_kzt,method,recorded_by) VALUES (?,?,?,?)").run(id,amountKzt,method,session.userId);
         writeAuditLog({actorId:session.userId,actorRole:session.role,action,entityType:"blocked_slot",entityId:id,diff:{amountKzt,method}});
        });
        return NextResponse.json({ok:true},{status:201});
      }
      case "payment.record": {
        const apt = db
          .prepare("SELECT id, customer_id, total_kzt, booking_code FROM appointments WHERE id = ? AND is_demo=0 AND status NOT IN ('cancelled','no_show')")
          .get(String(body.appointmentId)) as
          | { id: string; customer_id: string; total_kzt: number; booking_code: string }
          | undefined;
        if (!apt) return NextResponse.json({ error: "Appointment not found" }, { status: 404 });

        const amount = Number(body.amountKzt ?? apt.total_kzt);
        const method = String(body.method || "kaspi");
        if(!Number.isSafeInteger(amount)||amount<=0||!["kaspi","card","cash","membership","gift_certificate"].includes(method)) return NextResponse.json({error:"Төлем қате"},{status:400});
        const paid=db.prepare("SELECT coalesce(sum(amount_kzt),0) paid FROM payments WHERE appointment_id=? AND status='confirmed' AND is_demo=0").get(apt.id) as {paid:number};
        if(paid.paid+amount>apt.total_kzt) return NextResponse.json({error:"Төлем қалдықтан артық"},{status:409});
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
        const day=String(body.expenseDate||todayAlmatyDate());
        if(!/^20\d\d-\d\d-\d\d$/.test(day)||!Number.isFinite(Date.parse(day))||!new Date(day).toISOString().startsWith(day)||!Number.isSafeInteger(Number(body.amountKzt))||Number(body.amountKzt)<=0||!String(body.title||"").trim()) return NextResponse.json({error:"Шығыс қате"},{status:400});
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
        return NextResponse.json({ ok: true, id }, { status: 201 });
      }

      case "service.upsert": {
        if(body.staffIds!==undefined&&(!Array.isArray(body.staffIds)||body.staffIds.some((x:unknown)=>typeof x!=="string"||!db.prepare("SELECT id FROM staff WHERE id=? AND is_active=1").get(x))))throw new BookingError("Маман қате",400,"INVALID_STAFF");
        const price=Number(body.priceKzt),promo=body.promoPriceKzt==null?null:Number(body.promoPriceKzt),duration=Number(body.durationMinutes);
        if(!Number.isSafeInteger(price)||price<0||body.priceKzt==null||body.priceKzt===""||(promo!==null&&(!Number.isSafeInteger(promo)||promo<0||promo>price))||!Number.isInteger(duration)||duration<1||duration>720||![body.nameKk,body.nameRu].every(v=>typeof v==="string"&&sanitizeText(v).length>0&&v.length<=160)||typeof body.categoryId!=="string"||!db.prepare("SELECT id FROM service_categories WHERE id=?").get(body.categoryId))throw new BookingError("Атауын, бағасын және ұзақтығын тексеріңіз",400,"INVALID_SERVICE");
        if(body.id&&!db.prepare("SELECT id FROM services WHERE id=?").get(String(body.id)))throw new BookingError("Қызмет табылмады",404,"MISSING_SERVICE");
        if(body.imageUrl!=null&&(typeof body.imageUrl!=="string"||!/^\/api\/media\?id=[a-f0-9-]{36}$/.test(body.imageUrl)))throw new BookingError("Сурет қате",400,"INVALID_IMAGE");
        const id = body.id ? String(body.id) : newId();
        const slug = String(body.slug || `service-${Date.now()}`).toLowerCase().replace(/[^a-z0-9-]/g, "-");
        if (body.id) {
          db.prepare(
            `UPDATE services
             SET category_id = ?, name_kk = ?, name_ru = ?, description_kk = ?, description_ru = ?,
                 price_kzt = ?, promo_price_kzt = ?, duration_minutes = ?, is_active = ?, updated_at = datetime('now')
             WHERE id = ?`
          ).run(
            body.categoryId,
            sanitizeText(body.nameKk),
            sanitizeText(body.nameRu),
            sanitizeText(body.descriptionKk || ""),
            sanitizeText(body.descriptionRu || ""),
            Number(body.priceKzt),
            promo,
            Number(body.durationMinutes || 30),
            body.isActive ? 1 : 0,
            id
          );
        } else {
          db.prepare(
            `INSERT INTO services (
              id, category_id, slug, name_kk, name_ru, description_kk, description_ru, image_url,
              price_kzt, promo_price_kzt, duration_minutes, is_active, is_demo
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0)`
          ).run(
            id,
            body.categoryId,
            slug,
            sanitizeText(body.nameKk),
            sanitizeText(body.nameRu),
            sanitizeText(body.descriptionKk || ""),
            sanitizeText(body.descriptionRu || ""),
            body.imageUrl || "/studio/studio.webp",
            Number(body.priceKzt),
            promo,
            Number(body.durationMinutes || 30),
            body.isActive !== false ? 1 : 0
          );
        }
        if(body.staffIds!==undefined)db.prepare("UPDATE services SET specialist_ids_json=? WHERE id=?").run(JSON.stringify(body.staffIds),id);
        if(body.id&&body.imageUrl!==undefined)db.prepare("UPDATE services SET image_url=? WHERE id=?").run(body.imageUrl||"/studio/studio.webp",id);
        writeAuditLog({actorRole:session.role,actorId:session.userId,action,entityType:"service",entityId:id});
        return NextResponse.json({ ok: true, id });
      }

      case "service.delete": {
        db.prepare("UPDATE services SET is_active = 0 WHERE id = ?").run(String(body.id));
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
        return NextResponse.json({ ok: true });
      }

      case "staff.upsert": {
        if(body.id&&!body.isActive&&commitments(String(body.id)).length)throw new BookingError("Маманның алдағы жазылуларын ауыстырыңыз",409,"CONFLICT");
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
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, '/images/hero-smooth-skin.webp', 1, 0)`
          ).run(id, branch.id, sanitizeText(body.fullName), sanitizeText(body.roleTitleKk), sanitizeText(body.roleTitleRu), sanitizeText(body.bioKk || ""), sanitizeText(body.bioRu || ""), Number(body.experienceYears || 1));
          for (let d = 0; d <= 6; d++) {
            db.prepare(
              `INSERT INTO staff_schedules (id, staff_id, day_of_week, is_working, start_time, end_time, is_day_off)
               VALUES (?, ?, ?, 1, '09:00', '20:00', 0)`
            ).run(newId(), id, d);
          }
        }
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
        return NextResponse.json({ ok: true });
      }

      case "studio.save_profile": {
        const branch = db.prepare("SELECT id FROM branches LIMIT 1").get() as { id: string } | undefined;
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

        runInTransaction((tx) => {
          if (branch) {
            tx.prepare(
              `UPDATE branches
               SET name_kk = ?, name_ru = ?, address_kk = ?, address_ru = ?, phone = ?, whatsapp_number = ?, instagram_handle = ?, open_time = ?, close_time = ?, is_demo = 0
               WHERE id = ?`
            ).run(studioName, studioName, addressKk, addressRu, phone, whatsapp, instagram, openTime, closeTime, branch.id);
          } else {
            tx.prepare(
              `INSERT INTO branches (id, name_kk, name_ru, city, address_kk, address_ru, phone, whatsapp_number, instagram_handle, open_time, close_time, is_active, is_demo)
               VALUES ('br-main', ?, ?, 'Almaty', ?, ?, ?, ?, ?, ?, ?, 1, 0)`
            ).run(studioName, studioName, addressKk, addressRu, phone, whatsapp, instagram, openTime, closeTime);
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
            tx.prepare(
              `INSERT INTO site_content (key, value_kk, value_ru, updated_by, updated_at)
               VALUES (?, ?, ?, ?, datetime('now'))
               ON CONFLICT(key) DO UPDATE SET value_kk = excluded.value_kk, value_ru = excluded.value_ru, updated_by = excluded.updated_by, updated_at = datetime('now')`
            ).run(k, kk, ru, session.userId);
          }

          if (body.ownerName) {
            tx.prepare("UPDATE profiles SET full_name = ?, updated_at = datetime('now') WHERE user_id = ?").run(
              sanitizeText(String(body.ownerName)),
              session.userId
            );
          }
          if (body.ownerEmail) {
            tx.prepare("UPDATE users SET email = ?, updated_at = datetime('now') WHERE id = ?").run(
              String(body.ownerEmail).trim().toLowerCase(),
              session.userId
            );
          }
          if (body.newPassword && String(body.newPassword).length >= 6) {
            tx.prepare("UPDATE users SET password_hash = ?, updated_at = datetime('now') WHERE id = ?").run(
              hashPassword(String(body.newPassword)),
              session.userId
            );
          }
        });

        writeAuditLog({
          actorId: session.userId,
          actorRole: session.role,
          action: "studio.profile_updated",
          entityType: "branch",
          diff: { studioName, phone, addressKk },
        });
        return NextResponse.json({ ok: true });
      }

      case "staff.deactivate": {
        if(commitments(String(body.id)).length)throw new BookingError("Маманның алдағы жазылуларын ауыстырыңыз",409,"CONFLICT");
        db.prepare("UPDATE staff SET is_active = 0 WHERE id = ?").run(String(body.id));
        return NextResponse.json({ ok: true });
      }

      case "integration.telegram_test": {
        const res = await sendTelegramAdminAlert("🔔 SÄN Studio Тест", `Күні: ${todayAlmatyDate()} (Asia/Almaty)`);
        return NextResponse.json(res);
      }

      case "user.create": {
        if(typeof body.password!=="string"||body.password.length<16||body.password.length>128) return NextResponse.json({error:"Құпиясөз 16–128 таңба болуы керек"},{status:400});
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
        return NextResponse.json({ ok: true, id }, { status: 201 });
      }

      case "demo.purge": {
        purgeDemoData();
        return NextResponse.json({ ok: true, demoStats: getDemoStats() });
      }

      case "demo.restore": {
        seedDemoDataset();
        return NextResponse.json({ ok: true, demoStats: getDemoStats() });
      }

      default:
        return NextResponse.json({ error: `Unknown action: ${action}` }, { status: 400 });
    }
  } catch (err) {
    if (err instanceof BookingError) {
      return NextResponse.json({ error: err.message, code: err.code }, { status: err.status });
    }
    return NextResponse.json({ error: "Server error" }, { status: 500 });
  }
}
