import type { Event, Task, TaskStatus } from "../types/index.ts";

/**
 * Scheduling engine.
 *
 * All `startAt` / `endAt` / `dueAt` / `scheduled*At` values in the app are stored as
 * "wall-clock" strings (`YYYY-MM-DDTHH:mm[:ss]`) in the user's planning timezone
 * (default Africa/Accra). Every comparison below converts those strings to absolute
 * epoch milliseconds through `parseWallTime`, and every slot we hand back is
 * formatted with `formatWallTime` in the same timezone. Nothing relies on the
 * browser's local timezone or on `toISOString()` (UTC), which previously made
 * results depend on where the device happened to be.
 *
 * Time ranges are half-open: [start, end). Two ranges that only touch
 * (one ends at 10:00, the next starts at 10:00) do not overlap.
 */

export const DEFAULT_TIME_ZONE = "Africa/Accra";
export const DEFAULT_PLANNING_START = "07:00";
export const DEFAULT_PLANNING_END = "21:00";

const MINUTE = 60_000;
const DAY = 24 * 60 * MINUTE;

export interface Slot {
  startAt: string;
  endAt: string;
}

export type Period = "morning" | "afternoon" | "evening" | "any";

/** An absolute busy interval in epoch ms, half-open. */
export interface Interval {
  start: number;
  end: number;
}

export interface ScheduleOptions {
  /** IANA timezone the wall-clock strings are expressed in. */
  timeZone?: string;
  /** Item (event or task) id to ignore, e.g. the item being edited or rescheduled. */
  excludeId?: string;
  /** Nothing returned may end after this wall-clock time (date *and* time). */
  deadline?: string;
  /** Nothing returned may start before this wall-clock time (e.g. "now"). */
  earliest?: string;
  /** Minutes between candidate start times inside a free gap. Default 30. */
  stepMinutes?: number;
  /** Maximum number of slots to return. Default 8. */
  limit?: number;
}

/* ------------------------------------------------------------------ */
/* Timezone-aware wall-clock conversion                                */
/* ------------------------------------------------------------------ */

const formatterCache = new Map<string, Intl.DateTimeFormat>();

function resolveTimeZone(timeZone?: string): string {
  const zone = timeZone || DEFAULT_TIME_ZONE;
  if (formatterCache.has(zone)) return zone;
  try {
    formatterCache.set(
      zone,
      new Intl.DateTimeFormat("en-US", {
        timeZone: zone,
        hourCycle: "h23",
        year: "numeric",
        month: "2-digit",
        day: "2-digit",
        hour: "2-digit",
        minute: "2-digit",
        second: "2-digit",
      }),
    );
    return zone;
  } catch {
    // Unknown timezone string: fall back to the app default rather than the device zone.
    return zone === DEFAULT_TIME_ZONE ? zone : resolveTimeZone(DEFAULT_TIME_ZONE);
  }
}

function wallParts(epochMs: number, timeZone?: string) {
  const formatter = formatterCache.get(resolveTimeZone(timeZone))!;
  const parts: Record<string, number> = {};
  for (const part of formatter.formatToParts(new Date(epochMs))) {
    if (part.type !== "literal") parts[part.type] = Number(part.value);
  }
  return {
    year: parts.year,
    month: parts.month,
    day: parts.day,
    hour: parts.hour === 24 ? 0 : parts.hour,
    minute: parts.minute,
    second: parts.second,
  };
}

/** Offset (ms) of `timeZone` from UTC at the given instant. */
function zoneOffset(epochMs: number, timeZone?: string): number {
  const p = wallParts(epochMs, timeZone);
  const asUtc = Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second);
  return asUtc - Math.floor(epochMs / 1000) * 1000;
}

const WALL_PATTERN =
  /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})(?::(\d{2})(?:\.\d{1,3})?)?(Z|[+-]\d{2}:?\d{2})?$/;

/**
 * Converts a wall-clock string in `timeZone` to epoch ms.
 * Strings that carry an explicit offset (`Z`, `+01:00`) are honoured as-is.
 * Returns `null` for anything that is not a real calendar date/time.
 */
