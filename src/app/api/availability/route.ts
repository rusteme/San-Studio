import { NextRequest, NextResponse } from "next/server";
import { ensureBootstrapped } from "@/lib/db/seed";
import { getBusySlotAlternatives, getSmartDayCalendar } from "@/lib/booking-engine";

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  await ensureBootstrapped();
  const { searchParams } = new URL(req.url);
  const staffId = searchParams.get("staffId") || "";
  const date = searchParams.get("date") || "";
  const duration = Math.max(10, Math.min(240, Number(searchParams.get("duration") || "30")));
  const excludeAppointmentId = searchParams.get("excludeId") || undefined;
  const preferredTime = searchParams.get("preferredTime") || undefined;

  if (!staffId || !/^\d{4}-\d{2}-\d{2}$/.test(date)) {
    return NextResponse.json({ error: "staffId and valid YYYY-MM-DD date are required" }, { status: 400 });
  }

  const [calendar, alternatives] = await Promise.all([
    getSmartDayCalendar({
      staffId,
      date,
      durationMinutes: duration,
      excludeAppointmentId,
    }),
    getBusySlotAlternatives({
      staffId,
      date,
      durationMinutes: duration,
      preferredTime,
    }),
  ]);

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
  });
}
