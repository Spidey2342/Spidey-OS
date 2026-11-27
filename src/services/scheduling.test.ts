import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { Event, Task } from "../types/index.ts";
import {
  availableMinutes,
  availableSlots,
  findConflicts,
  formatWallTime,
  isValidRange,
  overlaps,
  parseWallTime,
  rangeMinutes,
  shiftWallDate,
  slotsForTask,
  suggestSlotForTask,
  type Slot,
} from "./scheduling.ts";

const DATE = "2025-10-14";
const at = (time: string, date = DATE) => `${date}T${time}:00`;

function event(partial: Partial<Event> & Pick<Event, "id" | "startAt" | "endAt">): Event {
  return {
    title: "Commitment",
    description: "",
    categoryId: "work",
    eventType: "hard",
    status: "confirmed",
    recurrence: { frequency: "none" },
    reminder: 15,
    createdAt: at("08:00", "2025-10-01"),
    ...partial,
  };
}

function task(partial: Partial<Task> & Pick<Task, "id">): Task {
  return {
    title: "Task",
    description: "",
    categoryId: "study",
    priority: "medium",
    status: "scheduled",
    estimatedMinutes: 60,
    createdAt: at("08:00", "2025-10-01"),
    ...partial,
  };
}

function assertAvailable(slots: Slot[], minutes: number, events: Event[] = [], tasks: Task[] = []) {
  for (const slot of slots) {
    const start = parseWallTime(slot.startAt);
    const end = parseWallTime(slot.endAt);
    assert.ok(start !== null && end !== null);
    assert.equal(end - start, minutes * 60_000);
    const conflicts = findConflicts(slot.startAt, slot.endAt, events, tasks);
    assert.equal(conflicts.valid, true);
    assert.deepEqual(conflicts.events, []);
    assert.deepEqual(conflicts.tasks, []);
  }
}

