import {
  Bell,
  ChevronRight,
  Clock,
  BookOpen,
  Cloud,
  Compass,
  Download,
  HelpCircle,
  ListChecks,
  LogOut,
  RotateCcw,
  Settings2,
  UserRound,
} from "lucide-react";
import { useState } from "react";
import type { GuideRequest } from "../App";
import { useCloud } from "../components/cloud/CloudGate";
import { AREAS, GLOSSARY, QUICK_GUIDE, TOUR_STEPS } from "../components/guide/guideContent";
import { useGuide } from "../components/guide/useGuide";
import { Button, Card, Input, Select, Sheet } from "../components/ui";
import { wallDateTime } from "../services/scheduling";
import { TIMEZONES } from "../data/timezones";
import { useAppStore } from "../store/AppStore";

const EVENT_REMINDERS = [0, 10, 15, 30, 60];
const TASK_REMINDERS = [0, 30, 60, 120, 240, 1440];

const reminderLabel = (minutes: number) =>
  minutes === 0
    ? "No reminder"
    : minutes < 60
      ? `${minutes} minutes before`
      : minutes === 60
        ? "1 hour before"
        : minutes === 1440
          ? "1 day before"
          : `${minutes / 60} hours before`;

type HelpSheet = "features" | "glossary" | "quick" | null;

