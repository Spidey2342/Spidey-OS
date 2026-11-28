/**
 * Reminder planner: turns events and tasks into the reminders that should exist.
 *
 * Pure and platform-free. The same code runs in the app (Android local
 * notifications) and in the Supabase Edge Function (web push), so both compute
 * identical reminder keys. A key is derived from everything a reminder shows, so
 * editing an event or task changes its key: the old reminder is cancelled and a
 * new one scheduled. Completing or cancelling a task removes its reminders.
 *
 * Imports use explicit `.ts` paths so this file also runs under Deno.
 */
import type { Event, NotificationSettings, Preferences, Task } from "../types/index.ts";
import { formatDayMonth } from "../services/dates.ts";
import { formatWallTime, parseWallTime, wallDateTime } from "../services/scheduling.ts";

const MINUTE = 60_000;
const DAY = 24 * 60 * MINUTE;

export const DEFAULT_NOTIFICATION_SETTINGS: NotificationSettings = {
  eventReminders: true,
  taskReminders: true,
  quietHours: { enabled: false, start: "22:00", end: "07:00" },
};

export type ReminderKind = "event" | "task-start" | "task-due";

export interface ReminderRoute {
  kind: "event" | "task";
  id: string;
}

export interface PlannedReminder {
  /** Stable identity: changes whenever anything the reminder shows changes. */
  key: string;
  kind: ReminderKind;
  /** When it should appear, epoch ms. */
  fireAt: number;
  title: string;
  body: string;
  route: ReminderRoute;
  /** Set when quiet hours moved the reminder earlier. */
  movedForQuietHours?: boolean;
}

export interface PlanInput {
  events: Event[];
  tasks: Task[];
  preferences: Pick<Preferences, "timezone" | "defaultEventReminder" | "defaultTaskReminder" | "notifications">;
  now: number;
  /** How far ahead to schedule. Devices limit pending notifications, so keep this bounded. */
  horizonMs?: number;
  /** Maximum reminders returned, soonest first. */
  limit?: number;
}

/** FNV-1a: small, fast and stable across platforms. */
export function hashString(value: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < value.length; i++) {
    h ^= value.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return h >>> 0;
}

/** A positive 31-bit id for Capacitor (Android notification ids are Java ints). */
export const notificationIdFor = (key: string) => (hashString(key) & 0x7fffffff) || 1;

const keyFor = (kind: ReminderKind, id: string, parts: (string | number)[]) =>
  `${kind}:${id}:${hashString(parts.join("|")).toString(36)}`;

const hhmm = (wall: string) => wall.slice(11, 16);

const leadLabel = (minutes: number) =>
  minutes < 60
    ? `in ${minutes} minutes`
    : minutes === 60
      ? "in 1 hour"
      : minutes % 1440 === 0
        ? minutes === 1440
          ? "tomorrow"
          : `in ${minutes / 1440} days`
        : `in ${Math.round(minutes / 60)} hours`;

/**
 * Quiet hours. A reminder that would appear inside them is moved to one minute
 * before they begin, so you still hear about early commitments the evening
 * before. If that moment has already passed, the reminder is dropped.
 */
export function applyQuietHours(
  fireAt: number,
  now: number,
  quiet: NotificationSettings["quietHours"],
  timeZone: string,
): { fireAt: number; moved: boolean } | null {
  if (!quiet.enabled || quiet.start === quiet.end) return { fireAt, moved: false };
  const wall = formatWallTime(fireAt, timeZone);
  const date = wall.slice(0, 10);
  const time = hhmm(wall);
  const overnight = quiet.start > quiet.end;
  const inside = overnight
    ? time >= quiet.start || time < quiet.end
    : time >= quiet.start && time < quiet.end;
  if (!inside) return { fireAt, moved: false };
  // The quiet period containing `fireAt` began today, or yesterday for an overnight
  // window entered after midnight.
  const startedYesterday = overnight && time < quiet.end;
  const startDate = startedYesterday
    ? formatWallTime(fireAt - DAY, timeZone).slice(0, 10)
    : date;
  const quietStart = wallDateTime(startDate, quiet.start, timeZone);
  if (quietStart === null) return { fireAt, moved: false };
  const moved = quietStart - MINUTE;
  return moved > now ? { fireAt: moved, moved: true } : null;
}

