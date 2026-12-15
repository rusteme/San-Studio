import { BatchStatement, getDb, newId, runInTransaction } from "./index";
import { hashPassword } from "../security";
import { almatyLocalToUtcIso, todayAlmatyDate } from "../timezone";

interface BatchWriter {
  run(sql: string, ...params: unknown[]): Promise<{ changes: number }>;
}

async function runBatchInTransaction(fn: (db: BatchWriter) => Promise<void> | void): Promise<void> {
  const stmts: BatchStatement[] = [];
  await fn({
    run(sql: string, ...params: unknown[]) {
      stmts.push({ sql, params });
      return Promise.resolve({ changes: 1 });
    },
  });
  await runInTransaction(async (db) => {
    await db.batch(stmts);
  });
}

function addDaysToDateStr(dateStr: string, days: number): string {
  const [y, m, d] = dateStr.split("-").map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + days));
  return dt.toISOString().slice(0, 10);
}

export async function ensureBootstrapped(): Promise<void> {
  const db = await getDb();

  // Check if system has already been initialized
  const userRow = await db.get<{ c: number }>("SELECT COUNT(*) as c FROM users WHERE role != 'customer'");
  if ((userRow?.c ?? 0) === 0) {
    await seedSystemDefaults();
  }

  const purgedFlag = await db.get<{ value_kk: string }>(
    "SELECT value_kk FROM site_content WHERE key = 'demo_data_purged'"
  );
  const branchRow = await db.get<{ c: number }>("SELECT COUNT(*) as c FROM branches");

  if ((branchRow?.c ?? 0) === 0 && purgedFlag?.value_kk !== "true") {
    await seedDemoDataset();
  }
}

export async function seedSystemDefaults(): Promise<void> {
  await runBatchInTransaction(async (db) => {
    const defaultPass = process.env.ADMIN_DEFAULT_PASSWORD || "SanStudio2026!";
    const staffAccounts = [
      { id: "usr-owner-1", email: "sarsembaeeva@gmail.com", phone: "+77074042006", role: "owner", name: "Sarsembaeeva (SAN STUDIO)" },
      { id: "usr-admin-1", email: "admin@sanstudio.kz", phone: "+77001110002", role: "administrator", name: "Әкімші (Admin)" },
    ];

    for (const acc of staffAccounts) {
      await db.run(
        `INSERT OR IGNORE INTO users (id, email, phone, password_hash, role, is_active)
         VALUES (?, ?, ?, ?, ?, 1)`,
        acc.id,
        acc.email,
        acc.phone,
        hashPassword(defaultPass),
        acc.role
      );

      await db.run(
        `INSERT OR IGNORE INTO profiles (user_id, full_name, preferred_locale)
         VALUES (?, ?, 'kk')`,
        acc.id,
        acc.name
      );
    }

    const siteDefaults: Array<[string, string, string]> = [
      ["studio_name", "SAN STUDIO", "SAN STUDIO"],
      ["studio_tagline", "Органикалық шугаринг, балауыз және сапфирлі лазер эстетикасы", "Эстетика органического шугаринга, воска и сапфирового лазера"],
      ["hero_eyebrow", "ТҮРКІСТАН · ПРЕМИУМ ЭПИЛЯЦИЯ СТУДИЯСЫ", "ТУРКЕСТАН · ПРЕМИУМ СТУДИЯ ЭПИЛЯЦИИ"],
      ["hero_title", "Жібектей мінсіз тері — нәзік күтім өнері", "Безупречная гладкость — искусство деликатного ухода"],
      ["hero_subtitle", "Табиғи қант пастасы, италиялық полимерлі балауыз және ауыртпайтын диодты лазер 808 нм. Әр процедура — жеке стерильді протокол.", "Органическая сахарная паста, итальянский полимерный воск и безболезненный диодный лазер 808 нм по индивидуальному стерильному протоколу."],
      ["contact_phone", "+7 (707) 404-20-06", "+7 (707) 404-20-06"],
      ["contact_whatsapp", "77074042006", "77074042006"],
      ["contact_instagram", "@sarsembaeeva", "@sarsembaeeva"],
      ["contact_instagram_url", "https://www.instagram.com/sarsembaeeva/", "https://www.instagram.com/sarsembaeeva/"],
      ["contact_2gis_url", "https://2gis.kz/kk/turkestan", "https://2gis.kz/kk/turkestan"],
      ["contact_address", "Түркістан қ., Тәуке хан даңғылы, 118 (2-қабат)", "г. Туркестан, пр. Тауке хана, 118 (2-этаж)"],
      ["working_hours", "Күн сайын: 09:00 – 21:00", "Ежедневно: 09:00 – 21:00"],
      ["slot_interval_minutes", "30", "30"],
      ["prep_buffer_minutes", "10", "10"],
      ["google_calendar_id", "", ""],
      ["google_sheet_id", "", ""],
      ["demo_data_purged", "false", "false"],
    ];

    for (const [k, kk, ru] of siteDefaults) {
      await db.run(
        `INSERT OR IGNORE INTO site_content (key, value_kk, value_ru) VALUES (?, ?, ?)`,
        k,
        kk,
        ru
      );
    }

    // Integrations reflect true env configuration status
    const providers: Array<{ provider: string; configured: boolean; config: Record<string, string> }> = [
      {
        provider: "whatsapp",
        configured: Boolean(process.env.WHATSAPP_ACCESS_TOKEN && process.env.WHATSAPP_PHONE_NUMBER_ID),
        config: { phoneNumberId: process.env.WHATSAPP_PHONE_NUMBER_ID || "" },
      },
      {
        provider: "telegram",
        configured: Boolean(process.env.TELEGRAM_BOT_TOKEN && process.env.TELEGRAM_ADMIN_CHAT_ID),
        config: { adminChatId: process.env.TELEGRAM_ADMIN_CHAT_ID || "" },
      },
      {
        provider: "google_calendar",
        configured: Boolean(process.env.GOOGLE_CLIENT_EMAIL && process.env.GOOGLE_PRIVATE_KEY && process.env.GOOGLE_CALENDAR_ID),
        config: { calendarId: process.env.GOOGLE_CALENDAR_ID || "" },
      },
      {
        provider: "google_sheets",
        configured: Boolean(process.env.GOOGLE_CLIENT_EMAIL && process.env.GOOGLE_PRIVATE_KEY && process.env.GOOGLE_SHEET_ID),
        config: { sheetId: process.env.GOOGLE_SHEET_ID || "" },
      },
      {
        provider: "ga4",
        configured: Boolean(process.env.NEXT_PUBLIC_GA_MEASUREMENT_ID),
        config: { measurementId: process.env.NEXT_PUBLIC_GA_MEASUREMENT_ID || "" },
      },
      {
        provider: "meta_pixel",
        configured: Boolean(process.env.NEXT_PUBLIC_META_PIXEL_ID),
        config: { pixelId: process.env.NEXT_PUBLIC_META_PIXEL_ID || "" },
      },
    ];

    for (const item of providers) {
      await db.run(
        `INSERT OR IGNORE INTO integrations (id, provider, is_enabled, status, config_json)
         VALUES (?, ?, ?, ?, ?)`,
        newId(),
        item.provider,
        item.configured ? 1 : 0,
        item.configured ? "configured" : "not_configured",
        JSON.stringify(item.config)
      );
    }
  });
}

