import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { Event, Goal, Task } from "../types/index.ts";
import {
  addDays,
  addMonths,
  formatRange,
  isoWeek,
  monthCells,
  nextQuarterHour,
  addMinutesWall,
  todayIn,
  weekDates,
} from "./dates.ts";
import { minutesByCategory, scheduledMinutesByDate, workloadLevel } from "./insights.ts";
import { buildNotifications } from "./notifications.ts";
import { availableMinutes, parseWallTime, recommendSlots, slotsForTask } from "./scheduling.ts";
import {
  filterTasks,
  goalProgress,
  matchesQuery,
  normalizeTask,
  taskBucket,
  toggleCompletion,
} from "./tasks.ts";

const cats = [
  { id: "study" as const, name: "Study", colour: "#000" },
  { id: "work" as const, name: "Work", colour: "#111" },
  { id: "rest" as const, name: "Rest", colour: "#222" },
];
const at = (date: string, time: string) => `${date}T${time}:00`;
const ms = (wall: string) => parseWallTime(wall)!;

const task = (p: Partial<Task> & Pick<Task, "id">): Task => ({
  title: "Task",
  description: "",
  categoryId: "study",
  priority: "medium",
  status: "not-started",
  estimatedMinutes: 60,
  createdAt: "2025-10-01T08:00:00",
  ...p,
});
const event = (p: Partial<Event> & Pick<Event, "id" | "startAt" | "endAt">): Event => ({
  title: "Event",
  description: "",
  categoryId: "work",
  eventType: "hard",
  status: "confirmed",
  recurrence: { frequency: "none" },
  reminder: 15,
  createdAt: "2025-10-01T08:00:00",
  ...p,
});

describe("calendar dates", () => {
  it("navigates weeks across month and year boundaries", () => {
    assert.deepEqual(weekDates("2025-12-31", 1), [
      "2025-12-29",
      "2025-12-30",
      "2025-12-31",
      "2026-01-01",
      "2026-01-02",
      "2026-01-03",
      "2026-01-04",
    ]);
    assert.equal(addDays("2025-12-29", 7), "2026-01-05");
    assert.equal(addDays("2025-10-27", 7), "2025-11-03");
    assert.equal(weekDates("2025-10-15", 0)[0], "2025-10-12");
    assert.equal(formatRange("2025-12-29", "2026-01-04"), "29 Dec 2025 – 4 Jan 2026");
    assert.match(formatRange("2025-09-29", "2025-10-05"), /^29 Sept? – 5 Oct 2025$/);
    assert.equal(formatRange("2025-10-13", "2025-10-19"), "13–19 Oct 2025");
  });

  it("moves between months and builds real month grids", () => {
    assert.equal(addMonths("2025-01-31", 1), "2025-02-28");
    assert.equal(addMonths("2025-12-10", 1), "2026-01-10");
    assert.equal(addMonths("2026-01-10", -1), "2025-12-10");
    const october = monthCells("2025-10-14", 1);
    assert.equal(october.length % 7, 0);
    assert.equal(october.indexOf("2025-10-01"), 2); // Wednesday with Monday-first weeks
    assert.equal(october.filter(Boolean).length, 31);
    const feb = monthCells("2026-02-01", 0);
    assert.equal(feb.filter(Boolean).length, 28);
    assert.equal(feb[0], "2026-02-01"); // 1 Feb 2026 is a Sunday
  });

  it("computes ISO weeks, including year edges", () => {
    assert.equal(isoWeek("2025-10-14"), 42);
    assert.equal(isoWeek("2025-12-29"), 1);
    assert.equal(isoWeek("2021-01-03"), 53);
  });

  it("resolves today in the user's timezone, not the device's", () => {
    const instant = Date.UTC(2025, 9, 14, 23, 30);
    assert.equal(todayIn("Africa/Accra", instant), "2025-10-14");
    assert.equal(todayIn("Africa/Lagos", instant), "2025-10-15");
  });

  it("prefills sensible event times", () => {
    assert.equal(nextQuarterHour("2025-10-14T09:07:00"), "09:15");
    assert.equal(nextQuarterHour("2025-10-14T09:15:00"), "09:15");
    assert.equal(nextQuarterHour("2025-10-14T23:50:00"), null);
    assert.equal(addMinutesWall("2025-10-14T13:00:00", 60), "2025-10-14T14:00:00");
    assert.equal(addMinutesWall("2025-10-14T23:30:00", 60), "2025-10-15T00:30:00");
  });
});

