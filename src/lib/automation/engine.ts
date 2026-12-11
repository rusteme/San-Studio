import { getDb, newId } from "../db";
import { sendTelegramAdminAlert, sendWhatsAppBusinessMessage } from "../integrations/service";
import { writeAuditLog } from "../audit";

export type AutomationBlockType =
  | "trigger"
  | "condition"
  | "send_message"
  | "delay"
  | "add_tag"
  | "remove_tag"
  | "change_status"
  | "create_appointment"
  | "notify_admin"
  | "webhook"
  | "stop";

export interface WorkflowNode {
  id: string;
  type: AutomationBlockType;
  label: string;
  config: Record<string, unknown>;
}

export function enqueueWorkflowJobs(
  triggerEvent: string,
  payload: Record<string, unknown>,
  idempotencyBase: string
): number {
  const db = getDb();
  const workflows = db
    .prepare("SELECT id, name FROM automation_workflows WHERE trigger_event = ? AND is_active = 1")
    .all(triggerEvent) as Array<{ id: string; name: string }>;

  let enqueued = 0;
  for (const wf of workflows) {
    const idempotencyKey = `${wf.id}:${triggerEvent}:${idempotencyBase}`;
    const res = db
      .prepare(
        `INSERT OR IGNORE INTO automation_jobs (id, workflow_id, idempotency_key, payload_json, status, attempts, max_attempts, scheduled_for)
         VALUES (?, ?, ?, ?, 'queued', 0, 3, datetime('now'))`
      )
      .run(newId(), wf.id, idempotencyKey, JSON.stringify(payload));
    if (res.changes > 0) enqueued++;
  }
  return enqueued;
}

function renderTemplate(template: string, payload: Record<string, unknown>): string {
  return template.replace(/\{\{(\w+)\}\}/g, (_, key) => String(payload[key] ?? ""));
}

export async function processAutomationQueue(limit = 20): Promise<{ processed: number; failed: number }> {
  const db = getDb();
  const jobs = db
    .prepare(
      `SELECT j.*, w.nodes_json, w.name as workflow_name
       FROM automation_jobs j
       JOIN automation_workflows w ON w.id = j.workflow_id
       WHERE j.status = 'queued' AND j.scheduled_for <= datetime('now')
       ORDER BY j.created_at ASC
       LIMIT ?`
    )
    .all(limit) as Array<{
    id: string;
    workflow_id: string;
    payload_json: string;
    attempts: number;
    max_attempts: number;
    nodes_json: string;
    workflow_name: string;
  }>;

  let processed = 0;
  let failed = 0;

  for (const job of jobs) {
    db.prepare("UPDATE automation_jobs SET status = 'processing', attempts = attempts + 1 WHERE id = ?").run(job.id);
    try {
      const payload = JSON.parse(job.payload_json || "{}") as Record<string, unknown>;
      const nodes = JSON.parse(job.nodes_json || "[]") as WorkflowNode[];

      for (const node of nodes) {
        if (node.type === "stop") break;

        if (node.type === "condition") {
          const field = String(node.config.field || "");
          const expected = node.config.equals;
          if (field && payload[field] !== expected) {
            break;
          }
        } else if (node.type === "send_message") {
          const phone = String(payload.phone || "");
          const msg = renderTemplate(String(node.config.template || ""), payload);
          if (phone && msg) {
            await sendWhatsAppBusinessMessage(phone, msg);
          }
        } else if (node.type === "notify_admin") {
          const msg = renderTemplate(String(node.config.template || ""), payload);
          await sendTelegramAdminAlert(`Automation: ${job.workflow_name}`, msg);
        } else if (node.type === "add_tag" && payload.customerId) {
          const tag = String(node.config.tag || "").trim();
          if (tag) {
            const c = db.prepare("SELECT tags_json FROM customers WHERE id = ?").get(String(payload.customerId)) as
              | { tags_json: string }
              | undefined;
            if (c) {
              const tags = new Set<string>(JSON.parse(c.tags_json || "[]"));
              tags.add(tag);
              db.prepare("UPDATE customers SET tags_json = ? WHERE id = ?").run(
                JSON.stringify(Array.from(tags)),
                String(payload.customerId)
              );
            }
          }
        } else if (node.type === "remove_tag" && payload.customerId) {
          const tag = String(node.config.tag || "").trim();
          if (tag) {
            const c = db.prepare("SELECT tags_json FROM customers WHERE id = ?").get(String(payload.customerId)) as
              | { tags_json: string }
              | undefined;
            if (c) {
              const tags = (JSON.parse(c.tags_json || "[]") as string[]).filter((t) => t !== tag);
              db.prepare("UPDATE customers SET tags_json = ? WHERE id = ?").run(
                JSON.stringify(tags),
                String(payload.customerId)
              );
            }
          }
        } else if (node.type === "change_status" && payload.leadId && node.config.crmStage) {
          db.prepare("UPDATE crm_leads SET stage = ?, updated_at = datetime('now') WHERE id = ?").run(
            String(node.config.crmStage),
            String(payload.leadId)
          );
        } else if (node.type === "webhook" && node.config.url) {
          const url = String(node.config.url);
          if (url.startsWith("https://")) {
            await fetch(url, {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({ event: "automation.webhook", payload }),
            });
          }
        }
      }

      db.prepare("UPDATE automation_jobs SET status = 'completed', executed_at = datetime('now'), last_error = NULL WHERE id = ?").run(job.id);
      processed++;
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Execution error";
      const nextStatus = job.attempts + 1 >= job.max_attempts ? "failed" : "queued";
      db.prepare("UPDATE automation_jobs SET status = ?, last_error = ? WHERE id = ?").run(nextStatus, msg, job.id);
      writeAuditLog({
        actorRole: "automation_worker",
        action: "automation.job_error",
        entityType: "automation_job",
        entityId: job.id,
        diff: { error: msg },
      });
      failed++;
    }
  }

  return { processed, failed };
}
