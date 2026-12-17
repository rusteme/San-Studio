import { NextRequest, NextResponse } from "next/server";
import { ensureBootstrapped } from "@/lib/db/seed";
import { getBusySlotAlternatives, getSmartDayCalendar } from "@/lib/booking-engine";

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  ensureBootstrapped();
  const { searchParams } = new URL(req.url);
  const staffId = searchParams.get("staffId") || "";
  const date = searchParams.get("date") || "";
  const duration = Number(searchParams.get("duration") || "30");

  const preferredTime = searchParams.get("preferredTime") || undefined;

  if (!Number.isInteger(duration)||duration<1||duration>720||!staffId||staffId.length>128||!Number.isFinite(Date.parse(date))||new Date(date).toISOString().slice(0,10)!==date||!/^\d{4}-\d{2}-\d{2}$/.test(date)) {
    return NextResponse.json({ error: "staffId and valid YYYY-MM-DD date are required" }, { status: 400 });
  }

  const calendar = getSmartDayCalendar({
    staffId,
    date,
    durationMinutes: duration,

  });

  const alternatives = searchParams.get("compact")==="1" && calendar.freeSlots.length ? undefined : getBusySlotAlternatives({
    staffId,
    date,
    durationMinutes: duration,
    preferredTime,
  });

  return NextResponse.json({
    timezone: "Asia/Almaty",
    date,
    staffId,
    durationMinutes: duration,
    dayStatus: calendar.dayStatus,
    holidayTitleKk: calendar.holidayTitleKk,
    holidayTitleRu: calendar.holidayTitleRu,
    intervalMinutes: calendar.intervalMinutes,
    prepBufferMinutes: calendar.prepBufferMinutes,
    allSlots: calendar.allSlots,
    slots: calendar.freeSlots,
    alternatives,
  },{headers:{"Cache-Control":"no-store"}});
}
