import type { MainPage } from "../navigation/BottomNav";
import type { CategoryId } from "../../types";

export type AreaId = "dashboard" | "calendar" | "tasks" | "goals" | "planner" | "insights" | "profile";

/** Where a tour step happens: a main tab, optionally a sub-page. */
export interface TourView {
  page: MainPage;
  sub?: "goals" | "planner";
}

export interface TourStep {
  area: AreaId;
  view: TourView;
  /** CSS selector or finder for a real element; omitted for concept steps. */
  target?: string | (() => Element | null);
  title: string;
  body: string;
}

export const AREAS: { id: AreaId; title: string; summary: string }[] = [
  { id: "dashboard", title: "Dashboard", summary: "Briefing, timeline, next activity and free time" },
  { id: "calendar", title: "Calendar", summary: "Views, events, repeats, commitments and conflicts" },
  { id: "tasks", title: "Tasks", summary: "Priorities, deadlines, statuses and completing work" },
  { id: "goals", title: "Goals", summary: "Linking tasks and automatic progress" },
  { id: "planner", title: "Smart Planner", summary: "Suggested and manual scheduling" },
  { id: "insights", title: "Insights", summary: "Weekly workload, completion and categories" },
  { id: "profile", title: "Profile & notifications", summary: "Preferences, reminders and help" },
];

/** Finds the section on a page whose heading reads `heading`. */
const sectionTitled = (page: string, heading: string) => () =>
  [...document.querySelectorAll(`.${page} section`)].find(
    (s) => s.querySelector(".section-heading h2")?.textContent?.trim() === heading,
  ) ?? null;

const HOME: TourView = { page: "home" };
const CALENDAR: TourView = { page: "calendar" };
const TASKS: TourView = { page: "tasks" };
const GOALS: TourView = { page: "tasks", sub: "goals" };
const PLANNER: TourView = { page: "tasks", sub: "planner" };
const INSIGHTS: TourView = { page: "insights" };
const PROFILE: TourView = { page: "profile" };

