import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { ensureBootstrapped } from "@/lib/db/seed";
import { getDb } from "@/lib/db";
import { checkRateLimit, signSessionToken, verifyPassword, AppRole } from "@/lib/security";
import { ADMIN_COOKIE_NAME, getAdminSessionFromRequest, getAllowedModules } from "@/lib/rbac";
import { writeAuditLog } from "@/lib/audit";

const loginSchema = z.object({
  email: z.string().email(),
  password: z.string().min(6).max(128),
});

export async function GET(req: NextRequest) {
  ensureBootstrapped();
  const session = getAdminSessionFromRequest(req);
  if (!session) return NextResponse.json({ authenticated: false });
  return NextResponse.json({
    authenticated: true,
    session,
    allowedModules: getAllowedModules(session.role),
  });
}

export async function POST(req: NextRequest) {
  ensureBootstrapped();
  if(req.headers.get("origin")!==req.nextUrl.origin) return NextResponse.json({error:"Forbidden"},{status:403});
  const ip = req.headers.get("cf-connecting-ip") || "local";
  const rate = checkRateLimit(`admin-login:${ip}`, 10, 10 * 60_000);
  if (!rate.allowed) {
    return NextResponse.json({ error: "Too many login attempts", retryAfterSec: rate.retryAfterSec }, { status: 429 });
  }

  const body = await req.json().catch(()=>null);
  const parsed = loginSchema.safeParse(body);
  if (!parsed.success) return NextResponse.json({ error: "Invalid email or password format" }, { status: 400 });

  const db = getDb();
  const user = db
    .prepare(
      `SELECT u.*, p.full_name, s.id as staff_id
       FROM users u
       LEFT JOIN profiles p ON p.user_id = u.id
       LEFT JOIN staff s ON s.user_id = u.id
       WHERE u.email = ? AND u.role != 'customer' AND u.is_active = 1`
    )
    .get(parsed.data.email.trim().toLowerCase()) as
    | { id: string; email: string; password_hash: string; role: AppRole; full_name: string | null; staff_id: string | null }
    | undefined;

  if (!user || !user.password_hash || !verifyPassword(parsed.data.password, user.password_hash)) {
    return NextResponse.json({ error: "Қате логин немесе құпия сөз / Неверный логин или пароль" }, { status: 401 });
  }

  db.prepare("UPDATE users SET last_login_at = datetime('now') WHERE id = ?").run(user.id);

  const token = signSessionToken({
    userId: user.id,
    role: user.role,
    name: user.full_name || user.email,
    staffId: user.staff_id || undefined,
  }, 8*3600);

  writeAuditLog({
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
    sameSite: "strict",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: 8*3600,
  });
  return res;
}

export async function DELETE(req: NextRequest) {
  if(req.headers.get("origin")!==req.nextUrl.origin) return NextResponse.json({error:"Forbidden"},{status:403});
  const session = getAdminSessionFromRequest(req);
  if (session) {
    writeAuditLog({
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
