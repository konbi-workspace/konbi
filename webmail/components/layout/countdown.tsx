// konbi: what a plugin counts (lib/plugin-sandbox/countdown.ts), in the app bar: the time left
// before an end, or gone by since a start. A click goes to the app.

"use client";

import { useEffect, useState, useSyncExternalStore } from "react";
import { Timer } from "@/components/icons";
import { usePluginPages } from "@/hooks/use-plugin-pages";
import { countdown, shownAt, subscribeCountdown } from "@/lib/plugin-sandbox/countdown";
import { requestPageNavigation } from "@/lib/plugin-sandbox/page-navigation";
import { cn } from "@/lib/utils";

export interface Running { pluginId: string; page: string; path: string; text: string }

/** The time to show, counted here; null when nothing runs. */
export function useCountdown(): Running | null {
  const current = useSyncExternalStore(subscribeCountdown, countdown, () => null);
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!current) return;
    setNow(Date.now());
    const timer = setInterval(() => setNow(Date.now()), 500);
    return () => clearInterval(timer);
  }, [current]);
  const shown = shownAt(current, now);
  return current && shown ? { pluginId: current.pluginId, page: current.page, ...shown } : null;
}

export function CountdownButton({ running, className }: { running: Running; className?: string }) {
  const name = usePluginPages().find((page) => page.pluginId === running.pluginId && page.id === running.page)?.title;
  const label = name ? `${name} ${running.text}` : running.text;
  return (
    <button
      type="button"
      data-testid="countdown"
      onClick={() => requestPageNavigation(running.pluginId, running.page, running.path)}
      title={label}
      aria-label={label}
      className={cn("flex flex-col items-center justify-center gap-0.5 rounded-md text-primary transition-colors hover:bg-muted", className)}
    >
      <Timer className="w-[18px] h-[18px]" aria-hidden="true" />
      <span className="text-[0.625rem] font-semibold leading-tight tabular-nums">{running.text}</span>
    </button>
  );
}
