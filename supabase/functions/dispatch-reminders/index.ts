// Sends due reminders to browsers by Web Push. Run every 5 minutes by pg_cron
// (see docs/notifications.md). Android devices are never targeted: they schedule
// their own reminders locally, so the two mechanisms cannot both fire.
//
// Each run looks back WINDOW_MS. Runs overlap slightly so none is missed, and
// notification_deliveries' unique (device, key) makes the overlap harmless.
import { admin, authorized, deliver, json } from "../_shared/push.ts";
import { dueInWindow, planReminders } from "../_shared/app/notifications/planner.ts";
import { serverReminderTargets, type DeviceRecord } from "../_shared/app/notifications/routing.ts";
import {
  rowToEvent,
  rowToNotificationSettings,
  rowToProfile,
  rowToTask,
  type EventRow,
  type NotificationPreferencesRow,
  type ProfileRow,
  type TaskRow,
} from "../_shared/app/services/cloudMapping.ts";

const WINDOW_MS = 6 * 60_000;
// Longest possible lead: task deadline reminders can be a day ahead.
const LOOKAHEAD_MS = 2 * 24 * 60 * 60_000;

Deno.serve(async (req) => {
  if (!authorized(req)) return json({ error: "unauthorized" }, 401);
  const db = admin();
  const now = Date.now();
  const from = now - WINDOW_MS;

  const devicesRes = await db
    .from("devices")
    .select("id, user_id, platform, reminders_enabled, web_push, fcm_token")
    .eq("platform", "web")
    .eq("reminders_enabled", true)
    .not("web_push", "is", null);
  if (devicesRes.error) return json({ error: devicesRes.error.message }, 500);

  const byUser = new Map<string, DeviceRecord[]>();
  for (const d of devicesRes.data as (DeviceRecord & { user_id: string })[])
    byUser.set(d.user_id, [...(byUser.get(d.user_id) ?? []), d]);

  const totals = { users: byUser.size, sent: 0, skipped: 0, expired: 0, failed: 0 };
  // Wide enough to include every item whose reminder could fall in the window.
  const lower = new Date(now - 24 * 60 * 60_000).toISOString().slice(0, 19);
  const upper = new Date(now + LOOKAHEAD_MS + 24 * 60 * 60_000).toISOString().slice(0, 19);

  for (const [userId, devices] of byUser) {
    const targets = serverReminderTargets(devices);
    if (!targets.length) continue;
    const [profile, prefs, events, tasks] = await Promise.all([
      db.from("profiles").select("*").eq("id", userId).maybeSingle(),
      db.from("notification_preferences").select("*").eq("user_id", userId).maybeSingle(),
      db.from("events").select("*").eq("user_id", userId).gte("start_at", lower).lte("start_at", upper),
      db.from("tasks").select("*").eq("user_id", userId).not("status", "in", "(completed,cancelled)"),
    ]);
    if (!profile.data || events.error || tasks.error) continue;
    const preferences = {
      ...rowToProfile(profile.data as ProfileRow),
      ...(prefs.data ? { notifications: rowToNotificationSettings(prefs.data as NotificationPreferencesRow) } : {}),
    };
    // Planning from the window start keeps reminders that became due during it.
    const planned = planReminders({
      events: (events.data as EventRow[]).map(rowToEvent),
      tasks: (tasks.data as TaskRow[]).map(rowToTask),
      preferences,
      now: from,
      horizonMs: LOOKAHEAD_MS,
      limit: 500,
    });
    for (const reminder of dueInWindow(planned, from, now)) {
      for (const device of targets) {
        const result = await deliver(db, userId, device, "web-push", {
          key: reminder.key,
          title: reminder.title,
          body: reminder.body,
          route: `${reminder.route.kind}:${reminder.route.id}`,
          androidChannel: "reminders",
        });
        totals[result] += 1;
      }
    }
  }
  return json(totals);
});
