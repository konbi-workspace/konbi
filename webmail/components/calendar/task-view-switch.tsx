"use client";

// konbi: where one is in Tasks: List, Kanban or Gantt, which tasks, and whose. It is the page's
// address (?view=kanban&filter=overdue&who=…), so a phone's back button goes back a view and a
// link opens the same one. Without an address, this device's last layout.
import { useCallback, useEffect, useState } from "react";
import { useTranslations } from "next-intl";
import { cn } from "@/lib/utils";
import { useTaskStore, type TaskViewFilter } from "@/stores/task-store";

export type TaskLayout = "list" | "kanban" | "gantt";
const LAYOUTS: TaskLayout[] = ["list", "kanban", "gantt"];
const FILTERS: TaskViewFilter[] = ["all", "pending", "completed", "overdue"];
const KEY = "konbi.tasks.layout";

export interface TaskPlace { layout: TaskLayout; filter: TaskViewFilter; who: string | null }

export function placeOfSearch(search: string, kept: string | null): TaskPlace {
  const q = new URLSearchParams(search);
  const layout = (q.get("view") ?? kept) as TaskLayout;
  const filter = q.get("filter") as TaskViewFilter;
  return { layout: LAYOUTS.includes(layout) ? layout : "list", filter: FILTERS.includes(filter) ? filter : "all", who: q.get("who") };
}

/** The address's query for a place; nothing for the plain list. */
export function searchOfPlace({ layout, filter, who }: TaskPlace): string {
  const q = new URLSearchParams();
  if (layout !== "list") q.set("view", layout);
  if (filter !== "all") q.set("filter", filter);
  if (who) q.set("who", who);
  const s = q.toString();
  return s ? `?${s}` : "";
}

function read(): TaskPlace {
  if (typeof window === "undefined") return { layout: "list", filter: "all", who: null };
  let kept: string | null = null;
  try { kept = window.localStorage.getItem(KEY); } catch { /* no storage */ }
  return placeOfSearch(window.location.search, kept);
}

/** `active` is the Tasks app being on screen: only then does it own the address. */
export function useTaskPlace(active: boolean): [TaskPlace, (change: Partial<TaskPlace>) => void] {
  const [first] = useState(read);
  const [shown, setShown] = useState({ layout: first.layout, who: first.who });
  const filter = useTaskStore((s) => s.filter);
  const setFilter = useTaskStore((s) => s.setFilter);

  useEffect(() => { if (active) setFilter(first.filter); }, [active, first, setFilter]);
  useEffect(() => {
    if (!active) return;
    const back = () => {
      // The address left behind says nothing of another app's page.
      if (!window.location.pathname.endsWith("/tasks")) return;
      const place = placeOfSearch(window.location.search, null);
      setShown({ layout: place.layout, who: place.who });
      setFilter(place.filter);
    };
    window.addEventListener("popstate", back);
    return () => window.removeEventListener("popstate", back);
  }, [active, setFilter]);

  const go = useCallback((change: Partial<TaskPlace>) => {
    const next = { ...shown, filter, ...change };
    setShown({ layout: next.layout, who: next.who });
    if (next.filter !== filter) setFilter(next.filter);
    try { window.localStorage.setItem(KEY, next.layout); } catch { /* kept for this visit only */ }
    if (active && window.location.pathname.endsWith("/tasks")) {
      window.history.pushState(window.history.state, "", window.location.pathname + searchOfPlace(next));
    }
  }, [active, shown, filter, setFilter]);

  return [{ ...shown, filter }, go];
}

export function TaskViewSwitch({ value, onChange, isMobile }: { value: TaskLayout; onChange: (layout: TaskLayout) => void; isMobile?: boolean }) {
  const t = useTranslations("calendar.task_views");
  return (
    <div role="group" aria-label={t("label")} className={cn("flex gap-1", isMobile ? "min-w-0 flex-1" : "ms-4")}>
      {LAYOUTS.map((layout) => (
        <button
          key={layout}
          type="button"
          aria-pressed={value === layout}
          onClick={() => onChange(layout)}
          className={cn(
            "whitespace-nowrap rounded-full px-3 py-1.5 text-sm transition-colors max-md:min-h-11 max-md:flex-1",
            value === layout ? "bg-primary/10 font-medium text-primary" : "text-muted-foreground hover:bg-muted",
          )}
        >
          {layout === "gantt" && isMobile ? t("dates") : t(layout)}
        </button>
      ))}
    </div>
  );
}
