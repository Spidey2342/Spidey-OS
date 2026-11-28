import { CalendarPlus, CheckSquare2, Plus, Target, X } from "lucide-react";
import { useState } from "react";
import { EventForm, type EventDefaults } from "./components/forms/EventForm";
import { GoalForm } from "./components/forms/GoalForm";
import { TaskForm } from "./components/forms/TaskForm";
import { CloudGate } from "./components/cloud/CloudGate";
import {
  stepsForArea,
  TOUR_STEPS,
  type AreaId,
  type TourStep,
  type TourView,
} from "./components/guide/guideContent";
import { Tour } from "./components/guide/Tour";
import { useGuide } from "./components/guide/useGuide";
import { Onboarding } from "./components/onboarding/Onboarding";
import { useBackHandler } from "./lib/backStack";
import { NotificationsProvider } from "./notifications/NotificationsProvider";
import type { ReminderRoute } from "./notifications/planner";
import { BottomNav, type MainPage } from "./components/navigation/BottomNav";
import { shouldPlayIntro, SplashScreen } from "./components/splash/SplashScreen";
import { AppStoreProvider, useAppStore } from "./store/AppStore";
import type { Event, Goal, Task } from "./types";
import { HomePage } from "./pages/HomePage";
import { CalendarPage } from "./pages/CalendarPage";
import { TasksPage } from "./pages/TasksPage";
import { GoalsPage } from "./pages/GoalsPage";
import { PlannerPage } from "./pages/PlannerPage";
import { InsightsPage } from "./pages/InsightsPage";
import { ProfilePage } from "./pages/ProfilePage";

type SubPage = "goals" | "planner" | null;

interface EventFormState {
  initial?: Event;
  defaults?: EventDefaults;
}

interface TaskFormState {
  /** Saved task being edited. */
  initial?: Task;
  /** Unsaved form state restored after visiting the planner. */
  draft?: Task;
  scheduleRequested?: boolean;
}

interface PlannerState {
  task?: Task;
  /** Set when the planner was opened from the task form; the form is restored afterwards. */
  fromForm?: TaskFormState;
}

/** "full" restarts the tour, "resume" continues a skipped one, an area opens one guide. */
export type GuideRequest = "full" | "resume" | AreaId;

interface TourState {
  steps: TourStep[];
  start: number;
  mode: "full" | "area";
}