export function parseWallTime(value: string | undefined | null, timeZone?: string): number | null {
  if (typeof value !== "string") return null;
  const match = WALL_PATTERN.exec(value.trim());
  if (!match) return null;
  const [, y, mo, d, h, mi, s = "0", zone] = match;
  const year = Number(y);
  const month = Number(mo);
  const day = Number(d);
  const hour = Number(h);
  const minute = Number(mi);
  const second = Number(s);
  if (month < 1 || month > 12 || hour > 23 || minute > 59 || second > 59) return null;
  const naive = Date.UTC(year, month - 1, day, hour, minute, second);
  if (new Date(naive).getUTCDate() !== day) return null; // e.g. 2025-02-30
  if (zone) {
    const parsed = Date.parse(value.trim());
    return Number.isNaN(parsed) ? null : parsed;
  }
  // Two passes handle DST transitions in zones that have them (Accra has none).
  const firstGuess = naive - zoneOffset(naive, timeZone);
  return naive - zoneOffset(firstGuess, timeZone);
}

const pad = (n: number) => String(n).padStart(2, "0");

/** Formats epoch ms as a `YYYY-MM-DDTHH:mm:ss` wall-clock string in `timeZone`. */
export function formatWallTime(epochMs: number, timeZone?: string): string {
  const p = wallParts(epochMs, timeZone);
  return `${p.year}-${pad(p.month)}-${pad(p.day)}T${pad(p.hour)}:${pad(p.minute)}:${pad(p.second)}`;
}

/** Combines a `YYYY-MM-DD` date and an `HH:mm` time; `24:00` means the following midnight. */
export function wallDateTime(date: string, time: string, timeZone?: string): number | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || !/^\d{2}:\d{2}$/.test(time)) return null;
  if (time === "24:00") {
    if (parseWallTime(`${date}T00:00:00`, timeZone) === null) return null;
    return parseWallTime(shiftWallDate(`${date}T00:00:00`, 1), timeZone);
  }
  return parseWallTime(`${date}T${time}:00`, timeZone);
}

/**
 * Moves a wall-clock string by whole calendar days (and optionally months) while
 * keeping its wall-clock time. Month shifts clamp to the end of the month
 * (31 Jan + 1 month → 28/29 Feb). Pure string arithmetic: no timezone involved.
 */
export function shiftWallDate(value: string, days: number, months = 0): string {
  const match = WALL_PATTERN.exec(value);
  if (!match) return value;
  const [, y, mo, d] = match;
  const rest = value.slice(10);
  let year = Number(y);
  let month = Number(mo) - 1 + months;
  year += Math.floor(month / 12);
  month = ((month % 12) + 12) % 12;
  const lastDay = new Date(Date.UTC(year, month + 1, 0)).getUTCDate();
  const base = Date.UTC(year, month, Math.min(Number(d), lastDay)) + days * DAY;
  const shifted = new Date(base);
  return `${shifted.getUTCFullYear()}-${pad(shifted.getUTCMonth() + 1)}-${pad(shifted.getUTCDate())}${rest}`;
}

/** Duration in minutes between two wall-clock strings, or `null` if either is invalid. */
export function rangeMinutes(startAt: string, endAt: string, timeZone?: string): number | null {
  const start = parseWallTime(startAt, timeZone);
  const end = parseWallTime(endAt, timeZone);
  return start === null || end === null ? null : (end - start) / MINUTE;
}

/** A range is valid when both ends parse and the end is strictly after the start. */
export function isValidRange(startAt: string, endAt: string, timeZone?: string): boolean {
  const minutes = rangeMinutes(startAt, endAt, timeZone);
  return minutes !== null && minutes > 0;
}

/* ------------------------------------------------------------------ */
/* Overlap and occupancy                                               */
/* ------------------------------------------------------------------ */

/** Half-open interval overlap on epoch ms. Touching intervals do not overlap. */
export const intervalsOverlap = (a: Interval, b: Interval) => a.start < b.end && b.start < a.end;

/** Whether two wall-clock ranges overlap. Invalid or empty ranges never overlap anything. */
export function overlaps(
  aStart: string,
  aEnd: string,
  bStart: string,
  bEnd: string,
  timeZone?: string,
): boolean {
  const a = toInterval(aStart, aEnd, timeZone);
  const b = toInterval(bStart, bEnd, timeZone);
  return !!a && !!b && intervalsOverlap(a, b);
}

function toInterval(startAt: string | undefined, endAt: string | undefined, timeZone?: string) {
  const start = parseWallTime(startAt, timeZone);
  const end = parseWallTime(endAt, timeZone);
  if (start === null || end === null || end <= start) return null;
  return { start, end };
}

const FREE_TASK_STATUSES: TaskStatus[] = ["completed", "cancelled"];

/** Confirmed events occupy time; drafts do not. */
export const eventOccupiesTime = (event: Event) => event.status !== "draft";

