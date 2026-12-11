# Changelog

## v1.0.0 — Initial Commercial Platform Build
- **Repository Audit & Initialization**: Initialized clean Git repository (`backup/initial-starter` branch preserved) after confirming empty starting directory.
- **Visual Assets**: Generated 3 bespoke luxury editorial images (`studio-reception.jpg`, `sugaring-treatment.jpg`, `silk-botanical-care.jpg`) and staged 4 curated treatment/accent visuals (`waxing-treatment.jpg`, `laser-treatment.jpg`, `hero-smooth-skin.jpg`, `feather-accent.png`).
- **Database & Migrations**: Built 32-table SQLite runtime (`node:sqlite` with `WAL`, `FOREIGN KEY`, and `BEGIN IMMEDIATE` transactions) plus PostgreSQL/Supabase migrations (`0001_schema.sql`, `0002_rls.sql`, `0003_seed_demo.sql`).
- **Core Booking & Portal**: Implemented `Asia/Almaty` slot engine, double-booking prevention, 7-step booking wizard, interactive front/back SVG body map, price calculator, gift certificates, and phone-OTP Client Portal.
- **Admin Dashboard, CRM & Automation**: Implemented all 21 RBAC-protected modules, Kanban CRM + RocketChat adapter, ManyChat-style Automation Builder with idempotent job queue, Finance reporting + CSV/Excel `.xls` export, and Audit Logs.
- **Security, AI & SEO**: Implemented HMAC session cookies, scrypt password hashing, rate limiting, webhook HMAC verification, consent-gated GA4/Meta Pixel, bilingual SEO (`/services/[slug]`, `sitemap.xml`, `robots.txt`, JSON-LD), and OpenAI consultant with safe catalog fallback.
