"use client";

// konbi: the widgets the webmail fills itself: agenda, unread mail, tasks.
import { useEffect, useMemo, useState } from "react";
import { useTranslations } from "next-intl";
import { CalendarEvent, ListTodo, Mail } from "@/components/icons";
import { useAuthStore } from "@/stores/auth-store";
import { usePolicyStore } from "@/stores/policy-store";
import { useSettingsStore } from "@/stores/settings-store";

export interface WidgetRowView { title: string; subtitle?: string; href: string }
export interface WidgetView {
  id: string;
  title: string;
  icon: typeof Mail;
  rows: WidgetRowView[];
  empty?: string;
  loading?: boolean;
}

const ROWS = 5;
const DAYS_AHEAD = 14;

/** What one source gave: null while it loads, "failed" when it couldn't be read. */
type Loaded = WidgetRowView[] | "failed" | null;

export function useBuiltInWidgets(signedIn: boolean, locale: string): WidgetView[] {
  const t = useTranslations("home");
  const client = useAuthStore((s) => s.client);
  const calendarOn = usePolicyStore((s) => s.isFeatureEnabled("calendarEnabled"));
  const tasksOn = useSettingsStore((s) => s.enableCalendarTasks);
  const tasksApp = useSettingsStore((s) => s.enableCalendarTasks && s.showTasksApp);
  const calendar = signedIn && calendarOn && !!client?.supportsCalendars?.();
  const [mail, setMail] = useState<Loaded>(null);
  const [agenda, setAgenda] = useState<Loaded>(null);
  const [tasks, setTasks] = useState<Loaded>(null);

  useEffect(() => {
    if (!signedIn || !client) return;
    let gone = false;
    const give = (set: (v: Loaded) => void, load: () => Promise<WidgetRowView[]>) => {
      load().then((rows) => { if (!gone) set(rows); }, () => { if (!gone) set("failed"); });
    };
    const day = new Intl.DateTimeFormat(locale, { weekday: "short", day: "numeric", month: "short" });
    const moment = new Intl.DateTimeFormat(locale, { weekday: "short", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });
    give(setMail, async () => {
      const inbox = (await client.getMailboxes()).find((m) => m.role === "inbox");
      if (!inbox) return [];
      const { emails } = await client.getEmails(inbox.id, undefined, ROWS, 0, undefined, false, { notKeyword: "$seen" });
      return emails.map((e) => ({
        title: e.subject || t("no_subject"),
        subtitle: e.from?.[0]?.name || e.from?.[0]?.email || undefined,
        href: `/mail/message/${encodeURIComponent(e.id)}`,
      }));
    });
    if (calendar) {
      give(setAgenda, async () => {
        const now = new Date();
        const events = await client.queryCalendarEvents({ after: now.toISOString(), before: new Date(now.getTime() + DAYS_AHEAD * 86_400_000).toISOString() });
        return events
          .map((e) => ({ e, at: new Date(e.utcStart || e.start) }))
          .sort((a, b) => a.at.getTime() - b.at.getTime())
          .slice(0, ROWS)
          .map(({ e, at }) => ({ title: e.title || t("no_title"), subtitle: (e.showWithoutTime ? day : moment).format(at), href: "/calendar" }));
      });
      if (tasksOn) {
        give(setTasks, async () => (await client.getCalendarTasks())
          .filter((task) => task.progress !== "completed" && task.progress !== "cancelled")
          .sort((a, b) => (a.due || "9").localeCompare(b.due || "9"))
          .slice(0, ROWS)
          .map((task) => ({ title: task.title || t("no_title"), subtitle: task.due ? day.format(new Date(task.due)) : undefined, href: tasksApp ? "/tasks" : "/calendar" })));
      }
    }
    return () => { gone = true; };
  }, [signedIn, client, calendar, tasksOn, tasksApp, locale, t]);

  return useMemo(() => {
    const view = (id: string, title: string, icon: typeof Mail, loaded: Loaded, empty: string): WidgetView => ({
      id, title, icon,
      rows: Array.isArray(loaded) ? loaded : [],
      loading: loaded === null,
      empty: loaded === "failed" ? t("failed") : empty,
    });
    return [
      view("mail", t("unread"), Mail, mail, t("no_unread")),
      ...(calendar ? [view("agenda", t("agenda"), CalendarEvent, agenda, t("no_events"))] : []),
      ...(calendar && tasksOn ? [view("tasks", t("tasks"), ListTodo, tasks, t("no_tasks"))] : []),
    ];
  }, [t, mail, agenda, tasks, calendar, tasksOn]);
}
