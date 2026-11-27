import { Bell, ChevronRight } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { EventBlock } from "../components/calendar/EventBlock";
import { TaskRow } from "../components/tasks/TaskRow";
import { Card, EmptyState, Sheet } from "../components/ui";
import { formatLongDate, formatRelativeMinutes, formatShortDate, nowWallIn } from "../services/dates";
import {
  commitments,
  planningDayMinutes,
  scheduledMinutesByDate,
  taskAsEvent,
  workloadLevel,
} from "../services/insights";
import { buildNotifications } from "../services/notifications";
import {
  availableMinutes,
  durationLabel,
  formatWallTime,
  freeIntervals,
  occursOnDate,
  parseWallTime,
} from "../services/scheduling";
import { canSchedule, compareTasks, hasSchedule, isLive, taskBucket } from "../services/tasks";
import { useAppStore } from "../store/AppStore";
import type { Event, Task } from "../types";

/** Visible hours of the dashboard timeline (15 × 64px rows in the stylesheet). */
const FIRST_HOUR = 7;
const LAST_HOUR = 21;
const ROW = 64;
const MIN_FREE_BLOCK = 30;

const minutesOfDay = (wall: string) => Number(wall.slice(11, 13)) * 60 + Number(wall.slice(14, 16));

function greeting(wall: string) {
  const hour = Number(wall.slice(11, 13));
  return hour < 12 ? "Good morning" : hour < 18 ? "Good afternoon" : "Good evening";
}

