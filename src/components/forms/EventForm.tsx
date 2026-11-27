import { useMemo, useState } from "react";
import { AlertTriangle, Clock } from "lucide-react";
import { categories } from "../../data/sampleData";
import { addMinutesWall, nextQuarterHour, nowWallIn } from "../../services/dates";
import {
  availableSlots,
  findConflicts,
  hasConflicts,
  isValidRange,
  rangeMinutes,
  shiftWallDate,
} from "../../services/scheduling";
import { useAppStore } from "../../store/AppStore";
import type { Event } from "../../types";
import { Button, Input, Modal, Select, Sheet, Textarea } from "../ui";

/** Default length of a new event when only a start time is chosen. */
export const DEFAULT_EVENT_MINUTES = 60;

export interface EventDefaults {
  date: string;
  /** HH:mm. When omitted: the next quarter hour for today, otherwise 09:00. */
  time?: string;
}

const blankEvent = (start: string, reminder: number): Event => ({
  id: crypto.randomUUID(),
  title: "",
  description: "",
  categoryId: "study",
  startAt: start,
  // Adding in wall-clock minutes rolls over to the next day when needed.
  endAt: addMinutesWall(start, DEFAULT_EVENT_MINUTES),
  eventType: "flexible",
  status: "confirmed",
  recurrence: { frequency: "none" },
  reminder,
  createdAt: new Date().toISOString(),
});

