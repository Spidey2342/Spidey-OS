import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from "react";
import { setBeforeSignOut, useCloud } from "../components/cloud/CloudGate";
import { useAppStore } from "../store/AppStore";
import {
  androidPermission,
  clearAndroidReminders,
  exactAlarmsAllowed,
  fcmEnabled,
  initAndroid,
  isAndroidApp,
  openExactAlarmSettings,
  parseRoute,
  registerAndroidPush,
  requestAndroidPermission,
  syncAndroidReminders,
  type PermissionStatus,
} from "./android";
import { forgetDeviceCredentials, saveDevice } from "./devices";
import { planReminders, type ReminderRoute } from "./planner";
import {
  currentWebSubscription,
  listenToServiceWorker,
  subscribeWebPush,
  unsubscribeWebPush,
  vapidPublicKey,
  webPermission,
  webPushSupported,
} from "./web";

/** Reminders on this device (separate from the account-wide settings). */
const DEVICE_REMINDERS_KEY = "spidey-os-device-reminders";
const readDeviceFlag = () => {
  try {
    return localStorage.getItem(DEVICE_REMINDERS_KEY) !== "off";
  } catch {
    return true;
  }
};
const writeDeviceFlag = (on: boolean) => {
  try {
    localStorage.setItem(DEVICE_REMINDERS_KEY, on ? "on" : "off");
  } catch {
    /* ignore */
  }
};

export type NotificationPlatform = "android" | "web" | "unsupported";

export interface NotificationsValue {
  platform: NotificationPlatform;
  permission: PermissionStatus;
  /** Reminders switched on for this device. */
  deviceEnabled: boolean;
  /** Why system notifications can't work here right now, if they can't. */
  unavailable?: string;
  /** Android: reminders currently scheduled on the device. */
  scheduled: number | null;
  /** Android 12+: whether exact alarms are allowed (reminders may be late if not). */
  exactAlarms: boolean | null;
  /** Remote push registered for this device (FCM token or Web Push subscription). */
  pushRegistered: boolean;
  busy: boolean;
  error: string;
  enable: () => Promise<void>;
  disable: () => Promise<void>;
  openExactAlarmSettings: () => Promise<void>;
}

const Ctx = createContext<NotificationsValue | null>(null);
export const useNotifications = () => useContext(Ctx);

const SYNC_DELAY_MS = 600;

/**
 * Owns system notifications for this device. Nothing here asks for permission
 * on its own; `enable()` is only called from a button after an explanation.
 */
