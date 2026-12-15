import { NextResponse } from "next/server";
import { getDb } from "@/lib/db";
import { ensureBootstrapped } from "@/lib/db/seed";
import { getIntegrationState } from "@/lib/integrations/service";

export const dynamic = "force-dynamic";

export async function GET() {
  await ensureBootstrapped();
  const db = await getDb();

  const [
    branches,
    categories,
    services,
    bodyZones,
    staff,
    packages,
    promotions,
    reviews,
    contentRows,
    ga4,
    metaPixel,
  ] = await Promise.all([
    db.all("SELECT * FROM branches WHERE is_active = 1"),
    db.all("SELECT * FROM service_categories WHERE is_active = 1 ORDER BY sort_order ASC"),
    db.all("SELECT * FROM services WHERE is_active = 1 ORDER BY created_at ASC"),
    db.all("SELECT * FROM body_zones WHERE is_active = 1 ORDER BY sort_order ASC"),
    db.all("SELECT * FROM staff WHERE is_active = 1 ORDER BY full_name ASC"),
    db.all("SELECT * FROM packages WHERE is_active = 1"),
    db.all("SELECT * FROM promotions WHERE is_active = 1"),
    db.all(
      "SELECT id, service_id, author_name, rating, comment, admin_reply, created_at FROM reviews WHERE status = 'approved' ORDER BY created_at DESC LIMIT 20"
    ),
    db.all<{ key: string; value_kk: string; value_ru: string }>(
      "SELECT key, value_kk, value_ru FROM site_content"
    ),
    getIntegrationState("ga4"),
    getIntegrationState("meta_pixel"),
  ]);

  const siteContent: Record<string, { kk: string; ru: string }> = {};
  for (const row of contentRows) {
    siteContent[row.key] = { kk: row.value_kk, ru: row.value_ru };
  }

  return NextResponse.json({
    branches,
    categories,
    services,
    bodyZones,
    staff,
    packages,
    promotions,
    reviews,
    siteContent,
    analytics: {
      ga4MeasurementId: ga4.status === "configured" ? ga4.config.measurementId : null,
      metaPixelId: metaPixel.status === "configured" ? metaPixel.config.pixelId : null,
    },
  });
}
