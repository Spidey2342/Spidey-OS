import {
  createContext,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { DEMO_DATE, sampleData } from "../data/sampleData";
import { daysBetween, todayIn } from "../services/dates";
import { DEFAULT_TIME_ZONE, shiftWallDate } from "../services/scheduling";
import { normalizeTask, toggleCompletion } from "../services/tasks";
import type { AppData, Event, Goal, Preferences, Task } from "../types";

const STORAGE_KEY = "spidey-os-data-v1";
const CLOCK_TICK_MS = 30_000;
const DATE_LIKE = /^\d{4}-\d{2}-\d{2}(T.*)?$/;

/** Moves every date in the demo data by `days`, keeping wall-clock times. */
function shiftDates<T>(value: T, days: number): T {
  if (typeof value === "string")
    return (DATE_LIKE.test(value)
      ? value.length === 10
        ? shiftWallDate(`${value}T00:00:00`, days).slice(0, 10)
        : shiftWallDate(value, days)
      : value) as T;
  if (Array.isArray(value)) return value.map((v) => shiftDates(v, days)) as T;
  if (value && typeof value === "object")
    return Object.fromEntries(
      Object.entries(value).map(([k, v]) => [k, shiftDates(v, days)]),
    ) as T;
  return value;
}

/** Fresh demo data, re-anchored so the sample "today" is the real current date. */
export const cloneSample = (): AppData => {
  const base = JSON.parse(JSON.stringify(sampleData)) as AppData;
  const today = todayIn(base.preferences.timezone || DEFAULT_TIME_ZONE);
  return shiftDates(base, daysBetween(DEMO_DATE, today));
};

function loadData(): AppData {
  try {
    const saved = localStorage.getItem(STORAGE_KEY);
    if (!saved) return cloneSample();
    const parsed = JSON.parse(saved) as Partial<AppData>;
    if (!Array.isArray(parsed.events) || !Array.isArray(parsed.tasks) || !Array.isArray(parsed.goals))
      return cloneSample();
    const preferences = { ...sampleData.preferences, ...parsed.preferences };
    // Saved data from before onboarding existed belongs to an existing user:
    // they go straight to the dashboard. Nothing else in their data changes.
    if (!preferences.guide)
      preferences.guide = { onboardingCompletedAt: new Date().toISOString() };
    return {
      ...parsed,
      events: parsed.events,
      tasks: parsed.tasks,
      goals: parsed.goals,
      preferences,
    } as AppData;
  } catch {
    return cloneSample();
  }
}

interface AppStoreValue extends AppData {
  /** Current instant (ms), refreshed every 30 seconds so time indicators stay live. */
  now: number;
  /** Today's date in the user's timezone. */
  today: string;
  /** Date shared by the calendar, planner and quick-add. */
  selectedDate: string;
  setSelectedDate: (date: string) => void;
  saveEvent: (event: Event) => void;
  deleteEvent: (id: string) => void;
  saveTask: (task: Task) => void;
  deleteTask: (id: string) => void;
  toggleTask: (id: string) => void;
  saveGoal: (goal: Goal) => void;
  deleteGoal: (id: string) => void;
  updatePreferences: (value: Partial<Preferences>) => void;
  markNotificationsSeen: (ids: string[]) => void;
  resetDemo: () => void;
}

const AppStore = createContext<AppStoreValue | null>(null);

export interface AppStoreOptions {
  /** Starting data (e.g. loaded from Supabase). Defaults to this browser's saved data. */
  initialData?: AppData;
  /** Save to localStorage. Off when the data lives in Supabase. */
  persistLocally?: boolean;
  /** Called after every change, with the new data. Used to sync to Supabase. */
  onDataChange?: (data: AppData) => void;
  /** Builds the data used by "Reset demo data" from the current data. */
  makeDemoData?: (current: AppData) => AppData;
}

export function AppStoreProvider({
  children,
  initialData,
  persistLocally = true,
  onDataChange,
  makeDemoData = cloneSample,
}: { children: ReactNode } & AppStoreOptions) {
  const [data, setData] = useState<AppData>(() => initialData ?? loadData());
  const onChangeRef = useRef(onDataChange);
  onChangeRef.current = onDataChange;
  const firstRender = useRef(true);
  const [now, setNow] = useState(() => Date.now());
  const today = todayIn(data.preferences.timezone, now);
  const [selectedDate, setSelectedDate] = useState(today);

  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), CLOCK_TICK_MS);
    return () => window.clearInterval(timer);
  }, []);

  useEffect(() => {
    if (persistLocally) {
      try {
        localStorage.setItem(STORAGE_KEY, JSON.stringify(data));
      } catch {
        /* storage may be unavailable */
      }
    }
    // The initial data is already where it came from; only report real changes.
    if (firstRender.current) firstRender.current = false;
    else onChangeRef.current?.(data);
  }, [data, persistLocally]);

  const value = useMemo<AppStoreValue>(
    () => ({
      ...data,
      now,
      today,
      selectedDate,
      setSelectedDate,
      saveEvent: (event) =>
        setData((d) => ({
          ...d,
          events: d.events.some((e) => e.id === event.id)
            ? d.events.map((e) => (e.id === event.id ? event : e))
            : [...d.events, event],
        })),
      deleteEvent: (id) => setData((d) => ({ ...d, events: d.events.filter((e) => e.id !== id) })),
      saveTask: (input) => {
        const task = normalizeTask(input);
        setData((d) => ({
          ...d,
          tasks: d.tasks.some((t) => t.id === task.id)
            ? d.tasks.map((t) => (t.id === task.id ? task : t))
            : [...d.tasks, task],
        }));
      },
      deleteTask: (id) => setData((d) => ({ ...d, tasks: d.tasks.filter((t) => t.id !== id) })),
      toggleTask: (id) =>
        setData((d) => ({
          ...d,
          tasks: d.tasks.map((t) => (t.id === id ? toggleCompletion(t) : t)),
        })),
      saveGoal: (goal) =>
        setData((d) => ({
          ...d,
          goals: d.goals.some((g) => g.id === goal.id)
            ? d.goals.map((g) => (g.id === goal.id ? goal : g))
            : [...d.goals, goal],
        })),
      deleteGoal: (id) =>
        setData((d) => ({
          ...d,
          goals: d.goals.filter((g) => g.id !== id),
          tasks: d.tasks.map((t) => (t.goalId === id ? { ...t, goalId: undefined } : t)),
        })),
      updatePreferences: (partial) =>
        setData((d) => ({ ...d, preferences: { ...d.preferences, ...partial } })),
      markNotificationsSeen: (ids) =>
        setData((d) => {
          const seen = new Set(d.seenNotifications ?? []);
          if (ids.every((id) => seen.has(id))) return d;
          ids.forEach((id) => seen.add(id));
          // Keep the list bounded; old ids no longer match anything.
          return { ...d, seenNotifications: [...seen].slice(-200) };
        }),
      resetDemo: () => {
        // Demo data replaces records only; onboarding and tour progress are kept.
        setData((d) => {
          const next = makeDemoData(d);
          return { ...next, preferences: { ...next.preferences, guide: d.preferences.guide } };
        });
        setSelectedDate(todayIn(sampleData.preferences.timezone));
      },
    }),
    [data, now, today, selectedDate, makeDemoData],
  );

  return <AppStore.Provider value={value}>{children}</AppStore.Provider>;
}

export const useAppStore = () => {
  const value = useContext(AppStore);
  if (!value) throw new Error("useAppStore must be used within AppStoreProvider");
  return value;
};
