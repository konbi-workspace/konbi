"use client";

import { useState } from "react";
import { Check, Link as LinkIcon, LogOut, Maximize2, Minimize2 } from "@/components/icons";
import { useMeetingStore } from "@/stores/meeting-store";
import { cn } from "@/lib/utils";

/**
 * konbi: the meeting's window, above the app so it goes on while its pages
 * change. Minimizing only moves it: the frame stays, so the call does too.
 */
export function MeetingWindow() {
  const meeting = useMeetingStore((s) => s.meeting);
  const minimized = useMeetingStore((s) => s.minimized);
  const setMinimized = useMeetingStore((s) => s.setMinimized);
  const leave = useMeetingStore((s) => s.leave);
  const [copied, setCopied] = useState<string | null>(null);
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
      className={cn(
        "fixed z-[60] flex flex-col overflow-hidden border border-border bg-background text-foreground shadow-2xl",
        minimized ? "bottom-4 right-4 h-56 w-80 max-w-[calc(100vw-2rem)] rounded-xl" : "inset-0 md:inset-4 md:rounded-xl",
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
