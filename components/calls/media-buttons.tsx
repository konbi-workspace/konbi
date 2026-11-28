"use client";

import { useTranslations } from "next-intl";
import { Mic, MicOff, ScreenShare, ScreenShareOff, Video, VideoOff } from "@/components/icons";
import { IconButton } from "@/components/ui/icon-button";
import { setCallMedia, useCallStore } from "@/lib/calls/controller";
import { screenShareSupported } from "@/lib/calls/devices";
import type { CallSource } from "@/lib/calls/types";
import { cn } from "@/lib/utils";

const ICONS = { microphone: [Mic, MicOff], camera: [Video, VideoOff], screen: [ScreenShare, ScreenShareOff] } as const;

/** One of the three things a person sends. Lit while it is sent. */
export function MediaButton({ source, className }: { source: CallSource; className?: string }) {
  const t = useTranslations("calls");
  const snapshot = useCallStore((s) => s.snapshot);
  const on = snapshot?.enabled[source] ?? false;
  const allowed = snapshot?.allowed[source] ?? true;
  if (source === "screen" && !screenShareSupported()) return null;
  const [On, Off] = ICONS[source];
  // The screen's off state is the plain sign: nothing is "muted" about not sharing.
  const Icon = on || source === "screen" ? On : Off;
  const label = !allowed ? t(`not_allowed_${source}`) : t(on ? `turn_off_${source}` : `turn_on_${source}`);
  return (
    <IconButton
      label={label}
      size="icon-sm"
      disabled={!snapshot || !allowed}
      aria-pressed={on}
      data-testid={`call-${source}`}
      onClick={() => void setCallMedia(source, !on)}
      className={cn(on && "bg-primary text-primary-foreground hover:bg-primary/90 hover:text-primary-foreground", className)}
    >
      <Icon />
    </IconButton>
  );
}
