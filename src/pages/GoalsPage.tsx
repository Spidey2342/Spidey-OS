import { ArrowLeft, Plus } from "lucide-react";
import { useState } from "react";
import { categories } from "../data/sampleData";
import { goalProgress } from "../services/tasks";
import { useAppStore } from "../store/AppStore";
import type { Goal } from "../types";
import { Card, EmptyState } from "../components/ui";

export function GoalsPage({
  back,
  editGoal,
  createGoal,
}: {
  back: () => void;
  editGoal: (g: Goal) => void;
  createGoal: () => void;
}) {
  const { goals, tasks } = useAppStore();
  const [tab, setTab] = useState<"active" | "completed">("active");
  // Paused goals stay with active ones so they are not lost from view.
  const visible = goals.filter((g) => (tab === "completed" ? g.status === "completed" : g.status !== "completed"));
  return (
    <main className="page goals-page">
      <header className="page-header">
        <button className="icon-button" onClick={back}>
          <ArrowLeft />
        </button>
        <div>
          <h1>Goals</h1>
          <p>
            {goals.filter((g) => g.status === "active").length} active ·{" "}
            {goals.filter((g) => g.status === "completed").length} completed
          </p>
        </div>
        <button className="icon-button" onClick={createGoal}>
          <Plus />
        </button>
      </header>
      <div className="goal-tabs">
        <button className={tab === "active" ? "active" : ""} onClick={() => setTab("active")}>
          Active
        </button>
        <button className={tab === "completed" ? "active" : ""} onClick={() => setTab("completed")}>
          Completed
        </button>
      </div>
      {visible.length ? (
        visible.map((goal) => {
          // Cancelled tasks are excluded; completing a linked task updates this live.
          const { linked, complete, percent: progress } = goalProgress(goal, tasks);
          const category = categories.find((c) => c.id === goal.categoryId) ?? categories[0];
          return (
            <Card key={goal.id} className="goal-card">
              <button className="goal-main" onClick={() => editGoal(goal)}>
                <span className="status-dot" style={{ background: category.colour }} />
                <div>
                  <small>
                    {category.name} · {goal.status}
                  </small>
                  <h2>{goal.title}</h2>
                  <p>{goal.description}</p>
                </div>
              </button>
              <div className="progress-label">
                <span>
                  {complete} of {linked.length} tasks complete
                </span>
                <strong>{progress}%</strong>
              </div>
              <div className="progress">
                <i style={{ width: `${progress}%`, background: category.colour }} />
              </div>
              <div className="goal-tasks">
                {linked.slice(0, 3).map((t) => (
                  <span key={t.id}>• {t.title}</span>
                ))}
                {!linked.length && <span>No tasks linked yet</span>}
              </div>
            </Card>
          );
        })
      ) : (
        <EmptyState
          title={goals.length ? `No ${tab} goals` : "No goals yet"}
          text={
            goals.length
              ? tab === "completed"
                ? "Goals you mark as completed will appear here."
                : "All your goals are completed. Create a new one to keep going."
              : "Create a goal and connect tasks to track real progress."
          }
        />
      )}
      <button className="wide-add" onClick={createGoal}>
        <Plus size={18} /> Create a goal
      </button>
    </main>
  );
}