describe("scheduling", () => {
  it("treats adjacent events as neighbours, not conflicts", () => {
    const first = event({ id: "a", startAt: at("09:00"), endAt: at("10:00") });
    const second = event({ id: "b", startAt: at("10:00"), endAt: at("11:00") });
    assert.equal(overlaps(first.startAt, first.endAt, second.startAt, second.endAt), false);
    assert.deepEqual(findConflicts(first.startAt, first.endAt, [second], []).events, []);
    assert.deepEqual(findConflicts(second.startAt, second.endAt, [first], []).events, []);

    const slots = availableSlots(DATE, 30, [first], [], "09:00", "11:00");
    assert.ok(slots.some((slot) => slot.startAt === at("10:00") && slot.endAt === at("10:30")));
    assertAvailable(slots, 30, [first]);
  });

  it("detects partial overlaps", () => {
    const first = event({ id: "a", startAt: at("09:00"), endAt: at("10:30") });
    const second = event({ id: "b", startAt: at("10:00"), endAt: at("11:30") });
    assert.equal(overlaps(first.startAt, first.endAt, second.startAt, second.endAt), true);
    assert.deepEqual(
      findConflicts(first.startAt, first.endAt, [second], []).events.map((item) => item.id),
      ["b"],
    );
    assert.equal(availableMinutes(DATE, [first, second], [], "07:00", "12:00"), 150);
    assert.deepEqual(availableSlots(DATE, 60, [first, second], [], "09:00", "12:00"), []);
    const slots = availableSlots(DATE, 30, [first, second], [], "09:00", "12:00");
    assert.deepEqual(slots, [{ startAt: at("11:30"), endAt: at("12:00") }]);
    assertAvailable(slots, 30, [first, second]);
  });

  it("detects full overlaps", () => {
    const first = event({ id: "a", startAt: at("09:00"), endAt: at("10:00") });
    const second = event({ id: "b", startAt: at("09:00"), endAt: at("10:00"), eventType: "flexible" });
    assert.equal(overlaps(first.startAt, first.endAt, second.startAt, second.endAt), true);
    assert.deepEqual(
      findConflicts(first.startAt, first.endAt, [second], []).events.map((item) => item.id),
      ["b"],
    );
    const slots = availableSlots(DATE, 30, [first], [], "09:00", "10:30");
    assert.deepEqual(slots, [{ startAt: at("10:00"), endAt: at("10:30") }]);
  });

  it("detects events that contain other events", () => {
    const outer = event({ id: "outer", startAt: at("09:00"), endAt: at("12:00") });
    const inner = event({ id: "inner", startAt: at("10:00"), endAt: at("11:00") });
    assert.deepEqual(
      findConflicts(inner.startAt, inner.endAt, [outer], []).events.map((item) => item.id),
      ["outer"],
    );
    assert.deepEqual(
      findConflicts(outer.startAt, outer.endAt, [inner], []).events.map((item) => item.id),
      ["inner"],
    );
    assert.deepEqual(availableSlots(DATE, 30, [outer], [], "09:00", "12:00"), []);
  });

  it("does not let cancelled tasks occupy time", () => {
    const cancelled = task({
      id: "cancelled",
      status: "cancelled",
      scheduledStartAt: at("09:00"),
      scheduledEndAt: at("12:00"),
    });
    assert.deepEqual(findConflicts(at("09:30"), at("10:30"), [], [cancelled]).tasks, []);
    assert.equal(availableMinutes(DATE, [], [cancelled], "09:00", "12:00"), 180);
    const slots = availableSlots(DATE, 60, [], [cancelled], "09:00", "12:00");
    assert.deepEqual(slots[0], { startAt: at("09:00"), endAt: at("10:00") });
    assertAvailable(slots, 60, [], [cancelled]);
  });

  it("does not let completed tasks occupy time", () => {
    const completed = task({
      id: "done",
      status: "completed",
      completedAt: at("08:15"),
      scheduledStartAt: at("09:00"),
      scheduledEndAt: at("12:00"),
    });
    assert.deepEqual(findConflicts(at("09:30"), at("10:30"), [], [completed]).tasks, []);
    assert.equal(availableMinutes(DATE, [], [completed], "09:00", "12:00"), 180);
    const slots = availableSlots(DATE, 60, [], [completed], "09:00", "12:00");
    assert.deepEqual(slots[0], { startAt: at("09:00"), endAt: at("10:00") });
  });

  it("does not let draft events occupy time", () => {
    const draft = event({ id: "draft", status: "draft", startAt: at("09:00"), endAt: at("12:00") });
    assert.deepEqual(findConflicts(at("10:00"), at("11:00"), [draft], []).events, []);
    assert.equal(availableMinutes(DATE, [draft], [], "09:00", "12:00"), 180);
    const slots = availableSlots(DATE, 60, [draft], [], "09:00", "12:00");
    assert.deepEqual(slots[0], { startAt: at("09:00"), endAt: at("10:00") });

    const confirmed = { ...draft, status: "confirmed" as const };
    assert.equal(findConflicts(at("10:00"), at("11:00"), [confirmed], []).events.length, 1);
    assert.deepEqual(availableSlots(DATE, 60, [confirmed], [], "09:00", "12:00"), []);
  });

  it("keeps a 10:00 deadline from accepting any slot that runs past it", () => {
    const deadline = at("10:00");
    const slots = availableSlots(DATE, 60, [], [], "07:00", "21:00", "any", { deadline });
    assert.deepEqual(
      slots.map((slot) => [slot.startAt.slice(11, 16), slot.endAt.slice(11, 16)]),
      [
        ["07:00", "08:00"],
        ["07:30", "08:30"],
        ["08:00", "09:00"],
        ["08:30", "09:30"],
        ["09:00", "10:00"],
      ],
    );
    assert.ok(slots.every((slot) => slot.endAt <= deadline));
    assert.equal(
      slots.some((slot) => slot.startAt === at("09:30") || slot.endAt > deadline),
      false,
    );
    assert.deepEqual(
      availableSlots(DATE, 60, [], [], "07:00", "21:00", "afternoon", { deadline }),
      [],
    );
    assert.deepEqual(
      availableSlots(DATE, 60, [], [], "07:00", "21:00", "any", { deadline: `${DATE}T10:00` }),
      slots,
    );
  });

  it("returns nothing when the task is longer than the open time", () => {
    const blocker = event({ id: "block", startAt: at("07:00"), endAt: at("11:00") });
    assert.deepEqual(availableSlots(DATE, 90, [blocker], [], "07:00", "12:00"), []);
    assert.deepEqual(availableSlots(DATE, 60, [blocker], [], "07:00", "12:00"), [
      { startAt: at("11:00"), endAt: at("12:00") },
    ]);
    assert.deepEqual(availableSlots(DATE, 15 * 60, [], [], "07:00", "21:00"), []);
  });

  it("returns nothing when the day has no available slots", () => {
    const booked = event({ id: "booked", startAt: at("07:00"), endAt: at("21:00") });
    assert.deepEqual(availableSlots(DATE, 30, [booked], [], "07:00", "21:00"), []);
    assert.equal(availableMinutes(DATE, [booked], [], "07:00", "21:00"), 0);
    const scheduled = task({
      id: "holds-day",
      scheduledStartAt: at("07:00"),
      scheduledEndAt: at("21:00"),
    });
    assert.deepEqual(availableSlots(DATE, 30, [], [scheduled], "07:00", "21:00"), []);
  });

  it("keeps recommendations inside planning hours", () => {
    const morning = availableSlots(DATE, 30, [], [], "16:00", "17:00");
    assert.deepEqual(morning, [
      { startAt: at("16:00"), endAt: at("16:30") },
      { startAt: at("16:30"), endAt: at("17:00") },
    ]);
    const wider = availableSlots(DATE, 60, [], [], "09:00", "17:00");
    assert.ok(wider.length > 0);
    assert.ok(wider.every((slot) => slot.startAt >= at("09:00") && slot.endAt <= at("17:00")));
    assert.equal(
      wider.some((slot) => slot.startAt < at("09:00") || slot.endAt > at("17:00")),
      false,
    );
    assert.deepEqual(availableSlots(DATE, 60, [], [], "17:00", "09:00"), []);

    const accra = parseWallTime(at("07:00"));
    assert.equal(formatWallTime(accra!), at("07:00"));
    const newYork = availableSlots("2025-07-14", 60, [], [], "09:00", "11:00", "any", {
      timeZone: "America/New_York",
    });
    assert.equal(newYork[0]?.startAt, "2025-07-14T09:00:00");
    assert.equal(newYork[0]?.endAt, "2025-07-14T10:00:00");
  });

  it("handles events that cross midnight", () => {
    const overnight = event({
      id: "overnight",
      startAt: at("22:00"),
      endAt: at("08:30", "2025-10-15"),
    });
    const nextMorning = availableSlots("2025-10-15", 30, [overnight], [], "07:00", "12:00");
    assert.equal(nextMorning[0]?.startAt, at("08:30", "2025-10-15"));
    assert.equal(nextMorning[0]?.endAt, at("09:00", "2025-10-15"));
    assert.equal(
      nextMorning.some((slot) => slot.startAt < at("08:30", "2025-10-15")),
      false,
    );
    assert.equal(
      findConflicts(at("07:30", "2025-10-15"), at("08:00", "2025-10-15"), [overnight], []).events
        .length,
      1,
    );
    assert.equal(
      overlaps(overnight.startAt, overnight.endAt, at("08:30", "2025-10-15"), at("09:00", "2025-10-15")),
      false,
    );
    assert.equal(availableMinutes("2025-10-15", [overnight], [], "07:00", "12:00"), 210);

    const sameEvening = availableSlots(DATE, 30, [overnight], [], "20:00", "23:00");
    assert.ok(sameEvening.some((slot) => slot.startAt === at("21:30") && slot.endAt === at("22:00")));
    assert.equal(
      sameEvening.some((slot) => overlaps(slot.startAt, slot.endAt, overnight.startAt, overnight.endAt)),
      false,
    );
    assertAvailable(sameEvening, 30, [overnight]);
  });

  it("does not schedule a task over another scheduled task or move a hard commitment", () => {
    const hard = Object.freeze(
      event({ id: "hard", eventType: "hard", startAt: at("10:00"), endAt: at("11:00") }),
    );
    const before = { ...hard };
    const scheduled = task({
      id: "busy",
      scheduledStartAt: at("13:00"),
      scheduledEndAt: at("14:00"),
    });
    const slots = availableSlots(DATE, 60, [hard], [scheduled], "13:00", "15:00");
    assert.deepEqual(slots, [{ startAt: at("14:00"), endAt: at("15:00") }]);
    assert.equal(findConflicts(at("13:15"), at("14:15"), [], [scheduled]).tasks.length, 1);
    assert.deepEqual(hard, before);
    assert.equal(overlaps(slots[0].startAt, slots[0].endAt, hard.startAt, hard.endAt), false);

    const own = task({
      id: "own",
      scheduledStartAt: at("09:00"),
      scheduledEndAt: at("10:00"),
    });
    assert.deepEqual(
      availableSlots(DATE, 60, [], [own], "09:00", "10:00", "any", { excludeId: "own" }),
      [{ startAt: at("09:00"), endAt: at("10:00") }],
    );
    assert.equal(shiftWallDate(at("10:15"), 7), at("10:15", "2025-10-21"));
    assert.equal(shiftWallDate("2025-10-14T23:30:00", 1), "2025-10-15T23:30:00");
  });

  it("rejects invalid start and end times", () => {
    assert.equal(isValidRange(at("10:00"), at("10:00")), false);
    assert.equal(isValidRange(at("11:00"), at("10:00")), false);
    assert.equal(isValidRange("not-a-date", at("10:00")), false);
    assert.equal(isValidRange(at("23:00"), at("01:00", "2025-10-15")), true);
    assert.equal(findConflicts(at("12:00"), at("11:00"), [], []).valid, false);
    assert.deepEqual(availableSlots(DATE, 0, [], []), []);
    assert.deepEqual(
      availableSlots(DATE, 60, [], [], "07:00", "21:00", "any", { deadline: "tomorrow" }),
      [],
    );
  });
});

