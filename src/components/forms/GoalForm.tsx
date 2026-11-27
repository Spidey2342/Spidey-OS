import { useState } from "react";
import { categories } from "../../data/sampleData";
import { addMonths } from "../../services/dates";
import { useAppStore } from "../../store/AppStore";
import type { Goal } from "../../types";
import { Button, Input, Modal, Select, Sheet, Textarea } from "../ui";

export function GoalForm({ initial, onClose }: { initial?: Goal; onClose: () => void }) {
  const store = useAppStore();
  const [goal, setGoal] = useState<Goal>(
    initial ?? {
      id: crypto.randomUUID(),
      title: "",
      description: "",
      categoryId: "growth",
      startDate: store.today,
      targetDate: addMonths(store.today, 2),
      status: "active",
      createdAt: new Date().toISOString(),
    },
  );
  const [error, setError] = useState("");
  const [confirmDelete, setConfirmDelete] = useState(false);
  const save = () => {
    if (!goal.title.trim()) {
      setError("Enter a goal title");
      return;
    }
    store.saveGoal(goal);
    onClose();
  };
  return (
    <>
      <Sheet
        title={initial ? "Edit goal" : "New goal"}
        onClose={onClose}
        footer={<Button onClick={save}>Save goal</Button>}
      >
        <Input
          label="Goal title"
          value={goal.title}
          error={error}
          placeholder="What do you want to achieve?"
          onChange={(e) => setGoal({ ...goal, title: e.target.value })}
        />
        <Textarea
          label="Description"
          value={goal.description}
          onChange={(e) => setGoal({ ...goal, description: e.target.value })}
        />
        <Select
          label="Category"
          value={goal.categoryId}
          onChange={(e) => setGoal({ ...goal, categoryId: e.target.value as Goal["categoryId"] })}
        >
          {categories.map((c) => (
            <option key={c.id} value={c.id}>
              {c.name}
            </option>
          ))}
        </Select>
        <div className="form-grid">
          <Input
            label="Start date"
            type="date"
            value={goal.startDate}
            onChange={(e) => setGoal({ ...goal, startDate: e.target.value })}
          />
          <Input
            label="Target date"
            type="date"
            value={goal.targetDate}
            onChange={(e) => setGoal({ ...goal, targetDate: e.target.value })}
          />
        </div>
        <Select
          label="Status"
          value={goal.status}
          onChange={(e) => setGoal({ ...goal, status: e.target.value as Goal["status"] })}
        >
          <option value="active">Active</option>
          <option value="paused">Paused</option>
          <option value="completed">Completed</option>
        </Select>
        {initial && (
          <Button variant="danger" onClick={() => setConfirmDelete(true)}>
            Delete goal
          </Button>
        )}
      </Sheet>
      {confirmDelete && initial && (
        <Modal
          title="Delete goal?"
          onClose={() => setConfirmDelete(false)}
          footer={
            <div className="dialog-actions">
              <Button variant="secondary" onClick={() => setConfirmDelete(false)}>
                Keep goal
              </Button>
              <Button
                variant="danger"
                onClick={() => {
                  store.deleteGoal(initial.id);
                  onClose();
                }}
              >
                Delete
              </Button>
            </div>
          }
        >
          <p className="muted">Linked tasks will remain, but will no longer belong to this goal.</p>
        </Modal>
      )}
    </>
  );
}
