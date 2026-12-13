"use client";

// konbi: the team's week. One row per person, one column per day; each cell says when they
// are taken, and by what where their calendar is shared for reading. "+" assigns.
import { useEffect, useMemo, useState } from "react";
import { useLocale, useTranslations } from "next-intl";
import { addDays, addWeeks, isSameDay, startOfWeek } from "date-fns";
import { ChevronLeft, ChevronRight, ListTodo, Loader2, Plus } from "@/components/icons";
import { Button } from "@/components/ui/button";
import { useAuthStore } from "@/stores/auth-store";
import { useCalendarStore } from "@/stores/calendar-store";
import { useTaskStore } from "@/stores/task-store";
import { assigneeOf, isDueOn } from "@/lib/task-assignee";
import { usePolicyStore } from "@/stores/policy-store";
import { barOf, hoursOf, membersOf, onStrip, slotsOn, type Member } from "@/lib/team-week";
import type { CalendarTask, PrincipalAvailability } from "@/lib/jmap/types";
import { cn } from "@/lib/utils";

const MOST = 40;                                   // Stalwart allows 100 availability calls a minute

interface Props {
  weekStartsOn: 0 | 1 | 6;
  hour12: boolean;
  onAssign: (start: Date, person: Member | null) => void;
  onNewTask: (due: Date, person: Member | null) => void;
  onOpenTask: (task: CalendarTask) => void;
}

