"use client";

// konbi: every app the person has, as Home and the bar's settings list them.
import { useTranslations } from "next-intl";
import { CalendarEvent, Folder, ListTodo, Mail, Puzzle, Settings, Users, iconForName } from "@/components/icons";
import { pluginPageHref, useCalendarPages, usePluginPages } from "@/hooks/use-plugin-pages";
import { calendarPageSegment } from "@/components/calendar/calendar-plugin-page";
import { useAuthStore } from "@/stores/auth-store";
import { usePolicyStore } from "@/stores/policy-store";
import { useSettingsStore } from "@/stores/settings-store";

export interface HomeAppEntry {
  /** As in lib/home/layout.ts. */
  id: string;
  title: string;
  icon: typeof Mail;
  href: string;
  /** A page of the calendar (Weather, Pomodoro...): a tile here, never in a bar. */
  inCalendar?: boolean;
}

export function useHomeApps(): HomeAppEntry[] {
  const t = useTranslations("sidebar");
  const client = useAuthStore((s) => s.client);
  const enabled = usePolicyStore((s) => s.isFeatureEnabled);
  const tasksChosen = useSettingsStore((s) => s.enableCalendarTasks && s.showTasksApp);
  const pages = usePluginPages();
  const calendarPages = useCalendarPages();
  const calendar = !!client?.supportsCalendars?.() && enabled("calendarEnabled");
  const builtIn: Array<HomeAppEntry | false> = [
    { id: "mail", title: t("mail"), icon: Mail, href: "/" },
    calendar && { id: "calendar", title: t("calendar"), icon: CalendarEvent, href: "/calendar" },
    calendar && tasksChosen && enabled("calendarTasksEnabled") && { id: "tasks", title: t("tasks"), icon: ListTodo, href: "/tasks" },
    !!client?.supportsContacts?.() && enabled("contactsEnabled") && { id: "contacts", title: t("contacts"), icon: Users, href: "/contacts" },
    !!client?.supportsFiles?.() && enabled("filesEnabled") && { id: "files", title: t("files"), icon: Folder, href: "/files" },
  ];
  return [
    ...builtIn.filter((a): a is HomeAppEntry => !!a),
    ...pages.map((p) => ({ id: `${p.pluginId}/${p.id}`, title: p.title, icon: iconForName(p.icon) ?? Puzzle, href: pluginPageHref(p) })),
    // konbi: the calendar's own pages have their tile too, opening inside the calendar (but not an
    // entry that only repeats an app, such as Tags: `noTile`).
    ...calendarPages.filter((p) => !p.noTile).map((p) => ({ id: `${p.pluginId}/${p.id}`, title: p.title, icon: iconForName(p.icon) ?? Puzzle, href: `/calendar/${calendarPageSegment(p)}`, inCalendar: true })),
    { id: "settings", title: t("settings"), icon: Settings, href: "/settings" },
  ];
}
