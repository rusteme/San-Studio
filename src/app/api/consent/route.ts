import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { getDb, newId } from "@/lib/db";
import { ensureBootstrapped } from "@/lib/db/seed";
import { hashSensitiveValue } from "@/lib/security";

const consentSchema = z.object({
  consentType: z.enum(["privacy_policy", "booking_terms", "analytics_cookies", "marketing"]),
  granted: z.boolean(),
  phone: z.string().optional(),
});

export async function POST(req: NextRequest) {
  await ensureBootstrapped();
  const body = await req.json();
  const parsed = consentSchema.safeParse(body);
  if (!parsed.success) return NextResponse.json({ error: "Invalid consent payload" }, { status: 400 });

  const ip = req.headers.get("x-forwarded-for")?.split(",")[0] || "local";
  const ua = (req.headers.get("user-agent") || "").slice(0, 200);
  const db = await getDb();

  await db.run(
    `INSERT INTO consent_records (id, phone, consent_type, granted, policy_version, ip_hash, user_agent)
     VALUES (?, ?, ?, ?, '2026.1', ?, ?)`,
    newId(),
    parsed.data.phone || null,
    parsed.data.consentType,
    parsed.data.granted ? 1 : 0,
    hashSensitiveValue(ip),
    ua
  );

  return NextResponse.json({ ok: true });
}
