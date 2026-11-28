// Server-side push delivery for Supabase Edge Functions (Deno).
// Secrets come only from Edge Function environment variables:
//   VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY, VAPID_SUBJECT  (Web Push)
//   FCM_SERVICE_ACCOUNT                                 (Firebase service account JSON)
//   DISPATCH_SECRET                                     (shared secret for callers)
// SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY are provided by Supabase.
import { createClient, type SupabaseClient } from "npm:@supabase/supabase-js@2";
import webpush from "npm:web-push@3.6.7";
import { importPKCS8, SignJWT } from "npm:jose@5.9.6";
import type { DeviceRecord, PushChannel } from "./app/notifications/routing.ts";

export interface PushMessage {
  key: string;
  title: string;
  body: string;
  /** "event:<id>" or "task:<id>", opened when the notification is tapped. */
  route?: string;
  /** Android channel: "reminders" or "updates". */
  androidChannel?: "reminders" | "updates";
}

export const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });

/** Rejects callers that don't present DISPATCH_SECRET. These functions are not public. */
export function authorized(req: Request) {
  const secret = Deno.env.get("DISPATCH_SECRET");
  return !!secret && req.headers.get("x-dispatch-secret") === secret;
}

export const admin = (): SupabaseClient =>
  createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, {
    auth: { persistSession: false },
  });

// --- Web Push ----------------------------------------------------------------

let vapidReady = false;
function configureVapid() {
  if (vapidReady) return true;
  const pub = Deno.env.get("VAPID_PUBLIC_KEY");
  const priv = Deno.env.get("VAPID_PRIVATE_KEY");
  const subject = Deno.env.get("VAPID_SUBJECT");
  if (!pub || !priv || !subject) return false;
  webpush.setVapidDetails(subject, pub, priv);
  vapidReady = true;
  return true;
}

async function sendWebPush(device: DeviceRecord, msg: PushMessage): Promise<"sent" | "expired"> {
  if (!configureVapid()) throw new Error("VAPID keys are not configured");
  try {
    await webpush.sendNotification(
      device.web_push!,
      JSON.stringify({ title: msg.title, body: msg.body, key: msg.key, route: msg.route ?? null }),
      { TTL: 60 * 60, urgency: "high" },
    );
    return "sent";
  } catch (e) {
    const status = (e as { statusCode?: number }).statusCode;
    if (status === 404 || status === 410) return "expired";
    throw e;
  }
}

// --- Firebase Cloud Messaging (HTTP v1) ---------------------------------------

interface ServiceAccount {
  project_id: string;
  client_email: string;
  private_key: string;
}
let cachedToken: { value: string; expires: number } | null = null;

function serviceAccount(): ServiceAccount | null {
  const raw = Deno.env.get("FCM_SERVICE_ACCOUNT");
  if (!raw) return null;
  return JSON.parse(raw) as ServiceAccount;
}

async function fcmAccessToken(sa: ServiceAccount) {
  if (cachedToken && cachedToken.expires > Date.now() + 60_000) return cachedToken.value;
  const key = await importPKCS8(sa.private_key, "RS256");
  const now = Math.floor(Date.now() / 1000);
  const assertion = await new SignJWT({ scope: "https://www.googleapis.com/auth/firebase.messaging" })
    .setProtectedHeader({ alg: "RS256", typ: "JWT" })
    .setIssuer(sa.client_email)
    .setAudience("https://oauth2.googleapis.com/token")
    .setIssuedAt(now)
    .setExpirationTime(now + 3600)
    .sign(key);
  const res = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer", assertion }),
  });
  if (!res.ok) throw new Error(`FCM auth failed: ${res.status} ${await res.text()}`);
  const body = (await res.json()) as { access_token: string; expires_in: number };
  cachedToken = { value: body.access_token, expires: Date.now() + body.expires_in * 1000 };
  return body.access_token;
}

async function sendFcm(device: DeviceRecord, msg: PushMessage): Promise<"sent" | "expired"> {
  const sa = serviceAccount();
  if (!sa) throw new Error("FCM_SERVICE_ACCOUNT is not configured");
  const res = await fetch(`https://fcm.googleapis.com/v1/projects/${sa.project_id}/messages:send`, {
    method: "POST",
    headers: { authorization: `Bearer ${await fcmAccessToken(sa)}`, "content-type": "application/json" },
    body: JSON.stringify({
      message: {
        token: device.fcm_token,
        notification: { title: msg.title, body: msg.body },
        data: { key: msg.key, route: msg.route ?? "" },
        android: { notification: { channel_id: msg.androidChannel ?? "updates", tag: msg.key } },
      },
    }),
  });
  if (res.ok) return "sent";
  const text = await res.text();
  if (res.status === 404 || /UNREGISTERED|registration-token-not-registered/.test(text)) return "expired";
  throw new Error(`FCM send failed: ${res.status} ${text}`);
}

// --- Idempotent delivery ------------------------------------------------------

/**
 * Records then sends. The insert is the lock: if a row for this device and key
 * already exists, the message was sent (or is being sent) and is skipped.
 */
export async function deliver(
  db: SupabaseClient,
  userId: string,
  device: DeviceRecord,
  channel: PushChannel,
  msg: PushMessage,
): Promise<"sent" | "skipped" | "expired" | "failed"> {
  const claim = await db
    .from("notification_deliveries")
    .upsert(
      {
        user_id: userId,
        device_id: device.id,
        notification_key: msg.key,
        channel,
        title: msg.title,
        body: msg.body,
        route: msg.route ?? null,
      },
      { onConflict: "device_id,notification_key", ignoreDuplicates: true },
    )
    .select("id");
  if (claim.error) throw new Error(`Recording delivery: ${claim.error.message}`);
  if (!claim.data?.length) return "skipped";
  const id = claim.data[0].id as number;
  try {
    const result = channel === "fcm" ? await sendFcm(device, msg) : await sendWebPush(device, msg);
    if (result === "expired") {
      // The browser or phone dropped this credential: stop using it.
      await db.from("devices").update(channel === "fcm" ? { fcm_token: null } : { web_push: null }).eq("id", device.id);
      await db.from("notification_deliveries").update({ status: "expired" }).eq("id", id);
      return "expired";
    }
    await db.from("notification_deliveries").update({ status: "sent", sent_at: new Date().toISOString() }).eq("id", id);
    return "sent";
  } catch (e) {
    await db
      .from("notification_deliveries")
      .update({ status: "failed", error: String(e).slice(0, 500) })
      .eq("id", id);
    return "failed";
  }
}
