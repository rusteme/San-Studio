import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { ensureBootstrapped } from "@/lib/db/seed";
import { getDb } from "@/lib/db";
import { checkRateLimit, sanitizeText } from "@/lib/security";
import { getAvailableSlots } from "@/lib/booking-engine";
import { todayAlmatyDate } from "@/lib/timezone";
import { buildWaMeUrl } from "@/lib/integrations/service";

const chatSchema = z.object({
  locale: z.enum(["kk", "ru"]).default("kk"),
  messages: z
    .array(
      z.object({
        role: z.enum(["user", "assistant"]),
        content: z.string().max(1500),
      })
    )
    .min(1)
    .max(20),
});

export async function POST(req: NextRequest) {
  ensureBootstrapped();
  const ip = req.headers.get("x-forwarded-for")?.split(",")[0] || "local";
  const rate = checkRateLimit(`ai:${ip}`, 20, 60_000);
  if (!rate.allowed) {
    return NextResponse.json({ error: "Too many AI requests", retryAfterSec: rate.retryAfterSec }, { status: 429 });
  }

  const body = await req.json();
  const parsed = chatSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid chat payload" }, { status: 400 });
  }

  const db = getDb();
  const services = db
    .prepare(
      `SELECT id, name_kk, name_ru, price_kzt, promo_price_kzt, duration_minutes, prep_rules_kk, prep_rules_ru, contraindications_kk, contraindications_ru
       FROM services WHERE is_active = 1`
    )
    .all() as Array<Record<string, unknown>>;

  const staff = db
    .prepare("SELECT id, full_name, role_title_kk, role_title_ru FROM staff WHERE is_active = 1")
    .all() as Array<{ id: string; full_name: string; role_title_kk: string; role_title_ru: string }>;

  const branch = db.prepare("SELECT whatsapp_number, address_kk, address_ru FROM branches WHERE is_active = 1 LIMIT 1").get() as
    | { whatsapp_number: string; address_kk: string; address_ru: string }
    | undefined;

  const today = todayAlmatyDate();
  const slotSummary = staff.map((sp) => ({
    specialist: sp.full_name,
    todaySlots: getAvailableSlots({ staffId: sp.id, date: today, durationMinutes: 30 }).slice(0, 5).map((s) => s.time),
  }));

  const row = db.prepare("SELECT config_json FROM integrations WHERE provider = 'openai'").get() as
    | { config_json: string }
    | undefined;
  const cfg = row?.config_json ? JSON.parse(row.config_json) : {};
  const apiKey = cfg.apiKey || process.env.OPENAI_API_KEY || "";
  const model = cfg.model || process.env.OPENAI_MODEL || "gpt-4o-mini";

  const waHandoff = buildWaMeUrl(
    branch?.whatsapp_number || "77000000000",
    parsed.data.locale === "ru"
      ? "Здравствуйте! Мне нужна консультация специалиста студии."
      : "Сәлеметсіз бе! Маман кеңесі қажет еді."
  );

  if (!apiKey) {
    // Honest Not Configured mode with real verified catalog & slot lookup
    const lastUserMsg = sanitizeText(parsed.data.messages[parsed.data.messages.length - 1].content).toLowerCase();
    const isMedical = /беремен|жүкті|аллерг|диагноз|лекарств|дәрі|қарсы|болезн|ауру|сыпь|бөртпе/i.test(lastUserMsg);

    let reply = "";
    if (isMedical) {
      reply =
        parsed.data.locale === "ru"
          ? "Я не ставлю медицинские диагнозы и не даю врачебных назначений. По индивидуальным противопоказаниям рекомендуем проконсультироваться напрямую с нашим специалистом или врачом. Перейти в WhatsApp к мастеру?"
          : "Мен медициналық диагноз қоймаймын. Жеке қарсы көрсетілімдер бойынша тікелей маманымызбен немесе дәрігермен кеңесуді ұсынамыз. Маманға WhatsApp арқылы жазуға болады.";
    } else {
      const topServices = services
        .slice(0, 4)
        .map((s) =>
          parsed.data.locale === "ru"
            ? `• ${s.name_ru}: ${s.promo_price_kzt ?? s.price_kzt} ₸ (${s.duration_minutes} мин)`
            : `• ${s.name_kk}: ${s.promo_price_kzt ?? s.price_kzt} ₸ (${s.duration_minutes} мин)`
        )
        .join("\n");

      const freeInfo = slotSummary
        .filter((x) => x.todaySlots.length > 0)
        .map((x) => `${x.specialist}: ${x.todaySlots.join(", ")}`)
        .join(" | ");

      reply =
        parsed.data.locale === "ru"
          ? `OpenAI API не настроен (Not Configured) — отвечаю на основе актуальной базы студии:\n\nПопулярные услуги:\n${topServices}\n\nСвободные окна сегодня (${today}, Almaty): ${freeInfo || "уточните в форме записи"}.\n\nДля записи выберите услугу в форме ниже (создание брони требует вашего подтверждения).`
          : `OpenAI API бапталмаған (Not Configured) — студияның расталған базасы бойынша жауап беремін:\n\nНегізгі қызметтер:\n${topServices}\n\nБүгінгі бос уақыттар (${today}, Almaty): ${freeInfo || "жазылу формасынан қараңыз"}.\n\nЖазылу үшін төмендегі форманы қолданыңыз (бронь тек сіздің растауыңызбен жасалады).`;
    }

    return NextResponse.json({
      configured: false,
      status: "not_configured",
      reply,
      waHandoff,
    });
  }

  const systemPrompt = `You are SÄN Studio's official bilingual (Kazakh & Russian) beauty consultant.
Respond in ${parsed.data.locale === "ru" ? "Russian" : "Kazakh"} concisely, warmly, and accurately.
STRICT RULES:
1. Only quote verified services, prices (in KZT ₸), durations, prep rules, contraindications, and available slots provided below. Never invent prices or services.
2. You do NOT have direct database write access. Never claim a booking is created; guide the user to confirm in the booking widget first.
3. NEVER give a medical diagnosis. For pregnancy, skin conditions, medication interactions, or complex questions, clearly recommend consulting our specialist via WhatsApp (${waHandoff}) or a doctor.
4. Studio Address: ${parsed.data.locale === "ru" ? branch?.address_ru : branch?.address_kk}
5. Verified Active Catalog: ${JSON.stringify(services)}
6. Today's (${today} Asia/Almaty) Sample Free Slots: ${JSON.stringify(slotSummary)}`;

  try {
    const res = await fetch("https://api.openai.com/v1/chat/completions", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${apiKey}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        model,
        temperature: 0.3,
        max_tokens: 500,
        messages: [{ role: "system", content: systemPrompt }, ...parsed.data.messages],
      }),
    });
    const data = (await res.json()) as {
      choices?: Array<{ message?: { content?: string } }>;
      error?: { message?: string };
    };
    if (!res.ok) {
      return NextResponse.json(
        { configured: true, status: "error", error: data.error?.message || "OpenAI error", waHandoff },
        { status: 502 }
      );
    }
    return NextResponse.json({
      configured: true,
      status: "configured",
      reply: data.choices?.[0]?.message?.content || "",
      waHandoff,
    });
  } catch {
    return NextResponse.json({ configured: true, status: "error", error: "OpenAI unreachable", waHandoff }, { status: 502 });
  }
}
