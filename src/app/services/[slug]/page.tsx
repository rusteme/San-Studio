import { servicePhoto } from "@/lib/servicePhoto";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft, Calendar, Clock, ShieldAlert, Sparkles } from "lucide-react";
import { ensureBootstrapped } from "@/lib/db/seed";
import { getDb } from "@/lib/db";
import { formatKzt } from "@/lib/timezone";

export const dynamic = "force-dynamic";

type ServiceRow = {
  id: string;
  slug: string;
  name_kk: string;
  name_ru: string;
  description_kk: string;
  description_ru: string;
  image_url: string | null;
  price_kzt: number;
  promo_price_kzt: number | null;
  duration_minutes: number;
  prep_rules_kk: string;
  prep_rules_ru: string;
  contraindications_kk: string;
  contraindications_ru: string;
  aftercare_kk: string;
  aftercare_ru: string;
  cat_kk: string;
  cat_ru: string;
};

export async function generateMetadata({ params }: { params: Promise<{ slug: string }> }): Promise<Metadata> {
  ensureBootstrapped();
  const { slug } = await params;
  const db = getDb();
  const srv = db.prepare("SELECT * FROM services WHERE slug = ? AND is_active = 1").get(slug) as ServiceRow | undefined;
  if (!srv) return { title: "Қызмет табылмады" };

  return {
    title: `${srv.name_kk} / ${srv.name_ru}`,
    description: `${srv.description_kk} | ${srv.description_ru}`,
    openGraph: {
      title: `${srv.name_kk} · SÄN STUDIO`,
      description: srv.description_ru,
      images: [servicePhoto(srv)],
    },
  };
}

export default async function ServiceDetailPage({ params }: { params: Promise<{ slug: string }> }) {
  ensureBootstrapped();
  const { slug } = await params;
  const db = getDb();
  const srv = db
    .prepare(
      `SELECT s.*, c.name_kk as cat_kk, c.name_ru as cat_ru
       FROM services s
       JOIN service_categories c ON c.id = s.category_id
       WHERE s.slug = ? AND s.is_active = 1`
    )
    .get(slug) as ServiceRow | undefined;

  if (!srv) notFound();

  return (
    <main className="min-h-screen bg-[#FAF7F2] px-4 py-10 text-[#292522] sm:px-6 lg:px-8">
      <div className="mx-auto max-w-4xl">
        <Link href="/#services" className="inline-flex items-center gap-2 text-xs font-semibold text-[#A99B89] hover:text-[#292522]">
          <ArrowLeft className="h-4 w-4" />
          Барлық қызметтерге оралу / Вернуться к каталогу
        </Link>

        <div className="mt-6 overflow-hidden rounded-[2rem] border border-[#E8D9CA] bg-white shadow-sm">
          <img
            src={servicePhoto(srv)}
            alt={srv.name_kk}
            className="h-64 w-full object-cover sm:h-80"
          />
          <div className="p-6 sm:p-10">
            <span className="rounded-full bg-[#E8D9CA] px-3.5 py-1 text-xs font-semibold">
              {srv.cat_kk} / {srv.cat_ru}
            </span>
            <h1 className="font-serif-display mt-3 text-4xl font-semibold sm:text-5xl">{srv.name_kk}</h1>
            <p className="mt-1 text-lg text-[#A99B89]">{srv.name_ru}</p>

            <div className="mt-6 flex flex-wrap items-center gap-6 border-y border-[#E8D9CA] py-4">
              <div>
                <p className="text-xs text-[#A99B89]">Бағасы / Стоимость</p>
                <p className="font-serif-display tabular-nums text-3xl font-bold">
                  {formatKzt(srv.promo_price_kzt ?? srv.price_kzt)}
                </p>
              </div>
              <div className="flex items-center gap-2 text-sm">
                <Clock className="h-4 w-4 text-[#C69C88]" />
                <span>{srv.duration_minutes} мин</span>
              </div>
              <Link
                href={`/?service=${encodeURIComponent(srv.slug)}#booking`}
                className="ml-auto inline-flex items-center gap-2 rounded-full bg-[#292522] px-6 py-3 text-xs font-semibold text-[#FAF7F2] hover:bg-[#C69C88] hover:text-[#292522]"
              >
                <Calendar className="h-4 w-4" />
                WhatsApp арқылы жазылу / Запись в WhatsApp
              </Link>
            </div>

            <div className="mt-6 space-y-5 text-sm leading-relaxed">
              <div>
                <h2 className="font-serif-display text-2xl font-semibold">Сипаттама / Описание</h2>
                <p className="mt-1 text-[#292522]/85">{srv.description_kk}</p>
                <p className="mt-1 text-[#A99B89]">{srv.description_ru}</p>
              </div>

              <div className="grid gap-4 sm:grid-cols-2">
                <div className="rounded-2xl bg-[#FAF7F2] p-4">
                  <p className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-[#C69C88]">
                    <Sparkles className="h-4 w-4" /> Дайындық / Подготовка
                  </p>
                  <p className="mt-2 text-xs">{srv.prep_rules_kk}</p>
                  <p className="mt-1 text-xs text-[#A99B89]">{srv.prep_rules_ru}</p>
                </div>
                <div className="rounded-2xl bg-[#FAF7F2] p-4">
                  <p className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-[#C69C88]">
                    <ShieldAlert className="h-4 w-4" /> Қарсы көрсетілімдер / Противопоказания
                  </p>
                  <p className="mt-2 text-xs">{srv.contraindications_kk}</p>
                  <p className="mt-1 text-xs text-[#A99B89]">{srv.contraindications_ru}</p>
                </div>
              </div>

              <div className="rounded-2xl border border-[#E8D9CA] p-4">
                <p className="text-xs font-bold uppercase tracking-wider">Күтім / Пост-уход</p>
                <p className="mt-1 text-xs">{srv.aftercare_kk}</p>
                <p className="mt-1 text-xs text-[#A99B89]">{srv.aftercare_ru}</p>
              </div>
            </div>
          </div>
        </div>
      </div>
    </main>
  );
}
