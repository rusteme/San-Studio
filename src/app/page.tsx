import { ensureBootstrapped } from "@/lib/db/seed";
import { getDb } from "@/lib/db";

import { CatalogPayload, HomeClient } from "@/components/HomeClient";

export const dynamic = "force-dynamic";

export default function HomePage() {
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
    .prepare("SELECT id, author_name, rating, comment, admin_reply, created_at FROM reviews WHERE status = 'approved' ORDER BY created_at DESC LIMIT 12")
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

  const branch = branches[0] as { phone?: string; address_ru?: string; open_time?: string; close_time?: string } | undefined;
  const jsonLd = {
    "@context": "https://schema.org",
    "@type": "BeautySalon",
    name: siteContent.studio_name?.kk || "SAN STUDIO",
    description: siteContent.studio_tagline?.kk || "Premium Depilation & Laser Studio",
    telephone: branch?.phone || "+77074042006",
    address: {
      "@type": "PostalAddress",
      streetAddress: branch?.address_ru || "г. Туркестан, пр. Тауке хана, 118 (2-этаж)",
      addressLocality: "Turkestan",
      addressCountry: "KZ",
    },
    openingHours: `Mo-Su ${branch?.open_time || "09:00"}-${branch?.close_time || "21:00"}`,
    priceRange: "₸₸",
  };

  const payload: CatalogPayload = JSON.parse(
    JSON.stringify({
      branches,
      categories,
      services,
      bodyZones,
      staff,
      packages,
      promotions,
      reviews,
      siteContent,
    })
  );

  return (
    <>
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd).replace(/</g,"\\u003c") }} />
      <HomeClient data={payload} />
    </>
  );
}
