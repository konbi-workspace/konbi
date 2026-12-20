"use client";

// konbi: the tasks as a Kanban: one column per progress. Cards are dragged on a computer;
// each also has a plain select to move it, for touch and keyboard.
import { useState } from "react";
import { useTranslations } from "next-intl";
import { CalendarDays } from "@/components/icons";
import { TaskAddDate } from "./task-add-date";
import { cn } from "@/lib/utils";
import { assigneeOf } from "@/lib/task-assignee";
import { columnsOf, TASK_COLUMNS, type TaskColumn } from "@/lib/task-views";
import { useDisplayDateFormatter } from "@/hooks/use-display-date-formatter";
import { useCvdColor } from "@/hooks/use-cvd-color";
import { useCollectionNames } from "@/hooks/use-collection-names";
import type { Calendar, CalendarTask } from "@/lib/jmap/types";
import { dayDate, dayNumber } from "@/lib/task-views";

const DOT: Record<TaskColumn, string> = { "needs-action": "bg-warning", "in-process": "bg-primary", completed: "bg-success" };

interface TaskBoardProps {
  tasks: CalendarTask[];
  calendars: Calendar[];
  onSelectTask: (task: CalendarTask) => void;
  onMove: (task: CalendarTask, column: TaskColumn) => void;
  onSetDate: (task: CalendarTask, date: string) => void;
  isMobile?: boolean;
}

export function TaskBoard({ tasks, calendars, onSelectTask, onMove, onSetDate, isMobile }: TaskBoardProps) {
  const t = useTranslations("calendar.task_views");
  const tCal = useTranslations("calendar");
  const paint = useCvdColor();
  const shownName = useCollectionNames();
  const { dateTime: formatDate } = useDisplayDateFormatter();
  const columns = columnsOf(tasks);
  const [shown, setShown] = useState<TaskColumn>("needs-action");
  const [over, setOver] = useState<TaskColumn | null>(null);
  const day = (value: string) => formatDate(dayDate(dayNumber(value)), { day: "numeric", month: "short", timeZone: "UTC" });

  const card = (task: CalendarTask) => {
    const cal = calendars.find((c) => task.calendarIds?.[c.id]);
    const who = assigneeOf(task);
    const dates = task.start && task.due && task.start.slice(0, 10) !== task.due.slice(0, 10)
      ? `${day(task.start)} → ${day(task.due)}` : task.due ? day(task.due) : task.start ? day(task.start) : null;
    return (
      <li
        key={task.id}
        data-task-id={task.id}
        draggable={!isMobile}
        onDragStart={(e) => { e.dataTransfer.setData("text/x-task", task.id); e.dataTransfer.effectAllowed = "move"; }}
        className="rounded-lg border border-border bg-background p-3 space-y-2"
      >
        <button type="button" onClick={() => onSelectTask(task)} className="block w-full text-start">
          <span className={cn("block text-sm font-medium break-words", task.progress === "completed" && "line-through text-muted-foreground")}>
            {task.title || tCal("tasks.no_title")}
          </span>
          <span className="mt-1 flex items-center gap-2 text-xs text-muted-foreground">
            {dates && <span className="flex items-center gap-1"><CalendarDays className="h-3 w-3" />{dates}</span>}
            {cal && (
              <span className="flex min-w-0 items-center gap-1">
                <span className="h-2 w-2 flex-shrink-0 rounded-full" style={{ backgroundColor: paint(cal.color || "#3b82f6") }} />
                <span className="truncate">{shownName.calendar(cal)}</span>
              </span>
            )}
          </span>
        </button>
        {!dates && task.progress !== "completed" && <TaskAddDate title={task.title || tCal("tasks.no_title")} onPick={(d) => onSetDate(task, d)} />}
        <span className="flex items-center justify-between gap-2">
          <select
            aria-label={t("move", { title: task.title || tCal("tasks.no_title") })}
            value={task.progress === "in-process" || task.progress === "completed" ? task.progress : "needs-action"}
            onChange={(e) => onMove(task, e.target.value as TaskColumn)}
            className="rounded-md border border-input bg-background px-1.5 py-1 text-xs text-muted-foreground max-md:min-h-11"
          >
            {TASK_COLUMNS.map((c) => <option key={c} value={c}>{t(`column_${c}`)}</option>)}
          </select>
          {who && (
            <span className="ms-auto flex min-w-0 items-center gap-1.5 text-xs text-muted-foreground" data-testid="task-assignee">
              <span aria-hidden="true" className="flex h-6 w-6 flex-shrink-0 items-center justify-center rounded-full bg-primary/10 font-semibold text-primary">
                {who.name.slice(0, 1).toUpperCase()}
              </span>
              <span className="truncate">{who.name}</span>
            </span>
          )}
        </span>
      </li>
    );
  };

  return (
    <div className="flex min-h-0 flex-1 flex-col" data-testid="task-board">
      {isMobile && (
        <div className="flex gap-2 overflow-x-auto px-3 py-2">
          {TASK_COLUMNS.map((c) => (
            <button
              key={c}
              type="button"
              aria-pressed={shown === c}
              onClick={() => setShown(c)}
              className={cn("min-h-11 whitespace-nowrap rounded-full px-4 text-sm", shown === c ? "bg-primary/10 font-medium text-primary" : "bg-muted text-muted-foreground")}
            >
              {t(`column_${c}`)} {columns[c].length}
            </button>
          ))}
        </div>
      )}
      <div className="flex min-h-0 flex-1 gap-3 overflow-x-auto p-3">
        {(isMobile ? [shown] : TASK_COLUMNS).map((c) => (
          <section
            key={c}
            aria-label={t(`column_${c}`)}
            data-column={c}
            onDragOver={(e) => { e.preventDefault(); setOver(c); }}
            onDragLeave={(e) => { if (!e.currentTarget.contains(e.relatedTarget as Node)) setOver(null); }}
            onDrop={(e) => {
              e.preventDefault();
              setOver(null);
              const task = tasks.find((x) => x.id === e.dataTransfer.getData("text/x-task"));
              if (task && task.progress !== c) onMove(task, c);
            }}
            className={cn("flex min-h-0 min-w-[220px] flex-1 flex-col rounded-xl bg-secondary", over === c && "ring-2 ring-primary/40", isMobile && "bg-transparent")}
          >
            {!isMobile && (
              <h3 className="flex items-center gap-2 px-3 py-2 text-sm font-semibold">
                <span className={cn("h-2 w-2 rounded-full", DOT[c])} />
                {t(`column_${c}`)}
                <span className="ms-auto text-xs font-normal text-muted-foreground">{columns[c].length}</span>
              </h3>
            )}
            <ul className={cn("min-h-0 flex-1 space-y-2 overflow-y-auto p-2", isMobile && "p-0 pb-20")}>{columns[c].map(card)}</ul>
          </section>
        ))}
      </div>
    </div>
  );
}
