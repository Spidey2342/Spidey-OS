import { BellRing } from "lucide-react";
import { Button, Input } from "../components/ui";
import { useAppStore } from "../store/AppStore";
import { DEFAULT_NOTIFICATION_SETTINGS } from "./planner";
import { useNotifications } from "./NotificationsProvider";

/**
 * Device notifications and account-wide reminder settings, shown in Profile →
 * Reminders. Permission is requested only from the button below, after the
 * benefit has been explained.
 */
export function NotificationSettingsPanel() {
  const { preferences, updatePreferences } = useAppStore();
  const n = useNotifications();
  const settings = { ...DEFAULT_NOTIFICATION_SETTINGS, ...preferences.notifications };
  const quiet = { ...DEFAULT_NOTIFICATION_SETTINGS.quietHours, ...settings.quietHours };
  const save = (patch: Partial<typeof settings>) =>
    updatePreferences({ notifications: { ...settings, quietHours: quiet, ...patch } });

  // In a browser, permission alone isn't enough: there must be a working push subscription.
  const active =
    !!n &&
    n.permission === "granted" &&
    n.deviceEnabled &&
    !n.unavailable &&
    (n.platform !== "web" || n.pushRegistered);
  const where = n?.platform === "android" ? "this phone" : "this browser";

  const status = !n
    ? ""
    : n.unavailable
      ? n.unavailable
      : n.permission === "denied"
        ? n.platform === "android"
          ? "Notifications are blocked. Allow them for Spidey OS in Android settings, then return here."
          : "Notifications are blocked for this site. Allow them in your browser's site settings, then return here."
        : active
          ? n.platform === "android"
            ? `On. ${n.scheduled ?? 0} upcoming reminder${n.scheduled === 1 ? "" : "s"} scheduled on this phone.`
            : "On. Reminders are sent to this browser from your account."
          : `Get reminders on ${where} even when Spidey OS isn't open: before events start, before scheduled work, and before deadlines.`;

  return (
    <>
      <div className="notify-panel">
        <div className="notify-panel-head">
          <BellRing size={18} />
          <strong>Notifications on {where}</strong>
        </div>
        <p className="muted">{status}</p>
        {n && !n.unavailable && n.permission !== "denied" && (
          <Button
            variant={active ? "secondary" : "primary"}
            loading={n.busy}
            onClick={() => void (active ? n.disable() : n.enable())}
          >
            {active ? `Turn off on ${where}` : "Turn on notifications"}
          </Button>
        )}
        {active && n?.platform === "android" && n.exactAlarms === false && (
          <div className="notify-warning">
            <p>Android may deliver reminders a few minutes late unless exact alarms are allowed.</p>
            <Button variant="tertiary" onClick={() => void n.openExactAlarmSettings()}>
              Allow exact alarms
            </Button>
          </div>
        )}
        {n?.error && <small className="field-error">{n.error}</small>}
      </div>

      <label className="switch-row">
        <span>
          <strong>Event reminders</strong>
          <small>Before each event, using the event's own reminder time</small>
        </span>
        <input
          type="checkbox"
          checked={settings.eventReminders}
          onChange={(e) => save({ eventReminders: e.target.checked })}
        />
      </label>
      <label className="switch-row">
        <span>
          <strong>Task reminders</strong>
          <small>Before scheduled work and before deadlines</small>
        </span>
        <input
          type="checkbox"
          checked={settings.taskReminders}
          onChange={(e) => save({ taskReminders: e.target.checked })}
        />
      </label>
      <label className="switch-row">
        <span>
          <strong>Quiet hours</strong>
          <small>Reminders that would arrive now come the evening before instead</small>
        </span>
        <input
          type="checkbox"
          checked={quiet.enabled}
          onChange={(e) => save({ quietHours: { ...quiet, enabled: e.target.checked } })}
        />
      </label>
      {quiet.enabled && (
        <div className="form-grid">
          <Input
            label="Quiet from"
            type="time"
            value={quiet.start}
            onChange={(e) => e.target.value && save({ quietHours: { ...quiet, start: e.target.value } })}
          />
          <Input
            label="Until"
            type="time"
            value={quiet.end}
            error={quiet.start === quiet.end ? "Choose different times" : undefined}
            onChange={(e) => e.target.value && save({ quietHours: { ...quiet, end: e.target.value } })}
          />
        </div>
      )}
      <p className="muted">
        These settings apply to every device you use. Notifications are turned on separately on each
        phone and browser. Delivery while the app is closed depends on your device and hasn't been
        tested on a real phone yet.
      </p>
    </>
  );
}