describe("task suggestions", () => {
  const prefs = {
    planningStart: "07:00",
    planningEnd: "21:00",
    timezone: "Africa/Accra",
    preferredPeriod: "afternoon" as const,
  };

  it("never suggests a slot ending after a 10:00 deadline, even on the preferred period", () => {
    const due = task({ id: "due", status: "not-started", estimatedMinutes: 60, dueAt: at("10:00") });
    const morningBusy = event({ id: "m", startAt: at("07:00"), endAt: at("09:30") });
    // 09:30-10:30 would overrun the deadline; afternoon is after it. Nothing fits.
    assert.equal(suggestSlotForTask(due, DATE, [morningBusy], [], prefs), undefined);
    assert.deepEqual(slotsForTask(due, DATE, [morningBusy], [], prefs, "any"), []);

    const roomy = { ...due, dueAt: at("10:00", "2025-10-15") };
    const slot = suggestSlotForTask(roomy, DATE, [morningBusy], [], prefs);
    // Afternoon on the 14th is preferred and still well before the 15th 10:00 deadline.
    assert.deepEqual(slot, { startAt: at("12:00"), endAt: at("13:00") });
  });

  it("falls back to any period on the deadline day and stays before the deadline time", () => {
    const due = task({ id: "due", status: "not-started", estimatedMinutes: 90, dueAt: at("10:00") });
    const slot = suggestSlotForTask(due, DATE, [], [], prefs);
    assert.deepEqual(slot, { startAt: at("07:00"), endAt: at("08:30") });
  });

  it("does not suggest anything for a task whose deadline has passed", () => {
    const late = task({ id: "late", status: "not-started", dueAt: at("18:00", "2025-10-13") });
    assert.equal(suggestSlotForTask(late, DATE, [], [], prefs), undefined);
  });

  it("does not schedule completed or cancelled tasks", () => {
    for (const status of ["completed", "cancelled"] as const) {
      const done = task({ id: status, status, dueAt: at("18:00") });
      assert.deepEqual(slotsForTask(done, DATE, [], [], prefs), []);
    }
  });

  it("ignores a task's own current slot when rescheduling it", () => {
    const own = task({
      id: "own",
      estimatedMinutes: 60,
      dueAt: at("13:00"),
      scheduledStartAt: at("12:00"),
      scheduledEndAt: at("13:00"),
    });
    const slots = slotsForTask(own, DATE, [], [own], prefs, "afternoon");
    assert.deepEqual(slots, [{ startAt: at("12:00"), endAt: at("13:00") }]);
  });

  it("treats a scheduled task that crosses midnight as busy the next morning", () => {
    const overnightTask = task({
      id: "night",
      scheduledStartAt: at("23:00"),
      scheduledEndAt: at("08:00", "2025-10-15"),
    });
    const slots = availableSlots("2025-10-15", 60, [], [overnightTask], "07:00", "10:00");
    assert.deepEqual(slots[0], { startAt: at("08:00", "2025-10-15"), endAt: at("09:00", "2025-10-15") });
    assertAvailable(slots, 60, [], [overnightTask]);
  });
});

