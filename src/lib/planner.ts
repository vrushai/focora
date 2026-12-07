export type PlannerTask = {
  id: string;
  title: string;
  subject: string;
  priority: string;
  duration_min: number;
  due_at: string | null;
  completed_at: string | null;
};

export type PlannerExam = { subject: string; exam_date: string };

export type StudyBlock = {
  start: Date;
  end: Date;
  kind: "study" | "break";
  label: string;
  subject: string;
  taskId?: string;
  urgency: string;
};

export type UnplannedItem = {
  id: string;
  label: string;
  subject: string;
  minutes: number;
  urgency: string;
};

export type DayPlan = {
  blocks: StudyBlock[];
  unplanned: UnplannedItem[];
  studyMinutes: number;
  breakMinutes: number;
  availableMinutes: number;
};

const PRIORITY_SCORE: Record<string, number> = { high: 30, medium: 20, low: 10 };

function dateOnlyDaysBetween(from: Date, to: string) {
  const [year, month, day] = to.split("-").map(Number);
  if (!year || !month || !day) return Number.POSITIVE_INFINITY;
  const fromDay = Date.UTC(from.getFullYear(), from.getMonth(), from.getDate());
  const toDay = Date.UTC(year, month - 1, day);
  return Math.round((toDay - fromDay) / 86_400_000);
}

export function scorePlannerTask(task: PlannerTask, exams: PlannerExam[], now = new Date()) {
  let score = PRIORITY_SCORE[task.priority] ?? PRIORITY_SCORE["medium"] ?? 20;
  const reasons = [task.priority === "high" ? "High priority" : task.priority === "low" ? "Low priority" : "Medium priority"];

  if (task.due_at) {
    const due = new Date(task.due_at);
    const hoursUntilDue = (+due - +now) / 3_600_000;
    if (hoursUntilDue < 0) {
      score += 40;
      reasons.push("Overdue");
    } else if (hoursUntilDue < 24) {
      score += 36;
      reasons.push("Due today");
    } else if (hoursUntilDue < 72) {
      score += 28;
      reasons.push("Due within 3 days");
    } else if (hoursUntilDue < 168) {
      score += 17;
      reasons.push("Due this week");
    }
  }

  const nearestExam = exams
    .filter((exam) => exam.subject === task.subject)
    .map((exam) => dateOnlyDaysBetween(now, exam.exam_date))
    .filter((days) => days >= 0 && days <= 21)
    .sort((a, b) => a - b)[0];

  if (nearestExam !== undefined) {
    score += 22 - nearestExam;
    reasons.push(nearestExam === 0 ? "Exam today" : `Exam in ${nearestExam}d`);
  }

  return { score, urgency: reasons.join(" · ") };
}

export function rankPlannerTasks(tasks: PlannerTask[], exams: PlannerExam[], now = new Date()) {
  return tasks
    .filter((task) => !task.completed_at)
    .map((task) => ({ task, ...scorePlannerTask(task, exams, now) }))
    .sort((a, b) => b.score - a.score || (a.task.due_at ?? "9999").localeCompare(b.task.due_at ?? "9999") || a.task.title.localeCompare(b.task.title));
}

export function buildDayPlan({
  tasks,
  exams,
  revisionSubjects,
  availableMinutes,
  startAt,
  now = startAt,
}: {
  tasks: PlannerTask[];
  exams: PlannerExam[];
  revisionSubjects: string[];
  availableMinutes: number;
  startAt: Date;
  now?: Date;
}): DayPlan {
  const ranked = rankPlannerTasks(tasks, exams, now);
  const items = ranked.map(({ task, urgency }) => ({
    id: task.id,
    label: task.title,
    subject: task.subject,
    remaining: Math.max(10, Math.round(task.duration_min || 30)),
    taskId: task.id,
    urgency,
  }));

  revisionSubjects.forEach((subject) => {
    items.push({
      id: `revision:${subject}`,
      label: `${subject} revision`,
      subject,
      remaining: 45,
      taskId: "",
      urgency: exams.some((exam) => exam.subject === subject && dateOnlyDaysBetween(now, exam.exam_date) <= 21 && dateOnlyDaysBetween(now, exam.exam_date) >= 0)
        ? "Exam preparation"
        : "Extra revision",
    });
  });

  const budget = Math.max(0, Math.round(availableMinutes));
  const blocks: StudyBlock[] = [];
  const remainingById = new Map(items.map((item) => [item.id, item.remaining]));
  let cursor = new Date(startAt);
  let elapsed = 0;
  let focusSinceBreak = 0;
  let completedFocusBlocks = 0;
  let studyMinutes = 0;
  let breakMinutes = 0;

  for (let itemIndex = 0; itemIndex < items.length; itemIndex += 1) {
    const item = items[itemIndex];
    if (!item) continue;
    let remaining = item.remaining;

    while (remaining >= 10 && elapsed < budget) {
      if (focusSinceBreak >= 50) {
        const breakLength = completedFocusBlocks > 0 && completedFocusBlocks % 3 === 0 ? 20 : 10;
        if (budget - elapsed - breakLength < 10) break;
        const end = new Date(+cursor + breakLength * 60_000);
        blocks.push({ start: cursor, end, kind: "break", label: breakLength === 20 ? "Long break — stretch and reset" : "Short break", subject: "", urgency: "" });
        cursor = end;
        elapsed += breakLength;
        breakMinutes += breakLength;
        focusSinceBreak = 0;
      }

      const minutes = Math.min(remaining, 50 - focusSinceBreak, budget - elapsed);
      if (minutes < 10) break;
      const end = new Date(+cursor + minutes * 60_000);
      blocks.push({ start: cursor, end, kind: "study", label: item.label, subject: item.subject, ...(item.taskId ? { taskId: item.taskId } : {}), urgency: item.urgency });
      cursor = end;
      remaining -= minutes;
      elapsed += minutes;
      studyMinutes += minutes;
      focusSinceBreak += minutes;
      if (focusSinceBreak >= 50) completedFocusBlocks += 1;
    }

    remainingById.set(item.id, remaining);
  }

  const unplanned = items.flatMap((item) => {
    const minutes = remainingById.get(item.id) ?? item.remaining;
    return minutes > 0 ? [{ id: item.id, label: item.label, subject: item.subject, minutes, urgency: item.urgency }] : [];
  });

  return { blocks, unplanned, studyMinutes, breakMinutes, availableMinutes: budget };
}