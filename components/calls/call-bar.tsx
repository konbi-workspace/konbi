"use client";

import { useEffect, useState } from "react";
import { useTranslations } from "next-intl";
import { Loader2, Lock, Maximize2, Minimize2, PhoneCall, PhoneOff, Settings, SignalLow, Volume2 } from "@/components/icons";
import { Button } from "@/components/ui/button";
import { IconButton } from "@/components/ui/icon-button";
import { enableCallSound, endCall, openCallSettings, setExpanded, useCallStore } from "@/lib/calls/controller";
import { MediaButton } from "./media-buttons";

export function duration(ms: number): string {
  const seconds = Math.max(0, Math.floor(ms / 1000));
  const [h, m, s] = [Math.floor(seconds / 3600), Math.floor(seconds / 60) % 60, seconds % 60];
  const two = (n: number) => String(n).padStart(2, "0");
  return h ? `${h}:${two(m)}:${two(s)}` : `${m}:${two(s)}`;
}

function Elapsed({ since }: { since: number }) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, []);
  return <span className="tabular-nums" data-testid="call-time">{duration(now - since)}</span>;
}

/**
 * The call's row above the app, as high as `--call-bar-height` (app/globals.css), which
 * every app's top inset includes: it covers nothing.
 */
export function CallBar() {
  const t = useTranslations("calls");
  const call = useCallStore((s) => s.call);
  const snapshot = useCallStore((s) => s.snapshot);
  const expanded = useCallStore((s) => s.expanded);
  const shown = !!call;

  useEffect(() => {
    if (!shown) return;
    document.documentElement.setAttribute("data-call-bar", "");
    return () => document.documentElement.removeAttribute("data-call-bar");
  }, [shown]);

  if (!call) return null;
  const connected = call.status === "connected";
  const self = snapshot?.people.find((p) => p.self);
  const weak = self?.quality === "poor" || self?.quality === "lost";

  return (
    <div
      role="region"
      aria-label={t("bar_label")}
      data-testid="call-bar"
      data-status={call.status}
      data-window-top-row=""
      className="fixed inset-x-0 top-[var(--menu-bar-height,0px)] z-[45] h-[calc(var(--call-bar-height)+env(safe-area-inset-top,0px))] border-b border-border bg-background text-sm text-foreground"
    >
      {/* The tint over an opaque row: what is below never shows through. */}
      <div className="flex h-full items-center gap-1.5 bg-success/10 pt-[env(safe-area-inset-top,0px)]">
        <div className="flex min-w-0 flex-1 items-center gap-2.5 ps-3 pe-2 sm:ps-4">
          <span className="shrink-0 text-success" aria-hidden="true">
            {connected ? <PhoneCall className="h-4 w-4" /> : <Loader2 className="h-4 w-4 animate-spin" />}
          </span>
          <div className="flex min-w-0 flex-1 flex-col leading-tight sm:flex-row sm:items-baseline sm:gap-2.5">
            <span className="truncate font-medium" data-testid="call-title">{call.title}</span>
            <span role="status" className="flex min-w-0 items-center gap-1.5 truncate text-xs text-muted-foreground" data-testid="call-status">
              {connected && snapshot ? (
                <>
                  <span>{t("people", { count: snapshot.people.length })}</span>
                  {call.since !== null && <><span aria-hidden="true">·</span><Elapsed since={call.since} /></>}
                </>
              ) : t(call.status === "reconnecting" ? "reconnecting" : "connecting")}
              {connected && <Lock className="h-3 w-3 shrink-0" aria-label={t("encrypted")} />}
              {weak && <SignalLow className="h-3.5 w-3.5 shrink-0 text-warning" aria-label={t(self?.quality === "lost" ? "lost_connection" : "poor_connection")} />}
            </span>
          </div>
          {snapshot?.soundBlocked && (
            <Button variant="outline" size="xs" onClick={() => void enableCallSound()} data-testid="call-sound">
              <Volume2 className="me-1.5" aria-hidden="true" />
              {t("enable_sound")}
            </Button>
          )}
        </div>
        <div className="flex shrink-0 items-center gap-1 pe-2 sm:gap-1.5 sm:pe-3">
          <MediaButton source="microphone" />
          <MediaButton source="camera" />
          <MediaButton source="screen" className="max-sm:hidden" />
          <IconButton size="icon-sm" label={t("devices")} onClick={openCallSettings} data-testid="call-devices" className="max-sm:hidden">
            <Settings />
          </IconButton>
          <IconButton
            size="icon-sm"
            label={t(expanded ? "hide" : "show")}
            aria-expanded={expanded}
            disabled={!snapshot}
            onClick={() => setExpanded(!expanded)}
            data-testid="call-show"
          >
            {expanded ? <Minimize2 /> : <Maximize2 />}
          </IconButton>
          <Button variant="destructive" size="xs" onClick={() => endCall("left")} data-testid="call-leave" aria-label={t("leave")}>
            <PhoneOff aria-hidden="true" />
            <span className="ms-1.5 max-sm:hidden" aria-hidden="true">{t("leave")}</span>
          </Button>
        </div>
      </div>
    </div>
  );
}
