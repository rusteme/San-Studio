import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { ensureBootstrapped } from "@/lib/db/seed";
import { BookingError, createBookingTransactional, getBusySlotAlternatives } from "@/lib/booking-engine";
import { checkRateLimit } from "@/lib/security";
import { getDb } from "@/lib/db";
import { buildWaMeUrl, sendTelegramAdminAlert } from "@/lib/integrations/service";

const bookingSchema = z.object({
  branchId: z.string().optional(),
  serviceId: z.string().min(1),
  zoneIds: z.array(z.string()).optional(),
  packageId: z.string().optional(),
  staffId: z.string().min(1),
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  time: z.string().regex(/^\d{2}:\d{2}$/),
  customerName: z.string().min(2).max(120),
  customerPhone: z.string().min(10).max(30),
  customerEmail: z.string().email().optional().or(z.literal("")),
  locale: z.enum(["kk", "ru"]).default("kk"),
  promoCode: z.string().max(40).optional(),
  comment: z.string().max(500).optional(),
  consentAccepted: z.boolean(),
  marketingConsent: z.boolean().optional(),
  source: z.string().max(40).optional(),
  utmSource: z.string().max(80).optional(),
  utmMedium: z.string().max(80).optional(),
  utmCampaign: z.string().max(80).optional(),
});

export async function POST(req: NextRequest) {
  await ensureBootstrapped();
  const ip = req.headers.get("x-forwarded-for")?.split(",")[0] || "local";
  const rate = checkRateLimit(`booking:${ip}`, 15, 60_000);
  if (!rate.allowed) {
    return NextResponse.json(
      { error: "Too many booking requests. Please wait.", retryAfterSec: rate.retryAfterSec },
      { status: 429 }
    );
  }

  let parsedData: z.infer<typeof bookingSchema> | null = null;
  try {
    const body = await req.json();
    const parsed = bookingSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json({ error: "Validation error", details: parsed.error.flatten() }, { status: 400 });
    }
    parsedData = parsed.data;

    const result = await createBookingTransactional({
      ...parsed.data,
      ip,
    });

    const db = await getDb();
    const branch = await db.get<{ whatsapp_number: string }>(
      "SELECT whatsapp_number FROM branches WHERE is_active = 1 LIMIT 1"
    );
    const waText =
      parsed.data.locale === "ru"
        ? `Здравствуйте! Подтвердите, пожалуйста, запись ${result.bookingCode} на ${result.date} в ${result.startTime}–${result.endTime}.`
        : `Сәлеметсіз бе! ${result.bookingCode} жазылуымды (${result.date}, ${result.startTime}–${result.endTime}) растауыңызды сұраймын.`;
    const waUrl = buildWaMeUrl(branch?.whatsapp_number || "77000000000", waText);

    await sendTelegramAdminAlert(
      "✨ Жаңа жазылу / Новая запись",
      `Код: <b>${result.bookingCode}</b>\nКлиент: ${parsed.data.customerName} (${parsed.data.customerPhone})\nКүні/Уақыты: ${result.date} ${result.startTime}–${result.endTime} (Asia/Almaty)\nСома: ${result.totalKzt} ₸`
    );

    return NextResponse.json({ ...result, waUrl }, { status: 201 });
  } catch (err) {
    if (err instanceof BookingError) {
      const alternatives =
        err.status === 409 && parsedData
          ? await getBusySlotAlternatives({
              staffId: parsedData.staffId,
              date: parsedData.date,
              durationMinutes: 30,
              preferredTime: parsedData.time,
            })
          : undefined;
      return NextResponse.json({ error: err.message, code: err.code, alternatives }, { status: err.status });
    }
    return NextResponse.json({ error: "Internal server error" }, { status: 500 });
  }
}
