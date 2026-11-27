import { categories } from "../../data/sampleData";
import type { Event } from "../../types";

export function EventBlock({
  event,
  onClick,
  compact = false,
}: {
  event: Event;
  onClick?: () => void;
  compact?: boolean;
}) {
  const category = categories.find((c) => c.id === event.categoryId)!;
  return (
    <button
      className={`event-block ${event.eventType} ${compact ? "compact" : ""}`}
      style={{ "--event-colour": category.colour } as React.CSSProperties}
      onClick={onClick}
    >
      <strong>{event.title}</strong>
      <span>
        {event.startAt.slice(11, 16)}–{event.endAt.slice(11, 16)}
        {event.description ? ` · ${event.description}` : ""}
      </span>
      {event.eventType === "hard" && <em>FIXED</em>}
    </button>
  );
}