export const TOUR_STEPS: TourStep[] = [
  // Dashboard
  {
    area: "dashboard",
    view: HOME,
    target: ".home-page .overview-card",
    title: "Today in four numbers",
    body: "Items scheduled today, tasks still open, free time left in your planning hours, and how heavy the day is.",
  },
  {
    area: "dashboard",
    view: HOME,
    target: ".home-page .briefing",
    title: "Your daily briefing",
    body: "A short summary written from your real schedule. The recommendation opens the Smart Planner for your most urgent unscheduled task.",
  },
  {
    area: "dashboard",
    view: HOME,
    target: () => document.querySelector(".home-page .section-kicker")?.closest("section") ?? null,
    title: "Next activity",
    body: "Whatever is happening now or next, with a countdown. Tap it to open the event or task. It appears once something is on your schedule.",
  },
  {
    area: "dashboard",
    view: HOME,
    target: ".home-page .timeline",
    title: "Schedule timeline and free time",
    body: "Events and scheduled tasks across your planning hours. The teal line is now, and dashed Available blocks are free gaps of 30 minutes or more.",
  },
  {
    area: "dashboard",
    view: HOME,
    target: ".home-page .tasks-preview",
    title: "Upcoming tasks",
    body: "Your most urgent open tasks. Tick one to complete it, or choose See all for the full list.",
  },
  // Calendar
  {
    area: "calendar",
    view: CALENDAR,
    target: ".calendar-page .view-tabs",
    title: "Day, week and month",
    body: "Switch views at any time. All three share the same selected date, so you never lose your place.",
  },
  {
    area: "calendar",
    view: CALENDAR,
    target: ".calendar-page .month-nav",
    title: "Move through time",
    body: "The arrows step by a day, a week or a month depending on the view. Today brings you straight back.",
  },
  {
    area: "calendar",
    view: CALENDAR,
    target: ".fab",
    title: "Create events",
    body: "Use + and choose New event. In day view you can also tap an empty hour to start an event at that time.",
  },
  {
    area: "calendar",
    view: CALENDAR,
    title: "Recurring events",
    body: "In the event form, set Recurrence to daily, weekly or monthly. Each occurrence is saved separately, so you can change one without touching the rest.",
  },
  {
    area: "calendar",
    view: CALENDAR,
    title: "Hard or flexible commitments",
    body: "Hard commitments, like classes or meetings, are never moved automatically. Flexible activities can be rescheduled, but only with your approval.",
  },
  {
    area: "calendar",
    view: CALENDAR,
    title: "Scheduling conflicts",
    body: "If a new event overlaps a commitment, Spidey OS stops and shows genuinely free alternatives of the same length. Drafts never block time.",
  },
  // Tasks
  {
    area: "tasks",
    view: TASKS,
    target: ".fab",
    title: "Create a task",
    body: "Use + and choose New task. Give it a priority, a deadline and an estimated duration, and optionally link it to a goal.",
  },
  {
    area: "tasks",
    view: TASKS,
    target: ".tasks-page .task-tabs",
    title: "Today, upcoming, overdue, completed",
    body: "Tasks sort themselves into these tabs from their deadlines and scheduled times. Overdue means the deadline has passed.",
  },
  {
    area: "tasks",
    view: TASKS,
    target: ".tasks-page .filter-chips",
    title: "Find what you need",
    body: "Filter by category here, search from the top, and use the sliders icon to filter by priority or status.",
  },
  {
    area: "tasks",
    view: TASKS,
    title: "Deadlines versus scheduled times",
    body: "The deadline is when a task must be done. The scheduled time is when you plan to work on it. A task can have a deadline without being scheduled yet.",
  },
  {
    area: "tasks",
    view: TASKS,
    target: () => document.querySelector(".tasks-page .task-list") ?? document.querySelector(".tasks-page .task-section"),
    title: "Priorities and statuses",
    body: "Each task shows its priority and status: not started, scheduled, in progress, completed, postponed or cancelled.",
  },
  {
    area: "tasks",
    view: TASKS,
    target: () => document.querySelector(".tasks-page .task-list") ?? document.querySelector(".tasks-page .task-section"),
    title: "Complete or postpone",
    body: "Tick a task to complete it, which updates goals and insights. To postpone, open it and change the status: its slot is freed and its deadline kept.",
  },
  // Goals
  {
    area: "goals",
    view: GOALS,
    target: ".goals-page .wide-add",
    title: "Create goals",
    body: "Goals hold bigger outcomes, like finishing a course or launching a project, with a start and target date.",
  },
  {
    area: "goals",
    view: GOALS,
    target: () => document.querySelector(".goals-page .goal-card") ?? document.querySelector(".goals-page .goal-tabs"),
    title: "Link tasks to goals",
    body: "In any task, pick a goal under Goal (optional). Linked tasks are listed on the goal's card.",
  },
  {
    area: "goals",
    view: GOALS,
    target: () => document.querySelector(".goals-page .goal-card .progress") ?? document.querySelector(".goals-page .goal-card"),
    title: "Progress updates itself",
    body: "Progress is the share of linked tasks you've completed. Cancelled tasks don't count against you.",
  },
  // Smart Planner
  {
    area: "planner",
    view: PLANNER,
    target: ".planner-page .view-tabs",
    title: "Suggestions or manual",
    body: "Suggestions finds the best slots before the deadline, preferring your favourite time of day. Manual lets you pick the day yourself. Both use the same rules.",
  },
  {
    area: "planner",
    view: PLANNER,
    target: ".planner-page .planner-form",
    title: "Choose a task and a day",
    body: "Pick the task to schedule. In manual mode, choose a day and time of day to search.",
  },
  {
    area: "planner",
    view: PLANNER,
    // The whole section, so the step still points somewhere when no slot is left today.
    target: () => document.querySelector(".planner-page .planner-slots")?.closest("section") ?? null,
    title: "Only genuinely free slots",
    body: "Every slot fits the task's full duration inside your planning hours, before its deadline, without overlapping events or other tasks.",
  },
  {
    area: "planner",
    view: PLANNER,
    target: ".planner-page .schedule-preview",
    title: "Review before you accept",
    body: "The preview shows the slot in the shape of your day. Conflicts are checked again the moment you accept, so nothing is double-booked.",
  },
  {
    area: "planner",
    view: PLANNER,
    target: ".planner-page .planner-footer",
    title: "Accept, or walk away",
    body: "Accepting updates the task, calendar and dashboard together. Going back changes nothing.",
  },
  // Insights
  {
    area: "insights",
    view: INSIGHTS,
    target: ".insights-page .insight-summary",
    title: "Your week in numbers",
    body: "Planned hours, tasks completed and tasks postponed this week, all from your real data.",
  },
  {
    area: "insights",
    view: INSIGHTS,
    target: () => document.querySelector(".insights-page .workload-chart") ?? document.querySelector(".insights-page .insight-summary"),
    title: "Weekly workload",
    body: "How much time is booked each day, so you can spot overloaded days early and move flexible work.",
  },
  {
    area: "insights",
    view: INSIGHTS,
    target: () => document.querySelector(".insights-page .category-bars") ?? document.querySelector(".insights-page .insight-summary"),
    title: "Category breakdown",
    body: "Where your time goes by category. Useful for checking that rest and health get their share.",
  },
  // Profile and notifications
  {
    area: "profile",
    view: HOME,
    target: ".home-page .notification",
    title: "Notification centre",
    body: "Events starting soon, deadlines, overdue tasks and conflicts appear here. The badge counts what you haven't seen.",
  },
  {
    area: "profile",
    view: PROFILE,
    target: sectionTitled("profile-page", "Scheduling preferences"),
    title: "Preferences",
    body: "Your timezone, planning hours, preferred time of day and week start shape every suggestion the planner makes.",
  },
  {
    area: "profile",
    view: PROFILE,
    target: sectionTitled("profile-page", "Reminders"),
    title: "Reminders",
    body: "Choose default reminders, set quiet hours, and turn on notifications for this phone or browser.",
  },
  {
    area: "profile",
    view: PROFILE,
    target: sectionTitled("profile-page", "Help & guide"),
    title: "Help whenever you need it",
    body: "Replay this tour, open a guide for one feature, or look up a term. You're ready to go.",
  },
];

