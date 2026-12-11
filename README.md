# SÄN STUDIO — Premium Beauty & Depilation Platform

Full-stack bilingual (**Kazakh & Russian**) luxury beauty, organic sugaring, polymer waxing, diode laser 808 nm, and skincare booking + CRM + automation platform.

## Key Features

### Client Experience (`/`, `/services/[slug]`, `/portal`)
- **Luxury Minimalism Editorial UI**: Palette `#FAF7F2` / `#E8D9CA` / `#C69C88` / `#A99B89` / `#292522`, self-hosted **Manrope** & **Cormorant Garamond** (full Kazakh & Russian Cyrillic glyphs).
- **22 Client Sections & Mobile Bottom Bar**: Hero, Promotions, Dynamic Services Catalog, Interactive Front/Back SVG Body Map, Live Price Calculator, Packages, Memberships, Specialists, First-Visit Prep, Contraindications, About Studio, Gallery, Verified Reviews, FAQ, Gift Certificates, Skincare Journal Blog, 7-Step Online Booking, Contacts (`wa.me`), Footer, Client Portal (`/portal`), and Bilingual AI Consultant.
- **Interactive SVG Body Map**: Front & Back anatomical views + accessible text checklist with automatic 10% combo discount on 3+ zones and duration calculation.
- **7-Step Transactional Booking (`Asia/Almaty`)**: Real-time DB availability honoring specialist schedules, off-days, and breaks. Server-side `BEGIN IMMEDIATE` transactions (SQLite) and PostgreSQL GIST exclusion constraints (`supabase/migrations/0001_schema.sql`) prevent double-booking.
- **Client Portal (`/portal`)**: Phone OTP authentication, upcoming visits, history, rebook, live reschedule, cancel, membership balance, loyalty cashback history, promo codes, reviews, and notification preferences.

### Admin Dashboard (`/admin`)
- **21 Modules with RBAC** (`owner`, `administrator`, `specialist`, `accountant`): Dashboard, Calendar, Appointments, Customers, Staff, Services, Pricing, Packages, Memberships, Loyalty, Finance (confirmed payments only + expenses + CSV/Excel `.xls` export), Inventory, Promotions, Gift Certificates, Reviews, Content Management, CRM Kanban + RocketChat Adapter, ManyChat-style Automation Builder + Idempotent Job Queue, Integrations (`Not Configured` when keys absent), Settings (Users, Demo Data Purge/Restore, JSON Backup), Audit Logs.

## Quick Start (Local)

```bash
npm install
npm run typecheck
npm test
npm run build
npm run dev
```

Open `http://localhost:3000`.

### Default Admin / Role Credentials (Local Evaluation)
Default password (`SanStudio2026!`, override via `ADMIN_DEFAULT_PASSWORD`):
- **Owner**: `owner@sanstudio.kz`
- **Administrator**: `admin@sanstudio.kz`
- **Specialist**: `specialist@sanstudio.kz`
- **Accountant**: `accountant@sanstudio.kz`

> **Demo vs Real Data**: Demo records are tagged `is_demo = 1`. Before going live, open **Admin → Settings** and click **"Демо деректерді толық өшіру (Production Mode)"** to purge all demo data cleanly.
