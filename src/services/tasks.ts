import type { Category, Goal, Task, TaskStatus } from "../types";
import { formatWallTime, isValidRange, parseWallTime } from "./scheduling.ts";

/**
 * Task lifecycle rules shared by the store, task list, planner and dashboards.
 *
 * - A task's deadline (`dueAt`) and its scheduled time (`scheduledStartAt/EndAt`)
 *   are independent: scheduling never changes the deadline.
 * - Completed and cancelled tasks are "closed": they never occupy time and cannot
 *   be scheduled.
 * - Postponed tasks keep their deadline but lose any scheduled slot.
 */

export type TaskBucket = "overdue" | "today" | "upcoming" | "completed" | "cancelled";

export const isClosed = (task: Task) => task.status === "completed" || task.status === "cancelled";
export const isLive = (task: Task) => !isClosed(task);
export const canSchedule = (task: Task) => isLive(task) && task.estimatedMinutes > 0;
export const hasSchedule = (task: Task) =>
  !!task.scheduledStartAt &&
  !!task.scheduledEndAt &&
  isValidRange(task.scheduledStartAt, task.scheduledEndAt);

/** Brings status and schedule fields into agreement before a task is stored. */
export function normalizeTask(task: Task): Task {
  let next: Task = { ...task };
  if (next.dueAt === "") next.dueAt = undefined;
  if (!hasSchedule(next)) {
    next.scheduledStartAt = undefined;
    next.scheduledEndAt = undefined;
  }
  if (next.status === "postponed" || next.status === "cancelled") {
    // A postponed or cancelled task no longer holds its old slot.
    next.scheduledStartAt = undefined;
    next.scheduledEndAt = undefined;
  }
  if (next.status === "scheduled" && !next.scheduledStartAt) next.status = "not-started";
  if (next.status === "not-started" && next.scheduledStartAt) next.status = "scheduled";
  if (next.status === "completed") next.completedAt ??= new Date().toISOString();
  else next = { ...next, completedAt: undefined };
  return next;
}

/** Toggles completion. Reopening restores "scheduled" when the task still has a slot. */
export function toggleCompletion(task: Task, completedAt = new Date().toISOString()): Task {
  if (task.status === "cancelled") return task;
  if (task.status === "completed")
    return normalizeTask({
      ...task,
      status: task.scheduledStartAt ? "scheduled" : "not-started",
      completedAt: undefined,
    });
  return normalizeTask({ ...task, status: "completed", completedAt });
}

/** Which list a task belongs in, relative to the current instant and today's date. */
export function taskBucket(task: Task, now: number, today: string, timeZone?: string): TaskBucket {
  if (task.status === "completed") return "completed";
  if (task.status === "cancelled") return "cancelled";
  const due = task.dueAt ? parseWallTime(task.dueAt, timeZone) : null;
  if (due !== null && due < now) return "overdue";
  const dueDate = due !== null ? formatWallTime(due, timeZone).slice(0, 10) : undefined;
  const scheduledDate = task.scheduledStartAt?.slice(0, 10);
  if (dueDate === today || scheduledDate === today) return "today";
  return "upcoming";
}

/** Case-insensitive match on title, description, category name and goal title. */
export function matchesQuery(task: Task, query: string, categories: Category[], goals: Goal[] = []) {
  const needle = query.trim().toLowerCase();
  if (!needle) return true;
  const category = categories.find((c) => c.id === task.categoryId);
  const goal = goals.find((g) => g.id === task.goalId);
  return [task.title, task.description, category?.name, category?.id, goal?.title]
    .filter(Boolean)
    .some((value) => value!.toLowerCase().includes(needle));
}

export interface TaskFilters {
  query?: string;
  category?: string; // "all" or a CategoryId
  priority?: string; // "all" or a TaskPriority
  status?: string; // "all" or a TaskStatus
}

export function filterTasks(
  tasks: Task[],
  filters: TaskFilters,
  categories: Category[],
  goals: Goal[] = [],
) {
  return tasks.filter(
    (task) =>
      (!filters.category || filters.category === "all" || task.categoryId === filters.category) &&
      (!filters.priority || filters.priority === "all" || task.priority === filters.priority) &&
      (!filters.status || filters.status === "all" || task.status === filters.status) &&
      matchesQuery(task, filters.query ?? "", categories, goals),
  );
}

const PRIORITY_RANK = { high: 0, medium: 1, low: 2 } as const;

/** Earliest deadline first, then priority, then title. Tasks without deadlines go last. */
export const compareTasks = (a: Task, b: Task) =>
  (a.dueAt ?? "9999").localeCompare(b.dueAt ?? "9999") ||
  PRIORITY_RANK[a.priority] - PRIORITY_RANK[b.priority] ||
  a.title.localeCompare(b.title);

export interface GoalProgress {
  linked: Task[];
  complete: number;
  percent: number;
}

/** Cancelled tasks do not count towards a goal; a completed goal is always 100%. */
export function goalProgress(goal: Goal, tasks: Task[]): GoalProgress {
  const linked = tasks.filter((t) => t.goalId === goal.id && t.status !== "cancelled");
  const complete = linked.filter((t) => t.status === "completed").length;
  const percent =
    goal.status === "completed" ? 100 : linked.length ? Math.round((complete / linked.length) * 100) : 0;
  return { linked, complete, percent };
}

export const STATUS_LABELS: Record<TaskStatus, string> = {
  "not-started": "Not started",
  scheduled: "Scheduled",
  "in-progress": "In progress",
  completed: "Completed",
  postponed: "Postponed",
  cancelled: "Cancelled",
};
