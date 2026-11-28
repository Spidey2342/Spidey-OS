// Sends a server-generated notification (not a reminder) to every device of one
// user: FCM for Android, Web Push for browsers. For backend use only, e.g. a
// database webhook or another function; callers must send x-dispatch-secret.
//
// POST { "user_id": "...", "key": "unique-message-id", "title": "...", "body": "...", "route": "task:<id>" }
// The key makes retries safe: each device receives a given key at most once.
import { admin, authorized, deliver, json } from "../_shared/push.ts";
import { serverMessageTargets, type DeviceRecord } from "../_shared/app/notifications/routing.ts";

Deno.serve(async (req) => {
  if (req.method !== "POST") return json({ error: "method not allowed" }, 405);
  if (!authorized(req)) return json({ error: "unauthorized" }, 401);
  const input = (await req.json().catch(() => null)) as {
    user_id?: string;
    key?: string;
    title?: string;
    body?: string;
    route?: string;
  } | null;
  if (!input?.user_id || !input.key || !input.title)
    return json({ error: "user_id, key and title are required" }, 400);

  const db = admin();
  const { data, error } = await db
    .from("devices")
    .select("id, platform, reminders_enabled, web_push, fcm_token")
    .eq("user_id", input.user_id);
  if (error) return json({ error: error.message }, 500);

  const results: Record<string, string> = {};
  for (const { device, channel } of serverMessageTargets(data as DeviceRecord[])) {
    results[device.id] = await deliver(db, input.user_id, device, channel, {
      key: input.key,
      title: input.title,
      body: input.body ?? "",
      route: input.route,
      androidChannel: "updates",
    });
  }
  return json({ devices: results });
});
