import type { SupabaseClient, User } from "@supabase/supabase-js";
import type { AppData, Preferences } from "../types";
import {
  eventToRow,
  goalToRow,
  profileToRow,
  rowToEvent,
  rowToGoal,
  rowToProfile,
  rowToTask,
  notificationSettingsToRow,
  rowToNotificationSettings,
  taskToRow,
  type NotificationPreferencesRow,
  type CloudChanges,
  type EventRow,
  type GoalRow,
  type ProfileRow,
  type TaskRow,
} from "./cloudMapping";

const fail = (what: string, error: { message: string } | null) => {
  if (error) throw new Error(`${what}: ${error.message}`);
};

/** True when the database has not had the guide_state column added yet. */
const missingGuideColumn = (error: { message: string } | null) =>
  !!error && /guide_state/.test(error.message);

/**
 * Writes the profile. If supabase/migrations/002_guide_state.sql has not been run,
 * the write is retried without onboarding progress so nothing else is blocked;
 * the guide then falls back to this device's copy (see services/guide.ts).
 */
async function writeProfile(client: SupabaseClient, row: ProfileRow, mode: "insert" | "upsert") {
  const send = (r: ProfileRow | Omit<ProfileRow, "guide_state">) =>
    mode === "insert" ? client.from("profiles").insert(r) : client.from("profiles").upsert(r);
  let result = await send(row);
  if (missingGuideColumn(result.error)) {
    const { guide_state: _omit, ...rest } = row;
    result = await send(rest);
  }
  return result;
}

/** Loads everything for the signed-in user, creating their profile on first sign-in. */
export async function loadCloudData(
  client: SupabaseClient,
  user: User,
  defaults: Preferences,
): Promise<AppData> {
  const profileRes = await client.from("profiles").select("*").eq("id", user.id).maybeSingle();
  fail("Loading profile", profileRes.error);
  let preferences: Preferences;
  if (profileRes.data) {
    preferences = rowToProfile(profileRes.data as ProfileRow);
  } else {
    const meta = user.user_metadata as { name?: string } | undefined;
    preferences = {
      ...defaults,
      name: meta?.name?.trim() || user.email?.split("@")[0] || "Friend",
      email: user.email ?? defaults.email,
    };
    const created = await writeProfile(client, profileToRow(user.id, preferences), "insert");
    fail("Creating profile", created.error);
  }
  // The sign-in email is the source of truth for the profile's email.
  if (user.email) preferences = { ...preferences, email: user.email };

  // Optional until supabase/migrations/003_notifications.sql has been run.
  const notifications = await client
    .from("notification_preferences")
    .select("*")
    .eq("user_id", user.id)
    .maybeSingle();
  if (!notifications.error && notifications.data)
    preferences = {
      ...preferences,
      notifications: rowToNotificationSettings(notifications.data as NotificationPreferencesRow),
    };

  const [goals, tasks, events, seen] = await Promise.all([
    client.from("goals").select("*").eq("user_id", user.id),
    client.from("tasks").select("*").eq("user_id", user.id),
    client.from("events").select("*").eq("user_id", user.id),
    client
      .from("seen_notifications")
      .select("notification_id")
      .eq("user_id", user.id)
      .order("seen_at", { ascending: true }),
  ]);
  fail("Loading goals", goals.error);
  fail("Loading tasks", tasks.error);
  fail("Loading events", events.error);
  fail("Loading notifications", seen.error);

  const hasData = !!(goals.data?.length || tasks.data?.length || events.data?.length);
  // Accounts that already hold data predate onboarding: they go straight to the dashboard.
  if (profileRes.data && !preferences.guide && hasData)
    preferences = { ...preferences, guide: { onboardingCompletedAt: new Date().toISOString() } };

  return {
    preferences,
    goals: (goals.data as GoalRow[]).map(rowToGoal),
    tasks: (tasks.data as TaskRow[]).map(rowToTask),
    events: (events.data as EventRow[]).map(rowToEvent),
    seenNotifications: (seen.data as { notification_id: string }[]).map((r) => r.notification_id),
  };
}

/**
 * Writes one batch of changes. Order respects foreign keys: parents are written
 * before children, and children are removed before parents.
 */
export async function pushCloudChanges(
  client: SupabaseClient,
  userId: string,
  c: CloudChanges,
): Promise<void> {
  if (c.profile) {
    const r = await writeProfile(client, profileToRow(userId, c.profile), "upsert");
    if (!r.error && c.profile.notifications) {
      const n = await client
        .from("notification_preferences")
        .upsert(notificationSettingsToRow(userId, c.profile.notifications));
      // Before migration 003 the table doesn't exist; the settings still apply on this device.
      if (n.error && !/notification_preferences|schema cache|does not exist/i.test(n.error.message))
        fail("Saving notification settings", n.error);
    }
    fail("Saving profile", r.error);
  }
  if (c.goals.upsert.length) {
    const r = await client.from("goals").upsert(c.goals.upsert.map((g) => goalToRow(userId, g)));
    fail("Saving goals", r.error);
  }
  if (c.tasks.upsert.length) {
    const r = await client.from("tasks").upsert(c.tasks.upsert.map((t) => taskToRow(userId, t)));
    fail("Saving tasks", r.error);
  }
  if (c.events.upsert.length) {
    const r = await client.from("events").upsert(c.events.upsert.map((e) => eventToRow(userId, e)));
    fail("Saving events", r.error);
  }
  if (c.tasks.remove.length) {
    const r = await client.from("tasks").delete().eq("user_id", userId).in("id", c.tasks.remove);
    fail("Deleting tasks", r.error);
  }
  if (c.events.remove.length) {
    const r = await client.from("events").delete().eq("user_id", userId).in("id", c.events.remove);
    fail("Deleting events", r.error);
  }
  if (c.goals.remove.length) {
    const r = await client.from("goals").delete().eq("user_id", userId).in("id", c.goals.remove);
    fail("Deleting goals", r.error);
  }
  if (c.seen.length) {
    const r = await client.from("seen_notifications").upsert(
      c.seen.map((id) => ({ user_id: userId, notification_id: id })),
      { onConflict: "user_id,notification_id", ignoreDuplicates: true },
    );
    fail("Saving notifications", r.error);
  }
}
