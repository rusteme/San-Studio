import { ensureBootstrapped } from "@/lib/db/seed";
import { getDb } from "@/lib/db";
import { getIntegrationState } from "@/lib/integrations/service";
import { CatalogPayload, HomeClient } from "@/components/HomeClient";

export const dynamic = "force-dynamic";

export default function HomePage() {
  ensureBootstrapped();
  const db = getDb();

  const branches = db.prepare("SELECT * FROM branches WHERE is_active = 1").all();
  const categories = db.prepare("SELECT * FROM service_categories WHERE is_active = 1 ORDER BY sort_order ASC").all();
  const services = db.prepare("SELECT * FROM services WHERE is_active = 1 ORDER BY created_at ASC").all();
  const bodyZones = db.prepare("SELECT * FROM body_zones WHERE is_active = 1 ORDER BY sort_order ASC").all();
  const staff = db.prepare("SELECT * FROM staff WHERE is_active = 1 ORDER BY full_name ASC").all();
  const packages = db.prepare("SELECT * FROM packages WHERE is_active = 1").all();
  const promotions = db.prepare("SELECT * FROM promotions WHERE is_active = 1").all();
  const reviews = db
    .prepare("SELECT id, author_name, rating, comment, admin_reply, created_at FROM reviews WHERE status = 'approved' ORDER BY created_at DESC LIMIT 12")
    .all();

  const contentRows = db.prepare("SELECT key, value_kk, value_ru FROM site_content").all() as Array<{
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
      analytics: {
        ga4MeasurementId: ga4.status === "configured" ? ga4.config.measurementId : null,
        metaPixelId: metaPixel.status === "configured" ? metaPixel.config.pixelId : null,
      },
    })
  );

  return (
    <>
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd) }} />
      <HomeClient data={payload} />
    </>
  );
}
