# SÄN STUDIO — Premium Depilation Landing & Smart Booking System

Quiet Luxury bilingual (**Kazakh & Russian**) landing website and Smart Booking System for a beauty & depilation studio.

## Highlights
- **No Client Account Required**: Guests browse services, prices, interior concepts, calculate custom bundles, check live `Asia/Almaty` slots, and book without login, passwords, or portals.
- **Quiet Luxury Visual System**: Ivory `#FAF7F2`, Cream `#F3EBE2`, Sand `#E8D9CA`, Dusty Rose `#C69C88`, Taupe `#A99B89`, Dark Brown `#292522` with self-hosted **Manrope** & **Cormorant Garamond** (full Kazakh & Russian glyphs) and optimized **WebP** imagery.
- **Interactive SVG Body Map & Server Calculator**: Front & Back anatomical views + accessible checklist, server-verified total & 10% combo discount (`POST /api/calculate`), and **automatic cheaper ready-package suggestion**.
- **Smart Calendar & Busy-Slot Alternatives**: Shows `Бос` (Free), `Бос емес` (Busy — zero PII leaked), `Үзіліс` (Break), `Демалыс` (Day off / Holiday), and `Жұмыс күні аяқталған` (Ended) across configurable **15 or 30 minute intervals**, cabinet prep buffers, holidays, and owner manual blocks, plus nearest alternative times/specialists/dates when a slot is busy.
- **Owner Management Console (`/owner`)**: Focused operational console for bookings, Smart Calendar interval/buffer/blocks/holidays, services & prices, studio contacts (including 2GIS), and owner-only initial configuration for **Google Calendar**, **Google Sheets**, WhatsApp, and Telegram.

## Quick Start

```bash
npm install
npm run typecheck
npm test
npm run build
npm run dev
```

Open `http://localhost:3000` (Landing) or `http://localhost:3000/owner` (Owner Console: `owner@sanstudio.kz` / `SanStudio2026!`).
