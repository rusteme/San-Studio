# Testing Report — SÄN STUDIO Platform

**Date**: 2026-12-11 (`Asia/Almaty`)  
**Environment**: Windows, Node.js v26.13.1, Next.js 15.5.29, `node:sqlite` (WAL + Foreign Keys)

## 1. Automated TypeScript & Unit/Integration Test Suite
Executed via `npm run typecheck` (`tsc --noEmit`) and `npm test` (`tsx --test tests/platform.test.ts`):
- **Typecheck**: Passed with 0 errors.
- **8/8 Automated Tests Passed**:
  1. `Full client booking flow & double-booking prevention` — Verified live slot availability, promotional pricing calculation, transactional booking creation, `409 DOUBLE_BOOKING_CONFLICT` rejection on concurrent overlap, and removal of booked slot from `/api/availability` (**PASS**).
  2. `Specialist day off enforcement` — Verified Sunday off-day returns 0 slots and rejects direct booking with `STAFF_DAY_OFF` (**PASS**).
  3. `Service price update affects new bookings without mutating historical bookings` — Verified updated catalog prices apply to new bookings while preserving historical booking totals (**PASS**).
  4. `Reschedule, Cancel, and Loyalty Cashback Idempotency` — Verified appointment rescheduling, cancellation, and idempotent 5% loyalty cashback award on `completed` (**PASS**).
  5. `Membership remaining balance deduction` — Verified session balance decrement and status transitions (**PASS**).
  6. `RBAC Permissions across all 4 staff roles + customer` — Verified `owner`, `administrator`, `specialist`, `accountant`, and `customer` read/write boundaries (**PASS**).
  7. `Unconfigured integrations report Not Configured honestly` — Verified `telegram`, `whatsapp`, `openai`, and `rocketchat` report `not_configured` when API keys are omitted (**PASS**).
  8. `Automation Idempotency Queue & Webhook HMAC Signature Verification` — Verified duplicate `idempotency_key` rejection and HMAC-SHA256 webhook verification (**PASS**).

## 2. Production Build Verification
- Executed `npm run build`: Passed cleanly (`exit code 0`), compiling all 13 static/dynamic App Router routes including `/`, `/portal`, `/admin`, `/services/[slug]`, `/sitemap.xml`, `/robots.txt`, and all API endpoints.

## 3. Live Browser E2E Verification (`http://localhost:3000`)
- Verified home page `/` on desktop (`1440x900`) and mobile (`390x844` with zero horizontal overflow and visible bottom navigation bar).
- Verified `ҚАЗ / РУС` language switching, Front/Back Interactive SVG Body Map (`18 000 ₸` subtotal, `−1 800 ₸` 10% combo discount, `16 200 ₸` final, `70 мин`), and full 7-step online booking creation (`SAN-502839` for `Аружан Бек`).
- Verified AI Consultant catalog fallback response (`Not Configured` status when `OPENAI_API_KEY` is absent).
- Verified `/admin` sign-in (`owner@sanstudio.kz`), live KPI update (`3` bookings / `1 pending`), Appointments table displaying `SAN-502839`, 7-stage CRM Kanban, ManyChat-style Automation Builder, and Integrations `Not Configured` badges.
