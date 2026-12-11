import { getDb, newId } from "../db";
import { verifyWebhookSignature } from "../security";

export type IntegrationProvider = "whatsapp" | "telegram" | "rocketchat" | "openai" | "ga4" | "meta_pixel";

export interface IntegrationState {
  provider: IntegrationProvider;
  isEnabled: boolean;
  status: "not_configured" | "configured" | "error";
  config: Record<string, string>;
}

export function getIntegrationState(provider: IntegrationProvider): IntegrationState {
  const db = getDb();
  const row = db
    .prepare("SELECT * FROM integrations WHERE provider = ?")
    .get(provider) as
    | { provider: IntegrationProvider; is_enabled: number; status: string; config_json: string }
    | undefined;

  let config: Record<string, string> = {};
  try {
    config = row?.config_json ? JSON.parse(row.config_json) : {};
  } catch {
    config = {};
  }

  // Merge env overrides safely
  if (provider === "telegram") {
    const token = config.botToken || process.env.TELEGRAM_BOT_TOKEN || "";
    const chatId = config.adminChatId || process.env.TELEGRAM_ADMIN_CHAT_ID || "";
    const configured = Boolean(token && chatId);
    return {
      provider,
      isEnabled: Boolean(row?.is_enabled) || configured,
      status: configured ? "configured" : "not_configured",
      config: { adminChatId: chatId, hasToken: token ? "true" : "false" },
    };
  }

  if (provider === "whatsapp") {
    const token = config.accessToken || process.env.WHATSAPP_ACCESS_TOKEN || "";
    const phoneId = config.phoneNumberId || process.env.WHATSAPP_PHONE_NUMBER_ID || "";
    const configured = Boolean(token && phoneId);
    return {
      provider,
      isEnabled: Boolean(row?.is_enabled) || configured,
      status: configured ? "configured" : "not_configured",
      config: { phoneNumberId: phoneId, hasToken: token ? "true" : "false" },
    };
  }

  if (provider === "rocketchat") {
    const url = config.baseUrl || process.env.ROCKETCHAT_URL || "";
    const token = config.authToken || process.env.ROCKETCHAT_AUTH_TOKEN || "";
    const userId = config.userId || process.env.ROCKETCHAT_USER_ID || "";
    const configured = Boolean(url && token && userId);
    return {
      provider,
      isEnabled: Boolean(row?.is_enabled) || configured,
      status: configured ? "configured" : "not_configured",
      config: {
        baseUrl: url,
        defaultChannel: config.defaultChannel || process.env.ROCKETCHAT_DEFAULT_CHANNEL || "#crm-leads",
        hasToken: token ? "true" : "false",
      },
    };
  }

  if (provider === "openai") {
    const key = config.apiKey || process.env.OPENAI_API_KEY || "";
    const configured = Boolean(key);
    return {
      provider,
      isEnabled: Boolean(row?.is_enabled) || configured,
      status: configured ? "configured" : "not_configured",
      config: { model: config.model || process.env.OPENAI_MODEL || "gpt-4o-mini", hasKey: key ? "true" : "false" },
    };
  }

  if (provider === "ga4") {
    const id = config.measurementId || process.env.NEXT_PUBLIC_GA_MEASUREMENT_ID || "";
    return {
      provider,
      isEnabled: Boolean(row?.is_enabled) || Boolean(id),
      status: id ? "configured" : "not_configured",
      config: { measurementId: id },
    };
  }

  const pixelId = config.pixelId || process.env.NEXT_PUBLIC_META_PIXEL_ID || "";
  return {
    provider,
    isEnabled: Boolean(row?.is_enabled) || Boolean(pixelId),
    status: pixelId ? "configured" : "not_configured",
    config: { pixelId },
  };
}

export function buildWaMeUrl(whatsappNumber: string, text: string): string {
  const digits = whatsappNumber.replace(/\D/g, "");
  return `https://wa.me/${digits}?text=${encodeURIComponent(text)}`;
}

