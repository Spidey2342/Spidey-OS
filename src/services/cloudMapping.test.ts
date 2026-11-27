import { test } from "node:test";
import assert from "node:assert/strict";
import { sampleData } from "../data/sampleData.ts";
import {
  diffAppData,
  eventToRow,
  hasChanges,
  isUuid,
  profileToRow,
  rowToEvent,
  rowToProfile,
  rowToTask,
  taskToRow,
  withUuids,
} from "./cloudMapping.ts";

const USER = "00000000-0000-4000-8000-000000000001";

test("tasks round-trip through rows, including optional fields", () => {
  for (const task of sampleData.tasks) {
    assert.deepEqual(rowToTask(taskToRow(USER, task)), task);
  }
});

test("events round-trip, and Postgres timestamp formats are normalised", () => {
  for (const event of sampleData.events) {
    assert.deepEqual(rowToEvent(eventToRow(USER, event)), event);
  }
  const row = { ...eventToRow(USER, sampleData.events[0]), start_at: "2025-10-14 07:30:00", end_at: "2025-10-14T08:00" };
  const back = rowToEvent(row);
  assert.equal(back.startAt, "2025-10-14T07:30:00");
  assert.equal(back.endAt, "2025-10-14T08:00:00");
});

test("profile planning hours come back as HH:mm", () => {
  const row = { ...profileToRow(USER, sampleData.preferences), planning_start: "07:00:00", planning_end: "21:30:00" };
  const prefs = rowToProfile(row);
  assert.equal(prefs.planningStart, "07:00");
  assert.equal(prefs.planningEnd, "21:30");
  assert.equal(prefs.inAppReminders, true);
});

test("withUuids replaces demo ids and keeps goal and series links", () => {
  const data = withUuids(structuredClone(sampleData));
  const goalIds = new Set(data.goals.map((g) => g.id));
  assert.ok([...data.goals, ...data.tasks, ...data.events].every((x) => isUuid(x.id)));
  assert.ok(data.tasks.filter((t) => t.goalId).every((t) => goalIds.has(t.goalId!)));
  const original = sampleData.tasks.filter((t) => t.goalId === "g1").length;
  const g1 = data.tasks[sampleData.tasks.findIndex((t) => t.goalId === "g1")].goalId;
  assert.equal(data.tasks.filter((t) => t.goalId === g1).length, original);
  const series = data.events.map((e) => e.recurrence.seriesId).filter(Boolean) as string[];
  assert.ok(series.every(isUuid));
  // Ids that are already UUIDs are left alone.
  assert.deepEqual(withUuids(data), data);
});

test("diffAppData finds added, changed and removed rows only", () => {
  const before = withUuids(structuredClone(sampleData));
  assert.equal(hasChanges(diffAppData(before, before)), false);
  const [first, second, ...rest] = before.tasks;
  const after = {
    ...before,
    tasks: [{ ...first, title: "Changed" }, ...rest],
    preferences: { ...before.preferences, name: "Ama" },
    seenNotifications: [...(before.seenNotifications ?? []), "overdue:x"],
  };
  const changes = diffAppData(before, after);
  assert.deepEqual(changes.tasks.upsert.map((t) => t.id), [first.id]);
  assert.deepEqual(changes.tasks.remove, [second.id]);
  assert.equal(changes.events.upsert.length + changes.events.remove.length, 0);
  assert.equal(changes.profile?.name, "Ama");
  assert.deepEqual(changes.seen, ["overdue:x"]);
});
