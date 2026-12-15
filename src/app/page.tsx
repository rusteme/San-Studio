import { ensureBootstrapped } from "@/lib/db/seed";
import { getDb } from "@/lib/db";
import { getIntegrationState } from "@/lib/integrations/service";
import { CatalogPayload, HomeClient } from "@/components/HomeClient";

export const dynamic = "force-dynamic";

export default async function HomePage() {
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
      "SELECT id, author_name, rating, comment, admin_reply, created_at FROM reviews WHERE status = 'approved' ORDER BY created_at DESC LIMIT 12"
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