export function HomePage({
  openEvent,
  openTask,
  openPlanner,
  goTasks,
}: {
  openEvent: (e: Event) => void;
  openTask: (t: Task) => void;
  openPlanner: (task?: Task) => void;
  goTasks: () => void;
}) {
  const store = useAppStore();
  const { events, tasks, preferences, now, today } = store;
  const tz = preferences.timezone;
  const nowWall = nowWallIn(tz, now);
  const [notificationsOpen, setNotificationsOpen] = useState(false);

  // Today's confirmed events and scheduled tasks (overnight items included).
  const dayItems = useMemo(
    () =>
      [
        ...events
          .filter((e) => e.status === "confirmed" && occursOnDate(e.startAt, e.endAt, today, tz))
          .map((e) => ({ key: e.id, event: e, task: undefined as Task | undefined })),
        ...tasks
          .filter(
            (t) => isLive(t) && hasSchedule(t) && occursOnDate(t.scheduledStartAt, t.scheduledEndAt, today, tz),
          )
          .map((t) => ({ key: `task-${t.id}`, event: taskAsEvent(t), task: t })),
      ].sort((a, b) => a.event.startAt.localeCompare(b.event.startAt)),
    [events, tasks, today, tz],
  );
  const open = (item: { event: Event; task?: Task }) =>
    item.task ? openTask(item.task) : openEvent(item.event);

  const remaining = tasks.filter(isLive);
  const dueToday = remaining.filter((t) => taskBucket(t, now, today, tz) === "today" && t.dueAt?.startsWith(today));
  const overdue = remaining.filter((t) => taskBucket(t, now, today, tz) === "overdue");

  // Free time left today, from now until the end of planning hours.
  const freeMinutes = availableMinutes(today, events, tasks, preferences.planningStart, preferences.planningEnd, {
    timeZone: tz,
    earliest: nowWall,
  });
  const freeBlocks = freeIntervals(today, events, tasks, preferences.planningStart, preferences.planningEnd, {
    timeZone: tz,
    earliest: nowWall,
  })
    .filter((gap) => (gap.end - gap.start) / 60_000 >= MIN_FREE_BLOCK)
    .map((gap) => ({
      startAt: formatWallTime(gap.start, tz),
      endAt: formatWallTime(gap.end, tz),
      minutes: (gap.end - gap.start) / 60_000,
    }));
  const largestBlock = [...freeBlocks].sort((a, b) => b.minutes - a.minutes)[0];

  const capacity = planningDayMinutes(today, preferences.planningStart, preferences.planningEnd, tz);
  const [scheduledToday] = scheduledMinutesByDate([today], events, tasks, tz);
  const workload = workloadLevel(scheduledToday, capacity);

  // Next activity: in progress or the next one to start, today first, then later days.
  const next = useMemo(() => {
    const upcoming = commitments(events, tasks)
      .map((c) => ({ ...c, start: parseWallTime(c.startAt, tz), end: parseWallTime(c.endAt, tz) }))
      .filter((c) => c.start !== null && c.end !== null && c.end > now)
      .sort((a, b) => a.start! - b.start!);
    const first = upcoming[0];
    if (!first) return null;
    const event = first.kind === "event" ? events.find((e) => e.id === first.id)! : taskAsEvent(tasks.find((t) => t.id === first.id)!);
    const task = first.kind === "task" ? tasks.find((t) => t.id === first.id) : undefined;
    const minutes = (first.start! - now) / 60_000;
    const label =
      minutes <= 0
        ? "now"
        : first.startAt.slice(0, 10) === today
          ? formatRelativeMinutes(minutes)
          : `${formatShortDate(first.startAt.slice(0, 10))} · ${first.startAt.slice(11, 16)}`;
    return { event, task, label };
  }, [events, tasks, now, today, tz]);

  // Recommendation: the most urgent live task that still needs a slot.
  const recommended = remaining.filter((t) => canSchedule(t) && !hasSchedule(t)).sort(compareTasks)[0];

  const notifications = useMemo(
    () => buildNotifications(now, events, tasks, preferences),
    [now, events, tasks, preferences],
  );
  const seen = new Set(store.seenNotifications ?? []);
  const unseen = notifications.filter((n) => !seen.has(n.id)).length;
  useEffect(() => {
    if (notificationsOpen) store.markNotificationsSeen(notifications.map((n) => n.id));
    // Mark as seen when the centre is opened or new items arrive while open.
  }, [notificationsOpen, notifications]);

  const nowMinutes = minutesOfDay(nowWall);
  const showNowLine = nowMinutes >= FIRST_HOUR * 60 && nowMinutes <= (LAST_HOUR + 1) * 60;
  const top = (minutes: number) =>
    (Math.min(Math.max(minutes / 60, FIRST_HOUR), LAST_HOUR + 1) - FIRST_HOUR) * ROW;
  const clipStart = (wall: string) => (wall.slice(0, 10) < today ? 0 : minutesOfDay(wall));
  const clipEnd = (wall: string) => (wall.slice(0, 10) > today ? 24 * 60 : minutesOfDay(wall));
  const upcomingTasks = remaining.sort(compareTasks).slice(0, 5);

  const briefing = (() => {
    const parts = [
      `You have ${dayItems.length} scheduled ${dayItems.length === 1 ? "commitment" : "commitments"} today`,
      `${dueToday.length} ${dueToday.length === 1 ? "task" : "tasks"} due today`,
    ];
    let text = `${parts.join(" and ")}.`;
    if (overdue.length) text += ` ${overdue.length} overdue ${overdue.length === 1 ? "task needs" : "tasks need"} attention.`;
    text += freeMinutes
      ? ` ${durationLabel(Math.round(freeMinutes))} is still free today${largestBlock ? `; the longest block is ${largestBlock.startAt.slice(11, 16)}–${largestBlock.endAt.slice(11, 16)}` : ""}.`
      : " No free time remains in today's planning hours.";
    return text;
  })();

  return (
    <main className="page home-page">
      <header className="home-header">
        <div>
          <p>{formatLongDate(today)}</p>
          <h1>
            {greeting(nowWall)}, {preferences.name}
          </h1>
        </div>
        <button
          className="icon-button notification"
          onClick={() => setNotificationsOpen(true)}
          aria-label={`Open notifications${unseen ? ` (${unseen} new)` : ""}`}
        >
          <Bell size={20} />
          {unseen > 0 && <span>{unseen}</span>}
        </button>
        <div className="avatar">{preferences.name.slice(0, 2).toUpperCase()}</div>
      </header>
      <Card className="overview-card">
        <div>
          <strong>{dayItems.length}</strong>
          <span>Scheduled</span>
        </div>
        <div>
          <strong>{remaining.length}</strong>
          <span>Tasks left</span>
        </div>
        <div>
          <strong>
            {Math.floor(freeMinutes / 60)}h {Math.round(freeMinutes % 60)}m
          </strong>
          <span>Free</span>
        </div>
        <div>
          <strong>{workload.level === "Moderate" ? "Mod." : workload.level}</strong>
          <span>Workload</span>
          <i style={{ width: `${Math.max(8, Math.round(workload.ratio * 70))}%` }} />
        </div>
      </Card>
      <Card className="briefing">
        <small>DAILY BRIEFING</small>
        <p>{briefing}</p>
        <button onClick={() => openPlanner(recommended)}>
          Recommendation:{" "}
          <strong>
            {recommended ? `Schedule “${recommended.title}”` : "Plan your next focus block"}
          </strong>
        </button>
      </Card>
      {next && (
        <section>
          <div className="section-kicker">
            <span>NEXT</span>
            <span>{next.label}</span>
          </div>
          <EventBlock event={next.event} onClick={() => (next.task ? openTask(next.task) : openEvent(next.event))} />
        </section>
      )}
      <section>
        <div className="section-heading">
          <h2>Today</h2>
          <span>
            {dayItems.length} {dayItems.length === 1 ? "item" : "items"}
          </span>
        </div>
        <div className="timeline">
          {Array.from({ length: LAST_HOUR - FIRST_HOUR + 1 }, (_, i) => i + FIRST_HOUR).map((hour) => (
            <div className="hour-line" key={hour}>
              <span>{String(hour).padStart(2, "0")}:00</span>
              <i />
            </div>
          ))}
          {showNowLine && (
            <div className="now-line" style={{ top: `${top(nowMinutes)}px` }}>
              <span>{nowWall.slice(11, 16)}</span>
            </div>
          )}
          {dayItems.map((item) => {
            const start = clipStart(item.event.startAt);
            const end = clipEnd(item.event.endAt);
            return (
              <div
                className="timeline-event"
                key={item.key}
                style={{
                  top: `${top(start)}px`,
                  height: `${Math.max(28, top(end) - top(start))}px`,
                }}
              >
                <EventBlock event={item.event} compact onClick={() => open(item)} />
              </div>
            );
          })}
          {freeBlocks.map((block) => {
            const start = minutesOfDay(block.startAt);
            const end = block.endAt.slice(0, 10) > today ? 24 * 60 : minutesOfDay(block.endAt);
            if (top(end) - top(start) < 20) return null;
            return (
              <button
                key={block.startAt}
                className="available-block"
                style={{ top: `${top(start)}px`, height: `${top(end) - top(start)}px` }}
                onClick={() => openPlanner(recommended)}
              >
                Available · {durationLabel(Math.round(block.minutes))}
              </button>
            );
          })}
        </div>
      </section>
      <section className="tasks-preview">
        <div className="section-heading">
          <h2>Upcoming tasks</h2>
          <button onClick={goTasks}>
            See all <ChevronRight size={15} />
          </button>
        </div>
        {upcomingTasks.length ? (
          <Card className="task-list">
            {upcomingTasks.map((task) => (
              <TaskRow
                key={task.id}
                task={task}
                onOpen={() => openTask(task)}
                onSchedule={() => openPlanner(task)}
              />
            ))}
          </Card>
        ) : (
          <EmptyState title="No open tasks" text="Add a task to plan it into your day." />
        )}
      </section>
      {notificationsOpen && (
        <Sheet title="Notifications" onClose={() => setNotificationsOpen(false)}>
          <div className="notification-list">
            {notifications.map((n) => (
              <article
                key={n.id}
                role="button"
                tabIndex={0}
                onClick={() => {
                  const task = n.taskId ? tasks.find((t) => t.id === n.taskId) : undefined;
                  const event = n.eventId ? events.find((e) => e.id === n.eventId) : undefined;
                  if (!task && !event) return;
                  setNotificationsOpen(false);
                  if (event) openEvent(event);
                  else if (task) openTask(task);
                }}
              >
                <strong>{n.title}</strong>
                <p>{n.body}</p>
                <small>{n.when}</small>
              </article>
            ))}
          </div>
          {!notifications.length && (
            <EmptyState title="You're all caught up" text="Reminders, deadlines and conflicts will appear here." />
          )}
          <p className="muted">
            In-app notifications only{preferences.inAppReminders === false ? " (reminders are off in Profile)" : ""}.
            Device notifications are not available in this prototype.
          </p>
        </Sheet>
      )}
    </main>
  );
}
