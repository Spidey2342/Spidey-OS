import { test } from "node:test";
import assert from "node:assert/strict";
import type { Event, Preferences, Task } from "../types/index.ts";
import {
  applyQuietHours,
  dueInWindow,
  notificationIdFor,
  planReminders,
  reconcileReminders,
  type PendingReminder,
  type PlannedReminder,
} from "./planner.ts";
import { reminderChannel, serverMessageTargets, serverReminderTargets, type DeviceRecord } from "./routing.ts";

const ACCRA = "Africa/Accra"; // UTC+0, no DST
const NOW = Date.parse("2026-11-28T08:00:00Z");
const MIN = 60_000;

const prefs = (over: Partial<Preferences> = {}): PlanInputPrefs => ({
  timezone: ACCRA,
  defaultEventReminder: 15,
  defaultTaskReminder: 60,
  ...over,
});
type PlanInputPrefs = Pick<Preferences, "timezone" | "defaultEventReminder" | "defaultTaskReminder" | "notifications">;

const event = (over: Partial<Event> = {}): Event => ({
  id: "e1",
  title: "Lecture",
  description: "",
  categoryId: "study",
  startAt: "2026-11-28T10:00:00",
  endAt: "2026-11-28T11:00:00",
  eventType: "hard",
  status: "confirmed",
  recurrence: { frequency: "none" },
  reminder: 15,
  createdAt: "2026-11-01T00:00:00Z",
  ...over,
});

const task = (over: Partial<Task> = {}): Task => ({
  id: "t1",
  title: "Essay",
  description: "",
  categoryId: "study",
  priority: "high",
  status: "scheduled",
  estimatedMinutes: 60,
  dueAt: "2026-11-28T18:00:00",
  scheduledStartAt: "2026-11-28T14:00:00",
  scheduledEndAt: "2026-11-28T15:00:00",
  createdAt: "2026-11-01T00:00:00Z",
  ...over,
});

/** What a device would hold after applying a plan. */
const pendingFrom = (planned: PlannedReminder[]): PendingReminder[] =>
  planned.map((p) => ({ id: notificationIdFor(p.key), key: p.key }));

test("event reminders fire at start minus the event's lead time", () => {
  const [r] = planReminders({ events: [event()], tasks: [], preferences: prefs(), now: NOW });
  assert.equal(r.kind, "event");
  assert.equal(r.fireAt, Date.parse("2026-11-28T09:45:00Z"));
  assert.deepEqual(r.route, { kind: "event", id: "e1" });
  assert.match(r.body, /in 15 minutes · 10:00–11:00/);
});

test("drafts, past events and events without a reminder are not scheduled", () => {
  const planned = planReminders({
    events: [
      event({ id: "draft", status: "draft" }),
      event({ id: "past", startAt: "2026-11-28T07:00:00", endAt: "2026-11-28T07:30:00" }),
      event({ id: "none", reminder: 0 }),
      event({ id: "lead-passed", startAt: "2026-11-28T08:10:00", endAt: "2026-11-28T09:00:00" }),
    ],
    tasks: [],
    preferences: prefs(),
    now: NOW,
  });
  assert.deepEqual(planned, []);
});

test("changing an event replaces its reminder instead of adding a second one", () => {
  const before = planReminders({ events: [event()], tasks: [], preferences: prefs(), now: NOW });
  const after = planReminders({
    events: [event({ startAt: "2026-11-28T12:00:00", endAt: "2026-11-28T13:00:00" })],
    tasks: [],
    preferences: prefs(),
    now: NOW,
  });
  const { cancel, schedule } = reconcileReminders(pendingFrom(before), after);
  assert.deepEqual(cancel, [notificationIdFor(before[0].key)]);
  assert.equal(schedule.length, 1);
  assert.equal(schedule[0].fireAt, Date.parse("2026-11-28T11:45:00Z"));
  // Renaming also changes the key, so the notification text stays current.
  const renamed = planReminders({ events: [event({ title: "Lab" })], tasks: [], preferences: prefs(), now: NOW });
  assert.notEqual(renamed[0].key, before[0].key);
});

test("an unchanged plan changes nothing on the device", () => {
  const planned = planReminders({ events: [event()], tasks: [task()], preferences: prefs(), now: NOW });
  assert.deepEqual(reconcileReminders(pendingFrom(planned), planned), { cancel: [], schedule: [] });
});

test("deleting an event cancels its reminder", () => {
  const before = planReminders({ events: [event()], tasks: [], preferences: prefs(), now: NOW });
  const { cancel, schedule } = reconcileReminders(pendingFrom(before), []);
  assert.equal(cancel.length, 1);
  assert.equal(schedule.length, 0);
});

test("scheduled tasks get a start reminder and a deadline reminder", () => {
  const planned = planReminders({ events: [], tasks: [task()], preferences: prefs(), now: NOW });
  assert.deepEqual(
    planned.map((p) => [p.kind, new Date(p.fireAt).toISOString()]),
    [
      ["task-start", "2026-11-28T13:45:00.000Z"],
      ["task-due", "2026-11-28T17:00:00.000Z"],
    ],
  );
});

test("completing a task cancels all of its pending reminders", () => {
  const before = planReminders({ events: [], tasks: [task()], preferences: prefs(), now: NOW });
  const after = planReminders({
    events: [],
    tasks: [task({ status: "completed", completedAt: "2026-11-28T08:05:00Z" })],
    preferences: prefs(),
    now: NOW,
  });
  assert.equal(after.length, 0);
  const { cancel } = reconcileReminders(pendingFrom(before), after);
  assert.equal(cancel.length, 2);
});

