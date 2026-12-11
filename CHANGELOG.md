# Changelog

## v2.0.0 — Quiet Luxury Landing & Smart Booking Refactor
- **Backup**: Preserved `backup/v1-full-platform` Git branch prior to refactoring.
- **Streamlined Architecture**: Removed Client Portal (`/portal`), Client OTP auth, AI Chatbot widget, ManyChat Automation Builder, and complex CRM Kanban/RocketChat modules.
- **WebP Optimization**: Converted all studio and procedure images in `public/images/` to optimized `.webp` assets using `sharp`.
- **Smart Calculator (`POST /api/calculate`)**: Added server-side price/duration recalculation and automatic cheaper-package recommendations.
- **Smart Calendar & Busy-Slot Alternatives (`/api/availability`)**: Added configurable 15/30 min intervals, cabinet preparation buffer time, `holidays` and `blocked_slots` tables, 5 visible calendar slot statuses without exposing other clients' PII, and nearest free slot/date/specialist suggestions.
- **Smart Booking Confirmation**: Added automatic specialist-step hiding when <=1 specialist applies and full 8-field confirmation card (booking number, services, date, start/end time, total KZT, address, status).
- **Owner Console (`/owner`)**: Focused owner dashboard with Smart Calendar controls and owner-only Google Calendar & Google Sheets configuration notice.

## v1.0.0 — Initial Platform Build
- Preserved on `backup/v1-full-platform` and `backup/initial-starter`.
