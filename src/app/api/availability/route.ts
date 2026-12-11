import { NextRequest, NextResponse } from "next/server";
import { ensureBootstrapped } from "@/lib/db/seed";
import { getAvailableSlots } from "@/lib/booking-engine";

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  ensureBootstrapped();
  const { searchParams } = new URL(req.url);
  const staffId = searchParams.get("staffId") || "";
  const date = searchParams.get("date") || "";
  const duration = Math.max(10, Math.min(240, Number(searchParams.get("duration") || "30")));
  const excludeAppointmentId = searchParams.get("excludeId") || undefined;

  if (!staffId || !/^\d{4}-\d{2}-\d{2}$/.test(date)) {
    return NextResponse.json({ error: "staffId and valid YYYY-MM-DD date are required" }, { status: 400 });
  }

  const slots = getAvailableSlots({
    staffId,
    date,
    durationMinutes: duration,
    stepMinutes: 30,
    excludeAppointmentId,
  });

  return NextResponse.json({ timezone: "Asia/Almaty", date, staffId, durationMinutes: duration, slots });
}