/** Tasks occupy time only when scheduled with a valid range and still live. */
export const taskOccupiesTime = (task: Task) =>
  !FREE_TASK_STATUSES.includes(task.status) && !!task.scheduledStartAt && !!task.scheduledEndAt;

/** Hard commitments are never moved by the planner without an explicit user action. */
export const canAutoReschedule = (event: Event) => event.eventType !== "hard";

/** All busy intervals (events + scheduled tasks), as absolute ms, unmerged. */
export function busyIntervals(
  events: Event[],
  tasks: Task[],
  options: Pick<ScheduleOptions, "excludeId" | "timeZone"> = {},
): Interval[] {
  const { excludeId, timeZone } = options;
  const intervals: Interval[] = [];
  for (const event of events) {
    if (event.id === excludeId || !eventOccupiesTime(event)) continue;
    const interval = toInterval(event.startAt, event.endAt, timeZone);
    if (interval) intervals.push(interval);
  }
  for (const task of tasks) {
    if (task.id === excludeId || !taskOccupiesTime(task)) continue;
    const interval = toInterval(task.scheduledStartAt, task.scheduledEndAt, timeZone);
    if (interval) intervals.push(interval);
  }
  return intervals;
}

/** Sorts and merges overlapping or touching intervals. */
export function mergeIntervals(intervals: Interval[]): Interval[] {
  const sorted = [...intervals].sort((a, b) => a.start - b.start);
  const merged: Interval[] = [];
  for (const { start, end } of sorted) {
    const last = merged[merged.length - 1];
    if (last && start <= last.end) last.end = Math.max(last.end, end);
    else merged.push({ start, end });
  }
  return merged;
}

/** Free gaps inside `window` after removing `busy`. */
export function freeGaps(window: Interval, busy: Interval[]): Interval[] {
  const gaps: Interval[] = [];
  let cursor = window.start;
  for (const interval of mergeIntervals(busy)) {
    if (interval.end <= window.start || interval.start >= window.end) continue;
    if (interval.start > cursor) gaps.push({ start: cursor, end: Math.min(interval.start, window.end) });
    cursor = Math.max(cursor, interval.end);
    if (cursor >= window.end) break;
  }
  if (cursor < window.end) gaps.push({ start: cursor, end: window.end });
  return gaps;
}

export interface ConflictResult {
  /** False when the proposed range itself is invalid (unparseable, zero or negative length). */
  valid: boolean;
  events: Event[];
  tasks: Task[];
}

/** Events and scheduled tasks that overlap the proposed range. */
export function findConflicts(
  startAt: string,
  endAt: string,
  events: Event[],
  tasks: Task[],
  excludeId?: string,
  timeZone?: string,
): ConflictResult {
  const proposed = toInterval(startAt, endAt, timeZone);
  if (!proposed) return { valid: false, events: [], tasks: [] };
  const hits = (start?: string, end?: string) => {
    const other = toInterval(start, end, timeZone);
    return !!other && intervalsOverlap(proposed, other);
  };
  return {
    valid: true,
    events: events.filter(
      (event) => event.id !== excludeId && eventOccupiesTime(event) && hits(event.startAt, event.endAt),
    ),
    tasks: tasks.filter(
      (task) =>
        task.id !== excludeId &&
        taskOccupiesTime(task) &&
        hits(task.scheduledStartAt, task.scheduledEndAt),
    ),
  };
}

export const hasConflicts = (result: ConflictResult) =>
  !result.valid || result.events.length > 0 || result.tasks.length > 0;

/* ------------------------------------------------------------------ */
/* Planning windows and slots                                          */
/* ------------------------------------------------------------------ */

const PERIOD_BOUNDS: Record<Exclude<Period, "any">, [string, string]> = {
  morning: ["00:00", "12:00"],
  afternoon: ["12:00", "18:00"],
  evening: ["18:00", "24:00"],
};

/**
 * The bookable window for a day: planning hours ∩ period ∩ [earliest, deadline].
 * Returns `null` when the inputs are invalid or the window is empty.
 */
