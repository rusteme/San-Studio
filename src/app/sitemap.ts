import type { MetadataRoute } from "next";
import { ensureBootstrapped } from "@/lib/db/seed";
import { getDb } from "@/lib/db";

export const dynamic = "force-dynamic";

export default function sitemap(): MetadataRoute.Sitemap {
  ensureBootstrapped();
  const baseUrl = process.env.NEXT_PUBLIC_SITE_URL || "http://localhost:3000";
  const db = getDb();
  const services = db.prepare("SELECT slug, updated_at FROM services WHERE is_active = 1").all() as Array<{
    slug: string;
    updated_at: string;
  }>;

  const serviceUrls: MetadataRoute.Sitemap = services.map((s) => ({
    url: `${baseUrl}/services/${s.slug}`,
    lastModified: new Date(s.updated_at || Date.now()),
    changeFrequency: "weekly",
    priority: 0.8,
  }));

  return [
    { url: baseUrl, lastModified: new Date(), changeFrequency: "daily", priority: 1.0 },
    { url: `${baseUrl}/portal`, lastModified: new Date(), changeFrequency: "monthly", priority: 0.6 },
    ...serviceUrls,
  ];
}
