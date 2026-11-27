import { CheckCircle2, Clock3, RotateCcw, Target } from "lucide-react";
import { Card, EmptyState } from "../components/ui";
import { categories } from "../data/sampleData";
import { formatRange, formatWeekdayInitial, weekDates } from "../services/dates";
import {
  minutesByCategory,
  planningDayMinutes,
  scheduledMinutesByDate,
} from "../services/insights";
import { durationLabel, formatWallTime, parseWallTime } from "../services/scheduling";
import { goalProgress } from "../services/tasks";
import { useAppStore } from "../store/AppStore";

export function InsightsPage() {
  const { events, tasks, goals, preferences, today } = useAppStore();
  const tz = preferences.timezone;
  const week = weekDates(today, preferences.weekStartsOn);
  const inWeek = (wall?: string) => {
    if (!wall) return false;
    const ms = parseWallTime(wall, tz);
    if (ms === null) return false;
    const date = formatWallTime(ms, tz).slice(0, 10);
    return date >= week[0] && date <= week[6];
  };

  // Completed this week (by completion time), postponed right now.
  const complete = tasks.filter((t) => t.status === "completed" && inWeek(t.completedAt)).length;
  const postponed = tasks.filter((t) => t.status === "postponed").length;

  // Planned time = confirmed events + live scheduled tasks, split by day.
  const perDay = scheduledMinutesByDate(week, events, tasks, tz);
  const plannedMinutes = perDay.reduce((a, b) => a + b, 0);
  const capacity = planningDayMinutes(week[0], preferences.planningStart, preferences.planningEnd, tz);
  const busiest = Math.max(capacity, ...perDay);
  const categoryMinutes = minutesByCategory(week, events, tasks, categories, tz);
  const hasData = plannedMinutes > 0 || complete > 0 || postponed > 0;

  return (
    <main className="page insights-page">
      <header className="page-header">
        <div>
          <h1>Insights</h1>
          <p>{formatRange(week[0], week[6])} · This week</p>
        </div>
      </header>
      <Card className="insight-summary">
        <small>WEEKLY OVERVIEW</small>
        <div>
          <span>
            <Clock3 />
            <strong>{durationLabel(Math.round(plannedMinutes)) || "0h"}</strong>
            <small>Planned</small>
          </span>
          <span>
            <CheckCircle2 />
            <strong>{complete}</strong>
            <small>Completed</small>
          </span>
          <span>
            <RotateCcw />
            <strong>{postponed}</strong>
            <small>Postponed</small>
          </span>
        </div>
      </Card>
      {hasData ? (
        <>
          <section>
            <div className="section-heading">
              <h2>Time by category</h2>
              <span>Planned</span>
            </div>
            {categoryMinutes.length ? (
              <Card className="category-bars">
                {categoryMinutes.map((c) => (
                  <div key={c.id}>
                    <span>{c.name}</span>
                    <div>
                      <i
                        style={{
                          width: `${Math.max(8, (c.minutes / plannedMinutes) * 100)}%`,
                          background: c.colour,
                        }}
                      />
                    </div>
                    <strong>{durationLabel(Math.round(c.minutes))}</strong>
                  </div>
                ))}
              </Card>
            ) : (
              <EmptyState title="No planned time" text="Nothing is scheduled this week yet." />
            )}
          </section>
          <section>
            <div className="section-heading">
              <h2>Workload</h2>
              <span>Across the week</span>
            </div>
            <Card className="workload-chart">
              {week.map((date, i) => (
                <div key={date} title={`${durationLabel(Math.round(perDay[i])) || "0m"} scheduled`}>
                  <i style={{ height: `${busiest ? Math.round((perDay[i] / busiest) * 100) : 0}%` }} />
                  <span>{formatWeekdayInitial(date)}</span>
                </div>
              ))}
            </Card>
          </section>
        </>
      ) : (
        <EmptyState
          title="Not enough data yet"
          text="Plan events and complete tasks to see useful weekly patterns."
        />
      )}
      <section>
        <div className="section-heading">
          <h2>Goal progress</h2>
        </div>
        {goals.length ? (
          <Card className="goal-insights">
            {goals.map((g) => (
              <div key={g.id}>
                <Target size={17} />
                <span>{g.title}</span>
                <strong>{goalProgress(g, tasks).percent}%</strong>
              </div>
            ))}
          </Card>
        ) : (
          <EmptyState title="No goals yet" text="Create a goal and link tasks to track progress." />
        )}
      </section>
    </main>
  );
}
