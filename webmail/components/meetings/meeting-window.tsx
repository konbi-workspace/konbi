"use client";

import { useEffect, useState } from "react";
import { usePathname } from "next/navigation";
import { Check, Link as LinkIcon, LogOut, Maximize2, Minimize2 } from "@/components/icons";
import { useMeetingStore } from "@/stores/meeting-store";
import { cn } from "@/lib/utils";

interface Area { top: number; left: number; right: number; bottom: number }

/** What the app's frame leaves free: below its top bar, beside its rail, above a phone's tabs. */
export function contentArea(doc: Document = document, beside?: { frame: string; width: number }): Area {
  const area = { top: 0, left: 0, right: 0, bottom: 0 };
  const view = doc.defaultView!;
  // A page kept loaded out of sight (plugin pages) has a rail too: only what shows counts.
  const shown = (el: Element) => view.getComputedStyle(el).visibility !== "hidden" && el.getBoundingClientRect().width > 0;
  const first = (selector: string) => Array.from(doc.querySelectorAll(selector)).find(shown)?.getBoundingClientRect();
  // Where the meeting was opened from is on screen, with room for both: only what is
  // past its list is covered.
  const page = beside ? Array.from(doc.querySelectorAll("[data-plugin-page]")).find((el) => el.getAttribute("data-plugin-page") === beside.frame && shown(el))?.getBoundingClientRect() : undefined;
  if (beside && page && page.width - beside.width >= 420) {
    const rtl = view.getComputedStyle(doc.documentElement).direction === "rtl";
    return {
      top: page.top,
      left: page.left + (rtl ? 0 : beside.width),
      right: view.innerWidth - page.right + (rtl ? beside.width : 0),
      bottom: view.innerHeight - page.bottom,
    };
  }
  const bar = first("[data-mv-topbar]");
  if (bar) area.top = bar.bottom;
  const side = first('[data-app-rail="vertical"]');
  if (side) {
    if (side.left < view.innerWidth / 2) area.left = side.right;
    else area.right = view.innerWidth - side.left;
  }
  const tabs = first('[data-app-rail="horizontal"]');
  if (tabs) area.bottom = view.innerHeight - tabs.top;
  return area;
}

/** The area, followed while the meeting fills it: pages, panels and window sizes change it. */
function useContentArea(following: boolean, beside?: { frame: string; width: number }): Area {
  const [area, setArea] = useState<Area>({ top: 0, left: 0, right: 0, bottom: 0 });
  useEffect(() => {
    if (!following) return undefined;
    const measure = () => {
      const next = contentArea(document, beside);
      setArea((now) => (now.top === next.top && now.left === next.left && now.right === next.right && now.bottom === next.bottom ? now : next));
    };
    measure();
    const timer = window.setInterval(measure, 250);
    window.addEventListener("resize", measure);
    return () => { window.clearInterval(timer); window.removeEventListener("resize", measure); };
  }, [following, beside]);
  return area;
}

/**
 * konbi: the meeting, shown as a page of the app: it fills what the frame leaves
 * free. It stays above the pages, so the call goes on while they change: going
 * elsewhere only moves it to a corner, the iframe stays.
 */
export function MeetingWindow() {
  const meeting = useMeetingStore((s) => s.meeting);
  const minimized = useMeetingStore((s) => s.minimized);
  const setMinimized = useMeetingStore((s) => s.setMinimized);
  const leave = useMeetingStore((s) => s.leave);
  const [copied, setCopied] = useState<string | null>(null);
  const docked = !!meeting && !minimized;
  const area = useContentArea(docked, meeting?.beside);
  const pathname = usePathname();
  const [at, setAt] = useState(pathname);
  // Another page, or a press in the rail: the page asked for is shown, the call moves aside.
  useEffect(() => {
    if (pathname === at) return;
    setAt(pathname);
    if (docked) setMinimized(true);
  }, [pathname, at, docked, setMinimized]);
  useEffect(() => {
    if (!docked) return undefined;
    const onPress = (e: MouseEvent) => {
      if ((e.target as Element | null)?.closest?.("[data-app-rail] a, [data-app-rail] button")) setMinimized(true);
    };
    document.addEventListener("click", onPress, true);
    return () => document.removeEventListener("click", onPress, true);
  }, [docked, setMinimized]);
  if (!meeting) return null;
  const { labels } = meeting;
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(meeting.invite);
      setCopied(meeting.invite);
      window.setTimeout(() => setCopied(null), 2000);
    } catch { /* the address is in the button's title */ }
  };
  const button = "inline-flex items-center gap-1.5 rounded-md px-2.5 py-1.5 text-sm hover:bg-muted";
  return (
    <div
      role="dialog"
      aria-label={meeting.title}
      data-testid="meeting-window"
      style={minimized ? undefined : area}
      className={cn(
        "fixed flex flex-col overflow-hidden bg-background text-foreground",
        minimized ? "bottom-4 right-4 z-[60] h-56 w-80 max-w-[calc(100vw-2rem)] rounded-xl border border-border shadow-2xl" : "z-40",
      )}
    >
      <div className="flex items-center gap-1 border-b border-border px-2 py-1">
        <span className="min-w-0 flex-1 truncate px-1 text-sm font-semibold">{meeting.title}</span>
        <button type="button" className={button} onClick={copy} title={meeting.invite} aria-label={labels.copy}>
          {copied === meeting.invite ? <Check className="h-4 w-4" /> : <LinkIcon className="h-4 w-4" />}
          {!minimized && <span className="max-sm:hidden">{copied === meeting.invite ? labels.copied : labels.copy}</span>}
        </button>
        <button type="button" className={button} onClick={() => setMinimized(!minimized)} aria-label={minimized ? labels.expand : labels.minimize} title={minimized ? labels.expand : labels.minimize}>
          {minimized ? <Maximize2 className="h-4 w-4" /> : <Minimize2 className="h-4 w-4" />}
        </button>
        <button type="button" className={cn(button, "bg-red-600 text-white hover:bg-red-700")} onClick={leave} aria-label={labels.leave} title={labels.leave}>
          <LogOut className="h-4 w-4" />
          {!minimized && <span className="max-sm:hidden">{labels.leave}</span>}
        </button>
      </div>
      <iframe
        key={meeting.url}
        src={meeting.url}
        title={meeting.title}
        className="min-h-0 w-full flex-1 border-0"
        allow="camera; microphone; display-capture; fullscreen; autoplay; clipboard-write; screen-wake-lock"
        referrerPolicy="no-referrer"
      />
    </div>
  );
}
