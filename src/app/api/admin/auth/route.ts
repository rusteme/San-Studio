import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { ensureBootstrapped } from "@/lib/db/seed";
import { getDb } from "@/lib/db";
import { checkRateLimit, signSessionToken, verifyPassword, AppRole } from "@/lib/security";
import { ADMIN_COOKIE_NAME, getAdminSessionFromRequest, getAllowedModules } from "@/lib/rbac";
import { writeAuditLog } from "@/lib/audit";

const loginSchema = z.object({
  email: z.string().email(),
  password: z.string().min(6),
});

export async function GET(req: NextRequest) {
  await ensureBootstrapped();
  const session = getAdminSessionFromRequest(req);
  if (!session) return NextResponse.json({ authenticated: false });
  return NextResponse.json({
    authenticated: true,
    session,
    allowedModules: getAllowedModules(session.role),
  });
}

export async function POST(req: NextRequest) {
  await ensureBootstrapped();
  const ip = req.headers.get("x-forwarded-for")?.split(",")[0] || "local";
  const rate = checkRateLimit(`admin-login:${ip}`, 10, 10 * 60_000);
  if (!rate.allowed) {
    return NextResponse.json({ error: "Too many login attempts", retryAfterSec: rate.retryAfterSec }, { status: 429 });
  }

  const body = await req.json();
  const parsed = loginSchema.safeParse(body);
  if (!parsed.success) return NextResponse.json({ error: "Invalid email or password format" }, { status: 400 });

  const db = await getDb();
  const user = await db.get<{
    id: string;
    email: string;
    password_hash: string;
    role: AppRole;
    full_name: string | null;
    staff_id: string | null;
  }>(
    `SELECT u.*, p.full_name, s.id as staff_id
     FROM users u
     LEFT JOIN profiles p ON p.user_id = u.id
     LEFT JOIN staff s ON s.user_id = u.id
     WHERE u.email = ? AND u.role != 'customer' AND u.is_active = 1`,
    parsed.data.email.trim().toLowerCase()
  );

  if (!user || !user.password_hash || !verifyPassword(parsed.data.password, user.password_hash)) {
    return NextResponse.json({ error: "Қате логин немесе құпия сөз / Неверный логин или пароль" }, { status: 401 });
  }

  await db.run("UPDATE users SET last_login_at = datetime('now') WHERE id = ?", user.id);

  const token = signSessionToken({
    userId: user.id,
    role: user.role,
    name: user.full_name || user.email,
    staffId: user.staff_id || undefined,
  });

  await writeAuditLog({
    actorId: user.id,
    actorRole: user.role,
    action: "admin.login",
    entityType: "user",
    entityId: user.id,
    ip,
  });

  const res = NextResponse.json({
    ok: true,
    role: user.role,
    name: user.full_name || user.email,
    allowedModules: getAllowedModules(user.role),
  });
  res.cookies.set(ADMIN_COOKIE_NAME, token, {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: 60 * 60 * 24 * 7,
  });
  return res;
}

export async function DELETE(req: NextRequest) {
  const session = getAdminSessionFromRequest(req);
  if (session) {
    await writeAuditLog({
      actorId: session.userId,
      actorRole: session.role,
      action: "admin.logout",
      entityType: "user",
      entityId: session.userId,
    });
  }
  const res = NextResponse.json({ ok: true });
  res.cookies.delete(ADMIN_COOKIE_NAME);
  return res;
}