test("cancelled tasks never remind; postponed tasks keep only the deadline", () => {
  const cancelled = planReminders({ events: [], tasks: [task({ status: "cancelled" })], preferences: prefs(), now: NOW });
  assert.equal(cancelled.length, 0);
  const postponed = planReminders({
    events: [],
    tasks: [task({ status: "postponed", scheduledStartAt: undefined, scheduledEndAt: undefined })],
    preferences: prefs(),
    now: NOW,
  });
  assert.deepEqual(postponed.map((p) => p.kind), ["task-due"]);
});

test("reminder preferences switch whole groups off", () => {
  const input = { events: [event()], tasks: [task()], now: NOW };
  const quiet = { enabled: false, start: "22:00", end: "07:00" };
  const noEvents = planReminders({
    ...input,
    preferences: prefs({ notifications: { eventReminders: false, taskReminders: true, quietHours: quiet } }),
  });
  assert.ok(noEvents.every((p) => p.kind !== "event"));
  const noTasks = planReminders({
    ...input,
    preferences: prefs({ notifications: { eventReminders: true, taskReminders: false, quietHours: quiet } }),
  });
  assert.deepEqual(noTasks.map((p) => p.kind), ["event"]);
});

test("timezones: wall-clock times are read in the user's zone, across DST", () => {
  const ny = "America/New_York";
  // 10:00 in New York on 28 Nov is 15:00 UTC (EST, UTC-5).
  const [winter] = planReminders({ events: [event()], tasks: [], preferences: prefs({ timezone: ny }), now: NOW });
  assert.equal(winter.fireAt, Date.parse("2026-11-28T14:45:00Z"));
  // In July the same wall time is 14:00 UTC (EDT, UTC-4).
  const july = Date.parse("2026-07-01T00:00:00Z");
  const [summer] = planReminders({
    events: [event({ startAt: "2026-07-02T10:00:00", endAt: "2026-07-02T11:00:00" })],
    tasks: [],
    preferences: prefs({ timezone: ny }),
    now: july,
  });
  assert.equal(summer.fireAt, Date.parse("2026-07-02T13:45:00Z"));
  // Changing timezone changes the key, so devices reschedule.
  const [accra] = planReminders({ events: [event()], tasks: [], preferences: prefs(), now: NOW });
  assert.notEqual(accra.key, winter.key);
});

test("quiet hours move early reminders to the evening before", () => {
  const quietHours = { enabled: true, start: "22:00", end: "07:00" };
  const evening = Date.parse("2026-11-28T20:00:00Z");
  const [r] = planReminders({
    events: [event({ startAt: "2026-11-29T06:30:00", endAt: "2026-11-29T07:30:00" })],
    tasks: [],
    preferences: prefs({ notifications: { eventReminders: true, taskReminders: true, quietHours } }),
    now: evening,
  });
  assert.equal(r.fireAt, Date.parse("2026-11-28T21:59:00Z"));
  assert.equal(r.movedForQuietHours, true);
  // Outside quiet hours nothing moves.
  assert.deepEqual(applyQuietHours(Date.parse("2026-11-28T12:00:00Z"), evening, quietHours, ACCRA), {
    fireAt: Date.parse("2026-11-28T12:00:00Z"),
    moved: false,
  });
  // If the evening before has already passed, the reminder is dropped, not sent at night.
  const lateNight = Date.parse("2026-11-28T23:00:00Z");
  assert.equal(applyQuietHours(Date.parse("2026-11-29T06:15:00Z"), lateNight, quietHours, ACCRA), null);
});

test("notification ids are stable positive 31-bit integers", () => {
  const id = notificationIdFor("event:e1:abc");
  assert.equal(id, notificationIdFor("event:e1:abc"));
  assert.ok(Number.isInteger(id) && id > 0 && id <= 0x7fffffff);
});

test("server dispatch picks only reminders inside its window", () => {
  const planned = planReminders({ events: [event()], tasks: [task()], preferences: prefs(), now: NOW });
  const window = dueInWindow(planned, Date.parse("2026-11-28T09:40:00Z"), Date.parse("2026-11-28T09:45:00Z"));
  assert.deepEqual(window.map((p) => p.kind), ["event"]);
});

test("Android and browser reminders never overlap", () => {
  const sub = { endpoint: "https://push.example/abc", keys: { p256dh: "k", auth: "a" } };
  const devices: DeviceRecord[] = [
    { id: "phone", platform: "android", reminders_enabled: true, web_push: null, fcm_token: "fcm-token" },
    { id: "laptop", platform: "web", reminders_enabled: true, web_push: sub, fcm_token: null },
    { id: "old-browser", platform: "web", reminders_enabled: true, web_push: null, fcm_token: null },
    { id: "muted", platform: "web", reminders_enabled: false, web_push: sub, fcm_token: null },
  ];
  assert.equal(reminderChannel(devices[0]), "local");
  assert.deepEqual(serverReminderTargets(devices).map((d) => d.id), ["laptop"]);
  // Server-generated messages use FCM for Android and Web Push for browsers.
  assert.deepEqual(
    serverMessageTargets(devices).map((t) => `${t.device.id}:${t.channel}`),
    ["phone:fcm", "laptop:web-push", "muted:web-push"],
  );
});