function logNotification(params: {
  recipientType: "customer" | "admin" | "staff";
  recipientRef: string;
  channel: "whatsapp" | "telegram" | "rocketchat" | "sms" | "in_app";
  subject: string;
  body: string;
  status: "pending" | "sent" | "failed" | "not_configured";
  externalId?: string;
  errorMessage?: string;
}): void {
  const db = getDb();
  db.prepare(
    `INSERT INTO notifications (id, recipient_type, recipient_ref, channel, subject, body, status, external_id, error_message)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
  ).run(
    newId(),
    params.recipientType,
    params.recipientRef,
    params.channel,
    params.subject,
    params.body,
    params.status,
    params.externalId || null,
    params.errorMessage || null
  );
}

export async function sendTelegramAdminAlert(subject: string, text: string): Promise<{ sent: boolean; status: string }> {
  const db = getDb();
  const row = db.prepare("SELECT config_json FROM integrations WHERE provider = 'telegram'").get() as
    | { config_json: string }
    | undefined;
  const cfg = row?.config_json ? JSON.parse(row.config_json) : {};
  const token = cfg.botToken || process.env.TELEGRAM_BOT_TOKEN || "";
  const chatId = cfg.adminChatId || process.env.TELEGRAM_ADMIN_CHAT_ID || "";

  if (!token || !chatId) {
    logNotification({
      recipientType: "admin",
      recipientRef: "telegram_admin",
      channel: "telegram",
      subject,
      body: text,
      status: "not_configured",
      errorMessage: "TELEGRAM_BOT_TOKEN or TELEGRAM_ADMIN_CHAT_ID not configured",
    });
    return { sent: false, status: "not_configured" };
  }

  try {
    const res = await fetch(`https://api.telegram.org/bot${token}/sendMessage`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ chat_id: chatId, text: `${subject}\n\n${text}`, parse_mode: "HTML" }),
    });
    const data = (await res.json()) as { ok?: boolean; result?: { message_id?: number }; description?: string };
    if (!res.ok || !data.ok) {
      logNotification({
        recipientType: "admin",
        recipientRef: chatId,
        channel: "telegram",
        subject,
        body: text,
        status: "failed",
        errorMessage: data.description || `HTTP ${res.status}`,
      });
      return { sent: false, status: "failed" };
    }
    logNotification({
      recipientType: "admin",
      recipientRef: chatId,
      channel: "telegram",
      subject,
      body: text,
      status: "sent",
      externalId: String(data.result?.message_id || ""),
    });
    return { sent: true, status: "sent" };
  } catch (err) {
    const message = err instanceof Error ? err.message : "Network error";
    logNotification({
      recipientType: "admin",
      recipientRef: chatId,
      channel: "telegram",
      subject,
      body: text,
      status: "failed",
      errorMessage: message,
    });
    return { sent: false, status: "failed" };
  }
}

export async function sendWhatsAppBusinessMessage(toPhone: string, text: string): Promise<{ sent: boolean; status: string }> {
  const db = getDb();
  const row = db.prepare("SELECT config_json FROM integrations WHERE provider = 'whatsapp'").get() as
    | { config_json: string }
    | undefined;
  const cfg = row?.config_json ? JSON.parse(row.config_json) : {};
  const token = cfg.accessToken || process.env.WHATSAPP_ACCESS_TOKEN || "";
  const phoneId = cfg.phoneNumberId || process.env.WHATSAPP_PHONE_NUMBER_ID || "";

  if (!token || !phoneId) {
    logNotification({
      recipientType: "customer",
      recipientRef: toPhone,
      channel: "whatsapp",
      subject: "WhatsApp Business",
      body: text,
      status: "not_configured",
      errorMessage: "WHATSAPP_ACCESS_TOKEN or WHATSAPP_PHONE_NUMBER_ID not configured",
    });
    return { sent: false, status: "not_configured" };
  }

  try {
    const cleanTo = toPhone.replace(/\D/g, "");
    const res = await fetch(`https://graph.facebook.com/v20.0/${phoneId}/messages`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${token}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        messaging_product: "whatsapp",
        to: cleanTo,
        type: "text",
        text: { body: text },
      }),
    });
    const data = (await res.json()) as { messages?: Array<{ id: string }>; error?: { message?: string } };
    if (!res.ok) {
      logNotification({
        recipientType: "customer",
        recipientRef: toPhone,
        channel: "whatsapp",
        subject: "WhatsApp Business",
        body: text,
        status: "failed",
        errorMessage: data.error?.message || `HTTP ${res.status}`,
      });
      return { sent: false, status: "failed" };
    }
    logNotification({
      recipientType: "customer",
      recipientRef: toPhone,
      channel: "whatsapp",
      subject: "WhatsApp Business",
      body: text,
      status: "sent",
      externalId: data.messages?.[0]?.id,
    });
    return { sent: true, status: "sent" };
  } catch (err) {
    const msg = err instanceof Error ? err.message : "Network error";
    logNotification({
      recipientType: "customer",
      recipientRef: toPhone,
      channel: "whatsapp",
      subject: "WhatsApp Business",
      body: text,
      status: "failed",
      errorMessage: msg,
    });
    return { sent: false, status: "failed" };
  }
}

