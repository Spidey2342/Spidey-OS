import { CalendarDays, ChartNoAxesCombined, CheckSquare2, Home, UserRound } from "lucide-react";

export type MainPage = "home" | "calendar" | "tasks" | "insights" | "profile";
const items: { page: MainPage; label: string; Icon: typeof Home }[] = [
  { page: "home", label: "Home", Icon: Home },
  { page: "calendar", label: "Calendar", Icon: CalendarDays },
  { page: "tasks", label: "Tasks", Icon: CheckSquare2 },
  { page: "insights", label: "Insights", Icon: ChartNoAxesCombined },
  { page: "profile", label: "Profile", Icon: UserRound },
];

export function BottomNav({
  active,
  onChange,
}: {
  active: MainPage;
  onChange: (page: MainPage) => void;
}) {
  return (
    <nav className="bottom-nav" aria-label="Primary navigation">
      {items.map(({ page, label, Icon }) => (
        <button
          key={page}
          className={active === page ? "active" : ""}
          onClick={() => onChange(page)}
        >
          <span>
            <Icon size={21} strokeWidth={1.9} />
          </span>
          {label}
        </button>
      ))}
    </nav>
  );
}
