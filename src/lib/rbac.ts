import { getDb } from "./db";
import { cookies } from "next/headers";
import { NextRequest } from "next/server";
import { AppRole, SessionPayload, verifySessionToken } from "./security";

export const ADMIN_COOKIE_NAME = "san_admin_session";
export const CLIENT_COOKIE_NAME = "san_client_session";

export type AdminModule =
  | "dashboard"
  | "calendar"
  | "appointments"
  | "customers"
  | "staff"
  | "services"
  | "pricing"
  | "packages"
  | "finance"
  | "promotions"
  | "reviews"
  | "content"
  | "integrations"
  | "settings"
  | "audit_logs";

const ROLE_MODULES: Record<AppRole, AdminModule[]> = {
  owner: [
    "dashboard",
    "calendar",
    "appointments",
    "customers",
    "staff",
    "services",
    "pricing",
    "packages",
    "finance",
    "promotions",
    "reviews",
    "content",
    "integrations",
    "settings",
    "audit_logs",
  ],
  administrator: [
    "dashboard",
    "calendar",
    "appointments",
    "customers",
    "staff",
    "services",
    "pricing",
    "packages",
    "promotions",
    "reviews",
    "content",
  ],
  specialist: ["dashboard", "calendar", "appointments", "services", "reviews"],
  accountant: ["dashboard", "appointments", "finance", "audit_logs"],
  customer: [],
};

const WRITE_MODULES: Record<AppRole, AdminModule[]> = {
  owner: ROLE_MODULES.owner,
  administrator: [
    "calendar",
    "appointments",
    "customers",
    "staff",
    "services",
    "pricing",
    "packages",
    "promotions",
    "reviews",
    "content",
  ],
  specialist: ["appointments", "calendar"],
  accountant: ["finance"],
  customer: [],
};

export function getAllowedModules(role: AppRole): AdminModule[] {
  return ROLE_MODULES[role] || [];
}

export function canReadModule(role: AppRole, mod: AdminModule): boolean {
  return (ROLE_MODULES[role] || []).includes(mod);
}

export function canWriteModule(role: AppRole, mod: AdminModule): boolean {
  return (WRITE_MODULES[role] || []).includes(mod);
}

export async function getAdminSessionFromCookies(): Promise<SessionPayload | null> {
  const store = await cookies();
  const token = store.get(ADMIN_COOKIE_NAME)?.value;
  const session = verifySessionToken(token);
  if (!session || session.role === "customer" || !getDb().prepare("SELECT id FROM users WHERE id=? AND role=? AND is_active=1").get(session.userId,session.role)) return null;
  return session;
}

export function getAdminSessionFromRequest(req: NextRequest): SessionPayload | null {
  const token = req.cookies.get(ADMIN_COOKIE_NAME)?.value;
  const session = verifySessionToken(token);
  if (!session || session.role === "customer" || !getDb().prepare("SELECT id FROM users WHERE id=? AND role=? AND is_active=1").get(session.userId,session.role)) return null;
  return session;
}
