import { useMemo, useState } from "react";
import { CalendarClock } from "lucide-react";
import { categories } from "../../data/sampleData";
import { formatDayMonth, nowWallIn } from "../../services/dates";
import {
  durationLabel,
  findConflicts,
  hasConflicts,
  parseWallTime,
  suggestSlotForTask,
} from "../../services/scheduling";
import { canSchedule, isClosed, STATUS_LABELS } from "../../services/tasks";
import { useAppStore } from "../../store/AppStore";
import type { Task, TaskStatus } from "../../types";
import { Button, Input, Modal, Select, Sheet, Textarea } from "../ui";

const DURATIONS = [15, 30, 45, 60, 75, 90, 120, 180];

const blankTask = (today: string): Task => ({
  id: crypto.randomUUID(),
  title: "",
  description: "",
  categoryId: "study",
  priority: "medium",
  status: "not-started",
  estimatedMinutes: 60,
  dueAt: `${today}T18:00:00`,
  createdAt: new Date().toISOString(),
});

const slotLabel = (startAt: string, endAt: string, today: string) =>
  `${startAt.slice(0, 10) === today ? "Today" : formatDayMonth(startAt.slice(0, 10))} · ${startAt.slice(11, 16)}–${endAt.slice(11, 16)}`;

export function TaskForm({
  initial,
  draft,
  scheduleRequested,
  onClose,
  openPlanner,
}: {
  /** The saved task being edited (omit for a new task). */
  initial?: Task;
  /** Unsaved form state to restore, e.g. after picking a slot in the planner. */
  draft?: Task;
  /** Restored state of the "Schedule" switch. */
  scheduleRequested?: boolean;
  onClose: () => void;
  /** Opens the planner for the current form state; the form is restored afterwards. */
  openPlanner: (task: Task, scheduleRequested: boolean) => void;
}) {
  const store = useAppStore();
  const [task, setTask] = useState<Task>(() => draft ?? initial ?? blankTask(store.today));
  // New tasks are scheduled by default: the form suggests a free slot before the
  // deadline and saving books it. Existing tasks keep whatever they had.
  const [schedule, setSchedule] = useState(
    scheduleRequested ?? (draft ?? initial ? !!(draft ?? initial)?.scheduledStartAt : true),
  );
  const [error, setError] = useState("");
  const [dueError, setDueError] = useState("");
  const timeZone = store.preferences.timezone;
  const nowWall = nowWallIn(timeZone, store.now);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const set = <K extends keyof Task>(key: K, value: Task[K]) =>
    setTask((t) => ({ ...t, [key]: value }));
  const schedulable = canSchedule(task);
  // Searches from now up to the deadline (date and time), preferring the user's
  // preferred period, and never overlapping events or other scheduled tasks.
  const suggestion = useMemo(
    () =>
      schedulable
        ? suggestSlotForTask(task, store.today, store.events, store.tasks, store.preferences, {
            earliest: nowWall,
          })
        : undefined,
    // nowWall changes every tick; minute precision is enough here.
    [task, schedulable, store.today, store.events, store.tasks, store.preferences, nowWall.slice(0, 16)],
  );
  // Keep an existing schedule if it is still free, still ahead, and meets the deadline.
  const currentSlotValid = useMemo(() => {
    if (!task.scheduledStartAt || !task.scheduledEndAt || !schedulable) return false;
    const start = parseWallTime(task.scheduledStartAt, timeZone);
    if (start === null || start < store.now) return false;
    const conflicts = findConflicts(
      task.scheduledStartAt,
      task.scheduledEndAt,
      store.events,
      store.tasks,
      task.id,
      timeZone,
    );
    if (hasConflicts(conflicts)) return false;
    if (!task.dueAt) return true;
    const end = parseWallTime(task.scheduledEndAt, timeZone);
    const due = parseWallTime(task.dueAt, timeZone);
    return end !== null && due !== null && end <= due;
  }, [task, schedulable, store.events, store.tasks, store.now, timeZone]);
  const save = (withSchedule = false) => {
    if (!task.title.trim()) {
      setError("Enter a title to continue");
      return;
    }
    if (task.dueAt && parseWallTime(task.dueAt, timeZone) === null) {
      setDueError("Enter a valid due date and time");
      return;
    }
    if (!(task.estimatedMinutes > 0)) {
      setDueError("Choose an estimated duration");
      return;
    }
    // The user explicitly asked to schedule: never save silently without a slot.
    if (withSchedule && schedulable && !currentSlotValid && !suggestion) {
      setDueError(
        "No free slot fits this task before its deadline. Change the deadline or duration, or use Save task to keep it unscheduled.",
      );
      return;
    }
    // Turning scheduling off releases the slot; the deadline is untouched.
    let next: Task =
      !schedule || !schedulable
        ? { ...task, scheduledStartAt: undefined, scheduledEndAt: undefined }
        : task;
    if (withSchedule && schedulable && !currentSlotValid && suggestion)
      next = {
        ...task,
        scheduledStartAt: suggestion.startAt,
        scheduledEndAt: suggestion.endAt,
        status: "scheduled",
      };
    store.saveTask(next);
    onClose();
  };
  return (
    <>
      <Sheet
        title={initial ? "Edit task" : "New task"}
        onClose={onClose}
        footer={
          <>
            <Button variant="secondary" onClick={() => save(false)}>
              Save task
            </Button>
            <Button onClick={() => (schedule ? save(true) : save(false))}>
              {schedule ? "Save and schedule" : "Save task"}
            </Button>
          </>
        }
      >
        <Input
          label="Task title"
          value={task.title}
          placeholder="Prepare Web Development class slides"
          error={error}
          onChange={(e) => {
            set("title", e.target.value);
            setError("");
          }}
          autoFocus
        />
        <Textarea
          label="Description"
          value={task.description}
          placeholder="Add context or a checklist"
          onChange={(e) => set("description", e.target.value)}
        />
        <div className="field">
          <span>Category</span>
          <div className="chips">
            {categories.map((c) => (
              <button
                key={c.id}
                className={task.categoryId === c.id ? "selected" : ""}
                onClick={() => set("categoryId", c.id)}
              >
                <i style={{ background: c.colour }} />
                {c.name}
              </button>
            ))}
          </div>
        </div>
        <div className="field">
          <span>Priority</span>
          <div className="segmented priority-segment">
            <button
              className={task.priority === "high" ? "selected high" : ""}
              onClick={() => set("priority", "high")}
            >
              High
            </button>
            <button
              className={task.priority === "medium" ? "selected" : ""}
              onClick={() => set("priority", "medium")}
            >
              Medium
            </button>
            <button
              className={task.priority === "low" ? "selected" : ""}
              onClick={() => set("priority", "low")}
            >
              Low
            </button>
          </div>
        </div>
        <Input
          label="Due date & time"
          type="datetime-local"
          value={task.dueAt?.slice(0, 16) ?? ""}
          error={dueError}
          onChange={(e) => {
            set("dueAt", e.target.value ? `${e.target.value.slice(0, 16)}:00` : undefined);
            setDueError("");
          }}
        />
        <Select
          label="Estimated duration"
          value={task.estimatedMinutes}
          onChange={(e) => set("estimatedMinutes", Number(e.target.value))}
        >
          {[...new Set([...DURATIONS, task.estimatedMinutes])]
            .sort((a, b) => a - b)
            .map((minutes) => (
              <option key={minutes} value={minutes}>
                {durationLabel(minutes)}
              </option>
            ))}
        </Select>
        {initial && (
          <Select
            label="Status"
            value={task.status}
            onChange={(e) => {
              const status = e.target.value as TaskStatus;
              setTask((t) => ({ ...t, status }));
              if (status === "completed" || status === "cancelled" || status === "postponed")
                setSchedule(false);
            }}
          >
            {(Object.keys(STATUS_LABELS) as TaskStatus[])
              .filter((s) => s !== "scheduled" || task.scheduledStartAt)
              .map((s) => (
                <option key={s} value={s}>
                  {STATUS_LABELS[s]}
                </option>
              ))}
          </Select>
        )}
        <Select
          label="Goal (optional)"
          value={task.goalId ?? ""}
          onChange={(e) => set("goalId", e.target.value || undefined)}
        >
          <option value="">No associated goal</option>
          {store.goals.map((g) => (
            <option key={g.id} value={g.id}>
              {g.title}
            </option>
          ))}
        </Select>
        <label className="switch-row">
          <span>
            <strong>Schedule</strong>
            <small>
              {isClosed(task)
                ? `${STATUS_LABELS[task.status]} tasks cannot be scheduled`
                : "Book a free time on your schedule before the deadline"}
            </small>
          </span>
          <input
            type="checkbox"
            checked={schedule && schedulable}
            disabled={!schedulable}
            onChange={(e) => setSchedule(e.target.checked)}
          />
        </label>
        {schedule && schedulable && (
          <div className="suggested-slot">
            <div>
              <small>{currentSlotValid ? "Scheduled slot" : "Suggested slot"}</small>
              {currentSlotValid && task.scheduledStartAt && task.scheduledEndAt ? (
                <>
                  <strong>
                    <CalendarClock size={16} />{" "}
                    {slotLabel(task.scheduledStartAt, task.scheduledEndAt, store.today)}
                  </strong>
                  <span>Still free and before the deadline</span>
                </>
              ) : suggestion ? (
                <>
                  <strong>
                    <CalendarClock size={16} />{" "}
                    {slotLabel(suggestion.startAt, suggestion.endAt, store.today)}
                  </strong>
                  <span>Fits {durationLabel(task.estimatedMinutes)} without a conflict</span>
                </>
              ) : (
                <span>No valid slot before the deadline.</span>
              )}
            </div>
            <button onClick={() => openPlanner(task, true)}>Change</button>
          </div>
        )}
        {initial && (
          <>
            <Button variant="tertiary" disabled={!schedulable} onClick={() => openPlanner(task, schedule)}>
              Open Smart Planner
            </Button>
            <Button variant="danger" onClick={() => setConfirmDelete(true)}>
              Delete task
            </Button>
          </>
        )}
      </Sheet>
      {confirmDelete && initial && (
        <Modal
          title="Delete task?"
          onClose={() => setConfirmDelete(false)}
          footer={
            <div className="dialog-actions">
              <Button variant="secondary" onClick={() => setConfirmDelete(false)}>
                Keep task
              </Button>
              <Button
                variant="danger"
                onClick={() => {
                  store.deleteTask(initial.id);
                  onClose();
                }}
              >
                Delete
              </Button>
            </div>
          }
        >
          <p className="muted">This removes the task and its goal progress contribution.</p>
        </Modal>
      )}
    </>
  );
}
