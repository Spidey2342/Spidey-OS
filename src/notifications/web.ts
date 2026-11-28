/**
 * Browser notifications via Web Push.
 *
 * Browsers cannot schedule a notification for later without a timer, so web
 * reminders are sent by the server (supabase/functions/dispatch-reminders) to
 * this browser's push subscription, and the service worker (public/sw.js)
 * displays them. Only the VAPID *public* key lives in the app.
 */
import type { PermissionStatus } from "./android";
import { isAndroidApp } from "./android";

export const vapidPublicKey = () => (import.meta.env.VITE_VAPID_PUBLIC_KEY as string | undefined) || "";

export interface WebPushSubscription {
  endpoint: string;
  keys: { p256dh: string; auth: string };
}

export const webPushSupported = () =>
  !isAndroidApp() &&
  typeof window !== "undefined" &&
  window.isSecureContext &&
  "serviceWorker" in navigator &&
  "PushManager" in window &&
  "Notification" in window;

export function webPermission(): PermissionStatus {
  if (!webPushSupported()) return "unsupported";
  const p = Notification.permission;
  return p === "granted" ? "granted" : p === "denied" ? "denied" : "prompt";
}

const registration = () => navigator.serviceWorker.register("/sw.js", { scope: "/" });

function urlBase64ToUint8Array(base64: string) {
  const padded = (base64 + "=".repeat((4 - (base64.length % 4)) % 4)).replace(/-/g, "+").replace(/_/g, "/");
  const raw = atob(padded);
  return Uint8Array.from(raw, (c) => c.charCodeAt(0));
}

const toPlain = (sub: PushSubscription): WebPushSubscription => {
  const json = sub.toJSON() as { endpoint?: string; keys?: { p256dh?: string; auth?: string } };
  return { endpoint: json.endpoint ?? sub.endpoint, keys: { p256dh: json.keys?.p256dh ?? "", auth: json.keys?.auth ?? "" } };
};

/** The current subscription, if this browser already has one. Never prompts. */
export async function currentWebSubscription(): Promise<WebPushSubscription | null> {
  if (!webPushSupported() || webPermission() !== "granted") return null;
  const reg = await registration();
  const sub = await reg.pushManager.getSubscription();
  return sub ? toPlain(sub) : null;
}

/**
 * Asks for permission and subscribes. Must be called from a user action, after
 * the app has explained why notifications help.
 */
export async function subscribeWebPush(): Promise<WebPushSubscription> {
  if (!webPushSupported()) throw new Error("This browser doesn't support push notifications.");
  const key = vapidPublicKey();
  if (!key) throw new Error("Browser notifications aren't configured on this server yet.");
  const permission = await Notification.requestPermission();
  if (permission !== "granted")
    throw new Error(
      permission === "denied"
        ? "Notifications are blocked for this site. Allow them in your browser's site settings."
        : "Notifications weren't allowed.",
    );
  const reg = await registration();
  const existing = await reg.pushManager.getSubscription();
  if (existing) return toPlain(existing);
  try {
    const sub = await reg.pushManager.subscribe({
      userVisibleOnly: true,
      applicationServerKey: urlBase64ToUint8Array(key),
    });
    return toPlain(sub);
  } catch (e) {
    // Chrome reports "Registration failed - push service error" when its push
    // service refuses or can't be reached (no connection, or no Google services).
    if (e instanceof DOMException && (e.name === "AbortError" || /push service/i.test(e.message)))
      throw new Error(
        "This browser couldn't connect to its push service. Check your connection and try again. If it keeps failing, this browser can't receive push notifications on this phone.",
      );
    throw e;
  }
}

export async function unsubscribeWebPush() {
  if (!webPushSupported()) return;
  const reg = await navigator.serviceWorker.getRegistration("/");
  const sub = await reg?.pushManager.getSubscription();
  await sub?.unsubscribe();
}

/** Messages from the service worker: notification taps and subscription changes. */
export function listenToServiceWorker(handlers: { open: (route: string) => void; resubscribe: () => void }) {
  if (!("serviceWorker" in navigator)) return () => {};
  const onMessage = (e: MessageEvent) => {
    if (e.data?.type === "spidey-open" && typeof e.data.route === "string") handlers.open(e.data.route);
    if (e.data?.type === "spidey-resubscribe") handlers.resubscribe();
  };
  navigator.serviceWorker.addEventListener("message", onMessage);
  return () => navigator.serviceWorker.removeEventListener("message", onMessage);
}