describe("task lifecycle", () => {
  const now = ms(at("2025-10-14", "12:00"));
  const today = "2025-10-14";

  it("sorts tasks into today, upcoming, overdue and completed", () => {
    assert.equal(taskBucket(task({ id: "a", dueAt: at(today, "18:00") }), now, today), "today");
    assert.equal(taskBucket(task({ id: "b", dueAt: at(today, "10:00") }), now, today), "overdue");
    assert.equal(taskBucket(task({ id: "c", dueAt: at("2025-10-16", "10:00") }), now, today), "upcoming");
    assert.equal(
      taskBucket(
        task({ id: "d", dueAt: at("2025-10-16", "10:00"), scheduledStartAt: at(today, "14:00"), scheduledEndAt: at(today, "15:00"), status: "scheduled" }),
        now,
        today,
      ),
      "today",
    );
    assert.equal(taskBucket(task({ id: "e" }), now, today), "upcoming");
    assert.equal(taskBucket(task({ id: "f", status: "completed", dueAt: at(today, "10:00") }), now, today), "completed");
    assert.equal(taskBucket(task({ id: "g", status: "cancelled", dueAt: at(today, "10:00") }), now, today), "cancelled");
  });

  it("keeps status and schedule consistent", () => {
    const scheduled = normalizeTask(task({ id: "a", scheduledStartAt: at(today, "13:00"), scheduledEndAt: at(today, "14:00") }));
    assert.equal(scheduled.status, "scheduled");
    const unscheduled = normalizeTask({ ...scheduled, scheduledStartAt: undefined, scheduledEndAt: undefined });
    assert.equal(unscheduled.status, "not-started");
    const postponed = normalizeTask({ ...scheduled, status: "postponed" });
    assert.equal(postponed.scheduledStartAt, undefined);
    assert.equal(postponed.status, "postponed");
    const cancelled = normalizeTask({ ...scheduled, status: "cancelled", dueAt: at(today, "18:00") });
    assert.equal(cancelled.scheduledStartAt, undefined);
    assert.equal(cancelled.dueAt, at(today, "18:00"), "the deadline is a separate concept");
    const invalid = normalizeTask(task({ id: "b", status: "scheduled", scheduledStartAt: at(today, "14:00"), scheduledEndAt: at(today, "13:00") }));
    assert.equal(invalid.scheduledStartAt, undefined);
    assert.equal(invalid.status, "not-started");
  });

  it("completes and reopens tasks, but never toggles cancelled ones", () => {
    const base = task({ id: "a", status: "scheduled", scheduledStartAt: at(today, "13:00"), scheduledEndAt: at(today, "14:00") });
    const done = toggleCompletion(base, "2025-10-14T12:00:00Z");
    assert.equal(done.status, "completed");
    assert.equal(done.completedAt, "2025-10-14T12:00:00Z");
    const reopened = toggleCompletion(done);
    assert.equal(reopened.status, "scheduled");
    assert.equal(reopened.completedAt, undefined);
    const cancelled = task({ id: "c", status: "cancelled" });
    assert.equal(toggleCompletion(cancelled), cancelled);
  });

  it("searches titles, descriptions, categories and goals, and filters", () => {
    const goals: Goal[] = [
      { id: "g", title: "Teaching readiness", description: "", categoryId: "study", startDate: today, targetDate: today, status: "active", createdAt: today },
    ];
    const list = [
      task({ id: "1", title: "Write report", description: "Quarterly numbers", categoryId: "work", priority: "high" }),
      task({ id: "2", title: "Nap", categoryId: "rest", priority: "low", goalId: "g" }),
      task({ id: "3", title: "Read", status: "postponed" }),
    ];
    assert.ok(matchesQuery(list[0], "quarterly", cats));
    assert.ok(matchesQuery(list[0], "WORK", cats));
    assert.ok(matchesQuery(list[1], "teaching", cats, goals));
    assert.ok(!matchesQuery(list[1], "report", cats));
    assert.deepEqual(filterTasks(list, { category: "rest" }, cats).map((t) => t.id), ["2"]);
    assert.deepEqual(filterTasks(list, { priority: "high" }, cats).map((t) => t.id), ["1"]);
    assert.deepEqual(filterTasks(list, { status: "postponed" }, cats).map((t) => t.id), ["3"]);
  });

  it("updates goal progress from linked tasks and ignores cancelled ones", () => {
    const goal: Goal = { id: "g", title: "G", description: "", categoryId: "study", startDate: today, targetDate: today, status: "active", createdAt: today };
    const linked = [
      task({ id: "1", goalId: "g", status: "completed" }),
      task({ id: "2", goalId: "g" }),
      task({ id: "3", goalId: "g", status: "cancelled" }),
      task({ id: "4", goalId: "other", status: "completed" }),
    ];
    assert.deepEqual(
      { ...goalProgress(goal, linked), linked: undefined },
      { linked: undefined, complete: 1, percent: 50 },
    );
    const afterCompleting = linked.map((t) => (t.id === "2" ? toggleCompletion(t) : t));
    assert.equal(goalProgress(goal, afterCompleting).percent, 100);
  });

  it("does not offer slots for closed tasks and never recommends past times", () => {
    const prefs = { planningStart: "07:00", planningEnd: "21:00", timezone: "Africa/Accra", preferredPeriod: "afternoon" as const };
    for (const status of ["completed", "cancelled"] as const)
      assert.deepEqual(recommendSlots(task({ id: status, status }), today, [], [], prefs), []);
    const open = task({ id: "o", dueAt: at(today, "18:00") });
    const slots = recommendSlots(open, today, [], [], prefs, { earliest: at(today, "12:10"), count: 3 });
    assert.ok(slots.length > 0);
    assert.ok(slots.every((s) => s.startAt >= at(today, "12:10") && s.endAt <= at(today, "18:00")));
    // Manual mode and suggestions share the same engine.
    const manual = slotsForTask(open, today, [], [], prefs, "afternoon", { earliest: at(today, "12:10") });
    assert.equal(manual[0].startAt, slots[0].startAt);
  });
});

