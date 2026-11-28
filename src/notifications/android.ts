/**
 * Android (Capacitor) notifications.
 *
 * - Reminders are scheduled on the device with Local Notifications, so they
 *   appear even when the app is closed. Nothing here uses timers.
 * - Remote push (Firebase Cloud Messaging) is only for server-generated messages.
 *   It stays off unless VITE_FCM_ENABLED=true, because calling register() without
 *   google-services.json crashes the Android app.
 *
 * Every function is a safe no-op outside the native Android app.
 */
import { Capacitor, type PluginListenerHandle } from "@capacitor/core";
import { notificationIdFor, reconcileReminders, type PlannedReminder, type ReminderRoute } from "./planner";

export const isAndroidApp = () => Capacitor.isNativePlatform() && Capacitor.getPlatform() === "android";
export const fcmEnabled = () => import.meta.env.VITE_FCM_ENABLED === "true";

export const CHANNELS = {
  reminders: { id: "reminders", name: "Reminders", description: "Upcoming events, scheduled work and deadlines" },
  updates: { id: "updates", name: "Updates", description: "Messages and changes from your account" },
} as const;

/** Marks notifications this module owns, so it never cancels anything else. */
const SOURCE = "spidey-reminder";

export type PermissionStatus = "granted" | "denied" | "prompt" | "unsupported";

const loadLocal = () => import("@capacitor/local-notifications").then((m) => m.LocalNotifications);
const loadPush = () => import("@capacitor/push-notifications").then((m) => m.PushNotifications);

const toStatus = (state: string): PermissionStatus =>
  state === "granted" ? "granted" : state === "denied" ? "denied" : "prompt";

export async function androidPermission(): Promise<PermissionStatus> {
  if (!isAndroidApp()) return "unsupported";
  const local = await loadLocal();
  return toStatus((await local.checkPermissions()).display);
}

/** Call only from a user action, after explaining what notifications are for. */
export async function requestAndroidPermission(): Promise<PermissionStatus> {
  if (!isAndroidApp()) return "unsupported";
  const local = await loadLocal();
  return toStatus((await local.requestPermissions()).display);
}

/** Android 12+ may deliver reminders late unless exact alarms are allowed. */
export async function exactAlarmsAllowed(): Promise<boolean | null> {
  if (!isAndroidApp()) return null;
  const local = await loadLocal();
  try {
    return (await local.checkExactNotificationSetting()).exact_alarm === "granted";
  } catch {
    return null;
  }
}

export async function openExactAlarmSettings() {
  if (!isAndroidApp()) return;
  const local = await loadLocal();
  await local.changeExactNotificationSetting();
}

/** Creates channels and listens for taps. Returns a cleanup function. */
export async function initAndroid(onOpen: (route: ReminderRoute) => void): Promise<() => void> {
  if (!isAndroidApp()) return () => {};
  const local = await loadLocal();
  await local.createChannel({ ...CHANNELS.reminders, importance: 4, visibility: 1, vibration: true });
  await local.createChannel({ ...CHANNELS.updates, importance: 3, visibility: 1 });
  const handles: PluginListenerHandle[] = [
    await local.addListener("localNotificationActionPerformed", (action) => {
      const route = action.notification.extra?.route as ReminderRoute | undefined;
      if (route?.id) onOpen(route);
    }),
  ];
  if (fcmEnabled()) {
    const push = await loadPush();
    handles.push(
      await push.addListener("pushNotificationActionPerformed", (action) => {
        const route = parseRoute(action.notification.data?.route);
        if (route) onOpen(route);
      }),
      // FCM does not display messages while the app is open; show them on the updates channel.
      await push.addListener("pushNotificationReceived", (message) => {
        void local.schedule({
          notifications: [
            {
              id: notificationIdFor(`push:${message.id ?? message.title ?? Date.now()}`),
              title: message.title ?? "Spidey OS",
              body: message.body ?? "",
              channelId: CHANNELS.updates.id,
              extra: { route: parseRoute(message.data?.route) },
            },
          ],
        });
      }),
    );
  }
  return () => handles.forEach((h) => void h.remove());
}

export const parseRoute = (value: unknown): ReminderRoute | undefined => {
  if (typeof value !== "string") return undefined;
  const [kind, id] = value.split(":");
  return (kind === "event" || kind === "task") && id ? { kind, id } : undefined;
};

// Syncs run one at a time so rapid edits cannot schedule the same reminder twice.
let queue: Promise<unknown> = Promise.resolve();

/**
 * Makes the device's pending reminders match `planned` exactly: stale ones are
 * cancelled, missing ones scheduled, unchanged ones left alone.
 */
export function syncAndroidReminders(planned: PlannedReminder[]) {
  const run = queue.then(async () => {
    if (!isAndroidApp()) return { scheduled: 0, cancelled: 0 };
    const local = await loadLocal();
    const { notifications } = await local.getPending();
    const pending = notifications
      .filter((n) => n.extra?.source === SOURCE && typeof n.extra?.key === "string")
      .map((n) => ({ id: n.id, key: n.extra.key as string }));
    const { cancel, schedule } = reconcileReminders(pending, planned);
    if (cancel.length) await local.cancel({ notifications: cancel.map((id) => ({ id })) });
    if (schedule.length)
      await local.schedule({
        notifications: schedule.map((r) => ({
          id: notificationIdFor(r.key),
          title: r.title,
          body: r.body,
          channelId: CHANNELS.reminders.id,
          schedule: { at: new Date(r.fireAt), allowWhileIdle: true },
          extra: { source: SOURCE, key: r.key, route: r.route },
        })),
      });
    return { scheduled: schedule.length, cancelled: cancel.length };
  });
  queue = run.catch(() => undefined);
  return run;
}

/** Removes every reminder this app scheduled (sign-out, or reminders turned off). */
export const clearAndroidReminders = () => syncAndroidReminders([]);

/**
 * Registers with FCM. `onToken` runs on first registration and on every token
 * refresh (the plugin re-emits "registration"), so the server copy stays current.
 */
export async function registerAndroidPush(
  onToken: (token: string) => void,
  onError: (message: string) => void,
): Promise<() => void> {
  if (!isAndroidApp() || !fcmEnabled()) return () => {};
  const push = await loadPush();
  const handles = [
    await push.addListener("registration", (token) => onToken(token.value)),
    await push.addListener("registrationError", (err) => onError(err.error)),
  ];
  const permission = await push.checkPermissions();
  if (permission.receive === "granted") await push.register();
  return () => handles.forEach((h) => void h.remove());
}
