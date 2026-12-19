"use client";

// konbi: List, Kanban or Gantt. The choice is this device's: a phone and a computer differ.
import { useCallback, useEffect, useState } from "react";
import { useTranslations } from "next-intl";
import { cn } from "@/lib/utils";

export type TaskLayout = "list" | "kanban" | "gantt";
const LAYOUTS: TaskLayout[] = ["list", "kanban", "gantt"];
const KEY = "konbi.tasks.layout";

export function useTaskLayout(): [TaskLayout, (layout: TaskLayout) => void] {
  const [layout, setLayout] = useState<TaskLayout>("list");
  useEffect(() => {
    try {
      const kept = window.localStorage.getItem(KEY) as TaskLayout | null;
      if (kept && LAYOUTS.includes(kept)) setLayout(kept);
    } catch { /* no storage: the list */ }
  }, []);
  const choose = useCallback((next: TaskLayout) => {
    setLayout(next);
    try { window.localStorage.setItem(KEY, next); } catch { /* kept for this visit only */ }
  }, []);
  return [layout, choose];
}

export function TaskViewSwitch({ value, onChange, isMobile }: { value: TaskLayout; onChange: (layout: TaskLayout) => void; isMobile?: boolean }) {
  const t = useTranslations("calendar.task_views");
  return (
    <div role="group" aria-label={t("label")} className="flex gap-1 border-b border-border px-3 py-2">
      {LAYOUTS.map((layout) => (
        <button
          key={layout}
          type="button"
          aria-pressed={value === layout}
          onClick={() => onChange(layout)}
          className={cn(
            "rounded-full px-4 py-1.5 text-sm transition-colors max-md:min-h-11 max-md:flex-1",
            value === layout ? "bg-primary/10 font-medium text-primary" : "text-muted-foreground hover:bg-muted",
          )}
        >
          {layout === "gantt" && isMobile ? t("dates") : t(layout)}
        </button>
      ))}
    </div>
  );
}
