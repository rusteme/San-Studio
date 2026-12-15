import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { getDb, newId } from "@/lib/db";
import { ensureBootstrapped } from "@/lib/db/seed";
import { normalizePhone, sanitizeText } from "@/lib/security";
import { writeAuditLog } from "@/lib/audit";

const createCertSchema = z.object({
  amountKzt: z.number().int().min(5000).max(500000),
  purchaserName: z.string().min(2).max(100),
  purchaserPhone: z.string().min(10).max(30),
  recipientName: z.string().min(2).max(100),
  recipientMessage: z.string().max(300).optional(),
});

export async function GET(req: NextRequest) {
  await ensureBootstrapped();
  const code = new URL(req.url).searchParams.get("code")?.trim().toUpperCase();
  if (!code) return NextResponse.json({ error: "code is required" }, { status: 400 });

  const db = await getDb();
  const cert = await db.get(
    "SELECT code, amount_kzt, remaining_kzt, recipient_name, status, expires_at FROM gift_certificates WHERE code = ?",
    code
  );
  if (!cert) return NextResponse.json({ error: "Certificate not found" }, { status: 404 });
  return NextResponse.json({ certificate: cert });
}

export async function POST(req: NextRequest) {
  await ensureBootstrapped();
  const body = await req.json();
  const parsed = createCertSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: "Validation failed", details: parsed.error.flatten() }, { status: 400 });
  }

  const db = await getDb();
  const id = newId();
  const code = `SAN-GIFT-${Math.floor(100000 + Math.random() * 899999)}`;
  const expiresAt = new Date(Date.now() + 365 * 24 * 60 * 60 * 1000).toISOString();

  await db.run(
    `INSERT INTO gift_certificates (id, code, amount_kzt, remaining_kzt, purchaser_name, purchaser_phone, recipient_name, recipient_message, status, expires_at, is_demo)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'active', ?, 0)`,
    id,
    code,
    parsed.data.amountKzt,
    parsed.data.amountKzt,
    sanitizeText(parsed.data.purchaserName),
    normalizePhone(parsed.data.purchaserPhone),
    sanitizeText(parsed.data.recipientName),
    sanitizeText(parsed.data.recipientMessage || ""),
    expiresAt
  );

  await writeAuditLog({
    actorRole: "customer",
    action: "gift_certificate.purchased",
    entityType: "gift_certificate",
    entityId: id,
    diff: { code, amountKzt: parsed.data.amountKzt },
  });

  return NextResponse.json(
    {
      id,
      code,
      amountKzt: parsed.data.amountKzt,
      expiresAt,
      status: "active",
    },
    { status: 201 }
  );
}
