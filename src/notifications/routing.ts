/**
 * Which mechanism delivers what, per device. This is the single rule that keeps
 * Android and the browser from both delivering the same reminder.
 *
 * - Android schedules reminders itself with local notifications; the server
 *   never sends it reminder pushes. FCM is only for server-generated messages.
 * - Browsers cannot schedule future notifications without timers, so their
 *   reminders come from the server as Web Push.
 * - Every server send is recorded per device and notification key, so a retried
 *   dispatch cannot deliver the same reminder twice.
 */

export type DevicePlatform = "web" | "android";

export interface DeviceRecord {
  id: string;
  platform: DevicePlatform;
  /** Reminders allowed on this device. */
  reminders_enabled: boolean;
  /** Web Push subscription (browsers) or FCM token (Android); null until granted. */
  web_push: { endpoint: string; keys: { p256dh: string; auth: string } } | null;
  fcm_token: string | null;
}

export type ReminderChannel = "local" | "web-push" | "none";

export function reminderChannel(device: DeviceRecord): ReminderChannel {
  if (!device.reminders_enabled) return "none";
  if (device.platform === "android") return "local";
  return device.web_push ? "web-push" : "none";
}

/** Devices the server sends reminders to: browsers with a push subscription only. */
export const serverReminderTargets = (devices: DeviceRecord[]) =>
  devices.filter((d) => reminderChannel(d) === "web-push");

export type PushChannel = "web-push" | "fcm";

/** Devices that receive server-generated (non-reminder) notifications, and how. */
export const serverMessageTargets = (devices: DeviceRecord[]) =>
  devices.flatMap((d): { device: DeviceRecord; channel: PushChannel }[] =>
    d.platform === "android"
      ? d.fcm_token
        ? [{ device: d, channel: "fcm" }]
        : []
      : d.web_push
        ? [{ device: d, channel: "web-push" }]
        : [],
  );
