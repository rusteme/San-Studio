import { NextResponse } from "next/server";
import { getDb } from "@/lib/db";
import { ensureBootstrapped } from "@/lib/db/seed";
import { getIntegrationState } from "@/lib/integrations/service";

export const dynamic = "force-dynamic";

export async function GET() {
  ensureBootstrapped();
  const db = getDb();

  const branches = db.prepare("SELECT * FROM branches WHERE is_active = 1").all();
  const categories = db.prepare("SELECT * FROM service_categories WHERE is_active = 1 ORDER BY sort_order ASC").all();
  const services = db.prepare("SELECT * FROM services WHERE is_active = 1 ORDER BY created_at ASC").all();
  const bodyZones = db.prepare("SELECT * FROM body_zones WHERE is_active = 1 ORDER BY sort_order ASC").all();
  const staff = db.prepare("SELECT id,full_name,role_title_kk,role_title_ru,bio_kk,bio_ru,experience_years,avatar_url,branch_id,specializations_json FROM staff WHERE is_active = 1 ORDER BY full_name ASC").all();
  const packages = db.prepare("SELECT * FROM packages WHERE is_active = 1").all();
  const promotions = db.prepare("SELECT * FROM promotions WHERE is_active = 1").all();
  const reviews = db
    .prepare("SELECT id, service_id, author_name, rating, comment, admin_reply, created_at FROM reviews WHERE status = 'approved' ORDER BY created_at DESC LIMIT 20")
    .all();

  const contentRows = db.prepare("SELECT key, value_kk, value_ru FROM site_content WHERE key IN ('contact_whatsapp','studio_name','hero_eyebrow','hero_title','contact_address','working_hours','contact_instagram_url','contact_2gis_url','studio_tagline')").all() as Array<{
    key: string;
    value_kk: string;
    value_ru: string;
  }>;
  const siteContent: Record<string, { kk: string; ru: string }> = {};
  for (const row of contentRows) {
    siteContent[row.key] = { kk: row.value_kk, ru: row.value_ru };
  }

  const ga4 = getIntegrationState("ga4");
  const metaPixel = getIntegrationState("meta_pixel");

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
