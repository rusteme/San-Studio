// Timezone utilities strictly locked to Asia/Almaty (UTC+5, no DST in Kazakhstan since 2024)

export const STUDIO_TIMEZONE = "Asia/Almaty";
export const ALMATY_OFFSET_MS = 5 * 60 * 60 * 1000;

/**
 * Parses a local Asia/Almaty date (YYYY-MM-DD) and time (HH:mm) into a UTC ISO string.
 */
export function almatyLocalToUtcIso(dateStr: string, timeStr: string): string {
  const [year, month, day] = dateStr.split("-").map(Number);
  const [hour, minute] = timeStr.split(":").map(Number);
  const utcMs = Date.UTC(year, month - 1, day, hour, minute, 0, 0) - ALMATY_OFFSET_MS;
  return new Date(utcMs).toISOString();
}

/**
 * Formats a UTC ISO timestamp into Asia/Almaty date & time parts.
 */
export function utcIsoToAlmatyParts(iso: string): {
  date: string;
  time: string;
  dayOfWeek: number;
} {
  const d = new Date(new Date(iso).getTime() + ALMATY_OFFSET_MS);
  const year = d.getUTCFullYear();
  const month = String(d.getUTCMonth() + 1).padStart(2, "0");
  const day = String(d.getUTCDate()).padStart(2, "0");
  const hour = String(d.getUTCHours()).padStart(2, "0");
  const minute = String(d.getUTCMinutes()).padStart(2, "0");
  return {
    date: `${year}-${month}-${day}`,
    time: `${hour}:${minute}`,
    dayOfWeek: d.getUTCDay(),
  };
}

/**
 * Returns current date (YYYY-MM-DD) in Asia/Almaty.
 */
export function todayAlmatyDate(): string {
  return utcIsoToAlmatyParts(new Date().toISOString()).date;
}

/**
 * Converts HH:mm string to minutes since midnight.
 */
export function timeToMinutes(timeStr: string): number {
  const [h, m] = timeStr.split(":").map(Number);
  return h * 60 + m;
}

/**
 * Converts minutes since midnight to HH:mm.
 */
export function minutesToTime(totalMinutes: number): string {
  const h = Math.floor(totalMinutes / 60);
  const m = totalMinutes % 60;
  return `${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}`;
}

/**
 * Formats a price in Kazakhstan Tenge (KZT).
 */
export function formatKzt(amount: number): string {
  return `${new Intl.NumberFormat("ru-KZ").format(Math.round(amount))} ₸`;
}