export function TeamWeek({ weekStartsOn, hour12, onAssign, onNewTask, onOpenTask }: Props) {
  const t = useTranslations("calendar.team");
  const locale = useLocale();                                 // the language on screen
  const client = useAuthStore((s) => s.client);
  const hidden = usePolicyStore((s) => s.policy.directoryHiddenLocalparts);
  const events = useCalendarStore((s) => s.events);            // a saved event: look again
  const [week, setWeek] = useState(() => startOfWeek(new Date(), { weekStartsOn }));
  const [data, setData] = useState<{ week: number; members: Member[]; answers: Record<string, PrincipalAvailability> } | null>(null);
  const [failed, setFailed] = useState(false);
  const tasks = useTaskStore((s) => s.tasks);
  const fetchTasks = useTaskStore((s) => s.fetchTasks);
  useEffect(() => { if (client) void fetchTasks?.(client); }, [client, fetchTasks]);

  useEffect(() => {
    if (!client?.listPrincipals || !client.getPrincipalsAvailability) return;
    let live = true;
    (async () => {
      try {
        const { principals } = await client.listPrincipals!();
        const shared = new Set((client.getSharedAccounts?.() ?? []).filter((a) => !a.isPrimary).map((a) => a.id));
        const members = membersOf(principals, shared, client.getUsername(), hidden ?? []).slice(0, MOST);
        const ask = members.filter((m) => m.me || m.shared).map((m) => m.id);
        const answers = await client.getPrincipalsAvailability!(ask, week, addDays(week, 7), { details: true });
        if (live) { setData({ week: week.getTime(), members, answers }); setFailed(false); }
      } catch {
        if (live) setFailed(true);
      }
    })();
    return () => { live = false; };
  }, [client, week, hidden, events]);

  const days = useMemo(() => Array.from({ length: 7 }, (_, i) => addDays(week, i)), [week]);
  const day = (d: Date) => new Intl.DateTimeFormat(locale, { weekday: "short", day: "numeric" }).format(d);
  const hour = (d: Date) => new Intl.DateTimeFormat(locale, { hour: "2-digit", minute: "2-digit", hour12 }).format(d);
  const title = `${new Intl.DateTimeFormat(locale, { day: "numeric", month: "long" }).format(week)} – ${new Intl.DateTimeFormat(locale, { day: "numeric", month: "long", year: "numeric" }).format(addDays(week, 6))}`;
  const ready = data && data.week === week.getTime();
  const open = tasks.filter((x) => x.progress !== "cancelled");
  const unassigned = open.filter((x) => x.progress !== "completed" && !assigneeOf(x) && x.isShared && days.some((d) => isDueOn(x, d)));
  const chip = (x: CalendarTask) => (
    <button key={x.id} type="button" onClick={() => onOpenTask(x)} data-testid="team-task" title={x.title}
      className="flex w-full items-center gap-1 rounded border border-border px-1.5 py-0.5 text-start text-xs hover:bg-muted">
      <ListTodo className={cn("w-3 h-3 shrink-0", x.progress === "completed" ? "text-success" : "text-chart-2")} />
      <span className={cn("truncate", x.progress === "completed" && "line-through text-muted-foreground")}>{x.title || t("untitled")}</span>
    </button>
  );
  const today = new Date();
  // Every strip of the week has the same hours, so they can be compared.
  const hours = useMemo(() => hoursOf(Object.values(data?.answers ?? {}).flatMap((a) => ("error" in a ? [] : a.periods)), days), [data, days]);
  const marks = [9, 12, 15, 18].filter((h) => h > hours.from && h < hours.to);
  const at = (h: number) => `${((h - hours.from) / (hours.to - hours.from)) * 100}%`;

  return (
    <div className="flex flex-col gap-3 p-3" data-testid="team-week">
      <div className="flex items-center gap-1 flex-wrap">
        <Button variant="ghost" size="icon" aria-label={t("previous")} onClick={() => setWeek((w) => addWeeks(w, -1))}><ChevronLeft className="w-4 h-4 rtl:rotate-180" /></Button>
        <Button variant="outline" size="sm" onClick={() => setWeek(startOfWeek(new Date(), { weekStartsOn }))}>{t("today")}</Button>
        <Button variant="ghost" size="icon" aria-label={t("next")} onClick={() => setWeek((w) => addWeeks(w, 1))}><ChevronRight className="w-4 h-4 rtl:rotate-180" /></Button>
        <h2 className="ms-2 text-base font-semibold">{title}</h2>
      </div>
      {failed ? <p className="text-sm text-destructive">{t("failed")}</p> : !ready ? <Loader2 className="w-5 h-5 animate-spin text-muted-foreground" aria-label={t("loading")} /> : (
        <div className="overflow-x-auto rounded-lg border border-border">
          <table className="w-full min-w-[64rem] table-fixed border-collapse text-sm">
            <thead>
              <tr>
                <th className="w-40 sticky start-0 bg-background p-2 text-start font-medium">{t("person")}</th>
                {days.map((d) => (
                  <th key={d.getTime()} className={cn("p-1 pt-2 text-start font-medium capitalize border-s border-border", isSameDay(d, today) && "text-primary")}>
                    {day(d)}
                    <span aria-hidden="true" className="relative block h-3.5 text-[0.625rem] font-normal leading-none text-muted-foreground" data-testid="hour-marks">
                      {marks.map((h) => <span key={h} className="absolute bottom-0 -translate-x-1/2" style={{ insetInlineStart: at(h) }}>{h}</span>)}
                    </span>
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {data.members.map((m) => {
                const answer = data.answers[m.id];
                return (
                  <tr key={m.id} className="border-t border-border align-top" data-member={m.email}>
                    <th scope="row" className="sticky start-0 bg-background p-2 text-start font-medium">
                      <span className="block truncate" title={m.email}>{m.name}</span>
                      {m.me && <span className="block text-xs font-normal text-muted-foreground">{t("me")}</span>}
                    </th>
                    {!answer || "error" in answer ? (
                      <td colSpan={7} className="border-s border-border p-2 text-muted-foreground">{t("not_shared")}</td>
                    ) : days.map((d) => {
                      const slots = slotsOn(answer.periods, d);
                      return (
                        <td key={d.getTime()} className="group border-s border-border p-1">
                          <div className="flex flex-col gap-1 min-h-10">
                            {/* The day from left to right: what is taken, and what is free between. */}
                            <div dir="ltr" className="relative h-3.5 overflow-hidden rounded bg-muted/60" data-testid="day-strip">
                              {marks.map((h) => <span key={h} aria-hidden="true" className="absolute inset-y-0 w-px bg-border" style={{ left: at(h) }} />)}
                              {slots.map((s, i) => {
                                const bar = barOf(s, d, hours);
                                return <span key={i} data-testid="day-bar" title={`${s.allDay ? t("all_day") : `${hour(s.from)} – ${hour(s.to)}`} ${s.title ?? t("busy")}`}
                                  className={cn("absolute inset-y-0 rounded-sm border-e border-background", s.allDay ? "bg-warning/60" : s.title ? "bg-primary/80" : "bg-muted-foreground/60")}
                                  style={{ left: `${bar.left}%`, width: `${bar.width}%` }} />;
                              })}
                              {isSameDay(d, today) && <span aria-hidden="true" className="absolute inset-y-0 w-0.5 bg-destructive" style={{ left: `${onStrip(today, d, hours)}%` }} />}
                            </div>
                            {slots.map((s, i) => (
                              <p key={i} className="text-[0.6875rem] leading-tight" title={s.title ?? undefined}>
                                <span className="block text-muted-foreground">{s.allDay ? t("all_day") : `${hour(s.from)} – ${hour(s.to)}`}</span>
                                <span className={cn("block truncate", !s.title && "text-muted-foreground")}>{s.title ?? t("busy")}</span>
                              </p>
                            ))}
                            {open.filter((x) => isDueOn(x, d) && assigneeOf(x)?.email === m.email).map(chip)}
                            <button
                              type="button"
                              className="flex items-center justify-center gap-1 rounded min-h-6 pointer-coarse:min-h-9 text-xs text-muted-foreground hover:bg-muted"
                              aria-label={t("assign", { name: m.name, day: day(d) })}
                              onClick={() => onAssign(new Date(d.getFullYear(), d.getMonth(), d.getDate(), 9), m.me ? null : m)}
                            >
                              {slots.length === 0 && <span>{t("free")}</span>}
                              <Plus className={cn("w-3 h-3", slots.length === 0 && "opacity-0 group-hover:opacity-100")} />
                            </button>
                            <button
                              type="button"
                              className="flex items-center justify-center gap-1 rounded min-h-6 pointer-coarse:min-h-9 text-xs text-muted-foreground hover:bg-muted opacity-0 pointer-coarse:opacity-100 group-hover:opacity-100 focus-visible:opacity-100"
                              aria-label={t("new_task", { name: m.name, day: day(d) })}
                              onClick={() => onNewTask(d, m)}
                            >
                              <ListTodo className="w-3 h-3" /><Plus className="w-3 h-3" />
                            </button>
                          </div>
                        </td>
                      );
                    })}
                  </tr>
                );
              })}
              {unassigned.length > 0 && (
                <tr className="border-t border-border align-top" data-testid="team-unassigned">
                  <th scope="row" className="sticky start-0 bg-background p-2 text-start font-medium text-muted-foreground">{t("unassigned")}</th>
                  {days.map((d) => <td key={d.getTime()} className="border-s border-border p-1"><div className="flex flex-col gap-1">{unassigned.filter((x) => isDueOn(x, d)).map(chip)}</div></td>)}
                </tr>
              )}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
