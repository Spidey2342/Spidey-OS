import { Search, SlidersHorizontal } from "lucide-react";
import { useMemo, useRef, useState } from "react";
import { TaskRow } from "../components/tasks/TaskRow";
import { Button, Card, EmptyState, Select, Sheet } from "../components/ui";
import { categories } from "../data/sampleData";
import { formatShortDate } from "../services/dates";
import {
  compareTasks,
  filterTasks,
  STATUS_LABELS,
  taskBucket,
  type TaskBucket,
} from "../services/tasks";
import { useAppStore } from "../store/AppStore";
import type { Task, TaskStatus } from "../types";

type Tab = Exclude<TaskBucket, "cancelled">;

const TAB_LABELS: Record<Tab, string> = {
  today: "Today",
  upcoming: "Upcoming",
  overdue: "Overdue",
  completed: "Completed",
};

export function TasksPage({
  openTask,
  openPlanner,
  openGoals,
}: {
  openTask: (t: Task) => void;
  openPlanner: (t?: Task) => void;
  openGoals: () => void;
}) {
  const { tasks, goals, now, today, preferences } = useAppStore();
  const [query, setQuery] = useState("");
  const [category, setCategory] = useState("all");
  const [priority, setPriority] = useState("all");
  const [status, setStatus] = useState("all");
  const [tab, setTab] = useState<Tab>("today");
  const [filtersOpen, setFiltersOpen] = useState(false);
  const searchRef = useRef<HTMLInputElement>(null);

  const filtered = useMemo(
    () => filterTasks(tasks, { query, category, priority, status }, categories, goals),
    [tasks, goals, query, category, priority, status],
  );
  const buckets = useMemo(() => {
    const result: Record<TaskBucket, Task[]> = {
      today: [],
      upcoming: [],
      overdue: [],
      completed: [],
      cancelled: [],
    };
    for (const task of filtered) result[taskBucket(task, now, today, preferences.timezone)].push(task);
    for (const list of Object.values(result)) list.sort(compareTasks);
    result.completed.sort((a, b) => (b.completedAt ?? "").localeCompare(a.completedAt ?? ""));
    return result;
  }, [filtered, now, today, preferences.timezone]);

  // Cancelled tasks are only listed when the user filters for them explicitly.
  const showCancelled = status === "cancelled";
  const list = showCancelled ? buckets.cancelled : buckets[tab];
  const activeFilters = (priority !== "all" ? 1 : 0) + (status !== "all" ? 1 : 0);
  const subtitle: Record<Tab, string> = {
    today: formatShortDate(today),
    upcoming: "Later deadlines and unscheduled",
    overdue: `${buckets.overdue.length} past deadline`,
    completed: `${buckets.completed.length} tasks`,
  };
  const emptyText: Record<Tab, string> = {
    today: "Nothing is due or scheduled today.",
    upcoming: "No later tasks match.",
    overdue: "Nothing is past its deadline.",
    completed: "Completed tasks will appear here.",
  };
  const filtering = !!query.trim() || category !== "all" || activeFilters > 0;

  return (
    <main className="page tasks-page">
      <header className="page-header">
        <div>
          <h1>Tasks</h1>
          <p>
            {buckets.today.length} due today · {buckets.overdue.length} overdue
          </p>
        </div>
        <button className="icon-button" aria-label="Search tasks" onClick={() => searchRef.current?.focus()}>
          <Search />
        </button>
        <button
          className="icon-button"
          aria-label={`Filter tasks${activeFilters ? ` (${activeFilters} active)` : ""}`}
          onClick={() => setFiltersOpen(true)}
        >
          <SlidersHorizontal />
        </button>
      </header>
      <label className="search">
        <Search size={18} />
        <input
          ref={searchRef}
          placeholder="Search tasks, goals or categories"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
        />
      </label>
      <div className="filter-chips">
        {["all", ...categories.map((c) => c.id)].map((c) => (
          <button key={c} className={category === c ? "active" : ""} onClick={() => setCategory(c)}>
            {c === "all" ? "✓ All" : categories.find((x) => x.id === c)!.name}
          </button>
        ))}
      </div>
      <div className="task-tools">
        <button onClick={() => openPlanner()}>Smart Planner</button>
        <button onClick={openGoals}>Goals</button>
      </div>
      <div className="task-tabs" role="tablist">
        {(Object.keys(TAB_LABELS) as Tab[]).map((key) => (
          <button
            key={key}
            role="tab"
            aria-selected={!showCancelled && tab === key}
            className={!showCancelled && tab === key ? "active" : ""}
            onClick={() => {
              setTab(key);
              if (showCancelled) setStatus("all");
            }}
          >
            {TAB_LABELS[key]} {buckets[key].length}
          </button>
        ))}
      </div>
      <section className="task-section">
        <div className="section-heading">
          <h2>{showCancelled ? "Cancelled" : TAB_LABELS[tab]}</h2>
          <span>{showCancelled ? `${buckets.cancelled.length} tasks` : subtitle[tab]}</span>
        </div>
        {list.length ? (
          <Card className="task-list">
            {list.map((t) => (
              <TaskRow
                key={t.id}
                task={t}
                onOpen={() => openTask(t)}
                onSchedule={() => openPlanner(t)}
              />
            ))}
          </Card>
        ) : (
          <EmptyState
            title={`No ${(showCancelled ? "cancelled" : TAB_LABELS[tab]).toLowerCase()} tasks`}
            text={filtering ? "No tasks match your search or filters." : showCancelled ? "Nothing has been cancelled." : emptyText[tab]}
          />
        )}
      </section>
      {filtersOpen && (
        <Sheet
          title="Filter tasks"
          onClose={() => setFiltersOpen(false)}
          footer={
            <>
              <Button
                variant="secondary"
                onClick={() => {
                  setPriority("all");
                  setStatus("all");
                }}
              >
                Clear filters
              </Button>
              <Button onClick={() => setFiltersOpen(false)}>Show tasks</Button>
            </>
          }
        >
          <Select label="Priority" value={priority} onChange={(e) => setPriority(e.target.value)}>
            <option value="all">All priorities</option>
            <option value="high">High</option>
            <option value="medium">Medium</option>
            <option value="low">Low</option>
          </Select>
          <Select label="Status" value={status} onChange={(e) => setStatus(e.target.value)}>
            <option value="all">All statuses</option>
            {(Object.keys(STATUS_LABELS) as TaskStatus[]).map((s) => (
              <option key={s} value={s}>
                {STATUS_LABELS[s]}
              </option>
            ))}
          </Select>
        </Sheet>
      )}
    </main>
  );
}