export function planningWindow(
  date: string,
  planningStart = DEFAULT_PLANNING_START,
  planningEnd = DEFAULT_PLANNING_END,
  period: Period = "any",
  options: Pick<ScheduleOptions, "timeZone" | "deadline" | "earliest"> = {},
): Interval | null {
  const { timeZone } = options;
  let start = wallDateTime(date, planningStart, timeZone);
  let end = wallDateTime(date, planningEnd, timeZone);
  if (start === null || end === null || end <= start) return null;
  if (period !== "any") {
    const periodStart = wallDateTime(date, PERIOD_BOUNDS[period][0], timeZone);
    const periodEnd = wallDateTime(date, PERIOD_BOUNDS[period][1], timeZone);
    if (periodStart === null || periodEnd === null) return null;
    start = Math.max(start, periodStart);
    end = Math.min(end, periodEnd);
  }
  if (options.deadline !== undefined) {
    const deadline = parseWallTime(options.deadline, timeZone);
    if (deadline === null) return null;
    end = Math.min(end, deadline);
  }
  if (options.earliest !== undefined) {
    const earliest = parseWallTime(options.earliest, timeZone);
    if (earliest === null) return null;
    start = Math.max(start, earliest);
  }
  return end > start ? { start, end } : null;
}

/**
 * Free slots of exactly `durationMinutes` on `date` that:
 * - lie entirely inside planning hours and the chosen period,
 * - end no later than `options.deadline` (date and time),
 * - do not overlap any confirmed event or live scheduled task
 *   (including ones that started the previous day or run into the next).
 */
export function availableSlots(
  date: string,
  durationMinutes: number,
  events: Event[],
  tasks: Task[],
  planningStart = DEFAULT_PLANNING_START,
  planningEnd = DEFAULT_PLANNING_END,
  period: Period = "any",
  options: ScheduleOptions = {},
): Slot[] {
  const { timeZone, stepMinutes = 30, limit = 8 } = options;
  if (!Number.isFinite(durationMinutes) || durationMinutes <= 0) return [];
  if (!Number.isFinite(stepMinutes) || stepMinutes <= 0 || limit <= 0) return [];
  const window = planningWindow(date, planningStart, planningEnd, period, options);
  if (!window) return [];
  const duration = durationMinutes * MINUTE;
  const step = stepMinutes * MINUTE;
  const quarter = 15 * MINUTE;
  const slots: Slot[] = [];
  for (const gap of freeGaps(window, busyIntervals(events, tasks, options))) {
    // Start on a quarter-hour boundary, measured from the window start so the grid
    // lines up with the user's wall clock in any timezone.
    const offset = gap.start - window.start;
    let cursor = window.start + Math.ceil(offset / quarter) * quarter;
    for (; cursor + duration <= gap.end; cursor += step) {
      slots.push({
        startAt: formatWallTime(cursor, timeZone),
        endAt: formatWallTime(cursor + duration, timeZone),
      });
      if (slots.length >= limit) return slots;
    }
  }
  return slots;
}

/** Free minutes left inside planning hours on `date`. */
export function availableMinutes(
  date: string,
  events: Event[],
  tasks: Task[],
  planningStart = DEFAULT_PLANNING_START,
  planningEnd = DEFAULT_PLANNING_END,
  options: Pick<ScheduleOptions, "timeZone" | "excludeId" | "earliest"> = {},
): number {
  return (
    freeIntervals(date, events, tasks, planningStart, planningEnd, options).reduce(
      (total, gap) => total + gap.end - gap.start,
      0,
    ) / MINUTE
  );
}

/** Free gaps inside planning hours on `date` (optionally only after `earliest`). */
export function freeIntervals(
  date: string,
  events: Event[],
  tasks: Task[],
  planningStart = DEFAULT_PLANNING_START,
  planningEnd = DEFAULT_PLANNING_END,
  options: Pick<ScheduleOptions, "timeZone" | "excludeId" | "earliest"> = {},
): Interval[] {
  const window = planningWindow(date, planningStart, planningEnd, "any", options);
  if (!window) return [];
  return freeGaps(window, busyIntervals(events, tasks, options));
}

/** Minutes of busy time (merged events + scheduled tasks) inside planning hours on `date`. */
export function busyMinutes(
  date: string,
  events: Event[],
  tasks: Task[],
  planningStart = DEFAULT_PLANNING_START,
  planningEnd = DEFAULT_PLANNING_END,
  options: Pick<ScheduleOptions, "timeZone"> = {},
): number {
  const window = planningWindow(date, planningStart, planningEnd, "any", options);
  if (!window) return 0;
  return (window.end - window.start) / MINUTE - availableMinutes(date, events, tasks, planningStart, planningEnd, options);
}

/** The whole calendar day [00:00, next 00:00) for `date` in `timeZone`. */
export function dayInterval(date: string, timeZone?: string): Interval | null {
  const start = wallDateTime(date, "00:00", timeZone);
  const end = wallDateTime(date, "24:00", timeZone);
  return start === null || end === null ? null : { start, end };
}

