import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { ensureBootstrapped } from "@/lib/db/seed";
import { calculateServicesAndSuggestPackage } from "@/lib/booking-engine";

const calcSchema = z.object({
  serviceId: z.string().optional(),
  zoneIds: z.array(z.string()).optional(),
  method: z.enum(["sugaring", "wax", "laser", "skincare"]).optional(),
  promoCode: z.string().optional(),
});

export async function POST(req: NextRequest) {
  await ensureBootstrapped();
  const body = await req.json();
  const parsed = calcSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid calculation input" }, { status: 400 });
  }

  const result = await calculateServicesAndSuggestPackage(parsed.data);
  return NextResponse.json(result);
}
