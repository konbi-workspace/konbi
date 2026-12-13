"use client";

// konbi: the team's week. One row per person, one column per day; each cell says when they
// are taken, and by what where their calendar is shared for reading. "+" assigns.
import { useEffect, useMemo, useState } from "react";
import { useTranslations } from "next-intl";
import { addDays, addWeeks, isSameDay, startOfWeek } from "date-fns";
import { ChevronLeft, ChevronRight, Loader2, Plus } from "@/components/icons";
import { Button } from "@/components/ui/button";
import { useAuthStore } from "@/stores/auth-store";
import { useCalendarStore } from "@/stores/calendar-store";
import { usePolicyStore } from "@/stores/policy-store";
import { useLocaleStore } from "@/stores/locale-store";
import { membersOf, slotsOn, type Member } from "@/lib/team-week";
import type { PrincipalAvailability } from "@/lib/jmap/types";
import { cn } from "@/lib/utils";

const MOST = 40;                                   // Stalwart allows 100 availability calls a minute

interface Props {
  weekStartsOn: 0 | 1 | 6;
  hour12: boolean;
  onAssign: (start: Date, person: Member | null) => void;
}

export function TeamWeek({ weekStartsOn, hour12, onAssign }: Props) {
  const t = useTranslations("calendar.team");
  const locale = useLocaleStore((s) => s.locale);
  const client = useAuthStore((s) => s.client);
  const hidden = usePolicyStore((s) => s.policy.directoryHiddenLocalparts);
  const events = useCalendarStore((s) => s.events);            // a saved event: look again
  const [week, setWeek] = useState(() => startOfWeek(new Date(), { weekStartsOn }));
  const [data, setData] = useState<{ week: number; members: Member[]; answers: Record<string, PrincipalAvailability> } | null>(null);
  const [failed, setFailed] = useState(false);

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
  const today = new Date();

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
          <table className="w-full min-w-[56rem] table-fixed border-collapse text-sm">
            <thead>
              <tr>
                <th className="w-40 sticky start-0 bg-background p-2 text-start font-medium">{t("person")}</th>
                {days.map((d) => <th key={d.getTime()} className={cn("p-2 text-start font-medium capitalize border-s border-border", isSameDay(d, today) && "text-primary")}>{day(d)}</th>)}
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
                            {slots.map((s, i) => (
                              <div key={i} className={cn("rounded px-1.5 py-1 text-xs leading-tight", s.title ? "bg-primary/10 text-foreground" : "bg-muted text-muted-foreground")}>
                                <span className="block text-[0.6875rem] text-muted-foreground">{s.allDay ? t("all_day") : `${hour(s.from)} – ${hour(s.to)}`}</span>
                                <span className="block truncate" title={s.title ?? undefined}>{s.title ?? t("busy")}</span>
                              </div>
                            ))}
                            <button
                              type="button"
                              className="flex items-center justify-center gap-1 rounded min-h-6 pointer-coarse:min-h-9 text-xs text-muted-foreground hover:bg-muted"
                              aria-label={t("assign", { name: m.name, day: day(d) })}
                              onClick={() => onAssign(new Date(d.getFullYear(), d.getMonth(), d.getDate(), 9), m.me ? null : m)}
                            >
                              {slots.length === 0 && <span>{t("free")}</span>}
                              <Plus className={cn("w-3 h-3", slots.length === 0 && "opacity-0 group-hover:opacity-100")} />
                            </button>
                          </div>
                        </td>
                      );
                    })}
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