export async function seedDemoDataset(): Promise<void> {
  await runBatchInTransaction(async (db) => {
    await db.run(`INSERT OR REPLACE INTO site_content (key, value_kk, value_ru) VALUES ('demo_data_purged', 'false', 'false')`);

    // 1. Real Studio Branch (Turkestan)
    const branchId = "br-turkestan-main";
    await db.run(
      `INSERT OR IGNORE INTO branches (id, name_kk, name_ru, city, address_kk, address_ru, phone, whatsapp_number, instagram_handle, open_time, close_time, is_active, is_demo)
       VALUES (?, ?, ?, 'Turkestan', ?, ?, '+7 (707) 404-20-06', '77074042006', '@sarsembaeeva', '09:00', '21:00', 1, 0)`,
      branchId,
      "SAN STUDIO · Түркістан",
      "SAN STUDIO · Туркестан",
      "Түркістан қ., Тәуке хан даңғылы, 118 (2-қабат)",
      "г. Туркестан, пр. Тауке хана, 118 (2-этаж)"
    );

    // 2. Single Owner-Specialist ("Жалғыз өзім")
    const specialists = [
      {
        id: "st-owner",
        userId: "usr-owner-1",
        name: "Sarsembaeeva",
        titleKk: "SAN STUDIO негізін қалаушы және шебер",
        titleRu: "Основатель SAN STUDIO и ведущий мастер",
        bioKk: "Түркістан қаласындағы жеке депиляция және тері күтімі шебері. Стерильді хаттама және сезімтал теріге нәзік күтім.",
        bioRu: "Ведущий мастер депиляции и ухода за кожей в Туркестане. Индивидуальный стерильный протокол и деликатный подход.",
        exp: 5,
        specs: ["sugaring", "wax", "laser", "skincare"],
        avatar: "/images/hero-smooth-skin.webp",
      },
    ];

    for (const sp of specialists) {
      await db.run(
        `INSERT OR IGNORE INTO staff (id, user_id, branch_id, full_name, role_title_kk, role_title_ru, bio_kk, bio_ru, experience_years, specializations_json, avatar_url, is_active, is_demo)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, 0)`,
        sp.id,
        sp.userId,
        branchId,
        sp.name,
        sp.titleKk,
        sp.titleRu,
        sp.bioKk,
        sp.bioRu,
        sp.exp,
        JSON.stringify(sp.specs),
        sp.avatar
      );

      for (let dow = 0; dow <= 6; dow++) {
        await db.run(
          `INSERT OR IGNORE INTO staff_schedules (id, staff_id, day_of_week, is_working, start_time, end_time, is_day_off)
           VALUES (?, ?, ?, 1, '09:00', '21:00', 0)`,
          `${sp.id}-dow-${dow}`,
          sp.id,
          dow
        );
      }

      // Daily lunch break 13:00 - 14:00
      await db.run(
        `INSERT OR IGNORE INTO staff_breaks (id, staff_id, day_of_week, start_time, end_time, reason)
         VALUES (?, ?, NULL, '13:00', '14:00', 'Түскі үзіліс / Обеденный перерыв')`,
        `${sp.id}-lunch`,
        sp.id
      );
    }

    // 3. Categories
    const categories = [
      {
        id: "cat-sugaring",
        slug: "sugaring",
        kk: "Шугаринг",
        ru: "Шугаринг",
        descKk: "100% табиғи органикалық қант пастасымен нәзік депиляция",
        descRu: "Деликатная депиляция 100% органической сахарной пастой",
        img: "/images/sugaring-treatment.webp",
        sort: 1,
      },
      {
        id: "cat-wax",
        slug: "wax",
        kk: "Балауыз депиляциясы",
        ru: "Восковая депиляция",
        descKk: "Төмен температуралы италиялық полимерлі балауыз",
        descRu: "Низкотемпературный итальянский полимерный воск",
        img: "/images/waxing-treatment.webp",
        sort: 2,
      },
      {
        id: "cat-laser",
        slug: "laser",
        kk: "Лазерлік эпиляция",
        ru: "Лазерная эпиляция",
        descKk: "Сапфирлі -5°C салқындатуы бар диодты лазер 808 нм",
        descRu: "Диодный лазер 808 нм с сапфировым охлаждением -5°C",
        img: "/images/laser-treatment.webp",
        sort: 3,
      },
      {
        id: "cat-skincare",
        slug: "skincare",
        kk: "Тері күтімі",
        ru: "Уход за кожей",
        descKk: "Энзимді пилинг, ылғалдандыру және ішке өскен түктерден қорғау",
        descRu: "Энзимный пилинг, восстановление барьера и уход против вросших волос",
        img: "/images/silk-botanical-care.webp",
        sort: 4,
      },
    ];

    for (const c of categories) {
      await db.run(
        `INSERT OR IGNORE INTO service_categories (id, slug, name_kk, name_ru, description_kk, description_ru, image_url, sort_order, is_active)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, 1)`,
        c.id,
        c.slug,
        c.kk,
        c.ru,
        c.descKk,
        c.descRu,
        c.img,
        c.sort
      );
    }

    // 4. Services (all 12 core services with rich localized details)
    const services = [
      {
        id: "srv-sugar-bikini",
        cat: "cat-sugaring",
        slug: "sugaring-deep-bikini",
        kk: "Шугаринг · Терең бикини",
        ru: "Шугаринг · Глубокое бикини",
        descKk: "Сезімтал аймаққа арналған ультра-жұмсақ қант пастасымен нәзік процедура. Бір реттік құралдар мен кәсіби тыныштандыратын күтім.",
        descRu: "Деликатная процедура ультрамягкой сахарной пастой для чувствительной зоны. Одноразовые материалы и успокаивающий пост-уход.",
        img: "/images/sugaring-treatment.webp",
        price: 8500,
        promo: 6900,
        dur: 30,
        prepKk: "Түк ұзындығы 4–6 мм болуы тиіс. 24 сағат бұрын майлы крем жақпаңыз.",
        prepRu: "Оптимальная длина волос 4–6 мм. За 24 часа не наносите масла и плотные кремы.",
        contraKk: "Терінің жедел қабынуы, ашық жарақат, қант диабетінің ауыр түрі, герпес асқынуы.",
        contraRu: "Острые воспаления кожи, открытые раны, тяжелый сахарный диабет, активный герпес.",
        afterKk: "24 сағат ыстық ванна, сауна және белсенді спорттан бас тартыңыз. 3-күні энзимді күтім.",
        afterRu: "24 часа избегайте сауны, горячей ванны и спорта. На 3-й день — мягкое энзимное очищение.",
        specs: ["st-aliya", "st-zarina"],
      },
      {
        id: "srv-sugar-legs",
        cat: "cat-sugaring",
        slug: "sugaring-full-legs",
        kk: "Шугаринг · Аяқ толық",
        ru: "Шугаринг · Ноги полностью",
        descKk: "Табаннан жамбасқа дейін тегіс әрі жібектей нәтиже, терінің үстіңгі қабатын нәзік пилингпен жаңартады.",
        descRu: "Шелковистая гладкость от щиколоток до бедер с эффектом деликатного сахарного пилинга.",
        img: "/images/sugaring-treatment.webp",
        price: 11000,
        promo: null,
        dur: 45,
        prepKk: "Процедурадан 2 күн бұрын жеңіл скраб жасаңыз, ылғалдандырғыш кремді сол күні жақпаңыз.",
        prepRu: "За 2 дня сделайте мягкий скраб, в день визита не используйте плотные лосьоны.",
        contraKk: "Варикоздың жедел асқынуы, күнге күйген тері, дерматит.",
        contraRu: "Тромбофлебит и острый варикоз, свежий солнечный ожог, дерматит.",
        afterKk: "Мақта матадан тігілген киім киіңіз, пантенол немесе алоэ гелімен ылғалдандырыңыз.",
        afterRu: "Носите свободную хлопковую одежду и увлажняйте кожу лосьоном с пантенолом.",
        specs: ["st-aliya", "st-zarina"],
      },
      {
        id: "srv-sugar-underarms",
        cat: "cat-sugaring",
        slug: "sugaring-underarms",
        kk: "Шугаринг · Қолтық аймағы",
        ru: "Шугаринг · Подмышечные впадины",
        descKk: "15 минут ішінде мінсіз тазалық және иіссіз балғындық. Қараюды азайтуға көмектеседі.",
        descRu: "Быстрая 15-минутная процедура с чистым результатом и осветлением кожи за счет отсутствия бритвы.",
        img: "/images/hero-smooth-skin.webp",
        price: 3500,
        promo: null,
        dur: 15,
        prepKk: "Дезодорант қолданбай келуге болады (студияда арнайы тазалау бар).",
        prepRu: "В день процедуры лучше не наносить антиперспирант (мастер очистит кожу перед началом).",
        contraKk: "Лимфа түйіндерінің қабынуы, тері зақымдануы.",
        contraRu: "Воспаление лимфоузлов, повреждения кожи.",
        afterKk: "24 сағат спиртті дезодорант қолданбаңыз.",
        afterRu: "24 часа не используйте спиртовые дезодоранты.",
        specs: ["st-aliya", "st-zarina"],
      },
      {
        id: "srv-wax-bikini",
        cat: "cat-wax",
        slug: "wax-polymer-bikini",
        kk: "Полимерлі балауыз · Терең бикини",
        ru: "Полимерный воск · Глубокое бикини",
        descKk: "Италиялық Italwax премиум полимерлі балауызы теріге жабыспай, тек түкпен жұмыс істейді.",
        descRu: "Премиальный итальянский полимерный воск обволакивает только волос, не травмируя кожу.",
        img: "/images/waxing-treatment.webp",
        price: 9000,
        promo: 7500,
        dur: 30,
        prepKk: "Ұзындығы 4–5 мм болуы жеткілікті. Өте қысқа түктерді де таза алады.",
        prepRu: "Достаточно длины 4–5 мм. Справляется даже с жестким волосом после бритвы.",
        contraKk: "Терінің жедел қабынуы, күйік, ашық жарақат.",
        contraRu: "Острые воспаления, ожоги, открытые повреждения кожи.",
        afterKk: "1 күн ыстық душ пен бассейннен шектеліңіз.",
        afterRu: "Ограничьте горячий душ и бассейн на 24 часа.",
        specs: ["st-aliya", "st-zarina"],
      },
      {
        id: "srv-wax-legs",
        cat: "cat-wax",
        slug: "wax-full-legs",
        kk: "Балауыз · Аяқ толық",
        ru: "Воск · Ноги полностью",
        descKk: "Жылы картриджді және пленкалы балауызбен 3–4 аптаға дейін тегістік.",
        descRu: "Комбинированная техника теплого и пленочного воска для гладкости до 4 недель.",
        img: "/images/waxing-treatment.webp",
        price: 10500,
        promo: null,
        dur: 40,
        prepKk: "Келмес бұрын крем мен май жақпаңыз.",
        prepRu: "Не наносите масла и жирные кремы перед визитом.",
        contraKk: "Варикоз, жарақаттар, аллергиялық бөртпе.",
        contraRu: "Острый варикоз, ссадины, аллергическая сыпь.",
        afterKk: "4-күннен бастап аптасына 1 рет жеңіл эксфолиация.",
        afterRu: "Легкое отшелушивание 1 раз в неделю начиная с 4-го дня.",
        specs: ["st-aliya", "st-zarina"],
      },
      {
        id: "srv-laser-bikini",
        cat: "cat-laser",
        slug: "laser-deep-bikini",
        kk: "Диодты лазер 808 нм · Терең бикини",
        ru: "Диодный лазер 808 нм · Глубокое бикини",
        descKk: "Сапфирлі -5°C салқындатуы арқасында мүлдем жайлы әрі қауіпсіз. Алғашқы сеанстан кейін-ақ түк өсуі баяулайды.",
        descRu: "Абсолютный комфорт благодаря сапфировому охлаждению -5°C. Заметный результат уже после первой процедуры.",
        img: "/images/laser-treatment.webp",
        price: 12000,
        promo: 8900,
        dur: 25,
        prepKk: "Процедурадан 12–24 сағат бұрын ұстарамен мұқият қырыңыз. Түкті тамырынан жұлмаңыз!",
        prepRu: "Тщательно сбрейте волосы за 12–24 часа до визита. Не удаляйте с корнем за 3 недели!",
        contraKk: "Жүктілік, лактация, онкология, фотодерматит, 14 күн ішінде қатты күнге күю, антибиотик қабылдау.",
        contraRu: "Беременность, лактация, онкология, фотодерматит, свежий загар (<14 дней), прием фотосенсибилизирующих препаратов.",
        afterKk: "14 күн солярий мен күннен қорғаныңыз, SPF 50 қолданыңыз.",
        afterRu: "Избегайте загара и солярия 14 дней, используйте SPF 50 на открытые зоны.",
        specs: ["st-kamila"],
      },
      {
        id: "srv-laser-legs",
        cat: "cat-laser",
        slug: "laser-full-legs",
        kk: "Диодты лазер · Аяқ толық",
        ru: "Диодный лазер · Ноги полностью",
        descKk: "Жылдам In-Motion технологиясы арқылы бүкіл аяқты 35 минутта өңдеу.",
        descRu: "Скоростная технология In-Motion для равномерной обработки всей поверхности ног за 35 минут.",
        img: "/images/laser-treatment.webp",
        price: 19500,
        promo: 15900,
        dur: 35,
        prepKk: "12–24 сағат бұрын қырыңыз, автозагар қолданбаңыз.",
        prepRu: "Побрейте зону за 12–24 часа до сеанса, исключите автозагар.",
        contraKk: "Свежий загар, жарақаттар, жүктілік, тері инфекциялары.",
        contraRu: "Свежий загар, ссадины, беременность, кожные инфекции.",
        afterKk: "Ылғалдандыратын сүтше және SPF 50 қорғанысы.",
        afterRu: "Увлажняющее молочко и SPF 50 при нахождении на солнце.",
        specs: ["st-kamila"],
      },
      {
        id: "srv-laser-underarms",
        cat: "cat-laser",
        slug: "laser-underarms",
        kk: "Диодты лазер · Қолтық аймағы",
        ru: "Диодный лазер · Подмышечные впадины",
        descKk: "8–10 сеанстық курстан кейін түктен ұзақ мерзімге арылу және тері тегістігі.",
        descRu: "Стойкое избавление от нежелательных волос за курс 8–10 процедур и ровный тон кожи.",
        img: "/images/laser-treatment.webp",
        price: 5500,
        promo: 3900,
        dur: 15,
        prepKk: "Алдын ала қыру, дезодорантсыз келу.",
        prepRu: "Предварительное бритье за 24 часа, без дезодоранта.",
        contraKk: "Антибиотиктер, жүктілік, лимфаденит.",
        contraRu: "Прием антибиотиков тетрациклинового ряда, беременность, воспаление лимфоузлов.",
        afterKk: "24 сағат дезодорант пен саунадан шектелу.",
        afterRu: "24 часа без спиртовых дезодорантов и сауны.",
        specs: ["st-kamila"],
      },
      {
        id: "srv-skincare-enzyme",
        cat: "cat-skincare",
        slug: "skincare-ingrown-therapy",
        kk: "Ішке өскен түктерге қарсы энзимді SPA",
        ru: "Энзимный SPA-уход против вросших волос",
        descKk: "Бет пен дененің сезімтал аймақтарына арналған жұмсақ энзимді пилинг және тыныштандыратын альгинат маска.",
        descRu: "Мягкий энзимный пилинг и успокаивающая альгинатная маска для профилактики вросших волос.",
        img: "/images/silk-botanical-care.webp",
        price: 7500,
        promo: null,
        dur: 30,
        prepKk: "Депиляциядан 48 сағат өткен соң немесе бөлек күтім ретінде жасалады.",
        prepRu: "Проводится через 48 часов после депиляции или как самостоятельный уход.",
        contraKk: "Компоненттерге жеке төзімсіздік, ашық жаралар.",
        contraRu: "Индивидуальная непереносимость компонентов, открытые раны.",
        afterKk: "Күнделікті жеңіл ылғалдандыру.",
        afterRu: "Ежедневное легкое увлажнение.",
        specs: ["st-aliya", "st-kamila"],
      },
    ];

    for (const s of services) {
      await db.run(
        `INSERT OR IGNORE INTO services (
          id, category_id, slug, name_kk, name_ru, description_kk, description_ru, image_url,
          price_kzt, promo_price_kzt, duration_minutes,
          prep_rules_kk, prep_rules_ru, contraindications_kk, contraindications_ru, aftercare_kk, aftercare_ru,
          specialist_ids_json, is_active, is_demo
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, 1)`,
        s.id,
        s.cat,
        s.slug,
        s.kk,
        s.ru,
        s.descKk,
        s.descRu,
        s.img,
        s.price,
        s.promo,
        s.dur,
        s.prepKk,
        s.prepRu,
        s.contraKk,
        s.contraRu,
        s.afterKk,
        s.afterRu,
        JSON.stringify(s.specs)
      );
    }

    // 5. Body Zones (Interactive SVG Body Map Front + Back)
    const zones = [
      { id: "zn-face", code: "face", region: "zone-face", side: "front", kk: "Бет (үстіңгі ерін / иек)", ru: "Лицо (верхняя губа / подбородок)", sg: 2500, wx: 2500, ls: 4000, sc: 3500, dur: 10, sens: 0, sort: 1 },
      { id: "zn-neck", code: "neck", region: "zone-neck", side: "both", kk: "Мойын аймағы", ru: "Шея", sg: 3000, wx: 3000, ls: 4500, sc: 3500, dur: 10, sens: 0, sort: 2 },
      { id: "zn-underarms", code: "underarms", region: "zone-underarms", side: "front", kk: "Қолтық аймағы", ru: "Подмышечные впадины", sg: 3500, wx: 3500, ls: 4500, sc: 3000, dur: 15, sens: 0, sort: 3 },
      { id: "zn-arms-half", code: "arms_half", region: "zone-arms-lower", side: "front", kk: "Қол (шынтаққа дейін)", ru: "Руки до локтя", sg: 4500, wx: 4500, ls: 6500, sc: 4000, dur: 20, sens: 0, sort: 4 },
      { id: "zn-arms-full", code: "arms_full", region: "zone-arms-full", side: "both", kk: "Қол толық", ru: "Руки полностью", sg: 6500, wx: 6500, ls: 9500, sc: 5000, dur: 30, sens: 0, sort: 5 },
      { id: "zn-abdomen", code: "abdomen", region: "zone-abdomen", side: "front", kk: "Іш аймағы / Ақ сызық", ru: "Живот / Белая линия", sg: 3500, wx: 3500, ls: 5500, sc: 4000, dur: 15, sens: 0, sort: 6 },
      { id: "zn-bikini-classic", code: "bikini_classic", region: "zone-bikini-classic", side: "front", kk: "Классикалық бикини", ru: "Классическое бикини", sg: 6000, wx: 6500, ls: 8500, sc: 5500, dur: 20, sens: 1, sort: 7 },
      { id: "zn-bikini-deep", code: "bikini_deep", region: "zone-bikini-deep", side: "front", kk: "Терең бикини", ru: "Глубокое бикини", sg: 8500, wx: 9000, ls: 11500, sc: 7500, dur: 30, sens: 1, sort: 8 },
      { id: "zn-thighs", code: "thighs", region: "zone-thighs", side: "both", kk: "Жамбас аймағы", ru: "Бедра", sg: 6500, wx: 6500, ls: 10500, sc: 5000, dur: 25, sens: 0, sort: 9 },
      { id: "zn-lower-legs", code: "lower_legs", region: "zone-lower-legs", side: "both", kk: "Балтыр (тіземен)", ru: "Голени (с коленями)", sg: 6000, wx: 6000, ls: 9500, sc: 4500, dur: 25, sens: 0, sort: 10 },
      { id: "zn-back-upper", code: "back_upper", region: "zone-back-upper", side: "back", kk: "Арқа жоғарғы бөлігі", ru: "Верхняя часть спины", sg: 5500, wx: 5500, ls: 8500, sc: 5000, dur: 20, sens: 0, sort: 11 },
      { id: "zn-lower-back", code: "lower_back", region: "zone-lower-back", side: "back", kk: "Бел аймағы", ru: "Поясница", sg: 4000, wx: 4000, ls: 6500, sc: 4000, dur: 15, sens: 0, sort: 12 },
      { id: "zn-glutes", code: "glutes", region: "zone-glutes", side: "back", kk: "Бөксе аймағы", ru: "Ягодицы", sg: 5000, wx: 5000, ls: 8000, sc: 5000, dur: 20, sens: 1, sort: 13 },
    ];

    for (const z of zones) {
      await db.run(
        `INSERT OR IGNORE INTO body_zones (id, code, svg_region_id, view_side, name_kk, name_ru, sugaring_price_kzt, wax_price_kzt, laser_price_kzt, skincare_price_kzt, duration_minutes, is_sensitive, is_active, sort_order)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?)`,
        z.id,
        z.code,
        z.region,
        z.side,
        z.kk,
        z.ru,
        z.sg,
        z.wx,
        z.ls,
        z.sc,
        z.dur,
        z.sens,
        z.sort
      );
    }

    // 6. Packages
    const packages = [
      {
        id: "pkg-sugar-s3",
        slug: "sugar-silk-trio",
        kk: "Silk Trio · Шугаринг (3 аймақ)",
        ru: "Silk Trio · Шугаринг (3 зоны)",
        descKk: "Терең бикини + Қолтық + Балтыр. Кешенді таңдаумен 18% үнемдеу.",
        descRu: "Глубокое бикини + Подмышки + Голени. Экономия 18% в комплексе.",
        zones: ["bikini_deep", "underarms", "lower_legs"],
        method: "sugaring",
        reg: 18000,
        price: 14700,
        dur: 60,
      },
      {
        id: "pkg-laser-s3",
        slug: "laser-minimal-combo",
        kk: "Laser Minimal · Диодты лазер (3 аймақ)",
        ru: "Laser Minimal · Диодный лазер (3 зоны)",
        descKk: "Терең бикини + Қолтық + Балтыр. Бір сеанста толық камфорт.",
        descRu: "Глубокое бикини + Подмышки + Голени за один комфортный визит.",
        zones: ["bikini_deep", "underarms", "lower_legs"],
        method: "laser",
        reg: 25500,
        price: 19900,
        dur: 50,
      },
      {
        id: "pkg-laser-total",
        slug: "laser-total-body",
        kk: "Total Smooth · Барлық дене лазері",
        ru: "Total Smooth · Лазер всё тело",
        descKk: "Аяқ толық + Қол толық + Терең бикини + Қолтық + Бет аймағы.",
        descRu: "Ноги полностью + Руки полностью + Глубокое бикини + Подмышки + Лицо.",
        zones: ["bikini_deep", "underarms", "thighs", "lower_legs", "arms_full", "face"],
        method: "laser",
        reg: 49500,
        price: 34900,
        dur: 85,
      },
      {
        id: "pkg-wax-smooth",
        slug: "wax-velvet-duo",
        kk: "Velvet Duo · Балауыз (Аяқ толық + Бикини)",
        ru: "Velvet Duo · Воск (Ноги полностью + Бикини)",
        descKk: "Италиялық полимерлі балауызбен мінсіз тегістік.",
        descRu: "Безупречная гладкость премиальным итальянским воском.",
        zones: ["bikini_deep", "thighs", "lower_legs"],
        method: "wax",
        reg: 21500,
        price: 17500,
        dur: 65,
      },
    ];

    for (const p of packages) {
      await db.run(
        `INSERT OR IGNORE INTO packages (id, slug, name_kk, name_ru, description_kk, description_ru, zone_codes_json, method, regular_price_kzt, package_price_kzt, duration_minutes, is_active, is_demo)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, 1)`,
        p.id,
        p.slug,
        p.kk,
        p.ru,
        p.descKk,
        p.descRu,
        JSON.stringify(p.zones),
        p.method,
        p.reg,
        p.price,
        p.dur
      );
    }

    // 7. Memberships
    const memberships = [
      {
        id: "mem-sugar-4",
        slug: "sugar-club-4",
        kk: "Sugar Club · 4 сеанс",
        ru: "Sugar Club · 4 визита",
        descKk: "Ай сайынғы шугаринг рәсімдеріне 20% жеңілдік және басымдықпен уақыт таңдау.",
        descRu: "Скидка 20% на регулярный шугаринг и приоритетный выбор удобного времени.",
        sessions: 4,
        days: 150,
        price: 48000,
        disc: 20,
      },
      {
        id: "mem-laser-6",
        slug: "laser-course-6",
        kk: "Laser Course · 6 сеанс (3 аймақ)",
        ru: "Laser Course · 6 сеансов (3 зоны)",
        descKk: "Тұрақты нәтижеге арналған 6 сеанстық лазер курсы. 25% үнемдеу.",
        descRu: "Базовый курс из 6 сеансов для стойкого результата. Выгода 25%.",
        sessions: 6,
        days: 240,
        price: 89000,
        disc: 25,
      },
      {
        id: "mem-vip-10",
        slug: "san-atelier-10",
        kk: "SÄN Atelier VIP · 10 сеанс",
        ru: "SÄN Atelier VIP · 10 сеансов",
        descKk: "Кез келген әдіске жарамды 10 сеанс + тегін энзимді SPA-күтім қосылады.",
        descRu: "10 визитов на любые методики + комплиментарный энзимный SPA-уход после каждой процедуры.",
        sessions: 10,
        days: 365,
        price: 155000,
        disc: 30,
      },
    ];

    for (const m of memberships) {
      await db.run(
        `INSERT OR IGNORE INTO memberships (id, slug, name_kk, name_ru, description_kk, description_ru, total_sessions, validity_days, price_kzt, discount_percent, is_active, is_demo)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, 1)`,
        m.id,
        m.slug,
        m.kk,
        m.ru,
        m.descKk,
        m.descRu,
        m.sessions,
        m.days,
        m.price,
        m.disc
      );
    }

    // 8. Promotions
    const promos = [
      {
        id: "prm-first20",
        code: "FIRST20",
        kk: "Алғашқы келуге −20% жеңілдік",
        ru: "−20% на первый визит в студию",
        descKk: "Барлық шугаринг, балауыз және лазерлік процедураларға алғаш рет жазылған клиенттерге.",
        descRu: "Действует для новых гостей на любую процедуру шугаринга, воска или лазера.",
        type: "percent",
        val: 20,
        min: 3500,
      },
      {
        id: "prm-laser15",
        code: "LASER15",
        kk: "Лазер кешендеріне −15%",
        ru: "−15% на комплексы диодного лазера",
        descKk: "2 немесе одан да көп аймақты таңдағанда промокодты қолданыңыз.",
        descRu: "Применяется при выборе от 2 зон лазерной эпиляции.",
        type: "percent",
        val: 15,
        min: 10000,
      },
      {
        id: "prm-silk3000",
        code: "SILK3000",
        kk: "3 000 ₸ сыйлық бонусы",
        ru: "Скидка 3 000 ₸ на спа-комплексы",
        descKk: "15 000 ₸-ден жоғары тапсырыстарға тікелей шегерім.",
        descRu: "Прямая скидка на заказ от 15 000 ₸.",
        type: "fixed",
        val: 3000,
        min: 15000,
      },
    ];

    for (const pr of promos) {
      await db.run(
        `INSERT OR IGNORE INTO promotions (id, code, title_kk, title_ru, description_kk, description_ru, discount_type, discount_value, min_order_kzt, is_active, is_demo)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 1, 1)`,
        pr.id,
        pr.code,
        pr.kk,
        pr.ru,
        pr.descKk,
        pr.descRu,
        pr.type,
        pr.val,
        pr.min
      );
    }

    // 9. Demo Customers, Appointments, Payments, Expenses, Reviews, Inventory, CRM, Automation
    const cust1 = "cust-aigerim";
    const cust2 = "cust-madina";
    await db.run(
      `INSERT OR IGNORE INTO customers (id, full_name, phone, email, preferred_locale, loyalty_points, total_spent_kzt, tags_json, notify_whatsapp, marketing_consent, is_demo)
       VALUES (?, 'Айгерім Сатыбалды', '+77015550101', 'aigerim@example.kz', 'kk', 1450, 42000, '["VIP", "laser_course"]', 1, 1, 1)`,
      cust1
    );
    await db.run(
      `INSERT OR IGNORE INTO customers (id, full_name, phone, email, preferred_locale, loyalty_points, total_spent_kzt, tags_json, notify_whatsapp, marketing_consent, is_demo)
       VALUES (?, 'Алина Смирнова', '+77015550202', 'alina@example.kz', 'ru', 600, 18500, '["sugaring"]', 1, 1, 1)`,
      cust2
    );

    await db.run(
      `INSERT OR IGNORE INTO customer_memberships (id, customer_id, membership_id, remaining_sessions, expires_at, status, is_demo)
       VALUES ('cmem-1', ?, 'mem-laser-6', 4, ?, 'active', 1)`,
      cust1,
      addDaysToDateStr(todayAlmatyDate(), 180) + "T18:00:00.000Z"
    );

    const today = todayAlmatyDate();
    const tomorrow = addDaysToDateStr(today, 1);
    const yesterday = addDaysToDateStr(today, -1);

    const apt1Start = almatyLocalToUtcIso(yesterday, "11:00");
    const apt1End = almatyLocalToUtcIso(yesterday, "11:30");
    const apt2Start = almatyLocalToUtcIso(tomorrow, "15:00");
    const apt2End = almatyLocalToUtcIso(tomorrow, "15:45");

    await db.run(
      `INSERT OR IGNORE INTO appointments (id, booking_code, branch_id, customer_id, staff_id, primary_service_id, start_at, end_at, status, subtotal_kzt, discount_kzt, bonus_used_kzt, total_kzt, source, client_comment, is_demo)
       VALUES ('apt-demo-1', 'SAN-1001', ?, ?, 'st-owner', 'srv-laser-bikini', ?, ?, 'completed', 12000, 3100, 0, 8900, 'web', 'Демо жазба', 1)`,
      branchId,
      cust1,
      apt1Start,
      apt1End
    );

    await db.run(
      `INSERT OR IGNORE INTO appointments (id, booking_code, branch_id, customer_id, staff_id, primary_service_id, start_at, end_at, status, subtotal_kzt, discount_kzt, bonus_used_kzt, total_kzt, source, client_comment, is_demo)
       VALUES ('apt-demo-2', 'SAN-1002', ?, ?, 'st-owner', 'srv-sugar-legs', ?, ?, 'confirmed', 11000, 0, 0, 11000, 'web', 'Кешке ыңғайлы', 1)`,
      branchId,
      cust2,
      apt2Start,
      apt2End
    );

    await db.run(
      `INSERT OR IGNORE INTO appointment_items (id, appointment_id, service_id, body_zone_id, label_kk, label_ru, price_kzt, duration_minutes)
       VALUES ('apti-1', 'apt-demo-1', 'srv-laser-bikini', 'zn-bikini-deep', 'Диодты лазер 808 нм · Терең бикини', 'Диодный лазер 808 нм · Глубокое бикини', 8900, 25)`
    );

    await db.run(
      `INSERT OR IGNORE INTO appointment_items (id, appointment_id, service_id, body_zone_id, label_kk, label_ru, price_kzt, duration_minutes)
       VALUES ('apti-2', 'apt-demo-2', 'srv-sugar-legs', 'zn-lower-legs', 'Шугаринг · Аяқ толық', 'Шугаринг · Ноги полностью', 11000, 45)`
    );

    await db.run(
      `INSERT OR IGNORE INTO payments (id, appointment_id, customer_id, amount_kzt, method, status, confirmed_at, is_demo)
       VALUES ('pay-demo-1', 'apt-demo-1', ?, 8900, 'kaspi', 'confirmed', ?, 1)`,
      cust1,
      apt1End
    );

    await db.run(
      `INSERT OR IGNORE INTO expenses (id, branch_id, category, title, amount_kzt, expense_date, is_demo)
       VALUES ('exp-demo-1', ?, 'consumables', 'Органикалық қант пастасы + бір реттік жаялықтар', 18500, ?, 1)`,
      branchId,
      yesterday
    );

    await db.run(
      `INSERT OR IGNORE INTO loyalty_transactions (id, customer_id, appointment_id, delta_points, reason, is_demo)
       VALUES ('loy-demo-1', ?, 'apt-demo-1', 445, '5% кэшбэк · SAN-1001', 1)`,
      cust1
    );

    // 10. Reviews (only approved shown publicly)
    const demoReviews = [
      {
        id: "rev-1",
        cust: cust1,
        srv: "srv-laser-bikini",
        author: "Айгерім С.",
        rating: 5,
        comment: "Сапфирлі салқындатуы расымен ауыртпайды екен! Камила өте ұқыпты, бәрін түсіндіріп жасады. 3-ші процедурадан кейін нәтиже керемет.",
      },
      {
        id: "rev-2",
        cust: cust2,
        srv: "srv-sugar-bikini",
        author: "Алина С.",
        rating: 5,
        comment: "Очень уютная атмосфера и идеальная стерильность. Мастер Алия работает невероятно бережно — впервые на шугаринге без раздражения.",
      },
      {
        id: "rev-3",
        cust: null,
        srv: "srv-wax-bikini",
        author: "Мадина Қ.",
        rating: 5,
        comment: "Интерактивті дене картасы арқылы өзіме керек аймақтарды есептеп, 1 минутта жазылдым. Сервис жоғары деңгейде!",
      },
      {
        id: "rev-4",
        cust: null,
        srv: "srv-skincare-enzyme",
        author: "Елена К.",
        rating: 5,
        comment: "Энзимный уход спас от проблемы вросших волос. Студия пахнет спокойствием и чистотой, никаких очередей.",
      },
    ];

    for (const r of demoReviews) {
      await db.run(
        `INSERT OR IGNORE INTO reviews (id, customer_id, service_id, author_name, rating, comment, status, is_demo)
         VALUES (?, ?, ?, ?, ?, ?, 'approved', 1)`,
        r.id,
        r.cust,
        r.srv,
        r.author,
        r.rating,
        r.comment
      );
    }

    // 11. Inventory
    const invItems = [
      { id: "inv-1", sku: "SUGAR-SOFT-1KG", kk: "Органикалық қант пастасы (Soft, 1 кг)", ru: "Сахарная паста органическая (Soft, 1 кг)", unit: "банка", qty: 14, min: 4, cost: 8500 },
      { id: "inv-2", sku: "WAX-ITAL-ROSE", kk: "Italwax полимерлі балауыз (Rose, 1 кг)", ru: "Полимерный воск Italwax (Rose, 1 кг)", unit: "пакет", qty: 9, min: 3, cost: 11200 },
      { id: "inv-3", sku: "GEL-LASER-5L", kk: "Диодты лазерге арналған гель (5 л)", ru: "Ультразвуковой гель для диодного лазера (5 л)", unit: "канистра", qty: 3, min: 2, cost: 6400 },
      { id: "inv-4", sku: "GLOVES-NITRILE-M", kk: "Нитрилді стерильді қолғап (M, 100 дана)", ru: "Перчатки нитриловые (M, 100 шт)", unit: "қорап", qty: 22, min: 6, cost: 2800 },
    ];

    for (const i of invItems) {
      await db.run(
        `INSERT OR IGNORE INTO inventory (id, branch_id, sku, name_kk, name_ru, unit, quantity, min_threshold, unit_cost_kzt, is_demo)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 1)`,
        i.id,
        branchId,
        i.sku,
        i.kk,
        i.ru,
        i.unit,
        i.qty,
        i.min,
        i.cost
      );
    }

    // 12. Gift certificate demo
    await db.run(
      `INSERT OR IGNORE INTO gift_certificates (id, code, amount_kzt, remaining_kzt, purchaser_name, purchaser_phone, recipient_name, recipient_message, status, expires_at, is_demo)
       VALUES ('gc-demo-1', 'SAN-GIFT-2026', 25000, 25000, 'Данияр', '+77015550909', 'Аружан', 'Сұлулық пен жайлылық сыйлаймын!', 'active', ?, 1)`,
      addDaysToDateStr(today, 365) + "T18:00:00.000Z"
    );

    // 13. CRM Leads
    const leads = [
      { id: "lead-1", cust: cust1, name: "Айгерім Сатыбалды", phone: "+77015550101", stage: "returning_customer", source: "web", val: 89000 },
      { id: "lead-2", cust: cust2, name: "Алина Смирнова", phone: "+77015550202", stage: "booking_confirmed", source: "instagram", val: 11000 },
      { id: "lead-3", cust: null, name: "Диана Мұратова", phone: "+77029998877", stage: "consultation", source: "ai_consultant", val: 19900 },
    ];
    for (const l of leads) {
      await db.run(
        `INSERT OR IGNORE INTO crm_leads (id, customer_id, full_name, phone, stage, source, estimated_value_kzt, is_demo)
         VALUES (?, ?, ?, ?, ?, ?, ?, 1)`,
        l.id,
        l.cust,
        l.name,
        l.phone,
        l.stage,
        l.source,
        l.val
      );
    }

    // 14. Automation Workflows (ManyChat-style node flows)
    const wf1Nodes = [
      { id: "n1", type: "trigger", label: "Жаңа жазылу жасалды / Appointment Created", config: { event: "appointment.created" } },
      { id: "n2", type: "condition", label: "WhatsApp рұқсаты бар ма?", config: { field: "notify_whatsapp", equals: true } },
      { id: "n3", type: "send_message", label: "Растау хабарламасы (WhatsApp)", config: { channel: "whatsapp", template: "Сәлеметсіз бе, {{name}}! {{code}} жазылуыңыз {{time}} уақытына тіркелді." } },
      { id: "n4", type: "notify_admin", label: "Админге Telegram хабарлама", config: { channel: "telegram", template: "Жаңа бронь: {{name}} — {{total}} ₸" } },
      { id: "n5", type: "add_tag", label: "Тег қосу: booked_online", config: { tag: "booked_online" } },
      { id: "n6", type: "stop", label: "Аяқтау / Stop", config: {} },
    ];

    const wf2Nodes = [
      { id: "m1", type: "trigger", label: "Процедура аяқталды / Appointment Completed", config: { event: "appointment.completed" } },
      { id: "m2", type: "delay", label: "24 сағат күту", config: { hours: 24 } },
      { id: "m3", type: "send_message", label: "Күтім ережесі және пікір сұрау", config: { channel: "whatsapp", template: "Кешегі процедура қалай өтті? Пікіріңізді қалдырыңыз." } },
      { id: "m4", type: "change_status", label: "CRM кезеңі → Completed", config: { crmStage: "completed" } },
      { id: "m5", type: "stop", label: "Аяқтау / Stop", config: {} },
    ];

    await db.run(
      `INSERT OR IGNORE INTO automation_workflows (id, name, trigger_event, nodes_json, is_active, is_demo)
       VALUES ('wf-booking-confirm', 'Жаңа бронь растауы және админ хабарламасы', 'appointment.created', ?, 1, 1)`,
      JSON.stringify(wf1Nodes)
    );

    await db.run(
      `INSERT OR IGNORE INTO automation_workflows (id, name, trigger_event, nodes_json, is_active, is_demo)
       VALUES ('wf-post-visit', 'Процедурадан кейінгі күтім және пікір', 'appointment.completed', ?, 1, 1)`,
      JSON.stringify(wf2Nodes)
    );
  });
}

