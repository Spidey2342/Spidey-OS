import type { Category, Event, Task } from "../types";
import { eventOccupiesTime, minutesOnDate, taskOccupiesTime, wallDateTime } from "./scheduling.ts";

/**
 * Statistics for the dashboard, calendar and Insights screens, computed from the
 * real events and tasks. Drafts, completed and cancelled tasks are excluded from
 * planned time, matching the scheduling engine.
 */

export interface Commitment {
  id: string;
  title: string;
  categoryId: Category["id"];
  startAt: string;
  endAt: string;
  kind: "event" | "task";
}

/** Confirmed events plus live scheduled tasks, as one list. */
export function commitments(events: Event[], tasks: Task[]): Commitment[] {
  return [
    ...events.filter(eventOccupiesTime).map((e) => ({
      id: e.id,
      title: e.title,
      categoryId: e.categoryId,
      startAt: e.startAt,
      endAt: e.endAt,
      kind: "event" as const,
    })),
    ...tasks.filter(taskOccupiesTime).map((t) => ({
      id: t.id,
      title: t.title,
      categoryId: t.categoryId,
      startAt: t.scheduledStartAt!,
      endAt: t.scheduledEndAt!,
      kind: "task" as const,
    })),
  ];
}

/** Scheduled minutes that fall on each date (overnight items are split across days). */
export function scheduledMinutesByDate(
  dates: string[],
  events: Event[],
  tasks: Task[],
  timeZone?: string,
): number[] {
  const items = commitments(events, tasks);
  return dates.map((date) =>
    items.reduce((sum, item) => sum + minutesOnDate(item.startAt, item.endAt, date, timeZone), 0),
  );
}

/** Scheduled minutes per category over `dates`, only for categories that have time. */
export function minutesByCategory(
  dates: string[],
  events: Event[],
  tasks: Task[],
  categories: Category[],
  timeZone?: string,
) {
  const items = commitments(events, tasks);
  return categories
    .map((category) => ({
      ...category,
      minutes: items
        .filter((item) => item.categoryId === category.id)
        .reduce(
          (sum, item) =>
            sum +
            dates.reduce((s, date) => s + minutesOnDate(item.startAt, item.endAt, date, timeZone), 0),
          0,
        ),
    }))
    .filter((c) => c.minutes > 0)
    .sort((a, b) => b.minutes - a.minutes);
}

/** Length of the planning day in minutes (0 when the hours are invalid). */
export function planningDayMinutes(date: string, start: string, end: string, timeZone?: string) {
  const s = wallDateTime(date, start, timeZone);
  const e = wallDateTime(date, end, timeZone);
  return s === null || e === null || e <= s ? 0 : (e - s) / 60_000;
}

export type WorkloadLevel = "Light" | "Moderate" | "Heavy" | "Clear";

export function workloadLevel(scheduled: number, capacity: number): { level: WorkloadLevel; ratio: number } {
  if (capacity <= 0 || scheduled <= 0) return { level: "Clear", ratio: 0 };
  const ratio = Math.min(1, scheduled / capacity);
  return { level: ratio < 0.4 ? "Light" : ratio < 0.7 ? "Moderate" : "Heavy", ratio };
}

/** Presents a scheduled task through the existing event block component. */
export function taskAsEvent(task: Task): Event {
  return {
    id: task.id,
    title: task.title,
    description: "Scheduled task",
    categoryId: task.categoryId,
    startAt: task.scheduledStartAt ?? "",
    endAt: task.scheduledEndAt ?? "",
    eventType: "flexible",
    status: "confirmed",
    recurrence: { frequency: "none" },
    reminder: 0,
    createdAt: task.createdAt,
  };
}
