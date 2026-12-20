"use client";

// konbi: a task without a date is still only an idea (lip): ask for one where it is shown.
import { useTranslations } from "next-intl";

export function TaskAddDate({ title, onPick }: { title: string; onPick: (date: string) => void }) {
  const t = useTranslations("calendar.task_views");
  return (
    <label className="flex flex-wrap items-center gap-1.5 text-xs font-medium text-primary">
      {t("add_date")}
      <input
        type="date"
        aria-label={t("add_date_to", { title })}
        // A year typed digit by digit passes through 0002: only a real one is kept.
        onChange={(e) => { if (e.target.value >= "2000-01-01") onPick(e.target.value); }}
        className="rounded-md border border-dashed border-input bg-background px-1.5 py-1 text-xs text-muted-foreground max-md:min-h-11"
      />
    </label>
  );
}
