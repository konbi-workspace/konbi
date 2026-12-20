"use client";

import { useMemo } from "react";
import { useTranslations } from "next-intl";
import { ListTodo, Circle, AlertCircle, CheckCircle2 } from "@/components/icons";
import { cn } from "@/lib/utils";
import { assigneeOf, type Assignee } from "@/lib/task-assignee";
import type { CalendarTask } from "@/lib/jmap/types";
import type { TaskViewFilter } from "@/stores/task-store";
import { filterTasksForList } from "@/components/calendar/task-list-view";

interface TasksSidebarFiltersProps {
  tasks: CalendarTask[];
  /** Task lists the user unticked: their tasks count nowhere, as they show nowhere. */
  hiddenTaskListIds: string[];
  filter: TaskViewFilter;
  onFilterChange: (filter: TaskViewFilter) => void;
  /** konbi: the address of the person whose tasks are shown, all when null. */
  who?: string | null;
  onWhoChange?: (who: string | null) => void;
}

// konbi: the guide's second level: a coloured icon; the heading above has none.
const ENTRIES: { filter: TaskViewFilter; icon: typeof ListTodo; colour: string }[] = [
  { filter: "all", icon: ListTodo, colour: "text-chart-1" },
  { filter: "pending", icon: Circle, colour: "text-warning" },
  { filter: "overdue", icon: AlertCircle, colour: "text-destructive" },
  { filter: "completed", icon: CheckCircle2, colour: "text-success" },
];

const AVATARS = ["bg-chart-1", "bg-chart-2", "bg-chart-3", "bg-chart-4", "bg-chart-5"];

/** konbi: only the tasks given to `who`; all of them without one. */
export function tasksOf(tasks: CalendarTask[], who: string | null | undefined): CalendarTask[] {
  return who ? tasks.filter((task) => assigneeOf(task)?.email === who) : tasks;
}

/**
 * The Tasks app's sidebar entries (#1698): the task list's filters as
 * places, each with the number of tasks it lists, then (konbi) the people
 * the tasks are given to.
 */
export function TasksSidebarFilters({ tasks, hiddenTaskListIds, filter, onFilterChange, who, onWhoChange }: TasksSidebarFiltersProps) {
  const t = useTranslations("calendar");
  const counts = useMemo(() => {
    const result = {} as Record<TaskViewFilter, number>;
    const mine = tasksOf(tasks, who);
    for (const { filter: f } of ENTRIES) result[f] = filterTasksForList(mine, hiddenTaskListIds, f).length;
    return result;
  }, [tasks, hiddenTaskListIds, who]);
  const people = useMemo(() => {
    const found = new Map<string, Assignee & { open: number }>();
    for (const task of filterTasksForList(tasks, hiddenTaskListIds, "all")) {
      const person = assigneeOf(task);
      if (!person) continue;
      const entry = found.get(person.email) ?? { ...person, open: 0 };
      if (task.progress !== "completed" && task.progress !== "cancelled") entry.open += 1;
      found.set(person.email, entry);
    }
    return [...found.values()].sort((a, b) => a.name.localeCompare(b.name));
  }, [tasks, hiddenTaskListIds]);

  const row = (key: string, active: boolean, onClick: () => void, mark: React.ReactNode, label: string, count: number, alarm = false) => (
    <button
      key={key}
      type="button"
      onClick={onClick}
      aria-current={active ? "true" : undefined}
      className={cn(
        "w-full flex items-center gap-2 px-3 text-sm transition-colors min-h-8 pointer-coarse:min-h-11",
        active ? "bg-accent text-accent-foreground font-medium" : "text-foreground hover:bg-muted",
      )}
      style={{ paddingBlock: "var(--density-sidebar-py, 4px)" }}
    >
      {mark}
      <span className="truncate">{label}</span>
      {count > 0 && (
        <span className={cn("ms-auto text-xs tabular-nums", alarm ? "text-destructive font-medium" : "text-muted-foreground")}>{count}</span>
      )}
    </button>
  );
  const heading = (label: string) => <h2 className="px-3 pt-2 pb-1 text-sm font-semibold text-foreground truncate">{label}</h2>;

  return (
    <nav aria-label={t("tasks.label")} className="mb-3" data-testid="tasks-sidebar-filters">
      {heading(t("task_views.label"))}
      {ENTRIES.map(({ filter: f, icon: Icon, colour }) =>
        row(f, f === filter, () => onFilterChange(f), <Icon className={cn("w-4 h-4 flex-shrink-0", colour)} />, t(`tasks.filter_${f}`), counts[f], f === "overdue"))}
      {people.length > 0 && onWhoChange && (
        <>
          {heading(t("task_views.people"))}
          {people.map((person, i) => row(person.email, person.email === who, () => onWhoChange(person.email === who ? null : person.email),
            <span aria-hidden="true" className={cn("flex h-4 w-4 flex-shrink-0 items-center justify-center rounded-full text-[0.625rem] font-semibold text-background", AVATARS[i % AVATARS.length])}>
              {person.name.slice(0, 1).toUpperCase()}
            </span>,
            person.name, person.open))}
        </>
      )}
    </nav>
  );
}