describe("dashboard data", () => {
  const today = "2025-10-14";
  const events = [
    event({ id: "a", title: "Lab", startAt: at(today, "10:00"), endAt: at(today, "11:30"), reminder: 30 }),
    event({ id: "b", title: "Call", startAt: at(today, "11:00"), endAt: at(today, "12:00") }),
    event({ id: "draft", status: "draft", startAt: at(today, "13:00"), endAt: at(today, "14:00") }),
    event({ id: "night", categoryId: "rest", startAt: at(today, "23:00"), endAt: at("2025-10-15", "01:00") }),
  ];
  const tasks = [
    task({ id: "t", title: "Report", dueAt: at(today, "17:00"), scheduledStartAt: at(today, "15:00"), scheduledEndAt: at(today, "16:00"), status: "scheduled" }),
    task({ id: "late", title: "Old", dueAt: at("2025-10-12", "18:00") }),
    task({ id: "done", status: "completed", scheduledStartAt: at(today, "08:00"), scheduledEndAt: at(today, "09:00") }),
  ];

  it("calculates workload by day from real durations, splitting overnight items", () => {
    const [mon, tue] = scheduledMinutesByDate([today, "2025-10-15"], events, tasks);
    assert.equal(mon, 90 + 60 + 60 + 60); // lab + call + task + 1h before midnight; drafts/completed excluded
    assert.equal(tue, 60);
    const byCategory = minutesByCategory([today], events, tasks, cats);
    assert.deepEqual(
      byCategory.map((c) => [c.id, c.minutes]),
      [["work", 150], ["study", 60], ["rest", 60]],
    );
    assert.equal(workloadLevel(0, 840).level, "Clear");
    assert.equal(workloadLevel(500, 840).level, "Moderate");
  });

  it("measures free time from now", () => {
    const free = availableMinutes(today, events, tasks, "07:00", "21:00", { earliest: at(today, "12:00") });
    assert.equal(free, 9 * 60 - 60); // 12:00–21:00 minus the 15:00 task
  });

  it("builds notifications from real reminders, conflicts and deadlines", () => {
    const now = ms(at(today, "09:40"));
    const prefs = { timezone: "Africa/Accra", defaultTaskReminder: 60, inAppReminders: true };
    const list = buildNotifications(now, events, tasks, prefs);
    const ids = list.map((n) => n.id);
    assert.ok(ids.includes("soon:a"), "lab starts within its 30-minute reminder");
    assert.ok(ids.includes("conflict:a:b"));
    assert.match(list.find((n) => n.id === "conflict:a:b")!.body, /by 30 minutes/);
    assert.ok(ids.includes("overdue:late"));
    assert.ok(ids.includes("due:t"));
    assert.ok(!ids.some((id) => id.includes("draft")));
    const quiet = buildNotifications(now, events, tasks, { ...prefs, inAppReminders: false }).map((n) => n.id);
    assert.ok(!quiet.includes("soon:a") && !quiet.includes("due:t"));
    assert.ok(quiet.includes("conflict:a:b") && quiet.includes("overdue:late"));
  });
});
