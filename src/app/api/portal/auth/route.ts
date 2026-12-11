import crypto from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { ensureBootstrapped } from "@/lib/db/seed";
import { getDb, newId } from "@/lib/db";
import {
  checkRateLimit,
  hashSensitiveValue,
  normalizePhone,
  signSessionToken,
} from "@/lib/security";
import { CLIENT_COOKIE_NAME, getClientSessionFromRequest } from "@/lib/rbac";
import { sendWhatsAppBusinessMessage } from "@/lib/integrations/service";

const requestOtpSchema = z.object({
  action: z.literal("request"),
  phone: z.string().min(10).max(30),
  fullName: z.string().max(100).optional(),
});

const verifyOtpSchema = z.object({
  action: z.literal("verify"),
  phone: z.string().min(10).max(30),
  code: z.string().regex(/^\d{6}$/),
  fullName: z.string().max(100).optional(),
});

export async function GET(req: NextRequest) {
  ensureBootstrapped();
  const session = getClientSessionFromRequest(req);
  if (!session) return NextResponse.json({ authenticated: false });
  return NextResponse.json({ authenticated: true, session });
}

export async function POST(req: NextRequest) {
  ensureBootstrapped();
  const ip = req.headers.get("x-forwarded-for")?.split(",")[0] || "local";
  const body = await req.json();

  if (body?.action === "request") {
    const parsed = requestOtpSchema.safeParse(body);
    if (!parsed.success) return NextResponse.json({ error: "Телефон нөмірі қате" }, { status: 400 });

    const phone = normalizePhone(parsed.data.phone);
    const rate = checkRateLimit(`otp:${ip}:${phone}`, 5, 10 * 60_000);
    if (!rate.allowed) {
      return NextResponse.json({ error: "Тым көп сұраныс. Кейінірек көріңіз", retryAfterSec: rate.retryAfterSec }, { status: 429 });
    }

    const code = String(crypto.randomInt(100000, 999999));
    const codeHash = hashSensitiveValue(`${phone}:${code}`);
    const expiresAt = new Date(Date.now() + 10 * 60_000).toISOString();

    const db = getDb();
    db.prepare("INSERT INTO otp_codes (id, phone, code_hash, expires_at) VALUES (?, ?, ?, ?)").run(
      newId(),
      phone,
      codeHash,
      expiresAt
    );

    const waResult = await sendWhatsAppBusinessMessage(phone, `SÄN Studio кіру коды / Код входа: ${code}`);

    return NextResponse.json({
      ok: true,
      phone,
      delivery: waResult.sent ? "whatsapp" : "not_configured_local_otp",
      // Only expose verification helper when external SMS/WhatsApp provider is not configured
      previewCode: waResult.sent ? undefined : code,
    });
  }

  if (body?.action === "verify") {
    const parsed = verifyOtpSchema.safeParse(body);
    if (!parsed.success) return NextResponse.json({ error: "6 таңбалы кодты енгізіңіз" }, { status: 400 });

    const phone = normalizePhone(parsed.data.phone);
    const db = getDb();
    const record = db
      .prepare("SELECT * FROM otp_codes WHERE phone = ? AND consumed = 0 ORDER BY created_at DESC LIMIT 1")
      .get(phone) as
      | { id: string; code_hash: string; expires_at: string; attempts: number }
      | undefined;

    if (!record || new Date(record.expires_at).getTime() < Date.now() || record.attempts >= 5) {
      return NextResponse.json({ error: "Код мерзімі өткен немесе жарамсыз" }, { status: 401 });
    }

    const expectedHash = hashSensitiveValue(`${phone}:${parsed.data.code}`);
    if (record.code_hash !== expectedHash) {
      db.prepare("UPDATE otp_codes SET attempts = attempts + 1 WHERE id = ?").run(record.id);
      return NextResponse.json({ error: "Растау коды қате / Неверный код" }, { status: 401 });
    }

    db.prepare("UPDATE otp_codes SET consumed = 1 WHERE id = ?").run(record.id);

    // Find or create customer + user
    let customer = db.prepare("SELECT * FROM customers WHERE phone = ?").get(phone) as
      | { id: string; user_id: string | null; full_name: string }
      | undefined;

    if (!customer) {
      const custId = newId();
      const usrId = newId();
      const name = (parsed.data.fullName || "Қонақ / Гость").trim();
      db.prepare("INSERT OR IGNORE INTO users (id, phone, role, is_active) VALUES (?, ?, 'customer', 1)").run(usrId, phone);
      db.prepare("INSERT INTO customers (id, user_id, full_name, phone, is_demo) VALUES (?, ?, ?, ?, 0)").run(
        custId,
        usrId,
        name,
        phone
      );
      customer = { id: custId, user_id: usrId, full_name: name };
    }

    const token = signSessionToken({
      userId: customer.user_id || customer.id,
      customerId: customer.id,
      role: "customer",
      name: customer.full_name,
    });

    const res = NextResponse.json({
      ok: true,
      customerId: customer.id,
      name: customer.full_name,
    });
    res.cookies.set(CLIENT_COOKIE_NAME, token, {
      httpOnly: true,
      sameSite: "lax",
      secure: process.env.NODE_ENV === "production",
      path: "/",
      maxAge: 60 * 60 * 24 * 14,
    });
    return res;
  }

  return NextResponse.json({ error: "Unsupported action" }, { status: 400 });
}

export async function DELETE() {
  const res = NextResponse.json({ ok: true });
  res.cookies.delete(CLIENT_COOKIE_NAME);
  return res;
}