export function NotificationsProvider({
  onOpen,
  children,
}: {
  onOpen: (route: ReminderRoute) => void;
  children: ReactNode;
}) {
  const store = useAppStore();
  const cloud = useCloud();
  const platform: NotificationPlatform = isAndroidApp() ? "android" : webPushSupported() ? "web" : "unsupported";
  const [permission, setPermission] = useState<PermissionStatus>(platform === "web" ? webPermission() : "prompt");
  const [deviceEnabled, setDeviceEnabled] = useState(readDeviceFlag);
  const [scheduled, setScheduled] = useState<number | null>(null);
  const [exactAlarms, setExactAlarms] = useState<boolean | null>(null);
  const [pushRegistered, setPushRegistered] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const onOpenRef = useRef(onOpen);
  onOpenRef.current = onOpen;
  const open = useCallback((route: ReminderRoute) => onOpenRef.current(route), []);

  const unavailable =
    platform === "unsupported"
      ? "This browser can't show notifications. Reminders still appear in the notification centre."
      : platform === "web" && !cloud
        ? "Sign in to get reminders in this browser: they are sent from your account."
        : platform === "web" && !vapidPublicKey()
          ? "Browser notifications aren't set up on this server yet."
          : undefined;

  // Deep links: a tapped web notification opened the app at /?open=kind:id.
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const route = parseRoute(params.get("open"));
    if (!route) return;
    params.delete("open");
    const rest = params.toString();
    window.history.replaceState(null, "", `${window.location.pathname}${rest ? `?${rest}` : ""}${window.location.hash}`);
    // Let the store and pages render first.
    window.setTimeout(() => open(route), 0);
  }, [open]);

  // Android: channels, tap handling, and current permission.
  useEffect(() => {
    if (platform !== "android") return;
    let cleanup = () => {};
    void initAndroid(open).then((fn) => (cleanup = fn));
    void androidPermission().then(setPermission);
    void exactAlarmsAllowed().then(setExactAlarms);
    return () => cleanup();
  }, [platform, open]);

  // Android: keep scheduled reminders identical to what the data implies.
  const { events, tasks, preferences } = store;
  useEffect(() => {
    if (platform !== "android" || permission !== "granted") return;
    const id = window.setTimeout(() => {
      const planned = deviceEnabled ? planReminders({ events, tasks, preferences, now: Date.now() }) : [];
      syncAndroidReminders(planned)
        .then(() => setScheduled(planned.length))
        .catch((e: unknown) => setError(e instanceof Error ? e.message : "Couldn't schedule reminders"));
    }, SYNC_DELAY_MS);
    return () => window.clearTimeout(id);
  }, [platform, permission, deviceEnabled, events, tasks, preferences]);

  // Register this device with the account (signed-in only).
  const timezone = preferences.timezone;
  useEffect(() => {
    if (!cloud) return;
    let cancelled = false;
    let cleanup = () => {};
    const fail = (e: unknown) => !cancelled && setError(e instanceof Error ? e.message : String(e));
    if (platform === "android") {
      void saveDevice(cloud.client, cloud.userId, { platform: "android", reminders_enabled: deviceEnabled, timezone }).catch(fail);
      if (fcmEnabled() && permission === "granted")
        void registerAndroidPush(
          (token) => {
            setPushRegistered(true);
            void saveDevice(cloud.client, cloud.userId, { platform: "android", fcm_token: token, reminders_enabled: deviceEnabled, timezone }).catch(fail);
          },
          (message) => fail(new Error(`Push registration failed: ${message}`)),
        ).then((fn) => (cleanup = fn));
    } else if (platform === "web" && permission === "granted" && vapidPublicKey()) {
      void currentWebSubscription()
        .then((sub) => {
          if (cancelled) return;
          setPushRegistered(!!sub);
          if (sub)
            return saveDevice(cloud.client, cloud.userId, { platform: "web", web_push: sub, reminders_enabled: deviceEnabled, timezone });
        })
        .catch(fail);
    }
    return () => {
      cancelled = true;
      cleanup();
    };
  }, [cloud, platform, permission, deviceEnabled, timezone]);

  // Web: taps on notifications while the app is open, and rotated subscriptions.
  useEffect(() => {
    if (platform !== "web") return;
    return listenToServiceWorker({
      open: (value) => {
        const route = parseRoute(value);
        if (route) open(route);
      },
      resubscribe: () => {
        if (!cloud || webPermission() !== "granted") return;
        void subscribeWebPush()
          .then((sub) => saveDevice(cloud.client, cloud.userId, { platform: "web", web_push: sub, reminders_enabled: true, timezone }))
          .catch(() => undefined);
      },
    });
  }, [platform, cloud, open, timezone]);

  // Before signing out: this device stops receiving the account's notifications.
  useEffect(() => {
    if (!cloud) return;
    setBeforeSignOut(async () => {
      await Promise.allSettled([
        forgetDeviceCredentials(cloud.client, cloud.userId),
        clearAndroidReminders(),
        unsubscribeWebPush(),
      ]);
    });
    return () => setBeforeSignOut(null);
  }, [cloud]);

  const enable = async () => {
    setBusy(true);
    setError("");
    try {
      if (platform === "android") {
        const status = await requestAndroidPermission();
        setPermission(status);
        if (status !== "granted") throw new Error("Notifications are off for Spidey OS. You can allow them in Android settings.");
        setExactAlarms(await exactAlarmsAllowed());
      } else if (platform === "web") {
        if (unavailable) throw new Error(unavailable);
        const sub = await subscribeWebPush();
        setPermission(webPermission());
        if (cloud) await saveDevice(cloud.client, cloud.userId, { platform: "web", web_push: sub, reminders_enabled: true, timezone });
        setPushRegistered(true);
      } else {
        throw new Error(unavailable);
      }
      writeDeviceFlag(true);
      setDeviceEnabled(true);
    } catch (e) {
      setPermission(platform === "web" ? webPermission() : permission);
      setError(e instanceof Error ? e.message : "Couldn't turn on notifications");
    } finally {
      setBusy(false);
    }
  };

  const disable = async () => {
    setBusy(true);
    setError("");
    try {
      writeDeviceFlag(false);
      setDeviceEnabled(false);
      if (platform === "android") await clearAndroidReminders();
      if (platform === "web") {
        await unsubscribeWebPush();
        setPushRegistered(false);
      }
      if (cloud && platform !== "unsupported")
        await saveDevice(cloud.client, cloud.userId, {
          platform: platform === "android" ? "android" : "web",
          reminders_enabled: false,
          ...(platform === "web" ? { web_push: null } : {}),
          timezone,
        });
    } catch (e) {
      setError(e instanceof Error ? e.message : "Couldn't turn off notifications");
    } finally {
      setBusy(false);
    }
  };

  return (
    <Ctx.Provider
      value={{
        platform,
        permission,
        deviceEnabled,
        unavailable,
        scheduled,
        exactAlarms,
        pushRegistered,
        busy,
        error,
        enable,
        disable,
        openExactAlarmSettings: async () => {
          await openExactAlarmSettings();
          setExactAlarms(await exactAlarmsAllowed());
        },
      }}
    >
      {children}
    </Ctx.Provider>
  );
}
