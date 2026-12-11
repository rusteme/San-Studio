import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { ensureBootstrapped } from "@/lib/db/seed";
import { BookingError, createBookingTransactional } from "@/lib/booking-engine";
import { checkRateLimit } from "@/lib/security";
import { getDb } from "@/lib/db";
import { buildWaMeUrl, sendTelegramAdminAlert } from "@/lib/integrations/service";
import { enqueueWorkflowJobs, processAutomationQueue } from "@/lib/automation/engine";

const bookingSchema = z.object({
  branchId: z.string().optional(),
  serviceId: z.string().min(1),
  zoneIds: z.array(z.string()).optional(),
  staffId: z.string().min(1),
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  time: z.string().regex(/^\d{2}:\d{2}$/),
  customerName: z.string().min(2).max(120),
  customerPhone: z.string().min(10).max(30),
  customerEmail: z.string().email().optional().or(z.literal("")),
  locale: z.enum(["kk", "ru"]).default("kk"),
  promoCode: z.string().max(40).optional(),
  useBonusPoints: z.number().int().min(0).optional(),
  comment: z.string().max(500).optional(),
  consentAccepted: z.boolean(),
  marketingConsent: z.boolean().optional(),
  source: z.string().max(40).optional(),
  utmSource: z.string().max(80).optional(),
  utmMedium: z.string().max(80).optional(),
  utmCampaign: z.string().max(80).optional(),
});

export async function POST(req: NextRequest) {
  ensureBootstrapped();
  const ip = req.headers.get("x-forwarded-for")?.split(",")[0] || "local";
  const rate = checkRateLimit(`booking:${ip}`, 15, 60_000);
  if (!rate.allowed) {
    return NextResponse.json(
      { error: "Too many booking requests. Please wait.", retryAfterSec: rate.retryAfterSec },
      { status: 429 }
    );
  }

  try {
    const body = await req.json();
    const parsed = bookingSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json({ error: "Validation error", details: parsed.error.flatten() }, { status: 400 });
    }

    const result = createBookingTransactional({
      ...parsed.data,
      ip,
    });

    const db = getDb();
    const branch = db.prepare("SELECT whatsapp_number FROM branches WHERE is_active = 1 LIMIT 1").get() as
      | { whatsapp_number: string }
      | undefined;
    const waText =
      parsed.data.locale === "ru"
        ? `Здравствуйте! Подтвердите, пожалуйста, запись ${result.bookingCode} на ${parsed.data.date} в ${parsed.data.time}.`
        : `Сәлеметсіз бе! ${result.bookingCode} жазылуымды (${parsed.data.date}, ${parsed.data.time}) растауыңызды сұраймын.`;
    const waUrl = buildWaMeUrl(branch?.whatsapp_number || "77000000000", waText);

    // Enqueue automation workflows + notify admin via Telegram (if configured)
    enqueueWorkflowJobs(
      "appointment.created",
      {
        appointmentId: result.appointmentId,
        customerId: result.customerId,
        name: parsed.data.customerName,
        phone: parsed.data.customerPhone,
        code: result.bookingCode,
        time: `${parsed.data.date} ${parsed.data.time}`,
        total: result.totalKzt,
        notify_whatsapp: true,
      },
      result.appointmentId
    );
    await processAutomationQueue(5);
    await sendTelegramAdminAlert(
      "✨ Жаңа жазылу / Новая запись",
      `Код: <b>${result.bookingCode}</b>\nКлиент: ${parsed.data.customerName} (${parsed.data.customerPhone})\nКүні/Уақыты: ${parsed.data.date} ${parsed.data.time} (Asia/Almaty)\nСома: ${result.totalKzt} ₸`
    );

    return NextResponse.json({ ...result, waUrl }, { status: 201 });
  } catch (err) {
    if (err instanceof BookingError) {
      return NextResponse.json({ error: err.message, code: err.code }, { status: err.status });
    }
    return NextResponse.json({ error: "Internal server error" }, { status: 500 });
  }
}
