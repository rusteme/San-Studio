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

export async function writeAuditLog(entry: AuditEntry): Promise<void> {
  const db = await getDb();
  let validActorId: string | null = null;
  if (entry.actorId) {
    const userExists = await db.get<{ id: string }>("SELECT id FROM users WHERE id = ?", entry.actorId);
    validActorId = userExists ? userExists.id : null;
  }
  await db.run(
    `INSERT INTO audit_logs (id, actor_id, actor_role, action, entity_type, entity_id, diff_json, ip_hash)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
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