describe("wall-clock helpers", () => {
  it("shifts recurring dates without timezone drift and clamps month ends", () => {
    assert.equal(shiftWallDate("2025-01-31T09:00:00", 0, 1), "2025-02-28T09:00:00");
    assert.equal(shiftWallDate("2024-01-31T09:00:00", 0, 1), "2024-02-29T09:00:00");
    assert.equal(shiftWallDate("2025-12-15T09:00:00", 0, 1), "2026-01-15T09:00:00");
    assert.equal(shiftWallDate("2025-12-31T22:00:00", 1), "2026-01-01T22:00:00");
  });

  it("supports a planning day that ends at midnight", () => {
    const slots = availableSlots(DATE, 60, [], [], "22:00", "24:00");
    assert.deepEqual(slots, [
      { startAt: at("22:00"), endAt: at("23:00") },
      { startAt: at("22:30"), endAt: at("23:30") },
      { startAt: at("23:00"), endAt: at("00:00", "2025-10-15") },
    ]);
  });

  it("rejects impossible calendar dates", () => {
    assert.equal(parseWallTime("2025-02-30T10:00:00"), null);
    assert.equal(parseWallTime("2025-10-14T24:30:00"), null);
    assert.equal(isValidRange("2025-02-30T10:00:00", "2025-03-01T10:00:00"), false);
  });

  it("interprets wall times in Africa/Accra regardless of the device timezone", () => {
    assert.equal(parseWallTime(at("10:00")), Date.UTC(2025, 9, 14, 10, 0, 0));
    assert.equal(formatWallTime(Date.UTC(2025, 9, 14, 10, 0, 0)), at("10:00"));
    assert.equal(rangeMinutes(at("23:00"), at("01:00", "2025-10-15")), 120);
  });
});
