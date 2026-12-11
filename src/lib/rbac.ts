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
  | "memberships"
  | "loyalty"
  | "finance"
  | "inventory"
  | "promotions"
  | "gift_certificates"
  | "reviews"
  | "content"
  | "crm"
  | "automation"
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
    "memberships",
    "loyalty",
    "finance",
    "inventory",
    "promotions",
    "gift_certificates",
    "reviews",
    "content",
    "crm",
    "automation",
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
    "memberships",
    "loyalty",
    "inventory",
    "promotions",
    "gift_certificates",
    "reviews",
    "content",
    "crm",
    "automation",
  ],
  specialist: ["dashboard", "calendar", "appointments", "customers", "services", "reviews"],
  accountant: ["dashboard", "appointments", "finance", "inventory", "gift_certificates", "audit_logs"],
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
    "memberships",
    "loyalty",
    "inventory",
    "promotions",
    "gift_certificates",
    "reviews",
    "content",
    "crm",
    "automation",
  ],
  specialist: ["appointments"],
  accountant: ["finance", "inventory"],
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
  if (!session || session.role === "customer") return null;
  return session;
}

export async function getClientSessionFromCookies(): Promise<SessionPayload | null> {
  const store = await cookies();
  const token = store.get(CLIENT_COOKIE_NAME)?.value;
  const session = verifySessionToken(token);
  if (!session || session.role !== "customer") return null;
  return session;
}

export function getAdminSessionFromRequest(req: NextRequest): SessionPayload | null {
  const token = req.cookies.get(ADMIN_COOKIE_NAME)?.value;
  const session = verifySessionToken(token);
  if (!session || session.role === "customer") return null;
  return session;
}

export function getClientSessionFromRequest(req: NextRequest): SessionPayload | null {
  const token = req.cookies.get(CLIENT_COOKIE_NAME)?.value;
  const session = verifySessionToken(token);
  if (!session || session.role !== "customer") return null;
  return session;
}