export async function getDemoStats(): Promise<{ demoRecords: number; realRecords: number; demoPurged: boolean }> {
  const db = await getDb();
  const tables = ["branches", "staff", "services", "customers", "appointments", "payments", "expenses", "reviews", "crm_leads"];
  const [counts, purgedRow] = await Promise.all([
    Promise.all(
      tables.map(async (tbl) => {
        const [d, r] = await Promise.all([
          db.get<{ c: number }>(`SELECT COUNT(*) as c FROM ${tbl} WHERE is_demo = 1`),
          db.get<{ c: number }>(`SELECT COUNT(*) as c FROM ${tbl} WHERE is_demo = 0`),
        ]);
        return { d: d?.c ?? 0, r: r?.c ?? 0 };
      })
    ),
    db.get<{ value_kk: string }>("SELECT value_kk FROM site_content WHERE key = 'demo_data_purged'"),
  ]);

  let demoRecords = 0;
  let realRecords = 0;
  for (const row of counts) {
    demoRecords += row.d;
    realRecords += row.r;
  }
  const purged = purgedRow?.value_kk === "true";
  return { demoRecords, realRecords, demoPurged: purged };
}

export async function purgeDemoData(): Promise<void> {
  await runBatchInTransaction(async (db) => {
    // Delete in dependency-safe order
    await db.run("DELETE FROM payments WHERE is_demo = 1");
    await db.run("DELETE FROM loyalty_transactions WHERE is_demo = 1");
    await db.run("DELETE FROM appointments WHERE is_demo = 1");
    await db.run("DELETE FROM customer_memberships WHERE is_demo = 1");
    await db.run("DELETE FROM crm_leads WHERE is_demo = 1");
    await db.run("DELETE FROM reviews WHERE is_demo = 1");
    await db.run("DELETE FROM expenses WHERE is_demo = 1");
    await db.run("DELETE FROM inventory WHERE is_demo = 1");
    await db.run("DELETE FROM gift_certificates WHERE is_demo = 1");
    await db.run("DELETE FROM promotions WHERE is_demo = 1");
    await db.run("DELETE FROM packages WHERE is_demo = 1");
    await db.run("DELETE FROM memberships WHERE is_demo = 1");
    await db.run("DELETE FROM automation_workflows WHERE is_demo = 1");
    await db.run("DELETE FROM customers WHERE is_demo = 1");
    await db.run("DELETE FROM services WHERE is_demo = 1");
    await db.run("DELETE FROM staff WHERE is_demo = 1");
    await db.run("DELETE FROM branches WHERE is_demo = 1");
    await db.run(`INSERT OR REPLACE INTO site_content (key, value_kk, value_ru) VALUES ('demo_data_purged', 'true', 'true')`);
  });
}
