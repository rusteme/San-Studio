import type { MetadataRoute } from "next";
import { ensureBootstrapped } from "@/lib/db/seed";
import { getDb } from "@/lib/db";

export const dynamic = "force-dynamic";

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  await ensureBootstrapped();
  const baseUrl = process.env.NEXT_PUBLIC_SITE_URL || "http://localhost:3000";
  const db = await getDb();
  const services = await db.all<{ slug: string; updated_at: string }>(
    "SELECT slug, updated_at FROM services WHERE is_active = 1"
  );

  const serviceUrls: MetadataRoute.Sitemap = services.map((s) => ({
    url: `${baseUrl}/services/${s.slug}`,
    lastModified: new Date(s.updated_at || Date.now()),
    changeFrequency: "weekly",
    priority: 0.8,
  }));

  return [
    { url: baseUrl, lastModified: new Date(), changeFrequency: "daily", priority: 1.0 },
    ...serviceUrls,
  ];
}
