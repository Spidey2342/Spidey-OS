/**
 * Pure conversion between the app's data types and the Supabase table rows
 * defined in supabase/schema.sql, plus the diff that decides what to sync.
 *
 * Wall-clock fields (event times, deadlines, scheduled slots) are Postgres
 * `timestamp` columns, so "2025-10-14T09:00:00" round-trips unchanged and is
 * still interpreted in the profile's timezone by the scheduling engine.
 */
import type {
  AppData,
  CategoryId,
  Event,
  Goal,
  GuideState,
  NotificationSettings,
  Preferences,
  Task,
} from "../types/index.ts";

export interface ProfileRow {
  id: string;
  name: string;
  email: string;
  timezone: string;
  planning_start: string;
  planning_end: string;
  week_starts_on: number;
  default_event_reminder: number;
  default_task_reminder: number;
  preferred_period: Preferences["preferredPeriod"];
  in_app_reminders: boolean;
  /** jsonb; absent until supabase/migrations/002_guide_state.sql has been run. */
  guide_state?: GuideState | null;
}

export interface NotificationPreferencesRow {
  user_id: string;
  event_reminders: boolean;
  task_reminders: boolean;
  quiet_hours_enabled: boolean;
  quiet_start: string;
  quiet_end: string;
}

export const notificationSettingsToRow = (
  userId: string,
  n: NotificationSettings,
): NotificationPreferencesRow => ({
  user_id: userId,
  event_reminders: n.eventReminders,
  task_reminders: n.taskReminders,
  quiet_hours_enabled: n.quietHours.enabled,
  quiet_start: n.quietHours.start,
  quiet_end: n.quietHours.end,
});

export const rowToNotificationSettings = (r: NotificationPreferencesRow): NotificationSettings => ({
  eventReminders: r.event_reminders,
  taskReminders: r.task_reminders,
  quietHours: {
    enabled: r.quiet_hours_enabled,
    start: r.quiet_start.slice(0, 5),
    end: r.quiet_end.slice(0, 5),
  },
});

export interface GoalRow {
  id: string;
  user_id: string;
  title: string;
  description: string;
  category_id: string;
  start_date: string;
  target_date: string;
  status: Goal["status"];
  created_at: string;
}

export interface TaskRow {
  id: string;
  user_id: string;
  goal_id: string | null;
  title: string;
  description: string;
  category_id: string;
  priority: Task["priority"];
  status: Task["status"];
  estimated_minutes: number;
  due_at: string | null;
  scheduled_start_at: string | null;
  scheduled_end_at: string | null;
  completed_at: string | null;
  created_at: string;
}

export interface EventRow {
  id: string;
  user_id: string;
  title: string;
  description: string;
  category_id: string;
  start_at: string;
  end_at: string;
  event_type: Event["eventType"];
  status: Event["status"];
  recurrence_frequency: Event["recurrence"]["frequency"];
  recurrence_days: number[] | null;
  series_id: string | null;
  reminder: number;
  created_at: string;
}

/** Postgres returns `timestamp` as "YYYY-MM-DDTHH:mm:ss"; normalise anything close to that. */
const wall = (value: string | null | undefined): string | undefined => {
  if (!value) return undefined;
  const v = value.replace(" ", "T");
  const m = /^(\d{4}-\d{2}-\d{2}T\d{2}:\d{2})(:\d{2})?/.exec(v);
  return m ? `${m[1]}${m[2] ?? ":00"}` : v;
};
const hhmm = (value: string) => value.slice(0, 5);
const orNull = <T>(value: T | undefined) => (value === undefined ? null : value);

export const profileToRow = (userId: string, p: Preferences): ProfileRow => ({
  id: userId,
  name: p.name,
  email: p.email,
  timezone: p.timezone,
  planning_start: p.planningStart,
  planning_end: p.planningEnd,
  week_starts_on: p.weekStartsOn,
  default_event_reminder: p.defaultEventReminder,
  default_task_reminder: p.defaultTaskReminder,
  preferred_period: p.preferredPeriod,
  in_app_reminders: p.inAppReminders !== false,
  guide_state: p.guide ?? null,
});

export const rowToProfile = (r: ProfileRow): Preferences => ({
  name: r.name,
  email: r.email,
  timezone: r.timezone,
  planningStart: hhmm(r.planning_start),
  planningEnd: hhmm(r.planning_end),
  weekStartsOn: r.week_starts_on === 0 ? 0 : 1,
  defaultEventReminder: r.default_event_reminder,
  defaultTaskReminder: r.default_task_reminder,
  preferredPeriod: r.preferred_period,
  inAppReminders: r.in_app_reminders,
  ...(r.guide_state ? { guide: r.guide_state } : {}),
});

export const goalToRow = (userId: string, g: Goal): GoalRow => ({
  id: g.id,
  user_id: userId,
  title: g.title,
  description: g.description,
  category_id: g.categoryId,
  start_date: g.startDate.slice(0, 10),
  target_date: g.targetDate.slice(0, 10),
  status: g.status,
  created_at: g.createdAt,
});

export const rowToGoal = (r: GoalRow): Goal => ({
  id: r.id,
  title: r.title,
  description: r.description,
  categoryId: r.category_id as CategoryId,
  startDate: r.start_date,
  targetDate: r.target_date,
  status: r.status,
  createdAt: r.created_at,
});

