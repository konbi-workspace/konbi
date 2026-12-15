"use client";

// konbi: a plugin's page inside the calendar (PluginPage.calendar), such as appointments: its
// entry in the calendar's sidebar, and the page over the content area with the way back.
import { useTranslations } from "next-intl";
import { PluginIframeSlot } from "@/components/plugins/plugin-iframe-slot";
import { ArrowLeft, iconForName, Menu, Puzzle } from "@/components/icons";
import { Button } from "@/components/ui/button";
import type { RegisteredPage } from "@/lib/plugin-sandbox/pages";
import { useSettingsStore } from "@/stores/settings-store";
import { cn } from "@/lib/utils";

/** Each entry under the calendars has its colour (with coloured sidebar icons on), by what it is. */
const ENTRY_COLOR: Record<string, string> = {
  "calendar-clock": "text-chart-4/80", // appointments: red
  sun: "text-warning/80",              // weather: amber
  users: "text-chart-2/80",            // team: green
  clock: "text-pink-500/80",           // pomodoro: pink
  puzzle: "text-chart-5/80",           // word search: violet
  ticket: "text-teal-500/80",          // events: teal
};

export const calendarPageKey = (page: Pick<RegisteredPage, "pluginId" | "id">) => `${page.pluginId}/${page.id}`;

export function CalendarPageEntries({ pages, openKey, onOpen }: { pages: RegisteredPage[]; openKey: string | null; onOpen: (key: string) => void }) {
  const colorful = useSettingsStore((s) => s.colorfulSidebarIcons);
  if (pages.length === 0) return null;
  return (
    <div className="mt-3">
      {pages.map((page) => {
        const Icon = iconForName(page.icon) ?? Puzzle;
        const key = calendarPageKey(page);
        return (
          <button
            key={key}
            type="button"
            onClick={() => onOpen(key)}
            aria-current={openKey === key ? "page" : undefined}
            data-calendar-page={key}
            className={cn(
              "flex items-center gap-2 w-full px-3 min-h-8 pointer-coarse:min-h-11 text-sm transition-colors",
              openKey === key ? "bg-primary/10 text-primary font-medium" : "text-foreground hover:bg-muted",
            )}
          >
            <Icon className={cn("w-4 h-4", colorful ? ENTRY_COLOR[page.icon ?? ""] ?? "text-chart-1/80" : openKey !== key && "text-muted-foreground")} />
            <span className="truncate">{page.title}</span>
          </button>
        );
      })}
    </div>
  );
}

export function CalendarPluginPage({ page, onBack, onMenu, children }: { page: RegisteredPage; onBack: () => void; onMenu?: () => void; children?: React.ReactNode }) {
  const t = useTranslations("sidebar");
  return (
    <div className="flex flex-col flex-1 min-h-0" data-calendar-plugin-page={calendarPageKey(page)}>
      <div className="flex items-center gap-1 px-2 min-h-14 border-b border-border shrink-0">
        {onMenu && (
          <Button variant="ghost" size="icon" onClick={onMenu} aria-label={page.title}>
            <Menu className="w-5 h-5" />
          </Button>
        )}
        <Button variant="ghost" onClick={onBack}>
          <ArrowLeft className="w-4 h-4 me-2 rtl:rotate-180" />
          {t("calendar")}
        </Button>
      </div>
      <div className="flex-1 min-h-0 overflow-y-auto">
        {children ?? <PluginIframeSlot key={calendarPageKey(page)} pluginId={page.pluginId} slot="app-page" extraProps={{ pageId: page.id, path: "" }} />}
      </div>
    </div>
  );
}

/** A page's address under /calendar: /calendar/weather, or /calendar/<plugin>/<page> where their names differ. */
export const calendarPageSegment = (page: Pick<RegisteredPage, "pluginId" | "id">) => (page.id === page.pluginId ? page.id : `${page.pluginId}/${page.id}`);