function SpideyApp() {
  const { selectedDate, today, events, tasks } = useAppStore();
  const guide = useGuide();
  const [tour, setTour] = useState<TourState | null>(null);
  const [page, setPage] = useState<MainPage>("home");
  const [subPage, setSubPage] = useState<SubPage>(null);
  const [quickAdd, setQuickAdd] = useState(false);
  const [eventForm, setEventForm] = useState<EventFormState | null>(null);
  const [taskForm, setTaskForm] = useState<TaskFormState | null>(null);
  const [goalForm, setGoalForm] = useState<Goal | "new" | null>(null);
  const [planner, setPlanner] = useState<PlannerState>({});

  const navigate = (next: MainPage) => {
    setPage(next);
    setSubPage(null);
    window.scrollTo({ top: 0, behavior: "smooth" });
  };
  const openEvent = (event: Event) => setEventForm({ initial: event });
  const createEvent = (date?: string, time?: string) =>
    setEventForm({
      defaults: { date: date ?? (page === "calendar" ? selectedDate : today), time },
    });
  const openTask = (task: Task) => setTaskForm({ initial: task });

  /** Planner for a saved task (or no task): accepting saves immediately. */
  const openPlanner = (task?: Task) => {
    setPlanner({ task });
    setSubPage("planner");
    setTaskForm(null);
    window.scrollTo(0, 0);
  };
  /** Planner from the task form: the form's unsaved state is kept and restored. */
  const openPlannerFromForm =
    (form: TaskFormState) => (draft: Task, scheduleRequested: boolean) => {
      setPlanner({ task: draft, fromForm: { initial: form.initial, draft, scheduleRequested } });
      setSubPage("planner");
      setTaskForm(null);
      window.scrollTo(0, 0);
    };
  const closePlanner = () => {
    setSubPage(null);
    // Rejecting a slot changes nothing: return to the form exactly as it was.
    if (planner.fromForm) setTaskForm(planner.fromForm);
    setPlanner({});
  };

  /** Puts the app on the screen a tour step explains, closing anything in the way. */
  const showView = (view: TourView) => {
    setQuickAdd(false);
    setEventForm(null);
    setTaskForm(null);
    setGoalForm(null);
    const nextSub = view.sub ?? null;
    const changed = view.page !== page || nextSub !== subPage;
    if (view.sub === "planner" && subPage !== "planner") setPlanner({});
    setPage(view.page);
    setSubPage(nextSub);
    if (changed) window.scrollTo(0, 0);
  };

  /** Opens the event or task a tapped notification points to, if it still exists. */
  const openRoute = (route: ReminderRoute) => {
    setTour(null);
    setQuickAdd(false);
    if (route.kind === "event") {
      const event = events.find((e) => e.id === route.id);
      if (event) {
        setPage("calendar");
        setSubPage(null);
        setEventForm({ initial: event });
      }
    } else {
      const task = tasks.find((t) => t.id === route.id);
      if (task) {
        setPage("tasks");
        setSubPage(null);
        setTaskForm({ initial: task });
      }
    }
  };

  const startGuide = (request: GuideRequest) => {
    if (request === "full" || request === "resume") {
      const start = request === "resume" ? (guide.guide?.tutorialStep ?? 0) : 0;
      setTour({ steps: TOUR_STEPS, start, mode: "full" });
    } else {
      setTour({ steps: stepsForArea(request), start: 0, mode: "area" });
    }
  };

  const closeTour = (result: "finished" | "skipped", index: number) => {
    // Only the full tour records completion; single-feature guides are just help.
    if (tour?.mode === "full") {
      if (result === "finished") guide.tourFinished();
      else guide.tourSkipped(index);
    }
    setTour(null);
  };

  // Back button / gesture: close the newest layer first. While the tour runs it owns
  // Back (it skips the tour), so screen layers wait until it ends.
  const inApp = guide.onboarded && !tour;
  useBackHandler(inApp && page !== "home", () => navigate("home"));
  useBackHandler(inApp && !!subPage, () => (subPage === "planner" ? closePlanner() : setSubPage(null)));
  useBackHandler(inApp && quickAdd, () => setQuickAdd(false));

  // New users set up their workspace first; the tour is offered at the end.
  if (!guide.onboarded)
    return (
      <Onboarding
        onFinish={(setup, takeTour) => {
          guide.completeOnboarding(setup);
          setPage("home");
          setSubPage(null);
          if (takeTour) setTour({ steps: TOUR_STEPS, start: 0, mode: "full" });
        }}
      />
    );

  const content =
    subPage === "goals" ? (
      <GoalsPage
        back={() => setSubPage(null)}
        createGoal={() => setGoalForm("new")}
        editGoal={setGoalForm}
      />
    ) : subPage === "planner" ? (
      <PlannerPage
        initialTask={planner.task}
        returnToForm={!!planner.fromForm}
        back={closePlanner}
        onPick={(picked) => {
          setSubPage(null);
          setTaskForm({
            initial: planner.fromForm?.initial,
            draft: picked,
            scheduleRequested: true,
          });
          setPlanner({});
        }}
        onScheduled={() => {
          setSubPage(null);
          setPlanner({});
          setPage("tasks");
        }}
      />
    ) : page === "home" ? (
      <HomePage
        openEvent={openEvent}
        openTask={openTask}
        openPlanner={openPlanner}
        goTasks={() => navigate("tasks")}
      />
    ) : page === "calendar" ? (
      <CalendarPage openEvent={openEvent} openTask={openTask} createEvent={createEvent} />
    ) : page === "tasks" ? (
      <TasksPage
        openTask={openTask}
        openPlanner={openPlanner}
        openGoals={() => setSubPage("goals")}
      />
    ) : page === "insights" ? (
      <InsightsPage />
    ) : (
      <ProfilePage startGuide={startGuide} />
    );

  return (
    <NotificationsProvider onOpen={openRoute}>
      <div className="app-shell">
        {content}
        {!subPage && (
          <button
            className={`fab ${quickAdd ? "open" : ""}`}
            onClick={() => setQuickAdd((v) => !v)}
            aria-label="Quick add"
          >
            {quickAdd ? <X /> : <Plus />}
          </button>
        )}
        {quickAdd && (
          <div className="quick-add">
            <button
              onClick={() => {
                createEvent();
                setQuickAdd(false);
              }}
            >
              <CalendarPlus /> New event
            </button>
            <button
              onClick={() => {
                setTaskForm({});
                setQuickAdd(false);
              }}
            >
              <CheckSquare2 /> New task
            </button>
            <button
              onClick={() => {
                setGoalForm("new");
                setQuickAdd(false);
              }}
            >
              <Target /> New goal
            </button>
          </div>
        )}
        {!subPage && <BottomNav active={page} onChange={navigate} />}
        {eventForm && (
          <EventForm
            initial={eventForm.initial}
            defaults={eventForm.defaults}
            onClose={() => setEventForm(null)}
          />
        )}
        {taskForm && (
          <TaskForm
            initial={taskForm.initial}
            draft={taskForm.draft}
            scheduleRequested={taskForm.scheduleRequested}
            onClose={() => setTaskForm(null)}
            openPlanner={openPlannerFromForm(taskForm)}
          />
        )}
        {goalForm && (
          <GoalForm
            initial={goalForm === "new" ? undefined : goalForm}
            onClose={() => setGoalForm(null)}
          />
        )}
        {tour && (
          <Tour
            key={`${tour.mode}-${tour.steps[0]?.area}-${tour.start}`}
            steps={tour.steps}
            startIndex={tour.start}
            mode={tour.mode}
            navigate={showView}
            onClose={closeTour}
          />
        )}
      </div>
    </NotificationsProvider>
  );
}

export default function App() {
  // Decided once per load; in-app navigation never re-mounts App, so the intro
  // cannot replay while the app is in use.
  const [intro, setIntro] = useState(shouldPlayIntro);
  return (
    <>
      {/* Local mode renders the store as before; Supabase mode signs in and syncs first. */}
      <CloudGate>
        {(storeOptions) => (
          <AppStoreProvider {...storeOptions}>
            <SpideyApp />
          </AppStoreProvider>
        )}
      </CloudGate>
      {intro && <SplashScreen onFinish={() => setIntro(false)} />}
    </>
  );
}