export const taskToRow = (userId: string, t: Task): TaskRow => ({
  id: t.id,
  user_id: userId,
  goal_id: orNull(t.goalId),
  title: t.title,
  description: t.description,
  category_id: t.categoryId,
  priority: t.priority,
  status: t.status,
  estimated_minutes: t.estimatedMinutes,
  due_at: orNull(t.dueAt),
  scheduled_start_at: orNull(t.scheduledStartAt),
  scheduled_end_at: orNull(t.scheduledEndAt),
  completed_at: orNull(t.completedAt),
  created_at: t.createdAt,
});

export const rowToTask = (r: TaskRow): Task => {
  const task: Task = {
    id: r.id,
    title: r.title,
    description: r.description,
    categoryId: r.category_id as CategoryId,
    priority: r.priority,
    status: r.status,
    estimatedMinutes: r.estimated_minutes,
    createdAt: r.created_at,
  };
  if (r.goal_id) task.goalId = r.goal_id;
  if (r.due_at) task.dueAt = wall(r.due_at);
  if (r.scheduled_start_at) task.scheduledStartAt = wall(r.scheduled_start_at);
  if (r.scheduled_end_at) task.scheduledEndAt = wall(r.scheduled_end_at);
  if (r.completed_at) task.completedAt = r.completed_at;
  return task;
};

export const eventToRow = (userId: string, e: Event): EventRow => ({
  id: e.id,
  user_id: userId,
  title: e.title,
  description: e.description,
  category_id: e.categoryId,
  start_at: e.startAt,
  end_at: e.endAt,
  event_type: e.eventType,
  status: e.status,
  recurrence_frequency: e.recurrence.frequency,
  recurrence_days: e.recurrence.days?.length ? e.recurrence.days : null,
  series_id: orNull(e.recurrence.seriesId),
  reminder: e.reminder,
  created_at: e.createdAt,
});

export const rowToEvent = (r: EventRow): Event => {
  const recurrence: Event["recurrence"] = { frequency: r.recurrence_frequency };
  if (r.recurrence_days?.length) recurrence.days = r.recurrence_days;
  if (r.series_id) recurrence.seriesId = r.series_id;
  return {
    id: r.id,
    title: r.title,
    description: r.description,
    categoryId: r.category_id as CategoryId,
    startAt: wall(r.start_at)!,
    endAt: wall(r.end_at)!,
    eventType: r.event_type,
    status: r.status,
    recurrence,
    reminder: r.reminder,
    createdAt: r.created_at,
  };
};

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export const isUuid = (value: string) => UUID.test(value);

/**
 * Gives every record (and recurrence series) a UUID, keeping the links between
 * them. The demo data uses short ids such as "t1"; the database needs UUIDs.
 */
export function withUuids(data: AppData, makeId: () => string = () => crypto.randomUUID()): AppData {
  const ids = new Map<string, string>();
  const id = (old: string) => {
    if (isUuid(old)) return old;
    if (!ids.has(old)) ids.set(old, makeId());
    return ids.get(old)!;
  };
  return {
    ...data,
    goals: data.goals.map((g) => ({ ...g, id: id(g.id) })),
    tasks: data.tasks.map((t) => ({
      ...t,
      id: id(t.id),
      goalId: t.goalId ? id(t.goalId) : undefined,
    })),
    events: data.events.map((e) => ({
      ...e,
      id: id(e.id),
      recurrence: {
        ...e.recurrence,
        seriesId: e.recurrence.seriesId
          ? isUuid(e.recurrence.seriesId)
            ? e.recurrence.seriesId
            : id(`series:${e.recurrence.seriesId}`)
          : undefined,
      },
    })),
  };
}

export interface Changes<T> {
  upsert: T[];
  remove: string[];
}

/** Records that were added or changed, and ids that disappeared. */
export function diffById<T extends { id: string }>(before: T[], after: T[]): Changes<T> {
  const old = new Map(before.map((item) => [item.id, item]));
  const next = new Set(after.map((item) => item.id));
  return {
    upsert: after.filter((item) => {
      const prev = old.get(item.id);
      return !prev || JSON.stringify(prev) !== JSON.stringify(item);
    }),
    remove: before.filter((item) => !next.has(item.id)).map((item) => item.id),
  };
}

export interface CloudChanges {
  profile: Preferences | null;
  goals: Changes<Goal>;
  tasks: Changes<Task>;
  events: Changes<Event>;
  seen: string[];
}

export function diffAppData(before: AppData, after: AppData): CloudChanges {
  const seenBefore = new Set(before.seenNotifications ?? []);
  return {
    profile:
      JSON.stringify(before.preferences) === JSON.stringify(after.preferences)
        ? null
        : after.preferences,
    goals: diffById(before.goals, after.goals),
    tasks: diffById(before.tasks, after.tasks),
    events: diffById(before.events, after.events),
    seen: (after.seenNotifications ?? []).filter((id) => !seenBefore.has(id)),
  };
}

export const hasChanges = (c: CloudChanges) =>
  !!c.profile ||
  c.seen.length > 0 ||
  [c.goals, c.tasks, c.events].some((x) => x.upsert.length > 0 || x.remove.length > 0);
