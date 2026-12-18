import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";

export interface BatchStatement {
  sql: string;
  params?: unknown[];
}

export interface AsyncDb {
  get<T = Record<string, unknown>>(sql: string, ...params: unknown[]): Promise<T | undefined>;
  all<T = Record<string, unknown>>(sql: string, ...params: unknown[]): Promise<T[]>;
  run(sql: string, ...params: unknown[]): Promise<{ changes: number }>;
  batch(statements: BatchStatement[]): Promise<void>;
  exec(sql: string): Promise<void>;
  isD1: boolean;
}

interface D1PreparedStatementLike {
  bind(...values: unknown[]): D1PreparedStatementLike;
  first<T = unknown>(): Promise<T | null>;
  all<T = unknown>(): Promise<{ results?: T[] }>;
  run(): Promise<{ meta?: { changes?: number } }>;
}

interface D1DatabaseLike {
  prepare(query: string): D1PreparedStatementLike;
  batch(statements: D1PreparedStatementLike[]): Promise<unknown[]>;
  exec(query: string): Promise<unknown>;
}

interface NodeSqliteDbLike {
  exec(sql: string): void;
  close(): void;
  prepare(sql: string): {
    get(...params: unknown[]): unknown;
    all(...params: unknown[]): unknown[];
    run(...params: unknown[]): { changes: number | bigint };
  };
}

const globalForDb = globalThis as unknown as {
  __sanNodeDb?: NodeSqliteDbLike;
  __sanNodeDbPath?: string;
  __sanSchemaReady?: boolean;
};

function wrapD1(d1: D1DatabaseLike): AsyncDb {
  return {
    isD1: true,
    async get<T = Record<string, unknown>>(sql: string, ...params: unknown[]): Promise<T | undefined> {
      const stmt = params.length > 0 ? d1.prepare(sql).bind(...params) : d1.prepare(sql);
      const row = await stmt.first<T>();
      return row ?? undefined;
    },
    async all<T = Record<string, unknown>>(sql: string, ...params: unknown[]): Promise<T[]> {
      const stmt = params.length > 0 ? d1.prepare(sql).bind(...params) : d1.prepare(sql);
      const res = await stmt.all<T>();
      return (res.results ?? []) as T[];
    },
    async run(sql: string, ...params: unknown[]): Promise<{ changes: number }> {
      const stmt = params.length > 0 ? d1.prepare(sql).bind(...params) : d1.prepare(sql);
      const res = await stmt.run();
      return { changes: Number(res.meta?.changes ?? 0) };
    },
    async batch(statements: BatchStatement[]): Promise<void> {
      if (statements.length === 0) return;
      const prepared = statements.map((s) =>
        s.params && s.params.length > 0 ? d1.prepare(s.sql).bind(...s.params) : d1.prepare(s.sql)
      );
      await d1.batch(prepared);
    },
    async exec(sql: string): Promise<void> {
      await d1.exec(sql);
    },
  };
}

function wrapNodeSqlite(db: NodeSqliteDbLike): AsyncDb {
  return {
    isD1: false,
    async get<T = Record<string, unknown>>(sql: string, ...params: unknown[]): Promise<T | undefined> {
      const row = db.prepare(sql).get(...params);
      return (row ? { ...(row as Record<string, unknown>) } : undefined) as T | undefined;
    },
    async all<T = Record<string, unknown>>(sql: string, ...params: unknown[]): Promise<T[]> {
      const rows = db.prepare(sql).all(...params);
      return rows.map((r) => ({ ...(r as Record<string, unknown>) })) as T[];
    },
    async run(sql: string, ...params: unknown[]): Promise<{ changes: number }> {
      const res = db.prepare(sql).run(...params);
      return { changes: Number(res.changes ?? 0) };
    },
    async batch(statements: BatchStatement[]): Promise<void> {
      for (const s of statements) {
        db.prepare(s.sql).run(...(s.params ?? []));
      }
    },
    async exec(sql: string): Promise<void> {
      db.exec(sql);
    },
  };
}