/** Every reminder that should currently exist, soonest first. */
export function planReminders({
  events,
  tasks,
  preferences,
  now,
  horizonMs = 14 * DAY,
  limit = 60,
}: PlanInput): PlannedReminder[] {
  const tz = preferences.timezone;
  const settings = { ...DEFAULT_NOTIFICATION_SETTINGS, ...preferences.notifications };
  const quiet = { ...DEFAULT_NOTIFICATION_SETTINGS.quietHours, ...settings.quietHours };
  const until = now + horizonMs;
  const out: PlannedReminder[] = [];

  const add = (r: Omit<PlannedReminder, "movedForQuietHours">) => {
    if (r.fireAt <= now || r.fireAt > until) return;
    const placed = applyQuietHours(r.fireAt, now, quiet, tz);
    if (!placed) return;
    out.push({ ...r, fireAt: placed.fireAt, ...(placed.moved ? { movedForQuietHours: true } : {}) });
  };

  if (settings.eventReminders) {
    for (const event of events) {
      // Drafts never occupy time, so they never remind.
      if (event.status === "draft" || !(event.reminder > 0)) continue;
      const start = parseWallTime(event.startAt, tz);
      if (start === null || start <= now) continue;
      add({
        key: keyFor("event", event.id, [event.startAt, event.endAt, event.reminder, event.title, tz]),
        kind: "event",
        fireAt: start - event.reminder * MINUTE,
        title: event.title,
        body: `Starts ${leadLabel(event.reminder)} · ${hhmm(event.startAt)}–${hhmm(event.endAt)}`,
        route: { kind: "event", id: event.id },
      });
    }
  }

  if (settings.taskReminders) {
    for (const task of tasks) {
      // Completed and cancelled tasks never remind; postponed tasks have no slot.
      if (task.status === "completed" || task.status === "cancelled") continue;
      if (task.scheduledStartAt && task.scheduledEndAt && preferences.defaultEventReminder > 0) {
        const start = parseWallTime(task.scheduledStartAt, tz);
        if (start !== null && start > now)
          add({
            key: keyFor("task-start", task.id, [
              task.scheduledStartAt,
              task.scheduledEndAt,
              preferences.defaultEventReminder,
              task.title,
              tz,
            ]),
            kind: "task-start",
            fireAt: start - preferences.defaultEventReminder * MINUTE,
            title: task.title,
            body: `Scheduled ${leadLabel(preferences.defaultEventReminder)} · ${hhmm(task.scheduledStartAt)}–${hhmm(task.scheduledEndAt)}`,
            route: { kind: "task", id: task.id },
          });
      }
      if (task.dueAt && preferences.defaultTaskReminder > 0) {
        const due = parseWallTime(task.dueAt, tz);
        if (due !== null && due > now)
          add({
            key: keyFor("task-due", task.id, [task.dueAt, preferences.defaultTaskReminder, task.title, tz]),
            kind: "task-due",
            fireAt: due - preferences.defaultTaskReminder * MINUTE,
            title: `${task.title} is due ${leadLabel(preferences.defaultTaskReminder)}`,
            body: `Deadline ${formatDayMonth(task.dueAt.slice(0, 10))} at ${hhmm(task.dueAt)}`,
            route: { kind: "task", id: task.id },
          });
      }
    }
  }

  return out.sort((a, b) => a.fireAt - b.fireAt || a.key.localeCompare(b.key)).slice(0, limit);
}

export interface PendingReminder {
  id: number;
  key: string;
}

/**
 * What to change so the device holds exactly the planned reminders: cancel any
 * pending reminder whose key is no longer planned, schedule any planned key that
 * isn't pending. Unchanged reminders are left alone, so nothing is duplicated.
 */
export function reconcileReminders(pending: PendingReminder[], planned: PlannedReminder[]) {
  const plannedKeys = new Set(planned.map((p) => p.key));
  const pendingKeys = new Set(pending.map((p) => p.key));
  return {
    cancel: pending.filter((p) => !plannedKeys.has(p.key)).map((p) => p.id),
    schedule: planned.filter((p) => !pendingKeys.has(p.key)),
  };
}

/** Reminders due in a dispatch window (server side), oldest first. */
export const dueInWindow = (planned: PlannedReminder[], from: number, to: number) =>
  planned.filter((p) => p.fireAt > from && p.fireAt <= to);
