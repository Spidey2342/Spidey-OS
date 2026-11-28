/**
 * This device's registration in Supabase (table `devices`, protected by RLS).
 * The server uses it to decide where to deliver: see routing.ts.
 * Writes go through the `register_device` database function, which also removes
 * any other account's claim on the same push credential.
 */
import type { SupabaseClient } from "@supabase/supabase-js";
import type { DevicePlatform } from "./routing";
import type { WebPushSubscription } from "./web";

const DEVICE_KEY = "spidey-os-device-id:";

/** A random id per installation and account, kept on the device. */
export function deviceId(userId: string): string {
  try {
    const saved = localStorage.getItem(DEVICE_KEY + userId);
    if (saved) return saved;
    const id = crypto.randomUUID();
    localStorage.setItem(DEVICE_KEY + userId, id);
    return id;
  } catch {
    return crypto.randomUUID();
  }
}

export interface DevicePatch {
  platform: DevicePlatform;
  reminders_enabled: boolean;
  /** Browsers: the current subscription, or null to remove it. */
  web_push?: WebPushSubscription | null;
  /** Android: a new FCM token; omitted keeps the stored one. */
  fcm_token?: string | null;
  timezone?: string;
}

export async function saveDevice(client: SupabaseClient, userId: string, patch: DevicePatch) {
  const { error } = await client.rpc("register_device", {
    p_id: deviceId(userId),
    p_platform: patch.platform,
    p_reminders_enabled: patch.reminders_enabled,
    p_web_push: patch.web_push ?? null,
    p_fcm_token: patch.fcm_token ?? null,
    p_timezone: patch.timezone ?? null,
    p_user_agent: typeof navigator !== "undefined" ? navigator.userAgent.slice(0, 300) : null,
  });
  if (error) {
    // Before supabase/migrations/003_notifications.sql is run there is nothing to register with.
    if (/register_device|schema cache|does not exist/i.test(error.message))
      throw new Error("Notification tables aren't set up in Supabase yet (run migration 003).");
    throw new Error(`Registering this device: ${error.message}`);
  }
}

/** Removes this device's push credentials, e.g. before signing out. */
export async function forgetDeviceCredentials(client: SupabaseClient, userId: string) {
  await client
    .from("devices")
    .update({ web_push: null, fcm_token: null, last_seen_at: new Date().toISOString() })
    .eq("id", deviceId(userId))
    .eq("user_id", userId);
}