export async function getDb(): Promise<AsyncDb> {
  // 1. Prefer Cloudflare Workers D1 binding when running on workerd / vinext
  try {
    const cfModName = "cloudflare:workers";
    const cf = (await import(/* webpackIgnore: true */ /* @vite-ignore */ cfModName)) as {
      env?: { DB?: D1DatabaseLike };
    };
    if (cf?.env?.DB) {
      const d1Db = wrapD1(cf.env.DB);
      if (!globalForDb.__sanSchemaReady) {
        await initSchema(d1Db);
        globalForDb.__sanSchemaReady = true;
      }
      return d1Db;
    }
  } catch {
    // Not in Cloudflare Workers runtime — fall through to local Node.js SQLite
  }

  // 2. Local Node.js fallback (node:sqlite) for CLI tests and next dev/start
  const sqliteBuiltin = (process as unknown as {
    getBuiltinModule?: (id: string) => { DatabaseSync: new (dbPath: string) => NodeSqliteDbLike };
  }).getBuiltinModule?.("node:sqlite");

  let DatabaseSync = sqliteBuiltin?.DatabaseSync;
  if (!DatabaseSync) {
    const sqliteModName = "node:sqlite";
    DatabaseSync = ((await import(/* webpackIgnore: true */ /* @vite-ignore */ sqliteModName)) as {
      DatabaseSync: new (dbPath: string) => NodeSqliteDbLike;
    }).DatabaseSync;
  }

  const configured = process.env.SQLITE_DB_PATH || "./data/studio.db";
  const dbPath = path.isAbsolute(configured) ? configured : path.join(process.cwd(), configured);

  if (!globalForDb.__sanNodeDb || globalForDb.__sanNodeDbPath !== dbPath) {
    fs.mkdirSync(path.dirname(dbPath), { recursive: true });
    const nodeDb = new DatabaseSync(dbPath);
    nodeDb.exec("PRAGMA journal_mode = WAL;");
    nodeDb.exec("PRAGMA foreign_keys = ON;");
    nodeDb.exec("PRAGMA busy_timeout = 5000;");
    globalForDb.__sanNodeDb = nodeDb;
    globalForDb.__sanNodeDbPath = dbPath;
    globalForDb.__sanSchemaReady = false;
  }

  const wrapped = wrapNodeSqlite(globalForDb.__sanNodeDb);
  if (!globalForDb.__sanSchemaReady) {
    await initSchema(wrapped);
    globalForDb.__sanSchemaReady = true;
  }
  return wrapped;
}

export function resetDbConnectionForTest(): void {
  if (globalForDb.__sanNodeDb) {
    try {
      globalForDb.__sanNodeDb.close();
    } catch {
      // ignore
    }
    globalForDb.__sanNodeDb = undefined;
    globalForDb.__sanNodeDbPath = undefined;
    globalForDb.__sanSchemaReady = false;
  }
}

export function newId(): string {
  return crypto.randomUUID();
}

export async function runInTransaction<T>(fn: (db: AsyncDb) => Promise<T>): Promise<T> {
  const db = await getDb();
  if (db.isD1) {
    // D1 executes statements on a single primary Durable Object; atomic WHERE NOT EXISTS guards prevent races
    return await fn(db);
  }
  await db.exec("BEGIN IMMEDIATE;");
  try {
    const result = await fn(db);
    await db.exec("COMMIT;");
    return result;
  } catch (err) {
    try {
      await db.exec("ROLLBACK;");
    } catch {
      // ignore
    }
    throw err;
  }
}

