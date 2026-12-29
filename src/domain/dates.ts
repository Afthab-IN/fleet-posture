/**
 * Calendar-date helpers. Every date in the domain is an ISO calendar date (YYYY-MM-DD)
 * handled in UTC, so results never depend on the viewer's timezone.
 */

const DAY_MS = 86_400_000;
const ISO_DATE = /^(\d{4})-(\d{2})-(\d{2})$/;

export function isIsoDate(value: string): boolean {
  const m = ISO_DATE.exec(value);
  if (!m) return false;
  const [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])];
  const dt = new Date(Date.UTC(y, mo - 1, d));
  return dt.getUTCFullYear() === y && dt.getUTCMonth() === mo - 1 && dt.getUTCDate() === d;
}

export function toEpochDay(iso: string): number {
  if (!isIsoDate(iso)) throw new Error(`Not an ISO date: ${iso}`);
  return Math.floor(Date.parse(`${iso}T00:00:00Z`) / DAY_MS);
}

export function fromEpochDay(day: number): string {
  return new Date(day * DAY_MS).toISOString().slice(0, 10);
}

export function addDays(iso: string, days: number): string {
  return fromEpochDay(toEpochDay(iso) + days);
}

/** Whole days from `from` to `to` (positive when `to` is later). */
export function daysBetween(from: string, to: string): number {
  return toEpochDay(to) - toEpochDay(from);
}

export function minDate(a: string, b: string): string {
  return a <= b ? a : b;
}

export function maxDate(a: string, b: string): string {
  return a >= b ? a : b;
}

/** Local calendar date of a JS Date, as ISO. */
export function localIsoDate(d: Date): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

/** 0 = Sunday ... 6 = Saturday. */
export function weekday(iso: string): number {
  return new Date(`${iso}T00:00:00Z`).getUTCDay();
}

/** The nth (1-based) given weekday of a month, as ISO. */
export function nthWeekdayOfMonth(year: number, month0: number, wd: number, n: number): string {
  const first = new Date(Date.UTC(year, month0, 1));
  const offset = (wd - first.getUTCDay() + 7) % 7;
  return fromEpochDay(Math.floor(first.getTime() / DAY_MS) + offset + (n - 1) * 7);
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/** "Dec 28" or "Dec 28, 2026". */
export function formatShort(iso: string, withYear = false): string {
  const [y, m, d] = iso.split('-');
  const base = `${MONTHS[Number(m) - 1] ?? '???'} ${Number(d)}`;
  return withYear ? `${base}, ${y}` : base;
}