export function ProfilePage({ startGuide }: { startGuide: (request: GuideRequest) => void }) {
  const store = useAppStore();
  const { guide } = useGuide();
  const [helpSheet, setHelpSheet] = useState<HelpSheet>(null);
  const resumeStep =
    guide?.tutorialStatus === "skipped" && guide.tutorialStep !== undefined ? guide.tutorialStep : null;
  const tourLabel =
    guide?.tutorialStatus === "completed"
      ? "Completed · replay any time"
      : resumeStep !== null
        ? `Skipped at step ${resumeStep + 1} of ${TOUR_STEPS.length}`
        : `${TOUR_STEPS.length} short steps across the app`;
  const openGuide = (request: GuideRequest) => {
    setHelpSheet(null);
    startGuide(request);
  };
  const cloud = useCloud();
  const { preferences, updatePreferences, resetDemo } = store;
  const [name, setName] = useState(preferences.name);
  const [planningStart, setPlanningStart] = useState(preferences.planningStart);
  const [planningEnd, setPlanningEnd] = useState(preferences.planningEnd);
  const [remindersOpen, setRemindersOpen] = useState(false);
  const [saved, setSaved] = useState(false);
  const remindersOn = preferences.inAppReminders !== false;

  // Planning hours are only stored when the range is valid, so the engine never sees bad input.
  const hoursValid = (() => {
    const s = wallDateTime(store.today, planningStart, preferences.timezone);
    const e = wallDateTime(store.today, planningEnd, preferences.timezone);
    return s !== null && e !== null && e > s;
  })();
  const changeHours = (start: string, end: string) => {
    setPlanningStart(start);
    setPlanningEnd(end);
    const s = wallDateTime(store.today, start, preferences.timezone);
    const e = wallDateTime(store.today, end, preferences.timezone);
    if (s !== null && e !== null && e > s) updatePreferences({ planningStart: start, planningEnd: end });
  };

  const exportData = () => {
    const { events, tasks, goals, preferences: prefs } = store;
    const blob = new Blob([JSON.stringify({ events, tasks, goals, preferences: prefs }, null, 2)], {
      type: "application/json",
    });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = `spidey-os-${store.today}.json`;
    link.click();
    URL.revokeObjectURL(url);
  };

  const timezones = TIMEZONES.includes(preferences.timezone)
    ? TIMEZONES
    : [preferences.timezone, ...TIMEZONES];

  return (
    <main className="page profile-page">
      <header className="page-header">
        <div>
          <h1>Profile</h1>
          <p>Preferences and routines</p>
        </div>
      </header>
      <Card className="profile-card">
        <div className="avatar large">{preferences.name.slice(0, 2).toUpperCase()}</div>
        <div>
          <h2>{preferences.name}</h2>
          <p>{preferences.email}</p>
          <small>{cloud ? "Synced to your account" : "Personal prototype · local data"}</small>
        </div>
      </Card>
      <section>
        <div className="section-heading">
          <h2>Personal information</h2>
        </div>
        <Card className="settings-card">
          <Input
            label="Name"
            value={name}
            error={!name.trim() ? "Enter a name" : undefined}
            onChange={(e) => {
              setName(e.target.value);
              setSaved(false);
            }}
          />
          <Input
            label={cloud ? "Email · your sign-in address" : "Email · unavailable in this prototype"}
            value={preferences.email}
            disabled
          />
          <Button
            disabled={!name.trim() || name.trim() === preferences.name}
            onClick={() => {
              updatePreferences({ name: name.trim() });
              setSaved(true);
            }}
          >
            {saved ? "Profile saved" : "Save profile"}
          </Button>
        </Card>
      </section>
      <section>
        <div className="section-heading">
          <h2>Scheduling preferences</h2>
        </div>
        <Card className="settings-card">
          <Select
            label="Timezone"
            value={preferences.timezone}
            onChange={(e) => updatePreferences({ timezone: e.target.value })}
          >
            {timezones.map((zone) => (
              <option key={zone}>{zone}</option>
            ))}
          </Select>
          <div className="form-grid">
            <Input
              label="Planning starts"
              type="time"
              value={planningStart}
              onChange={(e) => changeHours(e.target.value, planningEnd)}
            />
            <Input
              label="Planning ends"
              type="time"
              value={planningEnd}
              error={hoursValid ? undefined : "End must be after start"}
              onChange={(e) => changeHours(planningStart, e.target.value)}
            />
          </div>
          <Select
            label="Preferred work period"
            value={preferences.preferredPeriod}
            onChange={(e) =>
              updatePreferences({
                preferredPeriod: e.target.value as typeof preferences.preferredPeriod,
              })
            }
          >
            <option value="morning">Morning</option>
            <option value="afternoon">Afternoon</option>
            <option value="evening">Evening</option>
          </Select>
          <Select
            label="Week starts on"
            value={preferences.weekStartsOn}
            onChange={(e) => updatePreferences({ weekStartsOn: Number(e.target.value) as 0 | 1 })}
          >
            <option value={1}>Monday</option>
            <option value={0}>Sunday</option>
          </Select>
        </Card>
      </section>
      <section>
        <div className="section-heading">
          <h2>Reminders</h2>
        </div>
        <Card className="menu-list">
          <button onClick={() => setRemindersOpen(true)}>
            <Bell />
            <span>
              <strong>In-app reminders</strong>
              <small>{remindersOn ? "On · shown in the notification centre" : "Off"}</small>
            </span>
            <ChevronRight />
          </button>
          <button onClick={() => setRemindersOpen(true)}>
            <Clock />
            <span>
              <strong>Default reminders</strong>
              <small>
                Events: {reminderLabel(preferences.defaultEventReminder).toLowerCase()} · Tasks:{" "}
                {reminderLabel(preferences.defaultTaskReminder).toLowerCase()}
              </small>
            </span>
            <ChevronRight />
          </button>
        </Card>
      </section>
      <section>
        <div className="section-heading">
          <h2>Application</h2>
        </div>
        <Card className="menu-list">
          <button disabled>
            <Settings2 />
            <span>
              <strong>Category management</strong>
              <small>Unavailable in this prototype</small>
            </span>
            <ChevronRight />
          </button>
          <button onClick={exportData}>
            <Download />
            <span>
              <strong>Data export</strong>
              <small>Download your local data as JSON</small>
            </span>
            <ChevronRight />
          </button>
        </Card>
      </section>
      <section>
        <div className="section-heading">
          <h2>Help & guide</h2>
        </div>
        <Card className="menu-list">
          {resumeStep !== null && (
            <button onClick={() => openGuide("resume")}>
              <Compass />
              <span>
                <strong>Resume the tour</strong>
                <small>Continue from step {resumeStep + 1}</small>
              </span>
              <ChevronRight />
            </button>
          )}
          <button onClick={() => openGuide("full")}>
            <Compass />
            <span>
              <strong>{resumeStep !== null ? "Restart the tour" : "Take the tour"}</strong>
              <small>{tourLabel}</small>
            </span>
            <ChevronRight />
          </button>
          <button onClick={() => setHelpSheet("features")}>
            <ListChecks />
            <span>
              <strong>Feature guides</strong>
              <small>A short walkthrough of one area</small>
            </span>
            <ChevronRight />
          </button>
          <button onClick={() => setHelpSheet("quick")}>
            <BookOpen />
            <span>
              <strong>Quick guide</strong>
              <small>Tasks, events, goals and scheduling</small>
            </span>
            <ChevronRight />
          </button>
          <button onClick={() => setHelpSheet("glossary")}>
            <HelpCircle />
            <span>
              <strong>Glossary</strong>
              <small>What the key terms mean</small>
            </span>
            <ChevronRight />
          </button>
        </Card>
      </section>
      {cloud && (
        <section>
          <div className="section-heading">
            <h2>Account</h2>
          </div>
          <Card className="menu-list">
            <button onClick={cloud.retry} disabled={cloud.status !== "error"}>
              <Cloud />
              <span>
                <strong>
                  {cloud.status === "saved"
                    ? "All changes saved"
                    : cloud.status === "saving"
                      ? "Saving changes…"
                      : "Changes not saved · tap to retry"}
                </strong>
                <small>{cloud.status === "error" ? cloud.error : `Signed in as ${cloud.email}`}</small>
              </span>
            </button>
            <button onClick={() => void cloud.signOut()}>
              <LogOut />
              <span>
                <strong>Sign out</strong>
                <small>Your data stays in your account</small>
              </span>
              <ChevronRight />
            </button>
          </Card>
        </section>
      )}
      {/* Signed-in accounts hold real data only; demo data exists only in local mode. */}
      {!cloud && (
        <Button variant="secondary" className="reset-button" onClick={resetDemo}>
          <RotateCcw size={17} /> Reset demo data
        </Button>
      )}
      <p className="prototype-note">
        <UserRound size={15} />{" "}
        {cloud
          ? "Native notification settings will be available after Capacitor integration."
          : "Account and native notification settings will be available after backend and Capacitor integration."}
      </p>
      {helpSheet === "features" && (
        <Sheet title="Feature guides" onClose={() => setHelpSheet(null)}>
          <ul className="guide-list">
            {AREAS.map((area) => (
              <li key={area.id}>
                <button onClick={() => openGuide(area.id)}>
                  <span>
                    <strong>{area.title}</strong>
                    <small>{area.summary}</small>
                  </span>
                  <ChevronRight size={18} />
                </button>
              </li>
            ))}
          </ul>
        </Sheet>
      )}
      {helpSheet === "quick" && (
        <Sheet title="Quick guide" onClose={() => setHelpSheet(null)}>
          <div className="quick-guide">
            {QUICK_GUIDE.map((section) => (
              <section key={section.title}>
                <h3>{section.title}</h3>
                <ul>
                  {section.points.map((point) => (
                    <li key={point}>{point}</li>
                  ))}
                </ul>
              </section>
            ))}
          </div>
        </Sheet>
      )}
      {helpSheet === "glossary" && (
        <Sheet title="Glossary" onClose={() => setHelpSheet(null)}>
          <dl className="glossary">
            {GLOSSARY.map((item) => (
              <div key={item.term}>
                <dt>{item.term}</dt>
                <dd>{item.meaning}</dd>
              </div>
            ))}
          </dl>
        </Sheet>
      )}
      {remindersOpen && (
        <Sheet
          title="Reminders"
          onClose={() => setRemindersOpen(false)}
          footer={<Button onClick={() => setRemindersOpen(false)}>Done</Button>}
        >
          <label className="switch-row">
            <span>
              <strong>In-app reminders</strong>
              <small>Upcoming events and deadlines in the notification centre</small>
            </span>
            <input
              type="checkbox"
              checked={remindersOn}
              onChange={(e) => updatePreferences({ inAppReminders: e.target.checked })}
            />
          </label>
          <Select
            label="Default event reminder"
            value={preferences.defaultEventReminder}
            onChange={(e) => updatePreferences({ defaultEventReminder: Number(e.target.value) })}
          >
            {[...new Set([...EVENT_REMINDERS, preferences.defaultEventReminder])]
              .sort((a, b) => a - b)
              .map((m) => (
                <option key={m} value={m}>
                  {reminderLabel(m)}
                </option>
              ))}
          </Select>
          <Select
            label="Task deadline reminder"
            value={preferences.defaultTaskReminder}
            onChange={(e) => updatePreferences({ defaultTaskReminder: Number(e.target.value) })}
          >
            {[...new Set([...TASK_REMINDERS, preferences.defaultTaskReminder])]
              .sort((a, b) => a - b)
              .map((m) => (
                <option key={m} value={m}>
                  {reminderLabel(m)}
                </option>
              ))}
          </Select>
          <p className="muted">
            Reminders appear inside the app only. Native device notifications are not implemented
            yet.
          </p>
        </Sheet>
      )}
    </main>
  );
}