export const SCHEMA_STATEMENTS: string[] = [
  `CREATE TABLE IF NOT EXISTS users (
    id TEXT PRIMARY KEY,
    email TEXT UNIQUE,
    phone TEXT UNIQUE,
    password_hash TEXT,
    role TEXT NOT NULL CHECK (role IN ('owner', 'administrator', 'specialist', 'accountant', 'customer')),
    is_active INTEGER NOT NULL DEFAULT 1,
    last_login_at TEXT,
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    updated_at TEXT NOT NULL DEFAULT (datetime('now'))
  )`,
  `CREATE TABLE IF NOT EXISTS profiles (
    user_id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
    full_name TEXT NOT NULL,
    avatar_url TEXT,
    preferred_locale TEXT NOT NULL DEFAULT 'kk' CHECK (preferred_locale IN ('kk', 'ru')),
    notify_whatsapp INTEGER NOT NULL DEFAULT 1,
    notify_telegram INTEGER NOT NULL DEFAULT 0,
    notify_sms INTEGER NOT NULL DEFAULT 1,
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    updated_at TEXT NOT NULL DEFAULT (datetime('now'))
  )`,
  `CREATE TABLE IF NOT EXISTS branches (
    id TEXT PRIMARY KEY,
    name_kk TEXT NOT NULL,
    name_ru TEXT NOT NULL,
    city TEXT NOT NULL DEFAULT 'Turkestan',
    address_kk TEXT NOT NULL,
    address_ru TEXT NOT NULL,
    phone TEXT NOT NULL,
    whatsapp_number TEXT NOT NULL,
    instagram_handle TEXT DEFAULT '',
    timezone TEXT NOT NULL DEFAULT 'Asia/Almaty',
    open_time TEXT NOT NULL DEFAULT '09:00',
    close_time TEXT NOT NULL DEFAULT '21:00',
    is_active INTEGER NOT NULL DEFAULT 1,
    is_demo INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  )`,
  `CREATE TABLE IF NOT EXISTS staff (
    id TEXT PRIMARY KEY,
    user_id TEXT REFERENCES users(id) ON DELETE SET NULL,
    branch_id TEXT NOT NULL REFERENCES branches(id) ON DELETE CASCADE,
    full_name TEXT NOT NULL,
    role_title_kk TEXT NOT NULL,
    role_title_ru TEXT NOT NULL,
    bio_kk TEXT NOT NULL DEFAULT '',
    bio_ru TEXT NOT NULL DEFAULT '',
    experience_years INTEGER NOT NULL DEFAULT 1 CHECK (experience_years >= 0),
    specializations_json TEXT NOT NULL DEFAULT '[]',
    avatar_url TEXT,
    is_active INTEGER NOT NULL DEFAULT 1,
    is_demo INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  )`,
  `CREATE TABLE IF NOT EXISTS staff_schedules (
    id TEXT PRIMARY KEY,
    staff_id TEXT NOT NULL REFERENCES staff(id) ON DELETE CASCADE,
    day_of_week INTEGER NOT NULL CHECK (day_of_week BETWEEN 0 AND 6),
    is_working INTEGER NOT NULL DEFAULT 1,
    start_time TEXT NOT NULL DEFAULT '09:00',
    end_time TEXT NOT NULL DEFAULT '21:00',
    specific_date TEXT,
    is_day_off INTEGER NOT NULL DEFAULT 0
  )`,
  `CREATE TABLE IF NOT EXISTS staff_breaks (
    id TEXT PRIMARY KEY,
    staff_id TEXT NOT NULL REFERENCES staff(id) ON DELETE CASCADE,
    day_of_week INTEGER CHECK (day_of_week BETWEEN 0 AND 6),
    specific_date TEXT,
    start_time TEXT NOT NULL,
    end_time TEXT NOT NULL,
    reason TEXT DEFAULT 'Break'
  )`,
  `CREATE TABLE IF NOT EXISTS service_categories (
    id TEXT PRIMARY KEY,
    slug TEXT UNIQUE NOT NULL,
    name_kk TEXT NOT NULL,
    name_ru TEXT NOT NULL,
    description_kk TEXT NOT NULL DEFAULT '',
    description_ru TEXT NOT NULL DEFAULT '',
    image_url TEXT,
    sort_order INTEGER NOT NULL DEFAULT 0,
    is_active INTEGER NOT NULL DEFAULT 1
  )`,
  `CREATE TABLE IF NOT EXISTS services (
    id TEXT PRIMARY KEY,
    category_id TEXT NOT NULL REFERENCES service_categories(id) ON DELETE RESTRICT,
    slug TEXT UNIQUE NOT NULL,
    name_kk TEXT NOT NULL,
    name_ru TEXT NOT NULL,
    description_kk TEXT NOT NULL,
    description_ru TEXT NOT NULL,
    image_url TEXT,
    price_kzt INTEGER NOT NULL CHECK (price_kzt >= 0),
    promo_price_kzt INTEGER CHECK (promo_price_kzt IS NULL OR promo_price_kzt >= 0),
    duration_minutes INTEGER NOT NULL CHECK (duration_minutes > 0),
    prep_rules_kk TEXT NOT NULL DEFAULT '',
    prep_rules_ru TEXT NOT NULL DEFAULT '',
    contraindications_kk TEXT NOT NULL DEFAULT '',
    contraindications_ru TEXT NOT NULL DEFAULT '',
    aftercare_kk TEXT NOT NULL DEFAULT '',
    aftercare_ru TEXT NOT NULL DEFAULT '',
    specialist_ids_json TEXT NOT NULL DEFAULT '[]',
    is_active INTEGER NOT NULL DEFAULT 1,
    is_demo INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    updated_at TEXT NOT NULL DEFAULT (datetime('now'))
  )`,
  `CREATE TABLE IF NOT EXISTS body_zones (
    id TEXT PRIMARY KEY,
    code TEXT UNIQUE NOT NULL,
    svg_region_id TEXT NOT NULL,
    view_side TEXT NOT NULL CHECK (view_side IN ('front', 'back', 'both')),
    name_kk TEXT NOT NULL,
    name_ru TEXT NOT NULL,
    sugaring_price_kzt INTEGER NOT NULL DEFAULT 0,
    wax_price_kzt INTEGER NOT NULL DEFAULT 0,
    laser_price_kzt INTEGER NOT NULL DEFAULT 0,
    skincare_price_kzt INTEGER NOT NULL DEFAULT 0,
    duration_minutes INTEGER NOT NULL DEFAULT 15 CHECK (duration_minutes > 0),
    is_sensitive INTEGER NOT NULL DEFAULT 0,
    is_active INTEGER NOT NULL DEFAULT 1,
    sort_order INTEGER NOT NULL DEFAULT 0
  )`,
  `CREATE TABLE IF NOT EXISTS customers (
    id TEXT PRIMARY KEY,
    user_id TEXT UNIQUE REFERENCES users(id) ON DELETE SET NULL,
    full_name TEXT NOT NULL,
    phone TEXT UNIQUE NOT NULL,
    email TEXT,
    preferred_locale TEXT NOT NULL DEFAULT 'kk' CHECK (preferred_locale IN ('kk', 'ru')),
    loyalty_points INTEGER NOT NULL DEFAULT 0 CHECK (loyalty_points >= 0),
    total_spent_kzt INTEGER NOT NULL DEFAULT 0 CHECK (total_spent_kzt >= 0),
    tags_json TEXT NOT NULL DEFAULT '[]',
    notify_whatsapp INTEGER NOT NULL DEFAULT 1,
    notify_telegram INTEGER NOT NULL DEFAULT 0,
    marketing_consent INTEGER NOT NULL DEFAULT 0,
    is_demo INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    updated_at TEXT NOT NULL DEFAULT (datetime('now'))
  )`,
  `CREATE TABLE IF NOT EXISTS appointments (
    id TEXT PRIMARY KEY,
    booking_code TEXT UNIQUE NOT NULL,
    branch_id TEXT NOT NULL REFERENCES branches(id) ON DELETE RESTRICT,
    customer_id TEXT NOT NULL REFERENCES customers(id) ON DELETE RESTRICT,
    staff_id TEXT NOT NULL REFERENCES staff(id) ON DELETE RESTRICT,
    primary_service_id TEXT NOT NULL REFERENCES services(id) ON DELETE RESTRICT,
    start_at TEXT NOT NULL,
    end_at TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'confirmed', 'completed', 'cancelled', 'no_show', 'rescheduled')),
    subtotal_kzt INTEGER NOT NULL DEFAULT 0,
    discount_kzt INTEGER NOT NULL DEFAULT 0,
    bonus_used_kzt INTEGER NOT NULL DEFAULT 0,
    total_kzt INTEGER NOT NULL DEFAULT 0,
    promo_code TEXT,
    source TEXT NOT NULL DEFAULT 'web',
    utm_source TEXT,
    utm_medium TEXT,
    utm_campaign TEXT,
    client_comment TEXT DEFAULT '',
    is_demo INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    updated_at TEXT NOT NULL DEFAULT (datetime('now')),
    CHECK (end_at > start_at)
  )`,
  `CREATE TABLE IF NOT EXISTS appointment_items (
    id TEXT PRIMARY KEY,
    appointment_id TEXT NOT NULL REFERENCES appointments(id) ON DELETE CASCADE,
    service_id TEXT REFERENCES services(id) ON DELETE SET NULL,
    body_zone_id TEXT REFERENCES body_zones(id) ON DELETE SET NULL,
    label_kk TEXT NOT NULL,
    label_ru TEXT NOT NULL,
    price_kzt INTEGER NOT NULL CHECK (price_kzt >= 0),
    duration_minutes INTEGER NOT NULL CHECK (duration_minutes > 0)
  )`,
  `CREATE TABLE IF NOT EXISTS payments (
    id TEXT PRIMARY KEY,
    appointment_id TEXT REFERENCES appointments(id) ON DELETE SET NULL,
    customer_id TEXT NOT NULL REFERENCES customers(id) ON DELETE RESTRICT,
    amount_kzt INTEGER NOT NULL CHECK (amount_kzt >= 0),
    method TEXT NOT NULL CHECK (method IN ('kaspi', 'card', 'cash', 'membership', 'gift_certificate')),
    status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'confirmed', 'refunded', 'failed')),
    confirmed_by TEXT REFERENCES users(id) ON DELETE SET NULL,
    confirmed_at TEXT,
    is_demo INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  )`,
  `CREATE TABLE IF NOT EXISTS expenses (
    id TEXT PRIMARY KEY,
    branch_id TEXT NOT NULL REFERENCES branches(id) ON DELETE CASCADE,
    category TEXT NOT NULL,
    title TEXT NOT NULL,
    amount_kzt INTEGER NOT NULL CHECK (amount_kzt >= 0),
    expense_date TEXT NOT NULL,
    recorded_by TEXT REFERENCES users(id) ON DELETE SET NULL,
    is_demo INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  )`,
  `CREATE TABLE IF NOT EXISTS packages (
    id TEXT PRIMARY KEY,
    slug TEXT UNIQUE NOT NULL,
    name_kk TEXT NOT NULL,
    name_ru TEXT NOT NULL,
    description_kk TEXT NOT NULL,
    description_ru TEXT NOT NULL,
    zone_codes_json TEXT NOT NULL DEFAULT '[]',
    method TEXT NOT NULL CHECK (method IN ('sugaring', 'wax', 'laser', 'skincare')),
    regular_price_kzt INTEGER NOT NULL,
    package_price_kzt INTEGER NOT NULL,
    duration_minutes INTEGER NOT NULL,
    is_active INTEGER NOT NULL DEFAULT 1,
    is_demo INTEGER NOT NULL DEFAULT 0
  )`,
  `CREATE TABLE IF NOT EXISTS memberships (
    id TEXT PRIMARY KEY,
    slug TEXT UNIQUE NOT NULL,
    name_kk TEXT NOT NULL,
    name_ru TEXT NOT NULL,
    description_kk TEXT NOT NULL,
    description_ru TEXT NOT NULL,
    total_sessions INTEGER NOT NULL CHECK (total_sessions > 0),
    validity_days INTEGER NOT NULL DEFAULT 90,
    price_kzt INTEGER NOT NULL CHECK (price_kzt >= 0),
    discount_percent INTEGER NOT NULL DEFAULT 15,
    is_active INTEGER NOT NULL DEFAULT 1,
    is_demo INTEGER NOT NULL DEFAULT 0
  )`,
  `CREATE TABLE IF NOT EXISTS customer_memberships (
    id TEXT PRIMARY KEY,
    customer_id TEXT NOT NULL REFERENCES customers(id) ON DELETE CASCADE,
    membership_id TEXT NOT NULL REFERENCES memberships(id) ON DELETE RESTRICT,
    remaining_sessions INTEGER NOT NULL CHECK (remaining_sessions >= 0),
    expires_at TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'exhausted', 'expired', 'cancelled')),
    is_demo INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  )`,
  `CREATE TABLE IF NOT EXISTS loyalty_transactions (
    id TEXT PRIMARY KEY,
    customer_id TEXT NOT NULL REFERENCES customers(id) ON DELETE CASCADE,
    appointment_id TEXT REFERENCES appointments(id) ON DELETE SET NULL,
    delta_points INTEGER NOT NULL,
    reason TEXT NOT NULL,
    is_demo INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  )`,
  `CREATE TABLE IF NOT EXISTS promotions (
    id TEXT PRIMARY KEY,
    code TEXT UNIQUE NOT NULL,
    title_kk TEXT NOT NULL,
    title_ru TEXT NOT NULL,
    description_kk TEXT NOT NULL,
    description_ru TEXT NOT NULL,
    discount_type TEXT NOT NULL CHECK (discount_type IN ('percent', 'fixed')),
    discount_value INTEGER NOT NULL CHECK (discount_value > 0),
    min_order_kzt INTEGER NOT NULL DEFAULT 0,
    valid_from TEXT NOT NULL DEFAULT (datetime('now')),
    valid_until TEXT,
    usage_limit INTEGER,
    used_count INTEGER NOT NULL DEFAULT 0,
    is_active INTEGER NOT NULL DEFAULT 1,
    is_demo INTEGER NOT NULL DEFAULT 0
  )`,
  `CREATE TABLE IF NOT EXISTS gift_certificates (
    id TEXT PRIMARY KEY,
    code TEXT UNIQUE NOT NULL,
    amount_kzt INTEGER NOT NULL CHECK (amount_kzt > 0),
    remaining_kzt INTEGER NOT NULL CHECK (remaining_kzt >= 0),
    purchaser_name TEXT NOT NULL,
    purchaser_phone TEXT NOT NULL,
    recipient_name TEXT NOT NULL,
    recipient_message TEXT DEFAULT '',
    status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'redeemed', 'expired', 'cancelled')),
    expires_at TEXT NOT NULL,
    is_demo INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  )`,
  `CREATE TABLE IF NOT EXISTS reviews (
    id TEXT PRIMARY KEY,
    customer_id TEXT REFERENCES customers(id) ON DELETE SET NULL,
    appointment_id TEXT REFERENCES appointments(id) ON DELETE SET NULL,
    service_id TEXT REFERENCES services(id) ON DELETE SET NULL,
    author_name TEXT NOT NULL,
    rating INTEGER NOT NULL CHECK (rating BETWEEN 1 AND 5),
    comment TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'approved', 'hidden')),
    admin_reply TEXT,
    is_demo INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  )`,
  `CREATE TABLE IF NOT EXISTS inventory (
    id TEXT PRIMARY KEY,
    branch_id TEXT NOT NULL REFERENCES branches(id) ON DELETE CASCADE,
    sku TEXT UNIQUE NOT NULL,
    name_kk TEXT NOT NULL,
    name_ru TEXT NOT NULL,
    unit TEXT NOT NULL DEFAULT 'pcs',
    quantity REAL NOT NULL DEFAULT 0,
    min_threshold REAL NOT NULL DEFAULT 5,
    unit_cost_kzt INTEGER NOT NULL DEFAULT 0,
    is_demo INTEGER NOT NULL DEFAULT 0,
    updated_at TEXT NOT NULL DEFAULT (datetime('now'))
  )`,
  `CREATE TABLE IF NOT EXISTS crm_leads (
    id TEXT PRIMARY KEY,
    customer_id TEXT REFERENCES customers(id) ON DELETE SET NULL,
    full_name TEXT NOT NULL,
    phone TEXT NOT NULL,
    stage TEXT NOT NULL DEFAULT 'new_lead' CHECK (stage IN (
      'new_lead', 'contacted', 'consultation', 'booking_confirmed', 'completed', 'returning_customer', 'lost'
    )),
    source TEXT NOT NULL DEFAULT 'web',
    estimated_value_kzt INTEGER NOT NULL DEFAULT 0,
    assigned_to TEXT REFERENCES users(id) ON DELETE SET NULL,
    is_demo INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    updated_at TEXT NOT NULL DEFAULT (datetime('now'))
  )`,
  `CREATE TABLE IF NOT EXISTS crm_notes (
    id TEXT PRIMARY KEY,
    customer_id TEXT REFERENCES customers(id) ON DELETE CASCADE,
    lead_id TEXT REFERENCES crm_leads(id) ON DELETE CASCADE,
    author_id TEXT REFERENCES users(id) ON DELETE SET NULL,
    note TEXT NOT NULL,
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  )`,
  `CREATE TABLE IF NOT EXISTS automation_workflows (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    trigger_event TEXT NOT NULL,
    nodes_json TEXT NOT NULL DEFAULT '[]',
    is_active INTEGER NOT NULL DEFAULT 0,
    is_demo INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    updated_at TEXT NOT NULL DEFAULT (datetime('now'))
  )`,
  `CREATE TABLE IF NOT EXISTS automation_jobs (
    id TEXT PRIMARY KEY,
    workflow_id TEXT NOT NULL REFERENCES automation_workflows(id) ON DELETE CASCADE,
    idempotency_key TEXT UNIQUE NOT NULL,
    payload_json TEXT NOT NULL DEFAULT '{}',
    status TEXT NOT NULL DEFAULT 'queued' CHECK (status IN ('queued', 'processing', 'completed', 'failed', 'skipped')),
    attempts INTEGER NOT NULL DEFAULT 0,
    max_attempts INTEGER NOT NULL DEFAULT 3,
    last_error TEXT,
    scheduled_for TEXT NOT NULL DEFAULT (datetime('now')),
    executed_at TEXT,
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  )`,
  `CREATE TABLE IF NOT EXISTS notifications (
    id TEXT PRIMARY KEY,
    recipient_type TEXT NOT NULL CHECK (recipient_type IN ('customer', 'admin', 'staff')),
    recipient_ref TEXT NOT NULL,
    channel TEXT NOT NULL CHECK (channel IN ('whatsapp', 'telegram', 'sms', 'in_app')),
    subject TEXT NOT NULL,
    body TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'sent', 'failed', 'not_configured')),
    external_id TEXT,
    error_message TEXT,
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  )`,
  `CREATE TABLE IF NOT EXISTS integrations (
    id TEXT PRIMARY KEY,
    provider TEXT UNIQUE NOT NULL CHECK (provider IN ('whatsapp', 'telegram', 'google_calendar', 'google_sheets', 'ga4', 'meta_pixel')),
    is_enabled INTEGER NOT NULL DEFAULT 0,
    status TEXT NOT NULL DEFAULT 'not_configured' CHECK (status IN ('not_configured', 'configured', 'error')),
    config_json TEXT NOT NULL DEFAULT '{}',
    last_tested_at TEXT,
    updated_at TEXT NOT NULL DEFAULT (datetime('now'))
  )`,
  `CREATE TABLE IF NOT EXISTS site_content (
    key TEXT PRIMARY KEY,
    value_kk TEXT NOT NULL DEFAULT '',
    value_ru TEXT NOT NULL DEFAULT '',
    updated_by TEXT REFERENCES users(id) ON DELETE SET NULL,
    updated_at TEXT NOT NULL DEFAULT (datetime('now'))
  )`,
  `CREATE TABLE IF NOT EXISTS consent_records (
    id TEXT PRIMARY KEY,
    customer_id TEXT REFERENCES customers(id) ON DELETE SET NULL,
    phone TEXT,
    consent_type TEXT NOT NULL CHECK (consent_type IN ('privacy_policy', 'booking_terms', 'analytics_cookies', 'marketing')),
    granted INTEGER NOT NULL,
    policy_version TEXT NOT NULL DEFAULT '2026.1',
    ip_hash TEXT,
    user_agent TEXT,
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  )`,
  `CREATE TABLE IF NOT EXISTS audit_logs (
    id TEXT PRIMARY KEY,
    actor_id TEXT REFERENCES users(id) ON DELETE SET NULL,
    actor_role TEXT,
    action TEXT NOT NULL,
    entity_type TEXT NOT NULL,
    entity_id TEXT,
    diff_json TEXT NOT NULL DEFAULT '{}',
    ip_hash TEXT,
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  )`,
  `CREATE TABLE IF NOT EXISTS holidays (
    id TEXT PRIMARY KEY,
    holiday_date TEXT UNIQUE NOT NULL,
    title_kk TEXT NOT NULL,
    title_ru TEXT NOT NULL,
    is_active INTEGER NOT NULL DEFAULT 1
  )`,
  `CREATE TABLE IF NOT EXISTS blocked_slots (
    id TEXT PRIMARY KEY,
    staff_id TEXT NOT NULL REFERENCES staff(id) ON DELETE CASCADE,
    block_date TEXT NOT NULL,
    start_time TEXT NOT NULL,
    end_time TEXT NOT NULL,
    block_type TEXT NOT NULL DEFAULT 'manual_block' CHECK (block_type IN ('manual_block', 'personal', 'maintenance')),
    reason TEXT DEFAULT '',
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  )`,
  `CREATE INDEX IF NOT EXISTS idx_appointments_staff_start ON appointments (staff_id, start_at)`,
  `CREATE INDEX IF NOT EXISTS idx_appointments_customer ON appointments (customer_id, start_at DESC)`,
  `CREATE INDEX IF NOT EXISTS idx_appointments_status ON appointments (status, start_at)`,
  `CREATE INDEX IF NOT EXISTS idx_payments_status_created ON payments (status, created_at DESC)`,
  `CREATE INDEX IF NOT EXISTS idx_crm_leads_stage ON crm_leads (stage, updated_at DESC)`,
  `CREATE INDEX IF NOT EXISTS idx_automation_jobs_status ON automation_jobs (status, scheduled_for)`,
  `CREATE INDEX IF NOT EXISTS idx_audit_logs_created ON audit_logs (created_at DESC)`,
  `CREATE INDEX IF NOT EXISTS idx_loyalty_tx_customer ON loyalty_transactions (customer_id, created_at DESC)`,
];

async function initSchema(db: AsyncDb): Promise<void> {
  if (db.isD1) {
    // On Cloudflare D1, execute all DDL statements in a single atomic batch if schema isn't created yet
    try {
      await db.get("SELECT 1 FROM users LIMIT 1");
      return;
    } catch {
      await db.batch(SCHEMA_STATEMENTS.map((sql) => ({ sql })));
      return;
    }
  }
  await db.exec(SCHEMA_STATEMENTS.join(";\n") + ";");
}
