import { ArrowLeft, CalendarCheck2, CheckCircle2, Clock } from "lucide-react";
import { useMemo, useState } from "react";
import { Button, Card, EmptyState, Select } from "../components/ui";
import { addDays, formatDayMonth, formatShortDate, formatWeekday, nowWallIn } from "../services/dates";
import {
  busyIntervals,
  durationLabel,
  findConflicts,
  hasConflicts,
  parseWallTime,
  planningWindow,
  recommendSlots,
  slotsForTask,
  type Period,
  type Slot,
} from "../services/scheduling";
import { canSchedule, compareTasks } from "../services/tasks";
import { useAppStore } from "../store/AppStore";
import type { Task } from "../types";

/** Number of selectable days, starting today (two rows of the existing 4-column pills). */
const DAY_CHOICES = 8;

export function PlannerPage({
  initialTask,
  returnToForm = false,
  back,
  onScheduled,
  onPick,
}: {
  initialTask?: Task;
  /**
   * When true the planner was opened from the task form: accepting a slot hands it
   * back to the form (nothing is saved yet) and Back returns to the form unchanged.
   */
  returnToForm?: boolean;
  back: () => void;
  onScheduled: () => void;
  onPick?: (task: Task) => void;
}) {
  const store = useAppStore();
  const timeZone = store.preferences.timezone;
  const nowWall = nowWallIn(timeZone, store.now);

  // Saved tasks that can still be scheduled, plus the unsaved/edited form task if any.
  const schedulable = useMemo(() => {
    const saved = store.tasks.filter(canSchedule).sort(compareTasks);
    if (!initialTask || !canSchedule(initialTask)) return saved;
    return [initialTask, ...saved.filter((t) => t.id !== initialTask.id)];
  }, [store.tasks, initialTask]);

  const [taskId, setTaskIdState] = useState(initialTask?.id ?? schedulable[0]?.id ?? "");
  const [date, setDateState] = useState(
    store.selectedDate >= store.today ? store.selectedDate : store.today,
  );
  const [period, setPeriodState] = useState<Period>(store.preferences.preferredPeriod);
  const [mode, setMode] = useState<"manual" | "suggestions">("manual");
  const [selected, setSelected] = useState(0);
  // Changing what we search for invalidates the previously selected slot index.
  const setTaskId = (value: string) => {
    setTaskIdState(value);
    setSelected(0);
  };
  const setDate = (value: string) => {
    setDateState(value);
    setSelected(0);
  };
  const setPeriod = (value: Period) => {
    setPeriodState(value);
    setSelected(0);
  };

  const task = schedulable.find((t) => t.id === taskId);
  const days = Array.from({ length: DAY_CHOICES }, (_, i) => addDays(store.today, i));
  const minute = nowWall.slice(0, 16);

  // Both modes use the same engine: slotsForTask honours duration, deadline (date and
  // time), planning hours, events and other scheduled tasks. Past times are skipped.
  const manualSlots = useMemo(
    () =>
      task
        ? slotsForTask(task, date, store.events, store.tasks, store.preferences, period, {
            earliest: date === store.today ? nowWall : undefined,
          })
        : [],
    [task, date, period, store.events, store.tasks, store.preferences, store.today, minute],
  );
  const suggestedSlots = useMemo(
    () =>
      task
        ? recommendSlots(task, store.today, store.events, store.tasks, store.preferences, {
            earliest: nowWall,
            count: 3,
          })
        : [],
    [task, store.events, store.tasks, store.preferences, store.today, minute],
  );
  const slots: Slot[] = mode === "manual" ? manualSlots.slice(0, 4) : suggestedSlots;
  const slot = slots[selected];
  const previewDate = slot?.startAt.slice(0, 10) ?? date;

  /** Five equal segments of the planning day: busy, free, or holding the chosen slot. */
  const preview = useMemo(() => {
    const window = planningWindow(
      previewDate,
      store.preferences.planningStart,
      store.preferences.planningEnd,
      "any",
      { timeZone },
    );
    if (!window) return null;
    const busy = busyIntervals(store.events, store.tasks, { timeZone, excludeId: task?.id });
    const chosen = slot
      ? { start: parseWallTime(slot.startAt, timeZone)!, end: parseWallTime(slot.endAt, timeZone)! }
      : null;
    const size = (window.end - window.start) / 5;
    const segments = Array.from({ length: 5 }, (_, i) => {
      const start = window.start + i * size;
      const end = start + size;
      if (chosen && chosen.start < end && start < chosen.end) return "selected";
      return busy.some((b) => b.start < end && start < b.end) ? "busy" : "";
    });
    return {
      segments,
      from: store.preferences.planningStart.slice(0, 2),
      to: store.preferences.planningEnd.slice(0, 2),
    };
  }, [previewDate, slot, store.events, store.tasks, store.preferences, task?.id, timeZone]);

  const schedule = () => {
    if (!task || !slot) return;
    // Re-check right before accepting so a stale list can never double-book or miss the deadline.
    const conflicts = findConflicts(slot.startAt, slot.endAt, store.events, store.tasks, task.id, timeZone);
    const end = parseWallTime(slot.endAt, timeZone);
    const due = task.dueAt ? parseWallTime(task.dueAt, timeZone) : null;
    if (hasConflicts(conflicts)) return;
    if (task.dueAt && (end === null || due === null || end > due)) return;
    const next: Task = {
      ...task,
      status: task.status === "in-progress" ? "in-progress" : "scheduled",
      scheduledStartAt: slot.startAt,
      scheduledEndAt: slot.endAt,
    };
    if (returnToForm && onPick) {
      onPick(next);
      return;
    }
    store.saveTask(next);
    onScheduled();
  };

  const slotDay = (s: Slot) =>
    s.startAt.slice(0, 10) === store.today ? "Today" : formatShortDate(s.startAt.slice(0, 10));

  return (
    <main className="page planner-page">
      <header className="page-header">
        <button className="icon-button" onClick={back} aria-label={returnToForm ? "Back to task" : "Back"}>
          <ArrowLeft />
        </button>
        <div>
          <h1>Planner</h1>
          <p>Manual scheduling and recommendations</p>
        </div>
        <CalendarCheck2 />
      </header>
      <div className="view-tabs">
        <button className={mode === "manual" ? "active" : ""} onClick={() => {
            setMode("manual");
            setSelected(0);
          }}>
          Manual
        </button>
        <button
          className={mode === "suggestions" ? "active" : ""}
          onClick={() => {
            setMode("suggestions");
            setSelected(0);
          }}
        >
          Suggestions
        </button>
      </div>
      {!schedulable.length ? (
        <EmptyState
          title="Nothing to schedule"
          text="Completed and cancelled tasks cannot be scheduled. Create a task to plan it here."
        />
      ) : (
        <>
          <Card className="planner-form">
            <Select label="Task" value={taskId} onChange={(e) => setTaskId(e.target.value)}>
              {schedulable.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.title || "Untitled task"} · {durationLabel(t.estimatedMinutes)}
                  {!store.tasks.some((s) => s.id === t.id) ? " (unsaved)" : ""}
                </option>
              ))}
            </Select>
            {mode === "manual" && (
              <>
                <div className="field">
                  <span>Date</span>
                  <div className="date-pills">
                    {days.map((d) => (
                      <button className={date === d ? "active" : ""} key={d} onClick={() => setDate(d)}>
                        <small>{d === store.today ? "Today" : formatWeekday(d)}</small>
                        <strong>{Number(d.slice(8))}</strong>
                      </button>
                    ))}
                  </div>
                </div>
                <div className="field">
                  <span>Preferred period</span>
                  <div className="segmented">
                    {(["morning", "afternoon", "evening", "any"] as const).map((p) => (
                      <button
                        className={period === p ? "selected" : ""}
                        key={p}
                        onClick={() => setPeriod(p)}
                      >
                        {p[0].toUpperCase() + p.slice(1)}
                      </button>
                    ))}
                  </div>
                </div>
              </>
            )}
            {task && (
              <p className="muted">
                Duration: <strong>{durationLabel(task.estimatedMinutes)}</strong> ·{" "}
                {task.dueAt
                  ? `Due ${task.dueAt.slice(0, 10) === store.today ? "today" : formatDayMonth(task.dueAt.slice(0, 10))} ${task.dueAt.slice(11, 16)}`
                  : "No deadline"}
              </p>
            )}
          </Card>
          {preview && (
            <Card className="schedule-preview">
              <small>
                SCHEDULE PREVIEW ·{" "}
                {previewDate === store.today ? "TODAY" : formatShortDate(previewDate).toUpperCase()}
              </small>
              <div>
                <span>{preview.from}</span>
                {preview.segments.map((state, i) => (
                  <i key={i} className={state} />
                ))}
                <span>{preview.to}</span>
              </div>
            </Card>
          )}
          <section>
            <div className="section-heading">
              <h2>{mode === "manual" ? "Available slots" : "Recommended slots"}</h2>
              <span>
                {mode === "manual" ? period : "before the deadline"} ·{" "}
                {task ? durationLabel(task.estimatedMinutes) : ""}
              </span>
            </div>
            <div className="slot-list planner-slots">
              {slots.map((s, i) => (
                <button
                  key={s.startAt}
                  className={selected === i ? "active" : ""}
                  onClick={() => setSelected(i)}
                >
                  <span className="radio" />
                  <div>
                    <strong>
                      {mode === "suggestions" ? `${slotDay(s)} · ` : ""}
                      {s.startAt.slice(11, 16)}–{s.endAt.slice(11, 16)}
                    </strong>
                    <small>
                      {mode === "manual"
                        ? "Free · within planning hours"
                        : i === 0
                          ? "Best fit before the deadline"
                          : "Avoids your existing commitments"}
                    </small>
                  </div>
                  <Clock size={17} />
                </button>
              ))}
            </div>
            {!slots.length && (
              <Card className="notice">
                {mode === "manual"
                  ? `No available ${task ? durationLabel(task.estimatedMinutes) : ""} slot in this period. Try another day or time period.`
                  : "No free slot fits this task before its deadline. Adjust the deadline, duration or planning hours."}
              </Card>
            )}
          </section>
          {slot && task && (
            <Card className="confirmation">
              <CheckCircle2 />
              <div>
                <strong>Ready to schedule</strong>
                <p>
                  {task.title || "Untitled task"} for {slotDay(slot)}, {slot.startAt.slice(11, 16)}–
                  {slot.endAt.slice(11, 16)}
                </p>
              </div>
            </Card>
          )}
          <div className="planner-footer">
            <div>
              <small>Preview</small>
              <strong>
                {slot ? `${slotDay(slot)} · ${slot.startAt.slice(11, 16)}` : "No slot"}
              </strong>
            </div>
            <Button disabled={!slot} onClick={schedule}>
              {returnToForm ? "Use this slot" : "Schedule"}
            </Button>
          </div>
        </>
      )}
    </main>
  );
}
