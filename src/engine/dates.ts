/**
 * Calendar dates as local "YYYY-MM-DD" strings. Day arithmetic runs on whole UTC
 * day numbers, so daylight-saving changes never shift a date; toISOString is never used.
 */

const MS_PER_DAY = 86_400_000;
const DATE_PATTERN = /^(\d{4})-(\d{2})-(\d{2})$/;
const SHORT_DAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
const SHORT_MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

const pad = (n: number): string => String(n).padStart(2, '0');

function parse(date: string): { year: number; month: number; day: number } | undefined {
  const match = DATE_PATTERN.exec(date);
  if (!match) return undefined;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const check = new Date(Date.UTC(year, month - 1, day));
  const valid = check.getUTCFullYear() === year && check.getUTCMonth() === month - 1 && check.getUTCDate() === day;
  return valid ? { year, month, day } : undefined;
}

function toDayNumber(date: string): number {
  const parts = parse(date);
  if (!parts) throw new Error(`Invalid date "${date}": expected a real date as YYYY-MM-DD`);
  return Date.UTC(parts.year, parts.month - 1, parts.day) / MS_PER_DAY;
}

function fromDayNumber(dayNumber: number): string {
  const d = new Date(dayNumber * MS_PER_DAY);
  return `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`;
}

export function isValidDate(date: string): boolean {
  return parse(date) !== undefined;
}

export function addDays(date: string, days: number): string {
  return fromDayNumber(toDayNumber(date) + days);
}

/** Whole days from `from` to `to` (negative when `to` is earlier). */
export function daysBetween(from: string, to: string): number {
  return toDayNumber(to) - toDayNumber(from);
}

/** 0 = Monday … 6 = Sunday. */
export function weekdayIndex(date: string): number {
  const sundayBased = new Date(toDayNumber(date) * MS_PER_DAY).getUTCDay();
  return (sundayBased + 6) % 7;
}

export function startOfWeek(date: string): string {
  return addDays(date, -weekdayIndex(date));
}

/** "Mon 7 Dec" */
export function formatDay(date: string): string {
  const parts = parse(date);
  if (!parts) throw new Error(`Invalid date "${date}"`);
  return `${SHORT_DAYS[weekdayIndex(date)]} ${parts.day} ${SHORT_MONTHS[parts.month - 1]}`;
}

/** Today's date on the device's own calendar. */
export function toLocalDate(now: Date = new Date()): string {
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
}
