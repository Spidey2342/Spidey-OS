export type CategoryId =
  | "study"
  | "teaching"
  | "work"
  | "business"
  | "growth"
  | "health"
  | "community"
  | "rest";
export type EventType = "hard" | "flexible";
export type TaskPriority = "high" | "medium" | "low";
export type TaskStatus =
  | "not-started"
  | "scheduled"
  | "in-progress"
  | "completed"
  | "postponed"
  | "cancelled";

export interface Category {
  id: CategoryId;
  name: string;
  colour: string;
}

export interface Recurrence {
  frequency: "none" | "daily" | "weekly" | "monthly" | "custom";
  days?: number[];
  seriesId?: string;
}

export interface Event {
  id: string;
  title: string;
  description: string;
  categoryId: CategoryId;
  startAt: string;
  endAt: string;
  eventType: EventType;
  status: "confirmed" | "draft";
  recurrence: Recurrence;
  reminder: number;
  createdAt: string;
}

export interface Task {
  id: string;
  title: string;
  description: string;
  categoryId: CategoryId;
  goalId?: string;
  priority: TaskPriority;
  status: TaskStatus;
  estimatedMinutes: number;
  dueAt?: string;
  scheduledStartAt?: string;
  scheduledEndAt?: string;
  createdAt: string;
  completedAt?: string;
}

export interface Goal {
  id: string;
  title: string;
  description: string;
  categoryId: CategoryId;
  startDate: string;
  targetDate: string;
  status: "active" | "completed" | "paused";
  createdAt: string;
}

/** First-run onboarding and product tour progress. Stored with the profile. */
export interface GuideState {
  /** Set once the onboarding screens are finished; the tour is optional and separate. */
  onboardingCompletedAt?: string;
  tutorialStatus?: "completed" | "skipped";
  /** Step of the full tour to resume from after skipping. */
  tutorialStep?: number;
  tutorialUpdatedAt?: string;
}

/** Account-wide settings for system notifications (device permission is separate). */
export interface NotificationSettings {
  eventReminders: boolean;
  taskReminders: boolean;
  /** HH:mm local times; may run overnight, e.g. 22:00–07:00. */
  quietHours: { enabled: boolean; start: string; end: string };
}

export interface Preferences {
  name: string;
  email: string;
  timezone: string;
  planningStart: string;
  planningEnd: string;
  weekStartsOn: 0 | 1;
  defaultEventReminder: number;
  defaultTaskReminder: number;
  preferredPeriod: "morning" | "afternoon" | "evening";
  /** In-app reminders in the notification centre. Native notifications are not implemented yet. */
  inAppReminders?: boolean;
  guide?: GuideState;
  notifications?: NotificationSettings;
}

export interface AppData {
  events: Event[];
  tasks: Task[];
  goals: Goal[];
  preferences: Preferences;
  /** Notification ids the user has already seen in the notification centre. */
  seenNotifications?: string[];
}