/** Whether a wall-clock range touches `date` (so overnight items show on both days). */
export function occursOnDate(startAt: string | undefined, endAt: string | undefined, date: string, timeZone?: string) {
  const day = dayInterval(date, timeZone);
  const range = toInterval(startAt, endAt, timeZone);
  return !!day && !!range && intervalsOverlap(day, range);
}

/** Minutes of a range that fall on `date`. */
export function minutesOnDate(startAt: string | undefined, endAt: string | undefined, date: string, timeZone?: string) {
  const day = dayInterval(date, timeZone);
  const range = toInterval(startAt, endAt, timeZone);
  if (!day || !range) return 0;
  return Math.max(0, Math.min(day.end, range.end) - Math.max(day.start, range.start)) / MINUTE;
}

/* ------------------------------------------------------------------ */
/* Task suggestions                                                    */
/* ------------------------------------------------------------------ */

export interface PlanningPreferences {
  planningStart: string;
  planningEnd: string;
  timezone?: string;
  preferredPeriod?: Exclude<Period, "any">;
}

/**
 * Finds slots for a task on one date, honouring its estimated duration, its
 * deadline (date *and* time) and every other commitment. The task's own current
 * schedule is ignored so it can be moved.
 */
export function slotsForTask(
  task: Task,
  date: string,
  events: Event[],
  tasks: Task[],
  preferences: PlanningPreferences,
  period: Period = "any",
  options: Omit<ScheduleOptions, "deadline" | "excludeId" | "timeZone"> = {},
): Slot[] {
  if (FREE_TASK_STATUSES.includes(task.status)) return [];
  return availableSlots(
    date,
    task.estimatedMinutes,
    events,
    tasks,
    preferences.planningStart,
    preferences.planningEnd,
    period,
    {
      ...options,
      timeZone: preferences.timezone,
      excludeId: task.id,
      deadline: task.dueAt || undefined,
    },
  );
}

/**
 * First genuinely free slot for a task, searching day by day from `fromDate`
 * up to its deadline date (or `maxDays` when it has none). On each day the
 * preferred period is tried first, then the rest of the planning hours.
 */
export function suggestSlotForTask(
  task: Task,
  fromDate: string,
  events: Event[],
  tasks: Task[],
  preferences: PlanningPreferences,
  options: RecommendOptions = {},
): Slot | undefined {
  return recommendSlots(task, fromDate, events, tasks, preferences, { ...options, count: 1 })[0];
}

export interface RecommendOptions {
  /** How many days ahead to search when the task has no deadline. Default 14. */
  maxDays?: number;
  /** Never return slots starting before this wall-clock time (e.g. "now"). */
  earliest?: string;
  /** Number of recommendations. Default 3. */
  count?: number;
}

/**
 * Ranked recommendations for a task, built on the same engine as manual slot
 * listing (`slotsForTask`): day by day from `fromDate` up to the deadline date,
 * preferred period first on each day, then the rest of the planning hours.
 */
export function recommendSlots(
  task: Task,
  fromDate: string,
  events: Event[],
  tasks: Task[],
  preferences: PlanningPreferences,
  options: RecommendOptions = {},
): Slot[] {
  const { maxDays = 14, earliest, count = 3 } = options;
  const timeZone = preferences.timezone;
  let lastDate: string | undefined;
  if (task.dueAt) {
    const due = parseWallTime(task.dueAt, timeZone);
    if (due === null) return [];
    lastDate = formatWallTime(due, timeZone).slice(0, 10);
  }
  const picked: Slot[] = [];
  const seen = new Set<string>();
  for (let offset = 0; offset < maxDays && picked.length < count; offset++) {
    const date = shiftWallDate(`${fromDate}T00:00:00`, offset).slice(0, 10);
    if (lastDate && date > lastDate) break;
    const periods: Period[] = preferences.preferredPeriod
      ? [preferences.preferredPeriod, "any"]
      : ["any"];
    for (const period of periods) {
      const slots = slotsForTask(task, date, events, tasks, preferences, period, {
        limit: count,
        earliest: earliest && earliest.slice(0, 10) === date ? earliest : undefined,
      });
      for (const slot of slots) {
        if (seen.has(slot.startAt) || picked.length >= count) continue;
        seen.add(slot.startAt);
        picked.push(slot);
      }
    }
  }
  return picked;
}

export const durationLabel = (minutes: number) => {
  const hours = Math.floor(minutes / 60);
  const mins = minutes % 60;
  return [hours ? `${hours}h` : "", mins ? `${mins}m` : ""].filter(Boolean).join(" ");
};
