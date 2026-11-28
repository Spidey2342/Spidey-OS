import {
  ArrowLeft,
  ArrowRight,
  BarChart3,
  Bell,
  CalendarDays,
  CheckSquare2,
  Compass,
  Sparkles,
  Target,
} from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { categories } from "../../data/sampleData";
import { TIMEZONES } from "../../data/timezones";
import { wallDateTime } from "../../services/scheduling";
import { useAppStore } from "../../store/AppStore";
import type { Preferences } from "../../types";
import { CATEGORY_NOTES } from "../guide/guideContent";
import { SpideyMark } from "../splash/SpideyMark";
import { useBackHandler } from "../../lib/backStack";
import { Button, Input, Select } from "../ui";
import "./onboarding.css";

const STEPS = ["Welcome", "Workspace", "Categories", "Ready"] as const;

const deviceZone = (() => {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone;
  } catch {
    return undefined;
  }
})();

const hoursBetween = (start: string, end: string) => {
  const [sh, sm] = start.split(":").map(Number);
  const [eh, em] = end.split(":").map(Number);
  return (eh * 60 + em - (sh * 60 + sm)) / 60;
};

/**
 * First-run setup. Saves the workspace settings and marks onboarding complete
 * either way; the tour that may follow is optional.
 */
export function Onboarding({ onFinish }: { onFinish: (setup: Partial<Preferences>, tour: boolean) => void }) {
  const { preferences, today } = useAppStore();
  const [step, setStep] = useState(0);
  const [name, setName] = useState(preferences.name);
  const [timezone, setTimezone] = useState(preferences.timezone || "Africa/Accra");
  const [planningStart, setPlanningStart] = useState(preferences.planningStart);
  const [planningEnd, setPlanningEnd] = useState(preferences.planningEnd);
  const [weekStartsOn, setWeekStartsOn] = useState<0 | 1>(preferences.weekStartsOn);
  const [nameError, setNameError] = useState("");
  const headingRef = useRef<HTMLHeadingElement>(null);

  const startMs = wallDateTime(today, planningStart, timezone);
  const endMs = wallDateTime(today, planningEnd, timezone);
  const hoursValid = startMs !== null && endMs !== null && endMs > startMs;
  const zones = [...new Set([timezone, ...TIMEZONES, ...(deviceZone ? [deviceZone] : [])])];

  // Move focus to each new screen's heading so keyboard and screen-reader users follow along.
  useEffect(() => {
    headingRef.current?.focus({ preventScroll: true });
    window.scrollTo(0, 0);
  }, [step]);

  const next = () => {
    if (step === 1) {
      if (!name.trim()) return setNameError("Enter the name you'd like to be called");
      if (!hoursValid) return;
    }
    setStep((s) => Math.min(s + 1, STEPS.length - 1));
  };
  const back = () => setStep((s) => Math.max(s - 1, 0));
  useBackHandler(step > 0, back, step);
  const finish = (tour: boolean) =>
    onFinish(
      { name: name.trim(), timezone, planningStart, planningEnd, weekStartsOn },
      tour,
    );

  const planningHours = hoursValid ? hoursBetween(planningStart, planningEnd) : 0;

  return (
    <main className="page onboarding" aria-labelledby="onboarding-title">
      <div className="onboarding-progress" aria-label={`Step ${step + 1} of ${STEPS.length}`}>
        {STEPS.map((label, i) => (
          <span key={label} className={i <= step ? "done" : ""} />
        ))}
      </div>

      <div className="onboarding-body" key={step}>
        {step === 0 && (
          <section className="onboarding-welcome">
            <SpideyMark className="onboard-mark" />
            <small className="onboarding-kicker">SPIDEY OS</small>
            <h1 id="onboarding-title" ref={headingRef} tabIndex={-1}>
              Take control. Move with purpose.
            </h1>
            <p className="onboarding-lead">
              A personal operating system for your schedule, tasks and goals. It plans around your
              real commitments, protects your free time and shows how your week is going.
            </p>
            <ul className="onboarding-pillars">
              <li>
                <CalendarDays size={18} />
                <span>
                  <strong>Plan your time</strong>
                  <small>Events, recurring commitments and conflict checks</small>
                </span>
              </li>
              <li>
                <CheckSquare2 size={18} />
                <span>
                  <strong>Finish what matters</strong>
                  <small>Tasks with deadlines, scheduled in genuinely free time</small>
                </span>
              </li>
              <li>
                <Target size={18} />
                <span>
                  <strong>Grow with intent</strong>
                  <small>Goals that track progress as you complete work</small>
                </span>
              </li>
            </ul>
          </section>
        )}

        {step === 1 && (
          <section>
            <small className="onboarding-kicker">STEP 2 OF 4</small>
            <h1 id="onboarding-title" ref={headingRef} tabIndex={-1}>
              Set up your workspace
            </h1>
            <p className="onboarding-lead">
              These settings shape every suggestion Spidey OS makes. You can change them later in
              Profile.
            </p>
            <div className="onboarding-form">
              <Input
                label="What should we call you?"
                value={name}
                autoComplete="given-name"
                error={nameError || undefined}
                onChange={(e) => {
                  setName(e.target.value);
                  setNameError("");
                }}
              />
              <Select label="Timezone" value={timezone} onChange={(e) => setTimezone(e.target.value)}>
                {zones.map((zone) => (
                  <option key={zone} value={zone}>
                    {zone.replace(/_/g, " ")}
                    {zone === deviceZone ? " (this device)" : ""}
                  </option>
                ))}
              </Select>
              <div className="form-grid">
                <Input
                  label="Planning starts"
                  type="time"
                  value={planningStart}
                  onChange={(e) => setPlanningStart(e.target.value)}
                />
                <Input
                  label="Planning ends"
                  type="time"
                  value={planningEnd}
                  error={hoursValid ? undefined : "End must be after start"}
                  onChange={(e) => setPlanningEnd(e.target.value)}
                />
              </div>
              <p className="onboarding-hint">
                {hoursValid
                  ? `The planner will only suggest times from ${planningStart} to ${planningEnd}, ${
                      Number.isInteger(planningHours) ? planningHours : planningHours.toFixed(1)
                    } hours a day.`
                  : "Choose an end time after the start time."}
              </p>
              <div className="field">
                <span>Week starts on</span>
                <div className="segmented" role="radiogroup" aria-label="Week starts on">
                  {([
                    [1, "Monday"],
                    [0, "Sunday"],
                  ] as const).map(([value, label]) => (
                    <button
                      key={value}
                      role="radio"
                      aria-checked={weekStartsOn === value}
                      className={weekStartsOn === value ? "selected" : ""}
                      onClick={() => setWeekStartsOn(value)}
                    >
                      {label}
                    </button>
                  ))}
                </div>
              </div>
            </div>
          </section>
        )}

        {step === 2 && (
          <section>
            <small className="onboarding-kicker">STEP 3 OF 4</small>
            <h1 id="onboarding-title" ref={headingRef} tabIndex={-1}>
              Organise your life
            </h1>
            <p className="onboarding-lead">
              Every event and task belongs to one of eight categories. Each has its own colour.
            </p>
            <ul className="onboarding-categories">
              {categories.map((c) => (
                <li key={c.id}>
                  <i style={{ background: c.colour }} aria-hidden="true" />
                  <span>
                    <strong>{c.name}</strong>
                    <small>{CATEGORY_NOTES[c.id]}</small>
                  </span>
                </li>
              ))}
            </ul>
            <div className="onboarding-note">
              <strong>Why categories matter</strong>
              <p>
                They colour-code your calendar, let you filter tasks in one tap, and power the
                time-by-category breakdown in Insights.
              </p>
            </div>
          </section>
        )}

        {step === 3 && (
          <section>
            <small className="onboarding-kicker">STEP 4 OF 4</small>
            <h1 id="onboarding-title" ref={headingRef} tabIndex={-1}>
              You're ready, {name.trim()}
            </h1>
            <p className="onboarding-lead">Here's what to expect as you start using Spidey OS.</p>
            <ul className="onboarding-pillars">
              <li>
                <Sparkles size={18} />
                <span>
                  <strong>A briefing every day</strong>
                  <small>Your dashboard summarises the day and suggests what to plan next</small>
                </span>
              </li>
              <li>
                <Compass size={18} />
                <span>
                  <strong>Planning that respects your time</strong>
                  <small>
                    The Smart Planner fits tasks between {planningStart} and {planningEnd}, never over
                    a commitment
                  </small>
                </span>
              </li>
              <li>
                <BarChart3 size={18} />
                <span>
                  <strong>Progress you can see</strong>
                  <small>Goals and insights update as you complete work</small>
                </span>
              </li>
              <li>
                <Bell size={18} />
                <span>
                  <strong>Reminders inside the app</strong>
                  <small>Upcoming events, deadlines and conflicts in the notification centre</small>
                </span>
              </li>
            </ul>
            <p className="onboarding-hint">
              The tour takes about two minutes and uses your real screens. You can replay it any time
              from Profile → Help & guide.
            </p>
          </section>
        )}
      </div>

      <footer className="onboarding-footer">
        {step === 3 ? (
          <>
            <Button onClick={() => finish(true)}>
              Take the tour <ArrowRight size={17} />
            </Button>
            <Button variant="secondary" onClick={() => finish(false)}>
              Go to dashboard
            </Button>
            <Button variant="tertiary" onClick={back}>
              <ArrowLeft size={17} /> Back
            </Button>
          </>
        ) : (
          <>
            <Button onClick={next} disabled={step === 1 && !hoursValid}>
              {step === 0 ? "Set up my workspace" : "Continue"} <ArrowRight size={17} />
            </Button>
            {step > 0 && (
              <Button variant="tertiary" onClick={back}>
                <ArrowLeft size={17} /> Back
              </Button>
            )}
          </>
        )}
      </footer>
    </main>
  );
}
