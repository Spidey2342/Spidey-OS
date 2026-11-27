import { ChevronLeft, ChevronRight } from "lucide-react";
import { useState } from "react";
import { EventBlock } from "../components/calendar/EventBlock";
import { Card } from "../components/ui";
import {
  addDays,
  addMonths,
  formatHeaderDate,
  formatLongDate,
  formatMonthYear,
  formatRange,
  formatShortDate,
  formatWeekday,
  isoWeek,
  monthCells,
  weekDates,
} from "../services/dates";
import { scheduledMinutesByDate, taskAsEvent } from "../services/insights";
import {
  availableMinutes,
  durationLabel,
  occursOnDate,
  taskOccupiesTime,
} from "../services/scheduling";
import { useAppStore } from "../store/AppStore";
import type { Event, Task } from "../types";

type View = "day" | "week" | "month";

/** Visible hours of the day timeline (matches the 15 × 58px rows in the stylesheet). */
const FIRST_HOUR = 7;
const LAST_HOUR = 21;
const ROW = 58;

interface AgendaItem {
  key: string;
  event: Event;
  task?: Task;
}

export function CalendarPage({
  openEvent,
  openTask,
  createEvent,
}: {
  openEvent: (e: Event) => void;
  openTask: (t: Task) => void;
  createEvent: (date?: string, time?: string) => void;
}) {
  const { events, tasks, preferences, today, selectedDate, setSelectedDate } = useAppStore();
  const [view, setView] = useState<View>("week");
  const tz = preferences.timezone;
  const week = weekDates(selectedDate, preferences.weekStartsOn);

  /** Events (drafts included, so they stay editable) and scheduled tasks touching a date. */
  const itemsOn = (date: string): AgendaItem[] =>
    [
      ...events
        .filter((e) => occursOnDate(e.startAt, e.endAt, date, tz))
        .map((e) => ({ key: e.id, event: e })),
      ...tasks
        .filter((t) => taskOccupiesTime(t) && occursOnDate(t.scheduledStartAt, t.scheduledEndAt, date, tz))
        .map((t) => ({ key: `task-${t.id}`, event: taskAsEvent(t), task: t })),
    ].sort((a, b) => a.event.startAt.localeCompare(b.event.startAt));

  /** Confirmed events and scheduled tasks only: drafts do not occupy time. */
  const countOn = (date: string) => itemsOn(date).filter((i) => i.event.status !== "draft").length;

  const selectedItems = itemsOn(selectedDate);
  const open = (item: AgendaItem) => (item.task ? openTask(item.task) : openEvent(item.event));

  const weekStats = (() => {
    const scheduled = scheduledMinutesByDate(week, events, tasks, tz).reduce((a, b) => a + b, 0);
    const available = week.reduce(
      (sum, date) =>
        sum +
        availableMinutes(date, events, tasks, preferences.planningStart, preferences.planningEnd, {
          timeZone: tz,
        }),
      0,
    );
    const count = week.reduce((sum, date) => sum + countOn(date), 0);
    return { scheduled, available, count };
  })();

  const step = (direction: 1 | -1) => {
    if (view === "month") setSelectedDate(addMonths(selectedDate, direction));
    else if (view === "week") setSelectedDate(addDays(selectedDate, direction * 7));
    else setSelectedDate(addDays(selectedDate, direction));
  };
  const navLabel =
    view === "month"
      ? formatMonthYear(selectedDate)
      : view === "week"
        ? formatRange(week[0], week[6])
        : formatLongDate(selectedDate);
  const nav = (
    <div className="month-nav">
      <button onClick={() => step(-1)} aria-label={`Previous ${view}`}>
        <ChevronLeft />
      </button>
      <h2>{navLabel}</h2>
      <button onClick={() => step(1)} aria-label={`Next ${view}`}>
        <ChevronRight />
      </button>
    </div>
  );

  const strip = (mini: boolean) => (
    <div className={`week-strip ${mini ? "mini" : ""}`}>
      {week.map((date) => {
        const count = mini ? 0 : countOn(date);
        return (
          <button
            key={date}
            className={selectedDate === date ? "selected" : ""}
            onClick={() => setSelectedDate(date)}
            aria-current={date === today ? "date" : undefined}
          >
            <span>{formatWeekday(date)}</span>
            <strong>{Number(date.slice(8))}</strong>
            {!mini && <i>{count || ""}</i>}
          </button>
        );
      })}
    </div>
  );

  const agendaList = selectedItems.map((item) => (
    <EventBlock
      key={item.key}
      event={
        item.event.status === "draft"
          ? { ...item.event, description: `Draft${item.event.description ? ` · ${item.event.description}` : ""}` }
          : item.event
      }
      compact
      onClick={() => open(item)}
    />
  ));

  const defaultNewTime = "10:00";

  return (
    <main className="page calendar-page">
      <header className="page-header">
        <div>
          <p>
            {view === "month" ? formatMonthYear(selectedDate) : formatHeaderDate(selectedDate)}{" "}
            <small>Week {isoWeek(selectedDate)}</small>
          </p>
          <h1>Calendar</h1>
        </div>
        <button className="today-button" onClick={() => setSelectedDate(today)}>
          Today
        </button>
      </header>
      <div className="view-tabs">
        {(["day", "week", "month"] as View[]).map((item) => (
          <button
            key={item}
            className={view === item ? "active" : ""}
            onClick={() => setView(item)}
          >
            {item[0].toUpperCase() + item.slice(1)}
          </button>
        ))}
      </div>
      {view === "week" && (
        <>
          {nav}
          {strip(false)}
          <Card className="week-stats">
            <div>
              <strong>{durationLabel(Math.round(weekStats.scheduled)) || "0m"}</strong>
              <span>scheduled</span>
            </div>
            <div>
              <strong>{weekStats.count}</strong>
              <span>this week</span>
            </div>
            <div>
              <strong>{durationLabel(Math.round(weekStats.available)) || "0m"}</strong>
              <span>available</span>
            </div>
          </Card>
          <section className="agenda">
            <div className="section-heading">
              <h2>{formatShortDate(selectedDate)}</h2>
              <span>
                {countOn(selectedDate)} {countOn(selectedDate) === 1 ? "activity" : "activities"}
              </span>
            </div>
            {agendaList}
            {!selectedItems.length && (
              <button
                className="empty-slot"
                onClick={() => createEvent(selectedDate, defaultNewTime)}
              >
                No activities · tap to add one
              </button>
            )}
          </section>
        </>
      )}
      {view === "day" && (
        <>
          {nav}
          {strip(true)}
          <div className="calendar-timeline">
            {Array.from({ length: LAST_HOUR - FIRST_HOUR + 1 }, (_, i) => i + FIRST_HOUR).map((h) => (
              <button
                key={h}
                onClick={() => createEvent(selectedDate, `${String(h).padStart(2, "0")}:00`)}
                aria-label={`Add event at ${String(h).padStart(2, "0")}:00`}
              >
                <span>{String(h).padStart(2, "0")}:00</span>
                <i />
              </button>
            ))}
            {selectedItems.map((item) => {
              const { startAt, endAt } = item.event;
              // Clip to this day so events that cross midnight render on both days.
              const startMin =
                startAt.slice(0, 10) < selectedDate
                  ? 0
                  : Number(startAt.slice(11, 13)) * 60 + Number(startAt.slice(14, 16));
              const endMin =
                endAt.slice(0, 10) > selectedDate
                  ? 24 * 60
                  : Number(endAt.slice(11, 13)) * 60 + Number(endAt.slice(14, 16));
              const top = Math.min(
                Math.max(startMin / 60 - FIRST_HOUR, 0),
                LAST_HOUR - FIRST_HOUR + 0.5,
              );
              const bottom = Math.min(Math.max(endMin / 60 - FIRST_HOUR, 0), LAST_HOUR - FIRST_HOUR + 1);
              return (
                <div
                  className="day-event"
                  key={item.key}
                  style={{
                    top: `${top * ROW}px`,
                    height: `${Math.max(32, (bottom - top) * ROW)}px`,
                  }}
                >
                  <EventBlock event={item.event} compact onClick={() => open(item)} />
                </div>
              );
            })}
          </div>
        </>
      )}
      {view === "month" && (
        <>
          {nav}
          <Card className="month-grid">
            {weekDates(selectedDate, preferences.weekStartsOn).map((d) => (
              <span key={d}>{formatWeekday(d)}</span>
            ))}
            {monthCells(selectedDate, preferences.weekStartsOn).map((date, i) => {
              const count = date ? countOn(date) : 0;
              return (
                <button
                  key={date ?? `pad-${i}`}
                  disabled={!date}
                  className={
                    date && selectedDate === date ? "selected" : date === today ? "today" : ""
                  }
                  onClick={() => {
                    if (!date) return;
                    setSelectedDate(date);
                    setView("day");
                  }}
                >
                  {date ? Number(date.slice(8)) : ""}
                  <i>
                    {Array.from({ length: Math.min(3, count) }, (_, j) => (
                      <b key={j} />
                    ))}
                  </i>
                </button>
              );
            })}
          </Card>
          <Card className="month-summary">
            <strong>Selected day · {formatShortDate(selectedDate)}</strong>
            {selectedItems.length ? agendaList : <p>No commitments. Your day is open.</p>}
          </Card>
        </>
      )}
    </main>
  );
}
