"use client";

// konbi: the tasks' dates as a Gantt chart; on a phone, as a list by date.
import { useEffect, useRef } from "react";
import { useTranslations } from "next-intl";
import { cn } from "@/lib/utils";
import { TaskAddDate } from "./task-add-date";
import { displayNow } from "@/lib/timezone";
import { assigneeOf } from "@/lib/task-assignee";
import { dateGroups, dayDate, spansOf, weeksOf, type TaskSpan } from "@/lib/task-views";
import { useDisplayDateFormatter } from "@/hooks/use-display-date-formatter";
import type { CalendarTask } from "@/lib/jmap/types";

const DAY = 14;          // pixels
const NAMES = 240;

const tone = (s: TaskSpan) => s.task.progress === "completed" ? "bg-success" : s.late ? "bg-warning" : s.task.progress === "in-process" ? "bg-primary" : "bg-info";

interface TaskGanttProps {
  tasks: CalendarTask[];
  onSelectTask: (task: CalendarTask) => void;
  onSetDate: (task: CalendarTask, date: string) => void;
  isMobile?: boolean;
}

export function TaskGantt({ tasks, onSelectTask, onSetDate, isMobile }: TaskGanttProps) {
  const t = useTranslations("calendar.task_views");
  const tCal = useTranslations("calendar");
  const { dateTime: formatDate } = useDisplayDateFormatter();
  const now = displayNow();
  const today = Date.UTC(now.getFullYear(), now.getMonth(), now.getDate()) / 86_400_000;
  const spans = spansOf(tasks, today);
  const undated = tasks.filter((x) => x.progress !== "cancelled" && x.progress !== "completed" && !x.start && !x.due);
  const weeks = weeksOf(spans, today);
  const day = (n: number) => formatDate(dayDate(n), { day: "numeric", month: "short", timeZone: "UTC" });
  const range = (s: TaskSpan) => s.from === s.to ? day(s.from) : `${day(s.from)} → ${day(s.to)}`;
  const name = (task: CalendarTask) => task.title || tCal("tasks.no_title");

  const scroller = useRef<HTMLDivElement>(null);
  // Open on this week, not on the oldest date.
  const thisWeek = Math.max(0, (today - weeks[0] - 7) * DAY);
  useEffect(() => {
    if (scroller.current) scroller.current.scrollLeft = thisWeek;
  }, [thisWeek]);

  // Ideas come first: they are what waits for an answer.
  const ideas = undated.length > 0 && (
    <section className="max-w-xl px-4 py-3" data-testid="task-ideas">
      <h3 className="text-sm font-semibold">{t("ideas", { count: undated.length })}</h3>
      <p className="text-xs text-muted-foreground">{t("ideas_hint")}</p>
      <ul className="mt-1">
        {undated.map((task) => (
          <li key={task.id} className="flex flex-wrap items-center justify-between gap-2 py-1">
            <button type="button" onClick={() => onSelectTask(task)} className="min-w-0 flex-1 truncate text-start text-sm max-md:min-h-11">{[name(task), assigneeOf(task)?.name].filter(Boolean).join(" · ")}</button>
            <TaskAddDate title={name(task)} onPick={(d) => onSetDate(task, d)} />
          </li>
        ))}
      </ul>
    </section>
  );

  if (isMobile) {
    const groups = dateGroups(spans, today);
    return (
      <div className="min-h-0 flex-1 overflow-y-auto pb-20" data-testid="task-dates">
        {ideas}
        {(["overdue", "week", "later"] as const).map((g) => groups[g].length > 0 && (
          <section key={g}>
            <h3 className="px-4 pt-3 text-sm font-semibold">{t(`group_${g}`)}</h3>
            <ul className="divide-y divide-border">
              {groups[g].map((s) => (
                <li key={s.task.id}>
                  <button type="button" onClick={() => onSelectTask(s.task)} className="flex min-h-14 w-full items-stretch gap-3 px-4 py-2 text-start">
                    <span className={cn("w-1 flex-shrink-0 rounded-full", tone(s))} />
                    <span className="min-w-0">
                      <span className="block truncate text-sm">{name(s.task)}</span>
                      <span className="block text-xs text-muted-foreground">{[range(s), assigneeOf(s.task)?.name].filter(Boolean).join(" · ")}</span>
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          </section>
        ))}
      </div>
    );
  }

  const width = weeks.length * 7 * DAY;
  return (
    <div className="flex min-h-0 flex-1 flex-col" data-testid="task-gantt">
      {ideas && <div className="max-h-48 flex-shrink-0 overflow-y-auto border-b border-border">{ideas}</div>}
      <div ref={scroller} className="min-h-0 flex-1 overflow-auto">
        <div className="relative" style={{ width: NAMES + width }}>
          <div className="sticky top-0 z-20 flex border-b border-border bg-background">
            <div className="sticky left-0 z-10 flex-shrink-0 border-e border-border bg-background" style={{ width: NAMES }} />
            {weeks.map((w) => (
              <div key={w} className="flex-shrink-0 border-e border-border px-2 py-2 text-xs text-muted-foreground" style={{ width: 7 * DAY }}>{day(w)}</div>
            ))}
          </div>
          <ul>
            {spans.map((s) => (
              <li key={s.task.id} data-task-id={s.task.id} className="flex h-11 border-b border-border">
                <button type="button" onClick={() => onSelectTask(s.task)} className="sticky left-0 z-10 flex flex-shrink-0 items-center gap-2 border-e border-border bg-background px-4 text-start text-sm hover:bg-muted" style={{ width: NAMES }}>
                  <span className={cn("truncate", s.task.progress === "completed" && "line-through text-muted-foreground")}>{name(s.task)}</span>
                  {assigneeOf(s.task) && (
                    <span title={assigneeOf(s.task)!.name} className="ms-auto flex h-6 w-6 flex-shrink-0 items-center justify-center rounded-full bg-primary/10 text-xs font-semibold text-primary">
                      {assigneeOf(s.task)!.name.slice(0, 1).toUpperCase()}
                    </span>
                  )}
                </button>
                <div className="relative" style={{ width }}>
                  <button
                    type="button"
                    onClick={() => onSelectTask(s.task)}
                    aria-label={`${name(s.task)}, ${range(s)}`}
                    title={range(s)}
                    data-bar=""
                    className={cn("absolute top-3 h-5 rounded-md", tone(s), s.task.progress === "completed" && "opacity-50")}
                    style={{ left: (s.from - weeks[0]) * DAY + 1, width: (s.to - s.from + 1) * DAY - 2 }}
                  />
                </div>
              </li>
            ))}
          </ul>
          <div aria-hidden="true" title={t("today")} className="pointer-events-none absolute bottom-0 top-9 w-0.5 bg-destructive" style={{ left: NAMES + (today - weeks[0]) * DAY + DAY / 2 }} />
        </div>
      </div>
    </div>
  );
}
