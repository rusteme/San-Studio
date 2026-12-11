import { getDb, newId } from "./db/index";
import { hashSensitiveValue } from "./security";

export interface AuditEntry {
  actorId?: string | null;
  actorRole?: string | null;
  action: string;
  entityType: string;
  entityId?: string | null;
  diff?: Record<string, unknown>;
  ip?: string | null;
}

export function writeAuditLog(entry: AuditEntry): void {
  const db = getDb();
  let validActorId: string | null = null;
  if (entry.actorId) {
    const userExists = db.prepare("SELECT id FROM users WHERE id = ?").get(entry.actorId) as { id: string } | undefined;
    validActorId = userExists ? userExists.id : null;
  }
  db.prepare(
    `INSERT INTO audit_logs (id, actor_id, actor_role, action, entity_type, entity_id, diff_json, ip_hash)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
  ).run(
    newId(),
    validActorId,
    entry.actorRole || "system",
    entry.action,
    entry.entityType,
    entry.entityId || null,
    JSON.stringify(entry.diff || {}),
    entry.ip ? hashSensitiveValue(entry.ip) : null
  );
}
