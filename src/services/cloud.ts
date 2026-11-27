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
  taskToRow,
  type CloudChanges,
  type EventRow,
  type GoalRow,
  type ProfileRow,
  type TaskRow,
} from "./cloudMapping";

const fail = (what: string, error: { message: string } | null) => {
  if (error) throw new Error(`${what}: ${error.message}`);
};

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
    const created = await client.from("profiles").insert(profileToRow(user.id, preferences));
    fail("Creating profile", created.error);
  }
  // The sign-in email is the source of truth for the profile's email.
  if (user.email) preferences = { ...preferences, email: user.email };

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
    const r = await client.from("profiles").upsert(profileToRow(userId, c.profile));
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
