import { CalendarClock } from "lucide-react";
import { categories } from "../../data/sampleData";
import { formatDayMonth } from "../../services/dates";
import { durationLabel, parseWallTime } from "../../services/scheduling";
import { canSchedule, hasSchedule, isLive, STATUS_LABELS } from "../../services/tasks";
import type { Task } from "../../types";
import { useAppStore } from "../../store/AppStore";

export function TaskRow({
  task,
  onOpen,
  onSchedule,
}: {
  task: Task;
  onOpen: () => void;
  onSchedule?: () => void;
}) {
  const { toggleTask, now, today, preferences } = useAppStore();
  const category = categories.find((c) => c.id === task.categoryId) ?? categories[0];
  const due = task.dueAt ? parseWallTime(task.dueAt, preferences.timezone) : null;
  const overdue = isLive(task) && due !== null && due < now;
  const completed = task.status === "completed";
  const cancelled = task.status === "cancelled";
  const scheduledDate = task.scheduledStartAt?.slice(0, 10);
  return (
    <article className={`task-row ${completed || cancelled ? "completed" : ""}`}>
      <button
        className={`checkbox ${completed ? "checked" : ""}`}
        aria-label={completed ? "Mark incomplete" : "Mark complete"}
        disabled={cancelled}
        onClick={() => toggleTask(task.id)}
      >
        {completed && "✓"}
      </button>
      <button className="task-content" onClick={onOpen}>
        <strong>{task.title}</strong>
        <span>
          <i style={{ color: category.colour }}>{category.name}</i> ·{" "}
          {durationLabel(task.estimatedMinutes)} ·{" "}
          {task.dueAt
            ? `Due ${task.dueAt.slice(0, 10) === today ? "today" : formatDayMonth(task.dueAt.slice(0, 10))} ${task.dueAt.slice(11, 16)}`
            : "No deadline"}
        </span>
        {hasSchedule(task) && isLive(task) && (
          <em>
            <CalendarClock size={12} /> Scheduled{" "}
            {scheduledDate !== today && scheduledDate ? `${formatDayMonth(scheduledDate)} ` : ""}
            {task.scheduledStartAt!.slice(11, 16)}
          </em>
        )}
        {(task.status === "postponed" || cancelled || task.status === "in-progress") && (
          <em>{STATUS_LABELS[task.status]}</em>
        )}
        {overdue && <em className="overdue-label">Overdue</em>}
      </button>
      <div className={`priority ${task.priority}`}>
        {task.priority.toUpperCase()} <span />
      </div>
      {!hasSchedule(task) && onSchedule && canSchedule(task) && (
        <button className="schedule-link" onClick={onSchedule}>
          Schedule
        </button>
      )}
    </article>
  );
}