export function EventForm({
  initial,
  defaults,
  onClose,
}: {
  initial?: Event;
  defaults?: EventDefaults;
  onClose: () => void;
}) {
  const store = useAppStore();
  const [event, setEvent] = useState<Event>(() => {
    if (initial) return initial;
    const date = defaults?.date ?? store.today;
    const time =
      defaults?.time ??
      (date === store.today
        ? nextQuarterHour(nowWallIn(store.preferences.timezone, store.now))
        : null) ??
      "09:00";
    return blankEvent(`${date}T${time}:00`, store.preferences.defaultEventReminder);
  });
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [showConflict, setShowConflict] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const date = event.startAt.slice(0, 10);
  const timeZone = store.preferences.timezone;
  const endsNextDay = event.endAt.slice(0, 10) > date;
  const set = <K extends keyof Event>(key: K, value: Event[K]) =>
    setEvent((e) => ({ ...e, [key]: value }));
  const conflicts = useMemo(
    () => findConflicts(event.startAt, event.endAt, store.events, store.tasks, event.id, timeZone),
    [event, store.events, store.tasks, timeZone],
  );
  // Alternatives keep the event's exact duration and are checked against every
  // confirmed event and scheduled task, so each one is genuinely free.
  const duration = rangeMinutes(event.startAt, event.endAt, timeZone) ?? 0;
  const alternatives = availableSlots(
    date,
    duration,
    store.events,
    store.tasks,
    store.preferences.planningStart,
    store.preferences.planningEnd,
    "any",
    {
      excludeId: event.id,
      timeZone,
      limit: 3,
      // Never offer a time that has already passed today.
      earliest: date === store.today ? nowWallIn(timeZone, store.now) : undefined,
    },
  );

  const validate = () => {
    const next: Record<string, string> = {};
    if (!event.title.trim()) next.title = "Enter a title to continue";
    if (!date) next.date = "Choose a date";
    if (!isValidRange(event.startAt, event.endAt, timeZone))
      next.time = "End time must be after start time";
    else if ((rangeMinutes(event.startAt, event.endAt, timeZone) ?? 0) > 24 * 60)
      next.time = "Events can last at most 24 hours";
    setErrors(next);
    return !Object.keys(next).length;
  };
  const save = (draft = false, force = false) => {
    if (!validate()) return;
    // Drafts never occupy time, so they can be saved over existing commitments.
    if (!force && !draft && hasConflicts(conflicts)) {
      setShowConflict(true);
      return;
    }
    const saved: Event = { ...event, status: draft ? "draft" : "confirmed" };
    store.saveEvent(saved);
    if (!initial && !draft && saved.recurrence.frequency !== "none") {
      const seriesId = saved.recurrence.seriesId ?? crypto.randomUUID();
      const count = saved.recurrence.frequency === "monthly" ? 5 : 8;
      for (let occurrence = 1; occurrence < count; occurrence++) {
        // Shift wall-clock dates directly so occurrences keep their local time
        // (the old Date/toISOString round-trip silently converted them to UTC).
        const frequency = saved.recurrence.frequency;
        const days =
          frequency === "daily" ? occurrence : frequency === "monthly" ? 0 : occurrence * 7;
        const months = frequency === "monthly" ? occurrence : 0;
        store.saveEvent({
          ...saved,
          id: crypto.randomUUID(),
          startAt: shiftWallDate(saved.startAt, days, months),
          endAt: shiftWallDate(saved.endAt, days, months),
          recurrence: { ...saved.recurrence, seriesId },
        });
      }
    }
    onClose();
  };
  const changeDate = (value: string) => {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return;
    setEvent((e) => {
      // Move the end by the same number of days so overnight events keep their length.
      const delta = Math.round(
        (Date.parse(`${value}T00:00:00Z`) - Date.parse(`${e.startAt.slice(0, 10)}T00:00:00Z`)) /
          86_400_000,
      );
      return {
        ...e,
        startAt: `${value}${e.startAt.slice(10)}`,
        endAt: Number.isFinite(delta)
          ? shiftWallDate(e.endAt, delta)
          : `${value}${e.endAt.slice(10)}`,
      };
    });
  };
  const changeTime = (key: "startAt" | "endAt", value: string) => {
    if (!/^\d{2}:\d{2}$/.test(value)) return;
    setEvent((e) => {
      if (key === "startAt") return { ...e, startAt: `${date}T${value}:00` };
      // An end time earlier than the start means the event runs past midnight.
      const sameDay = `${date}T${value}:00`;
      return { ...e, endAt: sameDay < e.startAt ? shiftWallDate(sameDay, 1) : sameDay };
    });
  };

  return (
    <>
      <Sheet
        title={initial ? "Edit event" : "New event"}
        onClose={onClose}
        footer={
          <>
            <Button variant="secondary" onClick={() => save(true)}>
              Save as draft
            </Button>
            <Button onClick={() => save()}>Save event</Button>
          </>
        }
      >
        <Input
          label="Title"
          value={event.title}
          placeholder="e.g. QAVAH planning call"
          error={errors.title}
          onChange={(e) => set("title", e.target.value)}
          autoFocus
        />
        <Textarea
          label="Description"
          value={event.description}
          placeholder="Add notes, room or links"
          onChange={(e) => set("description", e.target.value)}
        />
        <div className="field">
          <span>Category</span>
          <div className="chips">
            {categories.slice(0, 6).map((c) => (
              <button
                key={c.id}
                className={event.categoryId === c.id ? "selected" : ""}
                onClick={() => set("categoryId", c.id)}
              >
                <i style={{ background: c.colour }} />
                {c.name}
              </button>
            ))}
          </div>
        </div>
        <Input
          label="Date"
          type="date"
          value={date}
          error={errors.date}
          onChange={(e) => changeDate(e.target.value)}
        />
        <div className="form-grid">
          <Input
            label="Start"
            type="time"
            value={event.startAt.slice(11, 16)}
            onChange={(e) => changeTime("startAt", e.target.value)}
          />
          <Input
            label={endsNextDay ? "End (next day)" : "End"}
            type="time"
            value={event.endAt.slice(11, 16)}
            error={errors.time}
            onChange={(e) => changeTime("endAt", e.target.value)}
          />
        </div>
        <div className="field">
          <span>Event type</span>
          <div className="segmented">
            <button
              className={event.eventType === "hard" ? "selected" : ""}
              onClick={() => set("eventType", "hard")}
            >
              Hard commitment
            </button>
            <button
              className={event.eventType === "flexible" ? "selected" : ""}
              onClick={() => set("eventType", "flexible")}
            >
              Flexible
            </button>
          </div>
          <small>
            {event.eventType === "hard"
              ? "Fixed commitments are never moved automatically."
              : "Flexible activities can be rescheduled with approval."}
          </small>
        </div>
        <Select
          label="Recurrence"
          value={event.recurrence.frequency}
          onChange={(e) =>
            set("recurrence", {
              frequency: e.target.value as Event["recurrence"]["frequency"],
              seriesId:
                e.target.value === "none"
                  ? undefined
                  : (event.recurrence.seriesId ?? crypto.randomUUID()),
            })
          }
        >
          <option value="none">Does not repeat</option>
          <option value="daily">Daily</option>
          <option value="weekly">Weekly</option>
          <option value="monthly">Monthly</option>
          <option value="custom">Custom selected days</option>
        </Select>
        <Select
          label="Reminder"
          value={event.reminder}
          onChange={(e) => set("reminder", Number(e.target.value))}
        >
          <option value="0">No reminder</option>
          <option value="10">10 minutes before</option>
          <option value="15">15 minutes before</option>
          <option value="30">30 minutes before</option>
          <option value="60">1 hour before</option>
        </Select>
        {initial && (
          <Button variant="danger" onClick={() => setConfirmDelete(true)}>
            Delete event
          </Button>
        )}
      </Sheet>
      {confirmDelete && initial && (
        <Modal
          title="Delete event?"
          onClose={() => setConfirmDelete(false)}
          footer={
            <div className="dialog-actions">
              <Button variant="secondary" onClick={() => setConfirmDelete(false)}>
                Keep event
              </Button>
              <Button
                variant="danger"
                onClick={() => {
                  store.deleteEvent(initial.id);
                  onClose();
                }}
              >
                Delete
              </Button>
            </div>
          }
        >
          <p className="muted">This removes the event from your calendar. This cannot be undone.</p>
        </Modal>
      )}
      {showConflict && (
        <Modal
          title="Schedule conflict"
          onClose={() => setShowConflict(false)}
          footer={
            <Button variant="tertiary" onClick={() => setShowConflict(false)}>
              Cancel
            </Button>
          }
        >
          <div className="conflict-heading">
            <AlertTriangle size={20} />
            <div>
              <strong>This overlaps a commitment</strong>
              <p>Choose a valid alternative before saving.</p>
            </div>
          </div>
          <div className="conflict-comparison">
            {[...conflicts.events, ...conflicts.tasks].slice(0, 1).map((item) => (
              <div key={item.id}>
                <small>Existing · {"eventType" in item ? item.eventType : "scheduled task"}</small>
                <strong>{item.title}</strong>
                <span>
                  {("startAt" in item ? item.startAt : item.scheduledStartAt)!.slice(11, 16)}–
                  {("endAt" in item ? item.endAt : item.scheduledEndAt)!.slice(11, 16)}
                </span>
              </div>
            ))}
            <div>
              <small>New event</small>
              <strong>{event.title}</strong>
              <span>
                {event.startAt.slice(11, 16)}–{event.endAt.slice(11, 16)}
              </span>
            </div>
          </div>
          <h3 className="subheading">Available slots</h3>
          <div className="slot-list">
            {alternatives.map((slot) => (
              <button
                key={slot.startAt}
                onClick={() => {
                  setEvent((e) => ({ ...e, startAt: slot.startAt, endAt: slot.endAt }));
                  setShowConflict(false);
                }}
              >
                <Clock size={16} />
                <strong>
                  {slot.startAt.slice(11, 16)}–{slot.endAt.slice(11, 16)}
                </strong>
                <span>Free · same duration</span>
              </button>
            ))}
          </div>
          {!alternatives.length && (
            <p className="muted">No suitable slot remains within your planning hours.</p>
          )}
        </Modal>
      )}
    </>
  );
}
