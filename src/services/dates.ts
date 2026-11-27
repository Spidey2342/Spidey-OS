import { formatWallTime, parseWallTime, shiftWallDate } from "./scheduling.ts";

/**
 * Calendar-date helpers. Dates are plain `YYYY-MM-DD` strings; all arithmetic is
 * done on the calendar (UTC maths on the date itself), so results never depend on
 * the device timezone. "Today" and "now" are resolved in the user's timezone.
 */

const DAY_MS = 86_400_000;
const DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/;

export const isDate = (value: unknown): value is string =>
  typeof value === "string" && DATE_PATTERN.test(value) && parseWallTime(`${value}T00:00:00`) !== null;

const utc = (date: string) => Date.parse(`${date}T00:00:00Z`);

/** Today's calendar date in `timeZone`. */
export const todayIn = (timeZone: string | undefined, now = Date.now()) =>
  formatWallTime(now, timeZone).slice(0, 10);

/** Current wall-clock time (`YYYY-MM-DDTHH:mm:ss`) in `timeZone`. */
export const nowWallIn = (timeZone: string | undefined, now = Date.now()) =>
  formatWallTime(now, timeZone);

export const addDays = (date: string, days: number) =>
  shiftWallDate(`${date}T00:00:00`, days).slice(0, 10);

/** Adds months, clamping to the last day of the target month. */
export const addMonths = (date: string, months: number) =>
  shiftWallDate(`${date}T00:00:00`, 0, months).slice(0, 10);

/** Whole days from `a` to `b` (positive when `b` is later). */
export const daysBetween = (a: string, b: string) => Math.round((utc(b) - utc(a)) / DAY_MS);

/** 0 = Sunday … 6 = Saturday. */
export const dayOfWeek = (date: string) => new Date(utc(date)).getUTCDay();

export function startOfWeek(date: string, weekStartsOn: 0 | 1 = 1) {
  const offset = (dayOfWeek(date) - weekStartsOn + 7) % 7;
  return addDays(date, -offset);
}

export const weekDates = (date: string, weekStartsOn: 0 | 1 = 1) => {
  const start = startOfWeek(date, weekStartsOn);
  return Array.from({ length: 7 }, (_, i) => addDays(start, i));
};

export const monthKey = (date: string) => date.slice(0, 7);

/**
 * Cells for a month grid: leading/trailing `null`s pad the first and last weeks.
 * The length is always a multiple of 7.
 */
export function monthCells(date: string, weekStartsOn: 0 | 1 = 1): (string | null)[] {
  const first = `${date.slice(0, 8)}01`;
  const daysInMonth = new Date(Date.UTC(Number(date.slice(0, 4)), Number(date.slice(5, 7)), 0)).getUTCDate();
  const lead = (dayOfWeek(first) - weekStartsOn + 7) % 7;
  const cells: (string | null)[] = Array.from({ length: lead }, () => null);
  for (let day = 0; day < daysInMonth; day++) cells.push(addDays(first, day));
  while (cells.length % 7) cells.push(null);
  return cells;
}

/** ISO-8601 week number. */
export function isoWeek(date: string) {
  const thursday = addDays(date, 3 - ((dayOfWeek(date) + 6) % 7));
  const yearStart = `${thursday.slice(0, 4)}-01-01`;
  return Math.floor(daysBetween(yearStart, thursday) / 7) + 1;
}

const formatters = new Map<string, Intl.DateTimeFormat>();
function format(date: string, options: Intl.DateTimeFormatOptions) {
  const key = JSON.stringify(options);
  let formatter = formatters.get(key);
  if (!formatter) {
    formatter = new Intl.DateTimeFormat("en-GB", { ...options, timeZone: "UTC" });
    formatters.set(key, formatter);
  }
  return formatter.format(new Date(utc(date)));
}

/** "Tuesday, 14 October" */
export const formatLongDate = (date: string) =>
  format(date, { weekday: "long", day: "numeric", month: "long" });
/** "Tuesday, 14 Oct" */
export const formatHeaderDate = (date: string) =>
  format(date, { weekday: "long", day: "numeric", month: "short" });
/** "Tue 14 Oct" */
export const formatShortDate = (date: string) =>
  format(date, { weekday: "short", day: "numeric", month: "short" }).replace(",", "");
/** "14 Oct" */
export const formatDayMonth = (date: string) => format(date, { day: "numeric", month: "short" });
/** "October 2025" */
export const formatMonthYear = (date: string) => format(date, { month: "long", year: "numeric" });
/** "Tue" */
export const formatWeekday = (date: string) => format(date, { weekday: "short" });
/** Single-letter weekday, e.g. "T". */
export const formatWeekdayInitial = (date: string) => format(date, { weekday: "narrow" });

/** "13–19 Oct 2025", "29 Sep – 5 Oct 2025" or "29 Dec 2025 – 4 Jan 2026". */
export function formatRange(start: string, end: string) {
  const sameYear = start.slice(0, 4) === end.slice(0, 4);
  const sameMonth = sameYear && start.slice(5, 7) === end.slice(5, 7);
  if (sameMonth) return `${Number(start.slice(8))}–${formatDayMonth(end)} ${end.slice(0, 4)}`;
  if (sameYear) return `${formatDayMonth(start)} – ${formatDayMonth(end)} ${end.slice(0, 4)}`;
  return `${formatDayMonth(start)} ${start.slice(0, 4)} – ${formatDayMonth(end)} ${end.slice(0, 4)}`;
}

/** "in 20 min", "in 1h 5m", "now". */
export function formatRelativeMinutes(minutes: number) {
  if (minutes <= 0) return "now";
  const rounded = Math.ceil(minutes);
  if (rounded < 60) return `in ${rounded} min`;
  const hours = Math.floor(rounded / 60);
  const mins = rounded % 60;
  return `in ${hours}h${mins ? ` ${mins}m` : ""}`;
}

/** Next quarter-hour `HH:mm` at or after `wall` (a wall-clock string). */
export function nextQuarterHour(wall: string) {
  const minutes = Number(wall.slice(11, 13)) * 60 + Number(wall.slice(14, 16));
  const next = Math.ceil(minutes / 15) * 15;
  if (next >= 24 * 60) return null;
  return `${String(Math.floor(next / 60)).padStart(2, "0")}:${String(next % 60).padStart(2, "0")}`;
}

/** Adds minutes to a wall-clock string, staying in wall-clock terms. */
export function addMinutesWall(wall: string, minutes: number) {
  const base = Date.parse(`${wall.slice(0, 19)}Z`);
  return new Date(base + minutes * 60_000).toISOString().slice(0, 19);
}
