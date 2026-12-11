# Deployment Guide (GitHub, Vercel & Supabase)

## 1. Environment Variables
Copy `.env.example` to `.env.local` (for local) or configure them in **Vercel Project Settings → Environment Variables**:
- `SESSION_SECRET`: 32+ char random string for HMAC session signing.
- `NEXT_PUBLIC_SITE_URL`: Production URL (e.g. `https://sanstudio.kz`).
- `APP_TIMEZONE=Asia/Almaty`
- Optional integrations (show `Not Configured` until set):
  - `OPENAI_API_KEY`, `OPENAI_MODEL`
  - `WHATSAPP_ACCESS_TOKEN`, `WHATSAPP_PHONE_NUMBER_ID`, `WHATSAPP_WEBHOOK_VERIFY_TOKEN`
  - `TELEGRAM_BOT_TOKEN`, `TELEGRAM_ADMIN_CHAT_ID`
  - `ROCKETCHAT_URL`, `ROCKETCHAT_USER_ID`, `ROCKETCHAT_AUTH_TOKEN`, `ROCKETCHAT_WEBHOOK_SECRET`
  - `NEXT_PUBLIC_GA_MEASUREMENT_ID`, `NEXT_PUBLIC_META_PIXEL_ID`

## 2. Database & Kazakhstan Data Localization
- **Supabase / PostgreSQL**: Run migrations in order from `supabase/migrations/`:
  1. `0001_schema.sql` (32 tables, foreign keys, indexes, GIST double-booking exclusion constraint)
  2. `0002_rls.sql` (Row Level Security policies per role)
  3. `0003_seed_demo.sql` (Optional separated demo dataset)
- **Kazakhstan PDPA Compliance**: For commercial operation in Kazakhstan, host the primary PostgreSQL database on Kazakhstan-located infrastructure (or compliant regional cluster) so customer personal data remains localized as required by Kazakhstan law. Intimate procedure details are never transmitted to GA4 or Meta Pixel.

## 3. Deploying on Vercel
1. Push repository to GitHub.
2. Import project in Vercel (`Next.js` framework preset).
3. Add environment variables (`SESSION_SECRET`, `NEXT_PUBLIC_SITE_URL`, etc.).
4. Note on SQLite vs PostgreSQL: Local zero-config runs on `node:sqlite` (`./data/studio.db`). On serverless Vercel deployments where filesystem is ephemeral, connect `DATABASE_URL` / Supabase using the provided `supabase/migrations/`.