export const stepsForArea = (area: AreaId) => TOUR_STEPS.filter((s) => s.area === area);

export const CATEGORY_NOTES: Record<CategoryId, string> = {
  study: "Courses, revision and learning",
  teaching: "Classes, preparation and marking",
  work: "Your job, meetings and deliverables",
  business: "Ventures, clients and operations",
  growth: "Reading, skills and reflection",
  health: "Exercise, sleep and appointments",
  community: "Family, friends, church and service",
  rest: "Downtime, breaks and recovery",
};

export const GLOSSARY: { term: string; meaning: string }[] = [
  { term: "Event", meaning: "Something that happens at a fixed time, like a class or meeting. It occupies your calendar." },
  { term: "Task", meaning: "Something you need to do, with an estimated duration and usually a deadline." },
  { term: "Deadline", meaning: "When a task must be finished. The planner never schedules work past it." },
  { term: "Scheduled time", meaning: "The slot you've set aside to work on a task. It is separate from the deadline." },
  { term: "Hard commitment", meaning: "An event that is never moved automatically, such as an exam or client call." },
  { term: "Flexible activity", meaning: "An event that can be rescheduled, but only with your approval." },
  { term: "Draft", meaning: "An event saved for later that doesn't block time or cause conflicts." },
  { term: "Conflict", meaning: "Two commitments overlapping. Back-to-back items are not conflicts." },
  { term: "Planning hours", meaning: "The part of the day the planner may use, such as 07:00–21:00." },
  { term: "Free time", meaning: "Gaps inside your planning hours with no event or scheduled task." },
  { term: "Postponed", meaning: "A task set aside for now. Its slot is released and its deadline kept." },
  { term: "Goal progress", meaning: "The share of a goal's linked tasks that are completed, excluding cancelled ones." },
  { term: "Workload", meaning: "How much of a day's planning hours are booked: Clear, Light, Moderate or Heavy." },
];

export const QUICK_GUIDE: { title: string; points: string[] }[] = [
  {
    title: "Events",
    points: [
      "Use events for anything that happens at a set time.",
      "Mark fixed things as hard commitments and movable ones as flexible.",
      "Repeat events daily, weekly or monthly from the event form.",
    ],
  },
  {
    title: "Tasks",
    points: [
      "Give every task a deadline and an honest duration estimate.",
      "Turn on Schedule to have Spidey OS find a free slot before the deadline.",
      "Tick tasks off as you finish them; postpone instead of deleting.",
    ],
  },
  {
    title: "Goals",
    points: [
      "Create a goal for each bigger outcome you're working toward.",
      "Link tasks to it; progress updates as you complete them.",
    ],
  },
  {
    title: "Scheduling",
    points: [
      "The Smart Planner only offers slots inside your planning hours that fit the full duration.",
      "Nothing is ever placed over an event or another scheduled task.",
      "Hard commitments are never moved without you.",
    ],
  },
];
