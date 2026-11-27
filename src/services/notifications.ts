import type { Event, Preferences, Task } from "../types";
import { addDays, formatDayMonth, formatRelativeMinutes } from "./dates.ts";
import {
  eventOccupiesTime,
  formatWallTime,
  parseWallTime,
  taskOccupiesTime,
} from "./scheduling.ts";

/**
 * In-app notification centre, derived entirely from current app data.
 * Native/push notifications are not implemented (planned for Capacitor).
 */

export type NotificationKind = "starting" | "conflict" | "due" | "overdue";

export interface AppNotification {
  id: string;
  kind: NotificationKind;
  title: string;
  body: string;
  when: string;
  /** Lower sorts first. */
  rank: number;
  eventId?: string;
  taskId?: string;
}

const MINUTE = 60_000;
const time = (wall: string) => wall.slice(11, 16);

function dayLabel(wall: string, today: string) {
  const date = wall.slice(0, 10);
  if (date === today) return "Today";
  if (date === addDays(today, 1)) return "Tomorrow";
  return formatDayMonth(date);
}

interface Busy {
  id: string;
  title: string;
  start: number;
  end: number;
  startAt: string;
}

export function buildNotifications(
  now: number,
  events: Event[],
  tasks: Task[],
  preferences: Pick<Preferences, "timezone" | "defaultTaskReminder"> & { inAppReminders?: boolean },
  horizonDays = 7,
): AppNotification[] {
  const tz = preferences.timezone;
  const today = formatWallTime(now, tz).slice(0, 10);
  const horizon = parseWallTime(`${addDays(today, horizonDays)}T00:00:00`, tz) ?? now;
  const remindersOn = preferences.inAppReminders !== false;
  const list: AppNotification[] = [];

  // 1. Events starting soon (inside their own reminder window) or happening now.
  if (remindersOn) {
    for (const event of events) {
      if (!eventOccupiesTime(event)) continue;
      const start = parseWallTime(event.startAt, tz);
      const end = parseWallTime(event.endAt, tz);
      if (start === null || end === null) continue;
      const lead = Math.max(event.reminder, 0) * MINUTE;
      if (start <= now && end > now) {
        list.push({
          id: `now:${event.id}`,
          kind: "starting",
          title: `${event.title} is happening now`,
          body: `${event.description ? `${event.description} · ` : ""}Until ${time(event.endAt)}`,
          when: "Now",
          rank: 0,
          eventId: event.id,
        });
      } else if (lead > 0 && start > now && start - now <= lead) {
        list.push({
          id: `soon:${event.id}`,
          kind: "starting",
          title: `${event.title} starts soon`,
          body: `${event.description ? `${event.description} · ` : ""}Today at ${time(event.startAt)}`,
          when: formatRelativeMinutes((start - now) / MINUTE),
          rank: 1,
          eventId: event.id,
        });
      }
    }
  }

  // 2. Conflicts between upcoming commitments (events and scheduled tasks).
  const busy: Busy[] = [];
  for (const event of events) {
    if (!eventOccupiesTime(event)) continue;
    const start = parseWallTime(event.startAt, tz);
    const end = parseWallTime(event.endAt, tz);
    if (start !== null && end !== null && end > now && start < horizon && end > start)
      busy.push({ id: event.id, title: event.title, start, end, startAt: event.startAt });
  }
  for (const task of tasks) {
    if (!taskOccupiesTime(task)) continue;
    const start = parseWallTime(task.scheduledStartAt, tz);
    const end = parseWallTime(task.scheduledEndAt, tz);
    if (start !== null && end !== null && end > now && start < horizon && end > start)
      busy.push({ id: task.id, title: task.title, start, end, startAt: task.scheduledStartAt! });
  }
  busy.sort((a, b) => a.start - b.start);
  for (let i = 0; i < busy.length; i++) {
    for (let j = i + 1; j < busy.length && busy[j].start < busy[i].end; j++) {
      const a = busy[i];
      const b = busy[j];
      const minutes = Math.round((Math.min(a.end, b.end) - b.start) / MINUTE);
      list.push({
        id: `conflict:${a.id}:${b.id}`,
        kind: "conflict",
        title: "Scheduling conflict needs attention",
        body: `${a.title} overlaps ${b.title} by ${minutes} minutes.`,
        when: dayLabel(b.startAt, today),
        rank: 2,
        eventId: events.some((e) => e.id === b.id) ? b.id : undefined,
        taskId: tasks.some((t) => t.id === b.id) ? b.id : undefined,
      });
    }
  }

  // 3. Deadlines: overdue, and due within the task reminder window or later today.
  for (const task of tasks) {
    if (task.status === "completed" || task.status === "cancelled" || !task.dueAt) continue;
    const due = parseWallTime(task.dueAt, tz);
    if (due === null) continue;
    if (due < now) {
      list.push({
        id: `overdue:${task.id}`,
        kind: "overdue",
        title: `${task.title} is overdue`,
        body: `It was due ${dayLabel(task.dueAt, today) === "Today" ? "today" : formatDayMonth(task.dueAt.slice(0, 10))} at ${time(task.dueAt)}.`,
        when: dayLabel(task.dueAt, today),
        rank: 3,
        taskId: task.id,
      });
      continue;
    }
    if (!remindersOn) continue;
    const lead = Math.max(preferences.defaultTaskReminder, 0) * MINUTE;
    const dueToday = task.dueAt.slice(0, 10) === today;
    if (dueToday || due - now <= lead) {
      list.push({
        id: `due:${task.id}`,
        kind: "due",
        title: `${task.title} deadline`,
        body: `Due ${dayLabel(task.dueAt, today).toLowerCase()} at ${time(task.dueAt)}.`,
        when: formatRelativeMinutes((due - now) / MINUTE),
        rank: 4,
        taskId: task.id,
      });
    }
  }

  return list.sort((a, b) => a.rank - b.rank);
}
