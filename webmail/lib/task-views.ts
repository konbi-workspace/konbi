// konbi: the Tasks app's Kanban and Gantt, as plain arithmetic on the tasks it already has.
// Columns are a task's progress; the Gantt reads its start and due dates, by whole days.
import type { CalendarTask } from "@/lib/jmap/types";

export type TaskColumn = "needs-action" | "in-process" | "completed";
export const TASK_COLUMNS: TaskColumn[] = ["needs-action", "in-process", "completed"];

/** The tasks of each column, in the order given; cancelled ones are not shown. */
export function columnsOf(tasks: CalendarTask[]): Record<TaskColumn, CalendarTask[]> {
  const out: Record<TaskColumn, CalendarTask[]> = { "needs-action": [], "in-process": [], completed: [] };
  for (const task of tasks) {
    if (task.progress === "cancelled") continue;
    out[task.progress === "in-process" || task.progress === "completed" ? task.progress : "needs-action"].push(task);
  }
  return out;
}

/** Whole days since 1970 of a LocalDateTime or date, whatever the time zone. */
export function dayNumber(value: string): number {
  return Date.UTC(Number(value.slice(0, 4)), Number(value.slice(5, 7)) - 1, Number(value.slice(8, 10))) / 86_400_000;
}
export const dayDate = (n: number) => new Date(n * 86_400_000);
/** The Monday of a day's week (day 0, 1 January 1970, was a Thursday). */
export const mondayOf = (n: number) => n - ((n + 3) % 7);

export interface TaskSpan { task: CalendarTask; from: number; to: number; late: boolean }

/** The days each dated task covers: start to due, or the one date it has. Earliest first. */
export function spansOf(tasks: CalendarTask[], today: number): TaskSpan[] {
  const spans: TaskSpan[] = [];
  for (const task of tasks) {
    if (task.progress === "cancelled" || (!task.start && !task.due)) continue;
    const a = dayNumber(task.start ?? task.due!);
    const b = dayNumber(task.due ?? task.start!);
    const to = Math.max(a, b);
    spans.push({ task, from: Math.min(a, b), to, late: !!task.due && to < today && task.progress !== "completed" });
  }
  return spans.sort((x, y) => x.from - y.from || x.to - y.to);
}

/** The weeks the chart shows: from the week before the first date to the last, 6 to 53 of them. */
export function weeksOf(spans: TaskSpan[], today: number): number[] {
  const first = mondayOf(Math.min(today, ...spans.map((s) => s.from))) - 7;
  const last = mondayOf(Math.max(today, ...spans.map((s) => s.to)));
  const count = Math.min(53, Math.max(6, (last - first) / 7 + 1));
  // Longer than a year: keep today in view rather than the oldest date.
  const start = (last - first) / 7 + 1 > 53 ? mondayOf(today) - 28 : first;
  return Array.from({ length: count }, (_, i) => start + i * 7);
}

export type DateGroup = "overdue" | "week" | "later";

/** The phone's list in place of the chart: late, this week, later. Finished tasks are left out. */
export function dateGroups(spans: TaskSpan[], today: number): Record<DateGroup, TaskSpan[]> {
  const out: Record<DateGroup, TaskSpan[]> = { overdue: [], week: [], later: [] };
  const sunday = mondayOf(today) + 6;
  for (const span of spans) {
    if (span.task.progress === "completed") continue;
    out[span.late ? "overdue" : span.from <= sunday ? "week" : "later"].push(span);
  }
  return out;
}