export interface RocketChatCrmAdapter {
  isConfigured(): boolean;
  pushLeadUpdate(payload: {
    leadId: string;
    fullName: string;
    phone: string;
    stage: string;
    estimatedValueKzt: number;
  }): Promise<{ ok: boolean; status: string; message: string }>;
  verifyIncomingWebhook(rawBody: string, signatureHeader: string | null): boolean;
}

export function createRocketChatAdapter(): RocketChatCrmAdapter {
  const db = getDb();
  const row = db.prepare("SELECT config_json FROM integrations WHERE provider = 'rocketchat'").get() as
    | { config_json: string }
    | undefined;
  const cfg = row?.config_json ? JSON.parse(row.config_json) : {};
  const baseUrl = (cfg.baseUrl || process.env.ROCKETCHAT_URL || "").replace(/\/+$/, "");
  const userId = cfg.userId || process.env.ROCKETCHAT_USER_ID || "";
  const authToken = cfg.authToken || process.env.ROCKETCHAT_AUTH_TOKEN || "";
  const webhookSecret = cfg.webhookSecret || process.env.ROCKETCHAT_WEBHOOK_SECRET || "";
  const channel = cfg.defaultChannel || process.env.ROCKETCHAT_DEFAULT_CHANNEL || "#crm-leads";

  return {
    isConfigured() {
      return Boolean(baseUrl && userId && authToken);
    },
    async pushLeadUpdate(payload) {
      if (!this.isConfigured()) {
        logNotification({
          recipientType: "admin",
          recipientRef: "rocketchat_crm",
          channel: "rocketchat",
          subject: `CRM Lead: ${payload.fullName}`,
          body: JSON.stringify(payload),
          status: "not_configured",
          errorMessage: "RocketChat URL/UserID/AuthToken not configured",
        });
        return {
          ok: false,
          status: "not_configured",
          message: "RocketChat CRM integration is Not Configured. Save URL, User ID & Auth Token in Admin Integrations.",
        };
      }

      try {
        const res = await fetch(`${baseUrl}/api/v1/chat.postMessage`, {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            "X-User-Id": userId,
            "X-Auth-Token": authToken,
          },
          body: JSON.stringify({
            channel,
            text: `[CRM Lead] ${payload.fullName} (${payload.phone}) · Stage: ${payload.stage} · ${payload.estimatedValueKzt} ₸`,
          }),
        });
        if (!res.ok) {
          return { ok: false, status: "error", message: `RocketChat API HTTP ${res.status}` };
        }
        logNotification({
          recipientType: "admin",
          recipientRef: channel,
          channel: "rocketchat",
          subject: `CRM Lead: ${payload.fullName}`,
          body: payload.stage,
          status: "sent",
        });
        return { ok: true, status: "configured", message: "Synced to RocketChat CRM" };
      } catch (err) {
        return { ok: false, status: "error", message: err instanceof Error ? err.message : "Network error" };
      }
    },
    verifyIncomingWebhook(rawBody, signatureHeader) {
      return verifyWebhookSignature(rawBody, signatureHeader, webhookSecret);
    },
  };
}
