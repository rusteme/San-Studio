import { NextRequest, NextResponse } from "next/server";
import { ensureBootstrapped } from "@/lib/db/seed";
import { getDb, newId } from "@/lib/db";
import { createRocketChatAdapter } from "@/lib/integrations/service";
import { writeAuditLog } from "@/lib/audit";
import { sanitizeText } from "@/lib/security";

export async function POST(req: NextRequest) {
  ensureBootstrapped();
  const rawBody = await req.text();
  const signature = req.headers.get("x-rocketchat-signature");
  const adapter = createRocketChatAdapter();

  if (!adapter.isConfigured()) {
    return NextResponse.json({ error: "RocketChat integration is not configured" }, { status: 503 });
  }

  if (!adapter.verifyIncomingWebhook(rawBody, signature)) {
    return NextResponse.json({ error: "Invalid webhook signature" }, { status: 401 });
  }

  try {
    const payload = JSON.parse(rawBody) as {
      leadId?: string;
      stage?: string;
      note?: string;
      senderName?: string;
    };

    const db = getDb();
    if (payload.leadId && payload.stage) {
      db.prepare("UPDATE crm_leads SET stage = ?, updated_at = datetime('now') WHERE id = ?").run(
        sanitizeText(payload.stage),
        String(payload.leadId)
      );
    }
    if (payload.leadId && payload.note) {
      db.prepare("INSERT INTO crm_notes (id, lead_id, note) VALUES (?, ?, ?)").run(
        newId(),
        String(payload.leadId),
        `[RocketChat ${sanitizeText(payload.senderName || "Agent")}]: ${sanitizeText(payload.note)}`
      );
    }

    writeAuditLog({
      actorRole: "rocketchat_webhook",
      action: "webhook.rocketchat_received",
      entityType: "crm_lead",
      entityId: payload.leadId || null,
      diff: payload,
    });

    return NextResponse.json({ ok: true });
  } catch {
    return NextResponse.json({ error: "Malformed JSON payload" }, { status: 400 });
  }
}
