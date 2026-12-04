import { describe, expect, test } from "bun:test";
import { buildDayPlan, rankPlannerTasks, type PlannerTask } from "../src/lib/planner";

const now = new Date("2030-04-10T09:00:00");
const task = (patch: Partial<PlannerTask> & Pick<PlannerTask, "id" | "title" | "subject">): PlannerTask => ({
  priority: "medium",
  duration_min: 30,
  due_at: null,
  completed_at: null,
  ...patch,
});

describe("study-day planning", () => {
  test("ranks overdue, urgent, and exam-linked tasks ahead of routine tasks", () => {
    const ranked = rankPlannerTasks([
      task({ id: "routine", title: "Routine reading", subject: "History", priority: "low" }),
      task({ id: "exam", title: "Biology review", subject: "Biology", due_at: "2030-04-11T08:00:00Z" }),
      task({ id: "late", title: "Late essay", subject: "English", priority: "high", due_at: "2030-04-09T08:00:00Z" }),
    ], [{ subject: "Biology", exam_date: "2030-04-12" }], now);

    expect(ranked.map(({ task: item }) => item.id)).toEqual(["late", "exam", "routine"]);
  });

  test("fits study blocks and breaks inside the available clock time", () => {
    const plan = buildDayPlan({
      tasks: [task({ id: "essay", title: "Write the essay", subject: "English", duration_min: 90 })],
      exams: [],
      revisionSubjects: [],
      availableMinutes: 120,
      startAt: new Date("2030-04-10T09:00:00"),
      now,
    });

    expect(plan.studyMinutes).toBe(90);
    expect(plan.breakMinutes).toBe(10);
    expect(+plan.blocks.at(-1)!.end - +plan.blocks[0]!.start).toBe(100 * 60_000);
  });

  test("reports selected work that cannot fit instead of silently dropping it", () => {
    const plan = buildDayPlan({
      tasks: [task({ id: "long", title: "Long revision", subject: "Physics", duration_min: 90 })],
      exams: [],
      revisionSubjects: [],
      availableMinutes: 60,
      startAt: new Date("2030-04-10T09:00:00"),
      now,
    });

    expect(plan.studyMinutes).toBe(50);
    expect(plan.unplanned).toEqual([{ id: "long", label: "Long revision", subject: "Physics", minutes: 40, urgency: "Medium priority" }]);
  });
});